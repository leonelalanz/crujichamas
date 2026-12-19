import type { DB, Item, ItemKind, BaseUnit, Product, Extra, Recipe } from './types';
import { addExpense, addPurchase, produce, type Ctx } from './inventory';

/* TODO lo de este archivo son EJEMPLOS editables: no son costos, recetas ni precios reales del negocio. */
export function seed(now = new Date().toISOString()): DB {
  const ctx: Ctx = { by: 'Administradora', now };
  const db: DB = {
    version: 1, sample: true,
    settings: {
      businessName: 'Las Crujichamas', logo: './img/logo.png', contact: '', rate: 50, rateUpdatedAt: now,
      rateHistory: [{ rate: 50, at: now, by: 'Ejemplo' }],
      pmBank: 'Banco de ejemplo', pmPhone: '0400-0000000', pmId: 'V-00000000', pmHolder: 'Titular de ejemplo', pmQr: '',
      defaultCurrency: 'BS',
      productCategories: ['Crujivasos', 'Chucherías locas', 'Pasapalos', 'Bebidas', 'Extras'],
      itemCategories: ['Snacks', 'Vegetales y frutas', 'Salsas y condimentos', 'Proteínas', 'Empaques', 'Preparaciones', 'Bebidas'],
      expenseCategories: ['Transporte', 'Gas', 'Hielo', 'Publicidad', 'Otros'],
      allowStockOverride: false,
    },
    users: [
      { id: 'u1', name: 'Administradora', role: 'admin', pin: '1234', canVerify: true, active: true },
      { id: 'u2', name: 'Vendedora', role: 'vendedora', pin: '1111', canVerify: false, active: true },
      { id: 'u3', name: 'Consulta', role: 'consulta', pin: '2222', canVerify: false, active: true },
    ],
    items: [], movements: [], purchases: [], expenses: [], recipes: [], productions: [], products: [], extras: [], orders: [], sessions: [], appliedOps: [],
  };

  const item = (id: string, name: string, category: string, kind: ItemKind, baseUnit: BaseUnit, minStock: number, pres?: [string, number]): Item => ({
    id, name, category, kind, baseUnit, minStock, stock: 0, avgCost: 0, active: true,
    presentations: pres ? [{ id: 'p-' + id, name: pres[0], qtyBase: pres[1] }] : [],
  });
  db.items = [
    item('chicharron', 'Chicharrón inflado', 'Snacks', 'ingredient', 'g', 500, ['bolsa (500 g)', 500]),
    item('platanitos', 'Platanitos', 'Snacks', 'ingredient', 'g', 400, ['bolsa (400 g)', 400]),
    item('nachos', 'Nachos de queso', 'Snacks', 'ingredient', 'g', 300, ['bolsa (300 g)', 300]),
    item('limon', 'Limón', 'Vegetales y frutas', 'ingredient', 'und', 10),
    item('tomate', 'Tomate', 'Vegetales y frutas', 'ingredient', 'g', 200),
    item('cebolla', 'Cebolla', 'Vegetales y frutas', 'ingredient', 'g', 150),
    item('cilantro', 'Cilantro', 'Vegetales y frutas', 'ingredient', 'g', 30),
    item('pepitona', 'Pepitona (peso escurrido)', 'Proteínas', 'ingredient', 'g', 200, ['lata (100 g escurridos)', 100]),
    item('tocineta-cruda', 'Tocineta cruda', 'Proteínas', 'ingredient', 'g', 200, ['paquete (250 g)', 250]),
    item('queso', 'Queso rallado', 'Proteínas', 'ingredient', 'g', 200),
    item('tajin', 'Tajín', 'Salsas y condimentos', 'ingredient', 'g', 50, ['frasco (140 g)', 140]),
    item('salsa-ajo', 'Salsa de ajo', 'Salsas y condimentos', 'ingredient', 'ml', 200, ['botella (500 ml)', 500]),
    item('salsa-picante', 'Salsa picante', 'Salsas y condimentos', 'ingredient', 'ml', 150, ['botella (300 ml)', 300]),
    item('vaso', 'Vaso 12 oz', 'Empaques', 'packaging', 'und', 30, ['paquete de 50', 50]),
    item('etiqueta', 'Etiqueta', 'Empaques', 'packaging', 'und', 30, ['plancha de 100', 100]),
    item('servilleta', 'Servilleta', 'Empaques', 'packaging', 'und', 50, ['paquete de 100', 100]),
    item('tenedor', 'Tenedor', 'Empaques', 'packaging', 'und', 30, ['paquete de 100', 100]),
    item('pico', 'Pico de gallo', 'Preparaciones', 'preparation', 'g', 200),
    item('tocineta', 'Tocineta preparada', 'Preparaciones', 'preparation', 'g', 80),
    item('refresco', 'Refresco de lata', 'Bebidas', 'resale', 'und', 6, ['caja de 24', 24]),
  ];

  const line = (itemId: string, qty: number, unitCost: number, unitId = 'p-' + itemId) => ({ itemId, qty, unitId, unitCost });
  addPurchase(db, ctx, {
    id: 'seed-compra', date: now, supplier: 'Proveedor de ejemplo', currency: 'USD', rate: 50, fromCash: false, note: 'Compra de ejemplo',
    lines: [
      line('chicharron', 6, 5), line('platanitos', 4, 3), line('nachos', 3, 2.5), line('limon', 60, 0.1, 'base'),
      line('tomate', 2, 1.5, 'kg'), line('cebolla', 1, 1.2, 'kg'), line('cilantro', 200, 0.01, 'base'),
      line('pepitona', 8, 1.8), line('tocineta-cruda', 6, 3), line('queso', 1, 6, 'kg'), line('tajin', 2, 3.5),
      line('salsa-ajo', 2, 3), line('salsa-picante', 2, 2.5), line('vaso', 3, 2.5), line('etiqueta', 2, 4),
      line('servilleta', 2, 1), line('tenedor', 2, 2), line('refresco', 1, 12),
    ],
  });
  addExpense(db, ctx, { id: 'seed-gasto', date: now, category: 'Hielo', description: 'Gasto de ejemplo', currency: 'USD', rate: 50, amount: 2, fromCash: false });

  const g = (itemId: string, qty: number) => ({ itemId, qty, unitId: 'base' });
  const recipes: Recipe[] = [
    { id: 'r-pico', name: 'Pico de gallo', description: 'Fresco y picadito para los crujivasos.', ingredients: [g('tomate', 500), g('cebolla', 250), g('cilantro', 40), g('limon', 4)], yieldQty: 800, yieldUnit: 'g', portionQty: 40, notes: 'Receta de ejemplo.', outputItemId: 'pico', active: true },
    { id: 'r-toci', name: 'Tocineta preparada', description: 'Tocineta crocante picada.', ingredients: [g('tocineta-cruda', 500)], yieldQty: 250, yieldUnit: 'g', portionQty: 15, notes: 'Receta de ejemplo.', outputItemId: 'tocineta', active: true },
  ];
  db.recipes = recipes;
  produce(db, ctx, 'seed-prod-1', 'r-pico', 1, false);
  produce(db, ctx, 'seed-prod-2', 'r-toci', 2, false);

  const c = (itemId: string, qty: number, removable = true) => ({ itemId, qty, removable });
  const pack = [c('vaso', 1, false), c('etiqueta', 1, false), c('servilleta', 1, false), c('tenedor', 1, false)];
  const extra = (id: string, name: string, priceUsdCents: number, itemId: string, qty: number): Extra => ({ id, name, priceUsdCents, components: [{ itemId, qty }], active: true });
  db.extras = [
    extra('x-ajo', 'Salsa de ajo', 30, 'salsa-ajo', 20), extra('x-pic', 'Picante', 25, 'salsa-picante', 10),
    extra('x-toci', 'Tocineta', 80, 'tocineta', 15), extra('x-pep', 'Pepitona', 100, 'pepitona', 30),
    extra('x-queso', 'Queso', 60, 'queso', 20), extra('x-limon', 'Limón adicional', 15, 'limon', 0.5),
  ];
  const allExtras = db.extras.map(e => e.id);
  const prod = (id: string, name: string, category: string, description: string, price: number, image: string, components: Product['components'], extraIds = allExtras): Product =>
    ({ id, name, category, description, priceUsdCents: price, image, components, extraIds, status: 'available' });
  db.products = [
    prod('criollo', 'Crujivaso criollo', 'Crujivasos', 'Chicharrón, platanitos, pico de gallo y tocineta.', 350, './img/criollo.jpg',
      [c('chicharron', 45), c('platanitos', 30), c('pico', 40), c('tocineta', 15), c('limon', 0.25), ...pack]),
    prod('ajo', 'Crujivaso ajo y limón', 'Crujivasos', 'Con salsa de ajo cremosa y un toque de limón.', 300, './img/ajo-limon.jpg',
      [c('chicharron', 55), c('platanitos', 30), c('salsa-ajo', 25), c('limon', 0.5), c('tajin', 2), ...pack]),
    prod('picantico', 'Crujivaso picantico', 'Crujivasos', 'Tajín y salsa picante para los valientes.', 300, './img/picantico.jpg',
      [c('chicharron', 55), c('platanitos', 30), c('salsa-picante', 15), c('tajin', 4), c('limon', 0.25), ...pack]),
    prod('pepitona', 'Crujivaso de pepitona', 'Crujivasos', 'El del sabor a playa, con pepitona.', 450, './img/clasico.jpg',
      [c('chicharron', 45), c('platanitos', 25), c('pepitona', 40), c('pico', 30), c('limon', 0.25), ...pack]),
    prod('platani', 'Platani-loco', 'Chucherías locas', 'Platanitos con queso, salsas y toda la locura.', 250, '',
      [c('platanitos', 80), c('queso', 20), c('salsa-ajo', 20), c('salsa-picante', 8), c('servilleta', 1, false), c('tenedor', 1, false)]),
    prod('dori', 'Dori-loco', 'Chucherías locas', 'Nachos de queso con pico de gallo y tocineta.', 300, '',
      [c('nachos', 75), c('pico', 40), c('tocineta', 15), c('queso', 20), c('servilleta', 1, false), c('tenedor', 1, false)]),
    prod('refresco', 'Refresco de lata', 'Bebidas', 'Bien frío.', 100, '', [c('refresco', 1, false)], []),
  ];
  applyFlyerPrices(db);
  return db;
}

