import { describe, expect, it } from 'vitest';
import { seed as baseSeed, emptyFrom, applyFlyerPrices } from './seed';
import { addPayment, cancelOrder, cashSummary, createOrder, openCash, closeCash, reviewPayment, setStage, orderStatus, remainingUsd, buildLine, fiar, isConfirmedSale, type CartLine } from './orders';
import { addPurchase, availableQty, getItem, produce } from './inventory';
import { report, presetRange, toCsv } from './reports';
import { parseNum, usdToBs } from './util';
import type { DB } from './types';

/** Las reglas generales se prueban con precios en $. */
const seed = () => { const db = baseSeed(); db.products.forEach(p => delete p.priceBsCents); return db; };
const ctx = { by: 'Administradora', now: new Date().toISOString() };
const cart = (productId = 'criollo', qty = 1, extraIds: string[] = [], removedIds: string[] = []): CartLine[] => [{ key: 'l1', productId, qty, extraIds, removedIds }];
const stock = (db: DB, id: string) => getItem(db, id).stock;
const order = (db: DB, id = 'o1') => db.orders.find(o => o.id === id)!;

describe('dinero', () => {
  it('lee números venezolanos y redondea', () => {
    expect(parseNum('1.234,56')).toBe(1234.56);
    expect(parseNum('2.5')).toBe(2.5);
    expect(parseNum('abc')).toBeNaN();
    expect(usdToBs(350, 50.1234)).toBe(17543);
  });
});

describe('inventario y producción', () => {
  it('compra convierte presentaciones, promedia el costo y no se duplica', () => {
    const db = seed();
    const before = stock(db, 'chicharron');
    const p = { id: 'c2', date: ctx.now, supplier: '', currency: 'BS' as const, rate: 50, note: '', fromCash: false, lines: [{ itemId: 'chicharron', qty: 2, unitId: 'p-chicharron', unitCost: 500 }] };
    addPurchase(db, ctx, p); addPurchase(db, ctx, p);
    expect(stock(db, 'chicharron')).toBe(before + 1000);
    expect(getItem(db, 'chicharron').avgCost).toBeCloseTo((before * 0.01 + 1000 * 0.02) / (before + 1000), 7);
  });
  it('producir descuenta ingredientes y la venta solo descuenta la preparación', () => {
    const db = seed();
    const tomate = stock(db, 'tomate'), pico = stock(db, 'pico');
    openCash(db, ctx, 0, 0);
    createOrder(db, ctx, 'o1', cart(), '');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'efectivo', currency: 'USD', tenderedCents: 350 });
    expect(stock(db, 'pico')).toBe(pico - 40);
    expect(stock(db, 'tomate')).toBe(tomate);
  });
  it('bloquea la producción si faltan ingredientes, salvo ajuste habilitado', () => {
    const db = seed();
    expect(() => produce(db, ctx, 'x', 'r-pico', 50, true)).toThrow(/Faltan/);
    db.settings.allowStockOverride = true;
    produce(db, ctx, 'x', 'r-pico', 50, true);
    expect(stock(db, 'tomate')).toBe(0);
    expect(report(db, presetRange('hoy')).losses).toBe(0);
  });
});

