import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Minus, Plus, Search, Trash2 } from 'lucide-react';
import { run, snapshot, useDB } from '../store';
import { Empty, Field, Modal, Pic, Tabs, toast } from '../ui';
import { buildLine, createOrder, linesTotal, linesTotalBs, maxSellable, productPrice, type CartLine } from '../domain/orders';
import { getItem } from '../domain/inventory';
import { bs, clientPrice, uid, usd, usdToBs } from '../domain/util';
import type { DB, OrderLine, Product } from '../domain/types';
import { PayModal } from './Pay';

export const emojiFor = (category: string) => category === 'Bebidas' ? '🥤' : category === 'Chucherías locas' ? '🌽' : category === 'Pasapalos' ? '🥟' : '🍿';

export function MenuFilters({ cat, setCat, q, setQ }: { cat: string; setCat: (v: string) => void; q: string; setQ: (v: string) => void }) {
  const db = useDB();
  return (
    <div className="filters">
      <div className="search"><Search size={20} /><input placeholder="Buscar antojo..." value={q} onChange={e => setQ(e.target.value)} /></div>
      <Tabs value={cat} onChange={setCat} options={[['', 'Todo'], ...db.settings.productCategories.map(c => [c, c] as [string, string])]} />
    </div>
  );
}
export const filterProducts = (list: Product[], cat: string, q: string) =>
  list.filter(p => p.status !== 'hidden' && (!cat || p.category === cat) && p.name.toLowerCase().includes(q.trim().toLowerCase()));

export function ProductModal({ product, initial, onSave, onClose, client }: { client?: boolean; product: Product; initial?: CartLine; onSave: (l: CartLine) => void; onClose: () => void }) {
  const db = useDB();
  const [n, setN] = useState(initial?.qty ?? 1);
  const [extraIds, setExtras] = useState(initial?.extraIds ?? []);
  const [removedIds, setRemoved] = useState(initial?.removedIds ?? []);
  const toggle = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];
  const extras = db.extras.filter(e => e.active && product.extraIds.includes(e.id));
  const rate = db.settings.rate;
  const chosen = extras.filter(e => extraIds.includes(e.id));
  const base = productPrice(product, rate);
  const extraPrice = (cents: number) => client ? clientPrice(cents, rate) : usd(cents);
  const unitUsd = base.usdCents + chosen.reduce((s, e) => s + e.priceUsdCents, 0);
  const unitBs = base.bsCents === null ? null : base.bsCents + chosen.reduce((s, e) => s + usdToBs(e.priceUsdCents, rate ?? 0), 0);
  const removable = product.components.filter(c => c.removable);
  return (
    <Modal title={product.name} onClose={onClose}>
      <p>{product.description}</p>
      {extras.length > 0 && <><h3>¿Le ponemos algo extra?</h3><div className="chips">{extras.map(e => <button key={e.id} className={extraIds.includes(e.id) ? 'on' : ''} onClick={() => setExtras(toggle(extraIds, e.id))}>{e.name} +{extraPrice(e.priceUsdCents)}</button>)}</div></>}
      {removable.length > 0 && <><h3>¿Le quitamos algo? (toca para quitar)</h3><div className="chips">{removable.map(c => <button key={c.itemId} className={removedIds.includes(c.itemId) ? 'removed' : ''} onClick={() => setRemoved(toggle(removedIds, c.itemId))}>{removedIds.includes(c.itemId) ? 'Sin ' : ''}{getItem(db, c.itemId).name}</button>)}</div></>}
      <div className="stepper big">
        <button onClick={() => setN(Math.max(1, n - 1))} aria-label="Menos"><Minus /></button><b>{n}</b><button onClick={() => setN(n + 1)} aria-label="Más"><Plus /></button>
      </div>
      <button className="btn primary big block" onClick={() => onSave({ key: initial?.key ?? uid(), productId: product.id, qty: n, extraIds, removedIds })}>
        {initial ? 'Guardar cambios' : 'Agregar'} · {client && unitBs !== null ? bs(unitBs * n) : usd(unitUsd * n)}
      </button>
    </Modal>
  );
}

export function cartRows(db: DB, cart: CartLine[]) {
  const rows: { c: CartLine; line?: OrderLine; error?: string }[] = cart.map(c => {
    try { return { c, line: buildLine(db, c) }; } catch (e) { return { c, error: (e as Error).message }; }
  });
  const lines = rows.flatMap(r => r.line ? [r.line] : []);
  return { rows, total: linesTotal(lines), totalBs: linesTotalBs(lines, db.settings.rate), invalid: rows.some(r => r.error) };
}

