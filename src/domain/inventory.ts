import type { DB, Item, MovementType, Expense, Purchase, ItemKind, Currency, Recipe } from './types';
import { fail, round3, round8, toCents, uid, bsToUsd } from './util';

export interface Ctx { by: string; now: string }

export const getItem = (db: DB, id: string): Item => db.items.find(i => i.id === id) ?? fail('El artículo ya no existe.');

export function reservedQty(db: DB, itemId: string): number {
  let total = 0;
  for (const o of db.orders) {
    if (o.stockState !== 'reserved') continue;
    for (const l of o.lines) for (const c of l.components) if (c.itemId === itemId) total += c.qty * l.qty;
  }
  return round3(total);
}
export const availableQty = (db: DB, itemId: string) => round3(getItem(db, itemId).stock - reservedQty(db, itemId));

export function stockStatus(db: DB, item: Item): 'ok' | 'low' | 'out' {
  const a = round3(item.stock - reservedQty(db, item.id));
  return a <= 0 ? 'out' : a <= item.minStock ? 'low' : 'ok';
}

/** Muta db (siempre se llama sobre una copia). Único punto que cambia existencias. */
export function move(db: DB, ctx: Ctx, itemId: string, type: MovementType, delta: number, reason: string, refId?: string, unitCost?: number) {
  const item = getItem(db, itemId);
  const d = round3(delta);
  const incoming = d > 0 && unitCost !== undefined && (type === 'purchase' || type === 'production_in' || type === 'initial');
  if (incoming) {
    const prev = Math.max(item.stock, 0);
    item.avgCost = round8((prev * item.avgCost + d * unitCost) / (prev + d));
  }
  item.stock = round3(item.stock + d);
  db.movements.push({ id: uid(), itemId, type, qty: d, unitCost: unitCost ?? item.avgCost, date: ctx.now, by: ctx.by, reason, refId });
}

/** Unidades en las que se puede escribir una cantidad de un artículo. */
export function unitOptions(item: Item): { id: string; name: string; factor: number }[] {
  const base = [{ id: 'base', name: item.baseUnit === 'und' ? 'unidades' : item.baseUnit, factor: 1 }];
  if (item.baseUnit === 'g') base.push({ id: 'kg', name: 'kg', factor: 1000 });
  if (item.baseUnit === 'ml') base.push({ id: 'l', name: 'litros', factor: 1000 });
  return [...base, ...item.presentations.map(p => ({ id: p.id, name: p.name, factor: p.qtyBase }))];
}
export const unitFactor = (item: Item, unitId: string) =>
  unitOptions(item).find(u => u.id === unitId)?.factor ?? fail(`La presentación usada de "${item.name}" ya no existe.`);

/* ───── Compras y gastos ───── */
export interface PurchaseInput {
  id: string; date: string; supplier: string; currency: Currency; rate: number | null; note: string; fromCash: boolean;
  lines: { itemId: string; qty: number; unitId: string; unitCost: number }[];
}

const openSession = (db: DB) => db.sessions.find(s => !s.closedAt);

export function addPurchase(db: DB, ctx: Ctx, p: PurchaseInput): void {
  if (db.purchases.some(x => x.id === p.id)) return;
  if (!p.lines.length) fail('Agrega al menos un artículo.');
  if (p.currency === 'BS' && !(p.rate && p.rate > 0)) fail('Para comprar en bolívares hace falta una tasa válida.');
  const sessionId = p.fromCash ? openSession(db)?.id ?? fail('Abre la caja para pagar con su efectivo.') : undefined;
  const lines = p.lines.map(l => {
    const item = getItem(db, l.itemId);
    if (!(l.qty > 0)) fail(`Cantidad inválida en "${item.name}".`);
    if (!(l.unitCost >= 0)) fail(`Costo inválido en "${item.name}".`);
    const factor = unitFactor(item, l.unitId);
    const totalCents = toCents(l.qty * l.unitCost);
    return {
      itemId: item.id, name: item.name, kind: item.kind as ItemKind, qty: l.qty, factor,
      unitName: unitOptions(item).find(u => u.id === l.unitId)!.name,
      unitCostCents: toCents(l.unitCost), totalCents,
    };
  });
  const totalCents = lines.reduce((s, l) => s + l.totalCents, 0);
  const totalUsdCents = p.currency === 'USD' ? totalCents : bsToUsd(totalCents, p.rate!);
  const purchase: Purchase = { id: p.id, date: p.date, supplier: p.supplier, currency: p.currency, rate: p.rate, note: p.note, fromCash: p.fromCash, sessionId, lines, totalCents, totalUsdCents, by: ctx.by };
  db.purchases.push(purchase);
  for (const l of lines) {
    const base = round3(l.qty * l.factor);
    const costUsd = (p.currency === 'USD' ? l.totalCents : l.totalCents / p.rate!) / 100;
    move(db, ctx, l.itemId, 'purchase', base, `Compra${p.supplier ? ' a ' + p.supplier : ''}`, p.id, costUsd / base);
  }
}