/** Precios del volante, en Bs. Se aplica una sola vez, también a datos ya guardados. */
export function applyFlyerPrices(db: DB): DB {
  if (db.flyerPrices) return db;
  db.flyerPrices = true;
  const set = (id: string, bs: number) => { const p = db.products.find(x => x.id === id); if (p) p.priceBsCents = bs * 100; return p; };
  set('ajo', 2000); set('picantico', 3000);
  const criollo = set('criollo', 2500);
  const has = (id: string) => db.items.some(i => i.id === id);
  if (criollo && !set('rumbero', 4000) && ['chicharron', 'nachos', 'pico', 'tocineta', 'limon'].every(has)) {
    const c = (itemId: string, qty: number, removable = true) => ({ itemId, qty, removable });
    db.products.splice(db.products.indexOf(criollo) + 3, 0, {
      id: 'rumbero', name: 'Crujivaso rumbero', category: criollo.category, description: 'Chicharrón, nachos, pico de gallo y tocineta.',
      priceUsdCents: 800, priceBsCents: 400000, image: './img/rumbero.jpg', status: 'available', extraIds: [...criollo.extraIds],
      components: [c('chicharron', 45), c('nachos', 30), c('pico', 40), c('tocineta', 15), c('limon', 0.25), ...criollo.components.filter(x => !x.removable)],
    });
  }
  return db;
}

/** Deja el sistema listo para cargar datos reales: conserva configuración, categorías y usuarios. */
export function emptyFrom(db: DB): DB {
  return {
    ...db, sample: false, items: [], movements: [], purchases: [], expenses: [], recipes: [], productions: [], products: [], extras: [], orders: [], sessions: [], appliedOps: [],
    settings: { ...db.settings, rate: null, rateUpdatedAt: null, rateHistory: [], pmBank: '', pmPhone: '', pmId: '', pmHolder: '', pmQr: '' },
  };
}
