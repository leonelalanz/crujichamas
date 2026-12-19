import type { DB, Order, OrderLine, Payment, PayMethod, Currency, Product, CashSession, CashSummary } from './types';
import { bsToUsd, fail, round3, uid, usdToBs } from './util';
import { availableQty, getItem, move, type Ctx } from './inventory';

/* ───── Carrito ───── */
export interface CartLine { key: string; productId: string; qty: number; extraIds: string[]; removedIds: string[] }

export function buildLine(db: DB, c: CartLine): OrderLine {
  const product = db.products.find(p => p.id === c.productId) ?? fail('Un producto del carrito ya no existe.');
  if (product.status !== 'available') fail(`"${product.name}" no está disponible.`);
  if (!Number.isInteger(c.qty) || c.qty < 1) fail('La cantidad debe ser un número entero.');
  const extras = c.extraIds.map(id => db.extras.find(e => e.id === id && e.active) ?? fail('Un extra ya no está disponible.'));
  const removed = product.components.filter(x => x.removable && c.removedIds.includes(x.itemId));
  const comps = new Map<string, number>();
  const add = (itemId: string, q: number) => comps.set(itemId, round3((comps.get(itemId) ?? 0) + q));
  product.components.filter(x => !removed.includes(x)).forEach(x => add(x.itemId, x.qty));
  extras.forEach(e => e.components.forEach(x => add(x.itemId, x.qty)));
  const fixedBs = product.priceBsCents;
  const rate = db.settings.rate;
  if (fixedBs && !rate) fail(`Falta la tasa del día para vender "${product.name}".`);
  const extrasUsd = extras.reduce((s, e) => s + e.priceUsdCents, 0);
  return {
    id: c.key, productId: product.id, name: product.name, category: product.category, qty: c.qty,
    unitPriceCents: productPrice(product, rate).usdCents + extrasUsd,
    ...(fixedBs && { unitPriceBsCents: fixedBs + extras.reduce((s, e) => s + usdToBs(e.priceUsdCents, rate!), 0) }),
    extras: extras.map(e => ({ id: e.id, name: e.name, priceUsdCents: e.priceUsdCents })),
    removed: removed.map(x => ({ itemId: x.itemId, name: getItem(db, x.itemId).name })),
    components: [...comps].map(([itemId, qty]) => ({ itemId, qty })),
  };
}
export const linesTotal = (lines: OrderLine[]) => lines.reduce((s, l) => s + l.unitPriceCents * l.qty, 0);

/** Precio del producto en ambas monedas. Con precio fijo en Bs, el de $ sale de la tasa. */
export function productPrice(p: Pick<Product, 'priceUsdCents' | 'priceBsCents'>, rate: number | null) {
  const usdCents = p.priceBsCents && rate ? bsToUsd(p.priceBsCents, rate) : p.priceUsdCents;
  return { usdCents, bsCents: p.priceBsCents ?? (rate ? usdToBs(p.priceUsdCents, rate) : null) };
}

/** Total en Bs: las líneas con precio fijo se suman tal cual. */
export function linesTotalBs(lines: OrderLine[], rate: number | null): number | null {
  if (!rate) return null;
  if (!lines.some(l => l.unitPriceBsCents)) return usdToBs(linesTotal(lines), rate);
  return lines.reduce((s, l) => s + (l.unitPriceBsCents ?? usdToBs(l.unitPriceCents, rate)) * l.qty, 0);
}

export function productCost(db: DB, p: Pick<Product, 'components' | 'priceUsdCents'>) {
  const cost = p.components.reduce((s, c) => s + c.qty * getItem(db, c.itemId).avgCost, 0);
  const profit = p.priceUsdCents / 100 - cost;
  return { cost, profit, margin: p.priceUsdCents ? profit / (p.priceUsdCents / 100) * 100 : 0 };
}

