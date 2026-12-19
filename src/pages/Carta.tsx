import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { run, snapshot, useDB, useUser } from '../store';
import { Empty, Field, Modal, Pic, Tabs } from '../ui';
import { addPayment, createOrder, maxSellable, productPrice, type CartLine } from '../domain/orders';
import { bs, uid, usd } from '../domain/util';
import type { Product } from '../domain/types';
import { CartList, cartRows, emojiFor, filterProducts, MenuFilters, ProductModal } from './Sell';

/** Pago desde la carta. El cliente solo puede reportar un pago móvil; efectivo y punto los registra la encargada. */
function ClientPay({ cart, total, totalBs, onDone, onClose }: { cart: CartLine[]; total: number; totalBs: number | null; onDone: (r: { n: number; mobile: boolean }) => void; onClose: () => void }) {
  const db = useDB();
  const s = db.settings;
  const [method, setMethod] = useState<'movil' | 'punto' | 'efectivo'>(s.rate ? 'movil' : 'efectivo');
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [ids] = useState(() => ({ order: uid(), payment: uid() }));
  const mobile = method === 'movil' && !!s.rate;
  const send = () => {
    // Pedido y pago se guardan juntos: si algo falla, no queda nada a medias.
    const ok = run((d, ctx) => {
      createOrder(d, ctx, ids.order, cart, `Pedido desde la carta${mobile ? '' : method === 'punto' ? ' · paga con punto' : ' · paga en efectivo'}`);
      if (mobile) addPayment(d, ctx, ids.order, { id: ids.payment, method: 'pago_movil', currency: 'BS', reference, phone });
    });
    if (ok) onDone({ n: snapshot().orders.find(o => o.id === ids.order)!.number, mobile });
  };
  return (
    <Modal title="Paga tu pedido" onClose={onClose}>
      <div className="row total"><span>Total</span><b>{totalBs !== null ? bs(totalBs) : usd(total)}</b></div>
      <Tabs value={method} onChange={setMethod} options={[...(s.rate ? [['movil', '📱 Pago móvil'] as ['movil', string]] : []), ['punto', '💳 Punto'], ['efectivo', '💵 Efectivo']]} />
      {mobile ? <>
        <div className="pm">
          {s.pmQr ? <img src={s.pmQr} alt="QR de pago móvil" /> : <div className="qr-missing">Pide el QR en el puesto</div>}
          <div><p>{s.pmBank}<br />{s.pmPhone}<br />{s.pmId}<br />{s.pmHolder}</p><div className="amount">{bs(totalBs!)}</div></div>
        </div>
        <Field label="Últimos 4 dígitos de la referencia"><input inputMode="numeric" maxLength={4} value={reference} onChange={e => setReference(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Teléfono desde el que pagaste (opcional)"><input inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} /></Field>
      </> : <p className="note">Envía tu pedido y paga en el puesto {method === 'punto' ? 'por el punto de venta' : 'en efectivo'}.</p>}
      <button className="btn primary big block" disabled={mobile && reference.length !== 4} onClick={send}>{mobile ? 'Ya pagué: enviar pedido' : 'Enviar y pagar en el puesto'}</button>
    </Modal>
  );
}

/** Vista del cliente: arma su pedido y lo paga. Para salir se pide el PIN. */
export default function Carta() {
  const db = useDB();
  const user = useUser()!;
  const nav = useNavigate();
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [editing, setEditing] = useState<{ product: Product; line?: CartLine } | null>(null);
  const [paying, setPaying] = useState(false);
  const [sent, setSent] = useState<{ n: number; mobile: boolean } | null>(null);
  const [exit, setExit] = useState(false);
  const [pin, setPin] = useState('');
  const rate = db.settings.rate;
  const list = filterProducts(db.products, cat, q);
  const { total, totalBs, invalid } = cartRows(db, cart);
  const totalLabel = totalBs !== null ? bs(totalBs) : usd(total);
  const productLabel = (p: Product) => { const x = productPrice(p, rate); return x.bsCents !== null ? bs(x.bsCents) : usd(x.usdCents); };

  return (
    <div className="carta">
      <header>
        <img src={db.settings.logo} alt={db.settings.businessName} />
        <div><h1>¿Qué se te antoja hoy?</h1><p>Elige, paga y te lo preparamos 😋</p></div>
        <button className="btn ghost" onClick={() => setExit(true)}>Salir</button>
      </header>
      <div className="sell">
        <div>
          <MenuFilters cat={cat} setCat={setCat} q={q} setQ={setQ} />
          {!list.length && <Empty title="Pronto habrá cositas aquí" />}
          <div className="products">
            {list.map(p => {
              const out = p.status === 'soldout' || maxSellable(db, p) < 1;
              return (
                <button key={p.id} className="product" disabled={out} onClick={() => setEditing({ product: p })}>
                  <Pic src={p.image} name={p.name} emoji={emojiFor(p.category)} />
                  {out && <span className="sold">Agotado</span>}
                  <div><h3>{p.name}</h3><p>{p.description}</p>
                    <footer><span><b>{productLabel(p)}</b></span><span className="add"><Plus /></span></footer></div>
                </button>
              );
            })}
          </div>
        </div>
        <aside className="card cart" id="carrito">
          <h2>Tu pedido</h2>
          <CartList client cart={cart} onChange={setCart} onEdit={(product, line) => setEditing({ product, line })} />
          <div className="row total"><span>Total</span><b>{totalLabel}</b></div>
          <button className="btn primary big block" disabled={!cart.length || invalid} onClick={() => setPaying(true)}>Continuar al pago</button>
          {cart.length > 0 && <button className="btn ghost block" onClick={() => setCart([])}>Borrar todo</button>}
        </aside>
      </div>

      {cart.length > 0 && <button className="cart-fab" onClick={() => document.getElementById('carrito')?.scrollIntoView({ behavior: 'smooth' })}>Ver mi pedido · {totalLabel}</button>}
      {editing && <ProductModal client product={editing.product} initial={editing.line} onClose={() => setEditing(null)}
        onSave={l => { setCart(cart.some(x => x.key === l.key) ? cart.map(x => x.key === l.key ? l : x) : [...cart, l]); setEditing(null); }} />}
      {paying && <ClientPay cart={cart} total={total} totalBs={totalBs} onClose={() => setPaying(false)}
        onDone={r => { setSent(r); setPaying(false); setCart([]); setCat(''); setQ(''); }} />}
      {sent !== null && <Modal title="¡Pedido enviado!" onClose={() => setSent(null)}>
        <div className="success"><p>Tu número es</p><p className="order-number">#{sent.n}</p><p>{sent.mobile ? 'Estamos verificando tu pago. Apenas se confirme, preparamos tu pedido 🔥' : 'Pasa a pagar en el puesto y te lo preparamos 🔥'}</p></div>
        <button className="btn primary big block" onClick={() => setSent(null)}>Listo</button>
      </Modal>}
      {exit && <Modal title="Volver al sistema" onClose={() => { setExit(false); setPin(''); }}>
        <form onSubmit={e => { e.preventDefault(); if (pin === user.pin) nav(db.orders.some(o => o.stage === 'open') ? '/pedidos' : '/vender'); else setPin(''); }}>
          <input type="password" inputMode="numeric" autoFocus placeholder={`PIN de ${user.name}`} value={pin} onChange={e => setPin(e.target.value)} />
          <button className="btn primary big block">Entrar</button>
        </form>
      </Modal>}
    </div>
  );
}