export interface ExpenseInput { id: string; date: string; category: string; description: string; currency: Currency; rate: number | null; amount: number; fromCash: boolean }

export function addExpense(db: DB, ctx: Ctx, e: ExpenseInput): void {
  if (db.expenses.some(x => x.id === e.id)) return;
  if (!(e.amount > 0)) fail('El monto del gasto debe ser mayor que cero.');
  if (e.currency === 'BS' && !(e.rate && e.rate > 0)) fail('Para un gasto en bolívares hace falta una tasa válida.');
  const sessionId = e.fromCash ? openSession(db)?.id ?? fail('Abre la caja para pagar con su efectivo.') : undefined;
  const amountCents = toCents(e.amount);
  const { amount: _omit, ...rest } = e;
  const expense: Expense = { ...rest, amountCents, usdCents: e.currency === 'USD' ? amountCents : bsToUsd(amountCents, e.rate!), sessionId, by: ctx.by };
  db.expenses.push(expense);
}

/* ───── Ajustes y mermas ───── */
export function adjustStock(db: DB, ctx: Ctx, itemId: string, mode: 'count' | 'waste', value: number, reason: string): void {
  const item = getItem(db, itemId);
  if (!reason.trim()) fail('Escribe el motivo.');
  if (mode === 'waste') {
    if (!(value > 0)) fail('La cantidad perdida debe ser mayor que cero.');
    if (value > item.stock) fail('No puedes botar más de lo que hay.');
    move(db, ctx, itemId, 'waste', -value, reason);
  } else {
    if (!(value >= 0)) fail('El conteo no puede ser negativo.');
    move(db, ctx, itemId, 'adjust', value - item.stock, reason);
  }
}

/* ───── Recetas y producción ───── */
export function recipeCost(db: DB, r: Pick<Recipe, 'ingredients' | 'yieldQty' | 'portionQty'>) {
  const total = r.ingredients.reduce((s, ing) => {
    const item = getItem(db, ing.itemId);
    return s + ing.qty * unitFactor(item, ing.unitId) * item.avgCost;
  }, 0);
  const perUnit = r.yieldQty > 0 ? total / r.yieldQty : 0;
  return { total, perUnit, perPortion: perUnit * r.portionQty };
}

export function productionPlan(db: DB, recipe: Recipe, batches: number) {
  const need = new Map<string, number>();
  for (const ing of recipe.ingredients) {
    const item = getItem(db, ing.itemId);
    need.set(item.id, round3((need.get(item.id) ?? 0) + ing.qty * unitFactor(item, ing.unitId) * batches));
  }
  return [...need].map(([itemId, needed]) => {
    const available = availableQty(db, itemId);
    return { item: getItem(db, itemId), needed, available, missing: Math.max(0, round3(needed - available)) };
  });
}

export function produce(db: DB, ctx: Ctx, opId: string, recipeId: string, batches: number, override: boolean): void {
  if (db.productions.some(p => p.id === opId)) return;
  const recipe = db.recipes.find(r => r.id === recipeId) ?? fail('La receta no existe.');
  if (!(batches > 0)) fail('Indica cuántos lotes vas a preparar.');
  if (!recipe.ingredients.length) fail('La receta no tiene ingredientes.');
  const plan = productionPlan(db, recipe, batches);
  const missing = plan.filter(p => p.missing > 0);
  if (missing.length && !(override && db.settings.allowStockOverride))
    fail('¡Ups! Faltan ingredientes: ' + missing.map(m => m.item.name).join(', '));
  let cost = 0;
  for (const p of plan) {
    const short = Math.max(0, round3(p.needed - p.item.stock));
    if (short > 0) move(db, ctx, p.item.id, 'adjust', short, 'Ajuste administrativo por faltante en producción', opId);
    cost += p.needed * p.item.avgCost;
    move(db, ctx, p.item.id, 'production_out', -p.needed, `Producción de ${recipe.name}`, opId);
  }
  const outputQty = round3(recipe.yieldQty * batches);
  move(db, ctx, recipe.outputItemId, 'production_in', outputQty, `Producción de ${recipe.name}`, opId, cost / outputQty);
  db.productions.push({ id: opId, recipeId, batches, outputQty, costUsd: cost, date: ctx.now, by: ctx.by });
}