/** Cuántas unidades del producto alcanzan con lo disponible. */
export function maxSellable(db: DB, p: Product): number {
  return p.components.reduce((min, c) => c.qty > 0 ? Math.min(min, Math.floor(availableQty(db, c.itemId) / c.qty + 1e-9)) : min, Infinity);
}

/* ───── Estado ───── */
export const paidUsd = (o: Order) => o.payments.filter(p => p.status !== 'rejected' && !p.refundedAt).reduce((s, p) => s + p.usdCents, 0);
export const remainingUsd = (o: Order) => Math.max(0, o.totalUsdCents - paidUsd(o));
export const hasPending = (o: Order) => o.payments.some(p => p.status === 'pending' && !p.refundedAt);
/** Venta confirmada: pagada por completo, verificada y no cancelada. */
export const isConfirmedSale = (o: Order) => o.stage !== 'cancelled' && o.stage !== 'draft' && remainingUsd(o) === 0 && !hasPending(o);

export type OrderStatus = 'borrador' | 'pendiente' | 'fiado' | 'verificando' | 'pagado' | 'preparando' | 'entregado' | 'cancelado';
export const STATUS_LABEL: Record<OrderStatus, string> = {
  borrador: 'Borrador', pendiente: 'Pendiente de pago', fiado: 'Fiado (por cobrar)', verificando: 'Pago móvil pendiente de verificación',
  pagado: 'Pagado', preparando: 'En preparación', entregado: 'Entregado', cancelado: 'Cancelado',
};
export function orderStatus(o: Order): OrderStatus {
  if (o.stage === 'cancelled') return 'cancelado';
  if (o.stage === 'draft') return 'borrador';
  if (o.stage === 'delivered') return 'entregado';
  if (o.stage === 'preparing') return 'preparando';
  if (remainingUsd(o) > 0) return o.fiado ? 'fiado' : 'pendiente';
  return hasPending(o) ? 'verificando' : 'pagado';
}

const getOrder = (db: DB, id: string) => db.orders.find(o => o.id === id) ?? fail('El pedido no existe.');
const log = (o: Order, ctx: Ctx, note?: string) => o.history.push({ status: STATUS_LABEL[orderStatus(o)], at: ctx.now, by: ctx.by, note });

/* ───── Inventario del pedido ───── */
function needs(o: Order) {
  const m = new Map<string, number>();
  o.lines.forEach(l => l.components.forEach(c => m.set(c.itemId, round3((m.get(c.itemId) ?? 0) + c.qty * l.qty))));
  return [...m];
}
function reserve(db: DB, o: Order) {
  if (o.stockState === 'reserved' || o.stockState === 'consumed') return;
  const short = needs(o).filter(([id, q]) => availableQty(db, id) < q).map(([id]) => getItem(db, id).name);
  if (short.length) fail('No alcanza el inventario de: ' + short.join(', '));
  o.stockState = 'reserved';
}
function consume(db: DB, ctx: Ctx, o: Order) {
  if (o.stockState === 'consumed') return;
  reserve(db, o);
  o.costUsd = 0;
  for (const [itemId, q] of needs(o)) {
    o.costUsd += q * getItem(db, itemId).avgCost;
    move(db, ctx, itemId, 'sale', -q, `Pedido #${o.number}`, o.id);
  }
  o.stockState = 'consumed';
}
function settle(db: DB, ctx: Ctx, o: Order) {
  if (!isConfirmedSale(o)) return;
  o.paidAt ??= ctx.now;
  consume(db, ctx, o);
}

/* ───── Crear, pagar, verificar ───── */
export function createOrder(db: DB, ctx: Ctx, id: string, cart: CartLine[], note: string, draft = false): void {
  if (db.orders.some(o => o.id === id)) return;
  if (!cart.length) fail('El carrito está vacío.');
  const lines = cart.map(c => buildLine(db, c));
  const total = linesTotal(lines);
  const rate = db.settings.rate;
  const o: Order = {
    id, number: db.orders.reduce((m, x) => Math.max(m, x.number), 0) + 1, createdAt: ctx.now,
    stage: draft ? 'draft' : 'open', lines, note, totalUsdCents: total, rate,
    totalBsCents: linesTotalBs(lines, rate), payments: [], stockState: 'none', costUsd: 0, history: [], by: ctx.by,
  };
  if (!draft) reserve(db, o);
  log(o, ctx);
  db.orders.push(o);
}

