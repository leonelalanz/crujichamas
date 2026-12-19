import type { DB, PayMethod, Currency } from './types';
import { dayKey } from './util';
import { isConfirmedSale, hasPending } from './orders';
import { reservedQty } from './inventory';

export type Range = { from: string; to: string }; // claves AAAA-MM-DD, inclusivas

export function presetRange(p: 'hoy' | 'semana' | 'mes', now = new Date()): Range {
  const from = new Date(now);
  if (p === 'semana') from.setDate(now.getDate() - ((now.getDay() + 6) % 7)); // lunes
  if (p === 'mes') from.setDate(1);
  return { from: dayKey(from.toISOString()), to: dayKey(now.toISOString()) };
}
export const inRange = (iso: string, r: Range) => { const k = dayKey(iso); return k >= r.from && k <= r.to; };

type Group = Record<string, number>;
const bump = (g: Group, k: string, v: number) => { g[k] = (g[k] ?? 0) + v; };
export const METHOD_LABEL: Record<PayMethod, string> = { pago_movil: 'Pago móvil', efectivo: 'Efectivo', punto: 'Punto de venta' };

export function report(db: DB, r: Range) {
  const sales = db.orders.filter(o => isConfirmedSale(o) && inRange(o.paidAt ?? o.createdAt, r));
  const byProduct: Group = {}, byCategory: Group = {}, byDay: Group = {};
  const byMethod: Record<string, { usdCents: number; amountCents: number; currency: Currency; label: string }> = {};
  let revenue = 0, revenueBs = 0, withoutRate = 0, units = 0, cogs = 0;
  const rates = new Set<number>();
  for (const o of sales) {
    revenue += o.totalUsdCents;
    if (o.totalBsCents === null) withoutRate++; else { revenueBs += o.totalBsCents; rates.add(o.rate!); }
    cogs += o.costUsd;
    bump(byDay, dayKey(o.paidAt ?? o.createdAt), o.totalUsdCents);
    for (const l of o.lines) {
      units += l.qty;
      bump(byProduct, l.name, l.qty);
      bump(byCategory, l.category, l.unitPriceCents * l.qty);
    }
    for (const p of o.payments) {
      if (p.status !== 'verified' || p.refundedAt) continue;
      const label = `${METHOD_LABEL[p.method]} (${p.currency === 'USD' ? '$' : 'Bs'})`;
      byMethod[label] ??= { label, currency: p.currency, usdCents: 0, amountCents: 0 };
      byMethod[label].usdCents += p.usdCents;
      byMethod[label].amountCents += p.amountCents;
    }
  }
  const expenses = db.expenses.filter(e => inRange(e.date, r));
  const purchases = db.purchases.filter(p => inRange(p.date, r));
  const expenseByCategory: Group = {}, purchaseByKind: Group = {};
  expenses.forEach(e => { bump(expenseByCategory, e.category, e.usdCents); if (e.rate) rates.add(e.rate); });
  purchases.forEach(p => {
    if (p.rate && p.currency === 'BS') rates.add(p.rate);
    p.lines.forEach(l => bump(purchaseByKind, l.kind, p.currency === 'USD' ? l.totalCents : Math.round(l.totalCents / p.rate!)));
  });
  // Mermas, pérdidas y faltantes de conteo (un sobrante en el conteo compensa).
  const lossMoves = db.movements.filter(m => inRange(m.date, r) && (m.type === 'waste' || m.type === 'loss' || (m.type === 'adjust' && !m.refId))); // con refId = faltante de producción, no es merma
  const losses = Math.round(lossMoves.reduce((s, m) => s - m.qty * m.unitCost, 0) * 100);
  const opex = expenses.reduce((s, e) => s + e.usdCents, 0);
  const cogsCents = Math.round(cogs * 100);
  const gross = revenue - cogsCents;
  const created = db.orders.filter(o => inRange(o.createdAt, r));
  return {
    sales, revenue, revenueBs, withoutRate, units, cogs: cogsCents, gross, opex, losses, net: gross - opex - losses,
    invested: purchases.reduce((s, p) => s + p.totalUsdCents, 0),
    byProduct, byCategory, byDay, byMethod: Object.values(byMethod), expenseByCategory, purchaseByKind, rates: [...rates].sort((a, b) => a - b),
    expenses, purchases, lossMoves,
    pendingOrders: db.orders.filter(o => o.stage !== 'cancelled' && hasPending(o)),
    cancelled: created.filter(o => o.stage === 'cancelled'),
  };
}

export const inventoryValue = (db: DB) => Math.round(db.items.reduce((s, i) => s + Math.max(i.stock, 0) * i.avgCost, 0) * 100);

export const inventoryRows = (db: DB) => db.items.filter(i => i.active).map(i => ({
  item: i, reserved: reservedQty(db, i.id), valueCents: Math.round(Math.max(i.stock, 0) * i.avgCost * 100),
}));

export function toCsv(rows: (string | number)[][]): string {
  return '﻿' + rows.map(r => r.map(c => {
    let s = typeof c === 'number' ? String(c).replace('.', ',') : c;
    if (typeof c === 'string' && /^[=+\-@]/.test(s)) s = "'" + s; // evita fórmulas al abrir en Excel
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\r\n');
}