describe('pedidos y pagos', () => {
  it('extras y quitados cambian precio y consumo', () => {
    const l = buildLine(seed(), cart('criollo', 1, ['x-queso'], ['tocineta', 'vaso'])[0]);
    expect(l.unitPriceCents).toBe(410);
    expect(l.components.find(c => c.itemId === 'tocineta')).toBeUndefined();
    expect(l.components.find(c => c.itemId === 'vaso')!.qty).toBe(1); // no removible
  });
  it('pago móvil reserva, y al verificar descuenta una sola vez', () => {
    const db = seed();
    const vasos = stock(db, 'vaso');
    createOrder(db, ctx, 'o1', cart(), ''); createOrder(db, ctx, 'o1', cart(), '');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'pago_movil', currency: 'BS', reference: '1234' });
    expect(orderStatus(order(db))).toBe('verificando');
    expect(stock(db, 'vaso')).toBe(vasos);
    expect(availableQty(db, 'vaso')).toBe(vasos - 1);
    expect(report(db, presetRange('hoy')).revenue).toBe(0);
    reviewPayment(db, ctx, 'o1', 'p1', 'verified');
    reviewPayment(db, ctx, 'o1', 'p1', 'verified');
    setStage(db, ctx, 'o1', 'preparing');
    expect(stock(db, 'vaso')).toBe(vasos - 1);
    expect(report(db, presetRange('hoy')).revenue).toBe(350);
  });
  it('pago rechazado libera la reserva y permite volver a cobrar', () => {
    const db = seed();
    const vasos = stock(db, 'vaso');
    createOrder(db, ctx, 'o1', cart(), '');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'pago_movil', currency: 'BS', reference: '1234' });
    reviewPayment(db, ctx, 'o1', 'p1', 'rejected');
    expect(availableQty(db, 'vaso')).toBe(vasos);
    expect(orderStatus(order(db))).toBe('pendiente');
    addPayment(db, ctx, 'o1', { id: 'p2', method: 'punto', currency: 'BS', reference: '99' });
    expect(orderStatus(order(db))).toBe('pagado');
    expect(stock(db, 'vaso')).toBe(vasos - 1);
  });
  it('solo una persona autorizada verifica', () => {
    const db = seed();
    createOrder(db, ctx, 'o1', cart(), '');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'pago_movil', currency: 'BS', reference: '1234' });
    expect(() => reviewPayment(db, { ...ctx, by: 'Vendedora' }, 'o1', 'p1', 'verified')).toThrow(/permiso/);
  });
  it('no deja vender más de lo disponible contando reservas', () => {
    const db = seed();
    createOrder(db, ctx, 'o1', cart('refresco', 24), '');
    expect(() => createOrder(db, ctx, 'o2', cart('refresco', 1), '')).toThrow(/No alcanza/);
  });
  it('pago mixto, vuelto en otra moneda y efectivo esperado', () => {
    const db = seed();
    openCash(db, ctx, 100000, 1000);
    createOrder(db, ctx, 'o1', cart('criollo', 2), ''); // $7,00 = Bs 350
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'punto', currency: 'BS', amountCents: 10000, reference: '1' }); // $2
    expect(remainingUsd(order(db))).toBe(500);
    expect(() => addPayment(db, ctx, 'o1', { id: 'p2', method: 'efectivo', currency: 'USD', tenderedCents: 100 })).toThrow(/no alcanza/);
    addPayment(db, ctx, 'o1', { id: 'p2', method: 'efectivo', currency: 'USD', tenderedCents: 1000, changeCurrency: 'BS' });
    expect(orderStatus(order(db))).toBe('pagado');
    const s = cashSummary(db, db.sessions[0]);
    expect(s.expectedUsdCents).toBe(2000);
    expect(s.expectedBsCents).toBe(100000 - 25000);
    expect(s.puntoBsCents).toBe(10000);
    closeCash(db, ctx, 75000, 2000, '');
    expect(db.sessions[0].closedAt).toBeTruthy();
  });
  it('cancelar antes de preparar devuelve; después puede quedar como pérdida', () => {
    const db = seed();
    const vasos = stock(db, 'vaso');
    createOrder(db, ctx, 'o1', cart(), '');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'punto', currency: 'BS', reference: '1' });
    cancelOrder(db, ctx, 'o1', true, '');
    cancelOrder(db, ctx, 'o1', true, '');
    expect(stock(db, 'vaso')).toBe(vasos);
    createOrder(db, ctx, 'o2', cart(), '');
    addPayment(db, ctx, 'o2', { id: 'p2', method: 'punto', currency: 'BS', reference: '2' });
    setStage(db, ctx, 'o2', 'preparing');
    cancelOrder(db, ctx, 'o2', true, 'Se cayó');
    expect(stock(db, 'vaso')).toBe(vasos - 1);
    const r = report(db, presetRange('hoy'));
    expect(r.revenue).toBe(0);
    expect(r.losses).toBeGreaterThan(0);
  });
  it('conserva la tasa y el costo aunque cambien después', () => {
    const db = seed();
    createOrder(db, ctx, 'o1', cart(), '');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'punto', currency: 'BS', reference: '1' });
    const before = report(db, presetRange('hoy'));
    db.settings.rate = 99; db.products[0].priceUsdCents = 999; getItem(db, 'chicharron').avgCost = 5;
    const after = report(db, presetRange('hoy'));
    expect(after.revenueBs).toBe(before.revenueBs);
    expect(after.cogs).toBe(before.cogs);
  });
});