export function confirmDraft(db: DB, ctx: Ctx, id: string): void {
  const o = getOrder(db, id);
  if (o.stage !== 'draft') return;
  const rate = db.settings.rate;
  // Con precio fijo en Bs, el equivalente en $ se recalcula con la tasa de hoy.
  if (rate) for (const l of o.lines) if (l.unitPriceBsCents) l.unitPriceCents = bsToUsd(l.unitPriceBsCents, rate);
  o.totalUsdCents = linesTotal(o.lines);
  o.rate = rate; o.totalBsCents = linesTotalBs(o.lines, rate);
  reserve(db, o);
  o.stage = 'open';
  log(o, ctx);
}

export interface PaymentInput {
  id: string; method: PayMethod; currency: Currency;
  amountCents?: number;       // parte del pedido que cubre; por defecto todo lo que falta
  tenderedCents?: number;     // efectivo entregado
  changeCurrency?: Currency;
  reference?: string; phone?: string; note?: string;
}

/** Monto que falta por cobrar expresado en la moneda pedida. */
export function dueIn(o: Order, currency: Currency): number {
  const rest = remainingUsd(o);
  if (currency === 'USD') return rest;
  if (!o.rate) return fail('No hay una tasa válida para cobrar en bolívares.');
  return rest === o.totalUsdCents ? o.totalBsCents! : usdToBs(rest, o.rate);
}

export function quotePayment(o: Order, p: PaymentInput) {
  const due = dueIn(o, p.currency);
  const applied = p.method === 'efectivo' ? Math.min(p.amountCents ?? due, p.tenderedCents ?? 0) : p.amountCents ?? due;
  const usdCents = applied >= due ? remainingUsd(o) : p.currency === 'USD' ? applied : Math.min(bsToUsd(applied, o.rate!), remainingUsd(o));
  let changeCents = 0;
  const changeCurrency = p.changeCurrency ?? p.currency;
  if (p.method === 'efectivo') {
    const excess = Math.max(0, (p.tenderedCents ?? 0) - applied);
    if (excess && changeCurrency !== p.currency) {
      if (!o.rate) fail('No hay tasa válida para dar el vuelto en otra moneda.');
      changeCents = changeCurrency === 'BS' ? usdToBs(excess, o.rate!) : bsToUsd(excess, o.rate!);
    } else changeCents = excess;
  }
  return { due, applied, usdCents, changeCents, changeCurrency };
}

