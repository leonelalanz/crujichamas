export type Currency = 'USD' | 'BS';
export type Role = 'admin' | 'vendedora' | 'consulta';
export type BaseUnit = 'g' | 'ml' | 'und';
export type ItemKind = 'ingredient' | 'packaging' | 'supply' | 'resale' | 'preparation';

export interface User { id: string; name: string; role: Role; pin: string; canVerify: boolean; active: boolean }

export interface Presentation { id: string; name: string; qtyBase: number }

export interface Item {
  id: string; name: string; category: string; kind: ItemKind; baseUnit: BaseUnit;
  stock: number;
  /** Costo promedio en USD por unidad base (g, ml o unidad). */
  avgCost: number;
  minStock: number; active: boolean; image?: string; presentations: Presentation[];
}

export type MovementType = 'initial' | 'purchase' | 'production_in' | 'production_out' | 'sale' | 'return' | 'loss' | 'waste' | 'adjust';

export interface Movement {
  id: string; itemId: string; type: MovementType; qty: number; unitCost: number;
  date: string; by: string; reason: string; refId?: string;
}

export interface PurchaseLine { itemId: string; name: string; kind: ItemKind; qty: number; unitName: string; factor: number; unitCostCents: number; totalCents: number }
export interface Purchase { id: string; date: string; supplier: string; currency: Currency; rate: number | null; lines: PurchaseLine[]; totalCents: number; totalUsdCents: number; note: string; fromCash: boolean; sessionId?: string; by: string }
export interface Expense { id: string; date: string; category: string; description: string; currency: Currency; rate: number | null; amountCents: number; usdCents: number; fromCash: boolean; sessionId?: string; by: string }

export interface RecipeIngredient { itemId: string; qty: number; unitId: string }
export interface Recipe { id: string; name: string; image?: string; description: string; ingredients: RecipeIngredient[]; yieldQty: number; yieldUnit: 'g' | 'ml' | 'porciones'; portionQty: number; notes: string; outputItemId: string; active: boolean }
export interface Production { id: string; recipeId: string; batches: number; outputQty: number; costUsd: number; date: string; by: string }

export interface Component { itemId: string; qty: number; removable: boolean }
export type ProductStatus = 'available' | 'soldout' | 'hidden';
export interface Product { id: string; name: string; category: string; description: string; image?: string; priceUsdCents: number; /** Precio fijo en Bs; si existe, manda sobre el precio en $. */ priceBsCents?: number; status: ProductStatus; components: Component[]; extraIds: string[] }
export interface Extra { id: string; name: string; priceUsdCents: number; components: { itemId: string; qty: number }[]; active: boolean }

export interface OrderLine {
  id: string; productId: string; name: string; category: string; qty: number;
  unitPriceCents: number;
  /** Solo en productos con precio fijo en Bs. */
  unitPriceBsCents?: number;
  extras: { id: string; name: string; priceUsdCents: number }[];
  removed: { itemId: string; name: string }[];
  /** Consumo por unidad, congelado al momento de la venta. */
  components: { itemId: string; qty: number }[];
}

export type PayMethod = 'pago_movil' | 'efectivo' | 'punto';
export interface Payment {
  id: string; method: PayMethod; currency: Currency;
  /** Monto aplicado al pedido, en la moneda del pago. */
  amountCents: number;
  usdCents: number;
  tenderedCents?: number; changeCents?: number; changeCurrency?: Currency;
  reference?: string; phone?: string; note?: string;
  status: 'verified' | 'pending' | 'rejected';
  date: string; by: string; verifiedBy?: string; verifiedAt?: string; sessionId?: string;
  refundedAt?: string; refundSessionId?: string;
}

export type StockState = 'none' | 'reserved' | 'consumed' | 'released' | 'lost';
export type Stage = 'draft' | 'open' | 'preparing' | 'delivered' | 'cancelled';
export interface Order {
  id: string; number: number; createdAt: string; stage: Stage; lines: OrderLine[]; note: string;
  totalUsdCents: number; rate: number | null; totalBsCents: number | null;
  payments: Payment[]; /** Venta fiada: se entrega y se cobra después. */ fiado?: { name: string; phone?: string; at: string; by: string }; stockState: StockState; costUsd: number; paidAt?: string;
  history: { status: string; at: string; by: string; note?: string }[];
  by: string;
}

export interface CashSession {
  id: string; openedAt: string; openedBy: string; openBsCents: number; openUsdCents: number;
  closedAt?: string; closedBy?: string; countedBsCents?: number; countedUsdCents?: number;
  expectedBsCents?: number; expectedUsdCents?: number; note?: string;
  summary?: CashSummary;
}
export interface CashSummary { expectedBsCents: number; expectedUsdCents: number; pagoMovilBsCents: number; puntoBsCents: number; pendingBsCents: number; pendingCount: number }

export interface Settings {
  businessName: string; logo: string; contact: string;
  rate: number | null; rateUpdatedAt: string | null;
  rateHistory: { rate: number; at: string; by: string }[];
  pmBank: string; pmPhone: string; pmId: string; pmHolder: string; pmQr: string;
  defaultCurrency: Currency;
  productCategories: string[]; itemCategories: string[]; expenseCategories: string[];
  allowStockOverride: boolean;
}

export interface DB {
  version: 1; sample: boolean;
  settings: Settings; users: User[]; items: Item[]; movements: Movement[];
  purchases: Purchase[]; expenses: Expense[]; recipes: Recipe[]; productions: Production[];
  products: Product[]; extras: Extra[]; orders: Order[]; sessions: CashSession[];
  appliedOps: string[];
  /** Ya se cargaron los precios del volante. */
  flyerPrices?: boolean;
}