describe('reportes', () => {
  it('las compras no se descuentan de la ganancia', () => {
    const r = report(seed(), presetRange('hoy'));
    expect(r.invested).toBeGreaterThan(0);
    expect(r.net).toBe(-200);
  });
  it('protege el CSV de fórmulas', () => expect(toCsv([['=1+1', 2.5]])).toContain("'=1+1;2,5"));
  it('empezar de cero borra movimientos y conserva usuarios', () => {
    const db = emptyFrom(seed());
    expect(db.items).toHaveLength(0);
    expect(db.users).toHaveLength(3);
    expect(db.settings.rate).toBeNull();
  });
});

describe('precios fijos en Bs', () => {
  it('cobra el monto exacto del volante aunque la tasa no sea redonda', () => {
    const db = baseSeed();
    db.settings.rate = 487.35;
    createOrder(db, ctx, 'o1', cart('ajo', 3), '');
    expect(order(db).totalBsCents).toBe(600000);
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'pago_movil', currency: 'BS', reference: '1234' });
    expect(order(db).payments[0].amountCents).toBe(600000);
    expect(remainingUsd(order(db))).toBe(0);
  });
  it('sin tasa no vende productos con precio en Bs', () => {
    const db = baseSeed();
    db.settings.rate = null;
    expect(() => createOrder(db, ctx, 'o1', cart(), '')).toThrow(/tasa/);
  });
  it('actualiza datos ya guardados una sola vez y no revive lo eliminado', () => {
    const db = seed();
    delete db.flyerPrices;
    db.products = db.products.filter(p => p.id !== 'rumbero');
    applyFlyerPrices(db);
    expect(db.products.find(p => p.id === 'rumbero')?.priceBsCents).toBe(400000);
    expect(db.products.find(p => p.id === 'criollo')?.priceBsCents).toBe(250000);
    db.products = db.products.filter(p => p.id !== 'rumbero');
    applyFlyerPrices(db);
    expect(db.products.some(p => p.id === 'rumbero')).toBe(false);
  });
});

describe('fiado', () => {
  it('entrega sin pago, descuenta una sola vez y cuenta como venta al cobrar', () => {
    const db = seed();
    const before = stock(db, 'chicharron');
    createOrder(db, ctx, 'o1', cart(), '');
    expect(() => fiar(db, ctx, 'o1', ' ')).toThrow(/nombre/);
    fiar(db, ctx, 'o1', 'Ana');
    expect(orderStatus(order(db))).toBe('fiado');
    expect(isConfirmedSale(order(db))).toBe(false);
    setStage(db, ctx, 'o1', 'preparing');
    setStage(db, ctx, 'o1', 'delivered');
    addPayment(db, ctx, 'o1', { id: 'p1', method: 'punto', currency: 'BS', reference: '9' });
    expect(isConfirmedSale(order(db))).toBe(true);
    expect(stock(db, 'chicharron')).toBe(before - 45);
  });
});