export function addPayment(db: DB, ctx: Ctx, orderId: string, p: PaymentInput): void {
  const o = getOrder(db, orderId);
  if (o.payments.some(x => x.id === p.id)) return;
  if (o.stage === 'cancelled' || o.stage === 'draft') fail('Este pedido no se puede cobrar.');
  if (remainingUsd(o) === 0) fail('Este pedido ya está cubierto.');
  if (p.amountCents !== undefined && !(p.amountCents > 0)) fail('El monto debe ser mayor que cero.');
  const q = quotePayment(o, p);
  const session = db.sessions.find(s => !s.closedAt);
  if (p.method === 'efectivo') {
    if (!session) fail('Abre la caja antes de recibir efectivo.');
    if (p.amountCents === undefined && (p.tenderedCents ?? 0) < q.due) fail('El efectivo entregado no alcanza.');
    if (p.amountCents !== undefined && (p.tenderedCents ?? 0) < p.amountCents) fail('El efectivo entregado no alcanza.');
  }
  if (q.applied > q.due) fail('El monto es mayor que lo que falta.');
  if (!(q.applied > 0) || !(q.usdCents > 0)) fail('El monto debe ser mayor que cero.');
  if (p.method === 'pago_movil') {
    if (p.currency !== 'BS') fail('El pago móvil es en bolívares.');
    if (!/^\d{4}$/.test(p.reference ?? '')) fail('Escribe los últimos 4 dígitos de la referencia.');
  }
  if (p.method === 'punto') {
    if (p.currency !== 'BS') fail('El punto de venta es en bolívares.');
    if (!p.reference?.trim()) fail('Escribe el número de ticket o comprobante.');
  }
  if (o.stockState !== 'consumed') reserve(db, o); // vuelve a reservar si un pago fue rechazado
  const payment: Payment = {
    id: p.id, method: p.method, currency: p.currency, amountCents: q.applied, usdCents: q.usdCents,
    ...(p.method === 'efectivo' && { tenderedCents: p.tenderedCents, changeCents: q.changeCents, changeCurrency: q.changeCurrency }),
    reference: p.reference?.trim(), phone: p.phone, note: p.note,
    status: p.method === 'pago_movil' ? 'pending' : 'verified',
    date: ctx.now, by: ctx.by, sessionId: session?.id,
  };
  o.payments.push(payment);
  settle(db, ctx, o);
  log(o, ctx);
}

/** Fía lo que falta por cobrar: el producto sale del inventario ya y la venta cuenta cuando se pague. */
export function fiar(db: DB, ctx: Ctx, orderId: string, name: string, phone = ''): void {
  const o = getOrder(db, orderId);
  if (o.fiado) return;
  if (o.stage === 'cancelled' || o.stage === 'draft') fail('Este pedido no se puede fiar.');
  if (remainingUsd(o) === 0) fail('Este pedido ya está cubierto.');
  if (!name.trim()) fail('Escribe el nombre de quien queda debiendo.');
  consume(db, ctx, o);
  o.fiado = { name: name.trim(), phone: phone.trim(), at: ctx.now, by: ctx.by };
  log(o, ctx, `Fiado a ${o.fiado.name}`);
}

export function reviewPayment(db: DB, ctx: Ctx, orderId: string, paymentId: string, status: Payment['status']): void {
  const user = db.users.find(u => u.name === ctx.by);
  if (!user || !(user.role === 'admin' || user.canVerify)) fail('No tienes permiso para verificar pagos.');
  const o = getOrder(db, orderId);
  const p = o.payments.find(x => x.id === paymentId) ?? fail('El pago no existe.');
  if (p.method !== 'pago_movil') fail('Solo el pago móvil se verifica.');
  if (p.status === status) return;
  if (p.status !== 'pending') fail('Este pago ya fue revisado.');
  if (o.stage === 'cancelled') fail('El pedido está cancelado.');
  p.status = status; p.verifiedBy = ctx.by; p.verifiedAt = ctx.now;
  if (status === 'rejected' && o.stockState === 'reserved') o.stockState = 'released';
  settle(db, ctx, o);
  log(o, ctx, status === 'verified' ? 'Pago móvil verificado' : 'Pago móvil rechazado');
}

export function setStage(db: DB, ctx: Ctx, orderId: string, stage: 'preparing' | 'delivered'): void {
  const o = getOrder(db, orderId);
  if (o.stage === stage) return;
  if (!(o.stage === 'open' && stage === 'preparing') && !(o.stage === 'preparing' && stage === 'delivered')) fail('Ese cambio de estado no está permitido.');
  if (remainingUsd(o) > 0 && !o.fiado) fail('Primero registra el pago completo.');
  consume(db, ctx, o);
  o.stage = stage;
  log(o, ctx);
}