export function CartList({ cart, onChange, onEdit, client }: { client?: boolean; cart: CartLine[]; onChange: (c: CartLine[]) => void; onEdit: (p: Product, l: CartLine) => void }) {
  const db = useDB();
  const setQty = (key: string, n: number) => onChange(cart.map(x => x.key === key ? { ...x, qty: n } : x));
  return (
    <>
      {!cart.length && <Empty icon="🛒" title="Carrito vacío" text="Toca un producto para agregarlo." />}
      {cartRows(db, cart).rows.map(({ c, line, error }) => (
        <div className="cart-line" key={c.key}>
          <button className="link" onClick={() => { const p = db.products.find(x => x.id === c.productId); if (p) onEdit(p, c); }}>
            <b>{line?.name ?? error}</b>
            {line && <small>{[...line.extras.map(e => '+ ' + e.name), ...line.removed.map(x => 'sin ' + x.name)].join(' · ') || 'Toca para personalizar'}</small>}
          </button>
          <div className="stepper">
            <button aria-label="Menos" onClick={() => c.qty > 1 && setQty(c.key, c.qty - 1)}><Minus size={18} /></button><b>{c.qty}</b>
            <button aria-label="Más" onClick={() => setQty(c.key, c.qty + 1)}><Plus size={18} /></button>
            <button aria-label="Eliminar" onClick={() => onChange(cart.filter(x => x.key !== c.key))}><Trash2 size={18} /></button>
          </div>
          <b className="price">{line && (client && db.settings.rate ? bs(linesTotalBs([line], db.settings.rate)!) : usd(line.unitPriceCents * line.qty))}</b>
        </div>
      ))}
    </>
  );
}

export default function Sell() {
  const db = useDB();
  const nav = useNavigate();
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<{ product: Product; line?: CartLine } | null>(null);
  const [orderId, setOrderId] = useState(uid);
  const [paying, setPaying] = useState<string | null>(null);

  const { total, totalBs, invalid } = cartRows(db, cart);
  const rate = db.settings.rate;
  const products = filterProducts(db.products, cat, q);

  const reset = () => { setCart([]); setNote(''); setOrderId(uid()); };
  const submit = (draft: boolean) => {
    if (!rate && !draft) toast('No hay tasa del día: solo podrás cobrar en dólares.', 'error');
    if (run((d, ctx) => createOrder(d, ctx, orderId, cart, note, draft), draft ? 'Borrador guardado' : '¡Pedido listo para cobrar!')) {
      if (!draft && snapshot().orders.some(o => o.id === orderId)) setPaying(orderId);
      reset();
    }
  };

  return (
    <div className="sell">
      <div>
        <header className="page-head"><h1>Nueva venta</h1><button className="btn ghost" onClick={() => nav('/carta')}>Mostrar carta al cliente</button></header>
        <MenuFilters cat={cat} setCat={setCat} q={q} setQ={setQ} />
        {products.length ? (
          <div className="products">
            {products.map(p => {
              const out = p.status === 'soldout' || maxSellable(db, p) < 1;
              return (
                <button key={p.id} className="product" disabled={out} onClick={() => setEditing({ product: p })}>
                  <Pic src={p.image} name={p.name} emoji={emojiFor(p.category)} />
                  {out && <span className="sold">Agotado</span>}
                  <div><h3>{p.name}</h3><p>{p.description}</p>
                    <footer><span><b>{usd(productPrice(p, rate).usdCents)}</b>{rate && <small>{bs(productPrice(p, rate).bsCents!)}</small>}</span><span className="add"><Plus /></span></footer></div>
                </button>
              );
            })}
          </div>
        ) : <Empty icon="🔎" title="No encontré ese antojo" text="Prueba con otro nombre o categoría." />}
      </div>

      <aside className="card cart" id="carrito">
        <h2>Pedido</h2>
        <CartList cart={cart} onChange={setCart} onEdit={(product, line) => setEditing({ product, line })} />
        <Field label="Nota del pedido"><input value={note} onChange={e => setNote(e.target.value)} placeholder="Ej: para llevar, poco picante" /></Field>
        <div className="row"><span>Subtotal</span><b>{usd(total)}</b></div>
        <div className="row total"><span>Total</span><b>{usd(total)}{totalBs !== null && <small>{bs(totalBs)}</small>}</b></div>
        <button className="btn primary big block" disabled={!cart.length || invalid} onClick={() => submit(false)}>Continuar al pago</button>
        <button className="btn ghost block" disabled={!cart.length} onClick={() => submit(true)}>Guardar borrador</button>
      </aside>

      {cart.length > 0 && <button className="cart-fab" onClick={() => document.getElementById('carrito')?.scrollIntoView({ behavior: 'smooth' })}>Ver pedido · {usd(total)}</button>}
      {editing && <ProductModal product={editing.product} initial={editing.line} onClose={() => setEditing(null)}
        onSave={l => { setCart(cart.some(x => x.key === l.key) ? cart.map(x => x.key === l.key ? l : x) : [...cart, l]); setEditing(null); }} />}
      {paying && <PayModal orderId={paying} onClose={() => setPaying(null)} />}
    </div>
  );
}