/** wasLost: solo aplica si ya se preparó; los ingredientes quedan como pérdida en vez de volver al inventario. */
export function cancelOrder(db: DB, ctx: Ctx, orderId: string, wasLost: boolean, reason: string): void {
  const o = getOrder(db, orderId);
  if (o.stage === 'cancelled') return;
  const prepared = o.stage === 'preparing' || o.stage === 'delivered';
  if (o.stockState === 'consumed') {
    for (const [itemId, q] of needs(o)) {
      const cost = db.movements.find(m => m.refId === o.id && m.itemId === itemId && m.type === 'sale')?.unitCost ?? getItem(db, itemId).avgCost;
      move(db, ctx, itemId, 'return', q, `Cancelación del pedido #${o.number}`, o.id, cost);
      if (prepared && wasLost) move(db, ctx, itemId, 'loss', -q, `Pérdida del pedido #${o.number}`, o.id, cost);
    }
    o.stockState = prepared && wasLost ? 'lost' : 'released';
  } else if (o.stockState === 'reserved') o.stockState = 'released';
  const session = db.sessions.find(s => !s.closedAt);
  for (const p of o.payments) {
    if (p.status === 'rejected' || p.refundedAt) continue;
    if (p.method === 'efectivo' && !session) fail('Abre la caja para devolver el efectivo.');
    p.refundedAt = ctx.now; p.refundSessionId = session?.id;
  }
  o.stage = 'cancelled';
  log(o, ctx, reason || undefined);
}

export function deleteDraft(db: DB, orderId: string): void {
  db.orders = db.orders.filter(o => !(o.id === orderId && o.stage === 'draft'));
}

/* ───── Caja ───── */
export function cashSummary(db: DB, s: CashSession): CashSummary {
  let bsC = s.openBsCents, usdC = s.openUsdCents, pm = 0, punto = 0, pending = 0, pendingCount = 0;
  const add = (c: Currency, v: number) => { if (c === 'BS') bsC += v; else usdC += v; };
  for (const o of db.orders) for (const p of o.payments) {
    if (p.method === 'efectivo') {
      if (p.sessionId === s.id) { add(p.currency, p.tenderedCents ?? p.amountCents); add(p.changeCurrency ?? p.currency, -(p.changeCents ?? 0)); }
      // La devolución entrega el valor cobrado en la moneda del pago.
      if (p.refundSessionId === s.id) add(p.currency, -p.amountCents);
    } else if (p.sessionId === s.id && !p.refundedAt) {
      if (p.method === 'punto') punto += p.amountCents;
      else if (p.status === 'verified') pm += p.amountCents;
      else if (p.status === 'pending') { pending += p.amountCents; pendingCount++; }
    }
  }
  for (const e of db.expenses) if (e.sessionId === s.id) add(e.currency, -e.amountCents);
  for (const p of db.purchases) if (p.sessionId === s.id) add(p.currency, -p.totalCents);
  return { expectedBsCents: bsC, expectedUsdCents: usdC, pagoMovilBsCents: pm, puntoBsCents: punto, pendingBsCents: pending, pendingCount };
}

export function openCash(db: DB, ctx: Ctx, bsCents: number, usdCents: number): void {
  if (db.sessions.some(s => !s.closedAt)) fail('Ya hay una caja abierta.');
  if (!(bsCents >= 0 && usdCents >= 0)) fail('Los fondos iniciales no son válidos.');
  db.sessions.push({ id: uid(), openedAt: ctx.now, openedBy: ctx.by, openBsCents: bsCents, openUsdCents: usdCents });
}

export function closeCash(db: DB, ctx: Ctx, countedBs: number, countedUsd: number, note: string): void {
  const s = db.sessions.find(x => !x.closedAt) ?? fail('No hay una caja abierta.');
  if (!(countedBs >= 0 && countedUsd >= 0)) fail('Escribe el efectivo contado en ambas monedas (puede ser 0).');
  const summary = cashSummary(db, s);
  Object.assign(s, { closedAt: ctx.now, closedBy: ctx.by, countedBsCents: countedBs, countedUsdCents: countedUsd, expectedBsCents: summary.expectedBsCents, expectedUsdCents: summary.expectedUsdCents, note, summary });
}
