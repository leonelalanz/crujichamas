import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { run, useDB } from '../store';
import { Field, ImageInput, Modal, NumInput, Pic, Tabs, Empty } from '../ui';
import { productCost, productPrice } from '../domain/orders';
import { bs, parseNum, toCents, uid, usd } from '../domain/util';
import type { Extra, Product, ProductStatus } from '../domain/types';
import { emojiFor } from './Sell';

type Comp = { itemId: string; qty: string; removable: boolean };
const toComps = (list: { itemId: string; qty: number; removable?: boolean }[]): Comp[] => list.map(c => ({ itemId: c.itemId, qty: String(c.qty), removable: c.removable ?? true }));
function parseComps(list: Comp[]) {
  const out = list.map(c => ({ itemId: c.itemId, qty: parseNum(c.qty), removable: c.removable }));
  if (out.some(c => !c.itemId || !(c.qty > 0))) throw new Error('Completa cada componente con su cantidad.');
  if (new Set(out.map(c => c.itemId)).size !== out.length) throw new Error('Hay un componente repetido.');
  return out;
}

function Components({ list, onChange, removable }: { list: Comp[]; onChange: (l: Comp[]) => void; removable?: boolean }) {
  const db = useDB();
  const set = (i: number, p: Partial<Comp>) => onChange(list.map((x, j) => j === i ? { ...x, ...p } : x));
  return (
    <>
      {list.map((c, i) => (
        <div className="line-row three" key={i}>
          <Field label="Ingrediente, preparación o empaque"><select value={c.itemId} onChange={e => set(i, { itemId: e.target.value })}><option value="">Elegir...</option>{db.items.filter(x => x.active).map(x => <option key={x.id} value={x.id}>{x.name} ({x.baseUnit})</option>)}</select></Field>
          <Field label="Cantidad"><NumInput value={c.qty} onChange={v => set(i, { qty: v })} /></Field>
          {removable ? <label className="check"><input type="checkbox" checked={c.removable} onChange={e => set(i, { removable: e.target.checked })} /> Se puede quitar</label> : <span />}
          <button className="icon-btn" aria-label="Quitar" onClick={() => onChange(list.filter((_, j) => j !== i))}><Trash2 /></button>
        </div>
      ))}
      <button className="btn ghost" onClick={() => onChange([...list, { itemId: '', qty: '', removable: true }])}><Plus size={18} /> Componente</button>
    </>
  );
}

function ProductForm({ product, onClose }: { product?: Product; onClose: () => void }) {
  const db = useDB();
  const [f, setF] = useState({
    name: product?.name ?? '', category: product?.category ?? db.settings.productCategories[0] ?? '', description: product?.description ?? '',
    image: product?.image ?? '', price: product ? String((product.priceBsCents ?? product.priceUsdCents) / 100) : '', currency: (product && !product.priceBsCents ? 'USD' : 'BS') as 'USD' | 'BS', status: product?.status ?? 'available' as ProductStatus, extraIds: product?.extraIds ?? [],
  });
  const [comps, setComps] = useState<Comp[]>(toComps(product?.components ?? []));
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const entered = toCents(parseNum(f.price) || 0);
  const inBs = f.currency === 'BS';
  const price = productPrice({ priceUsdCents: inBs ? product?.priceUsdCents ?? 0 : entered, priceBsCents: inBs ? entered : undefined }, db.settings.rate).usdCents;
  const [confirming, setConfirming] = useState(false);
  const remove = () => {
    if (run(d => { d.products = d.products.filter(p => p.id !== product!.id); }, 'Producto eliminado')) onClose();
  };
  const calc = productCost(db, { priceUsdCents: price, components: comps.filter(c => c.itemId).map(c => ({ ...c, qty: parseNum(c.qty) || 0 })) });
  const save = () => {
    if (run(d => {
      if (!f.name.trim()) throw new Error('Ponle nombre al producto.');
      if (!(entered > 0)) throw new Error('El precio debe ser mayor que cero.');
      const components = parseComps(comps);
      if (!components.length) throw new Error('Agrega al menos un componente (un producto listo para vender lleva solo el artículo).');
      const { price: _p, currency: _c, ...rest } = f;
      const data = { ...rest, name: f.name.trim(), priceUsdCents: price, priceBsCents: inBs ? entered : undefined, components };
      const old = d.products.find(p => p.id === product?.id);
      if (old) Object.assign(old, data); else d.products.push({ ...data, id: uid() });
    }, 'Producto guardado')) onClose();
  };
  return (
    <Modal title={product ? 'Editar producto' : 'Nuevo producto'} onClose={onClose} wide>
      <div className="form-grid">
        <Field label="Nombre"><input value={f.name} onChange={e => set({ name: e.target.value })} /></Field>
        <Field label="Categoría"><select value={f.category} onChange={e => set({ category: e.target.value })}>{db.settings.productCategories.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label={inBs ? 'Precio en Bs' : 'Precio en $'}><NumInput value={f.price} onChange={v => set({ price: v })} /></Field>
        <Field label="Moneda del precio"><select value={f.currency} onChange={e => set({ currency: e.target.value as 'USD' | 'BS', price: '' })}><option value="BS">Bolívares (fijo)</option><option value="USD">Dólares (según tasa)</option></select></Field>
        <Field label="Estado"><select value={f.status} onChange={e => set({ status: e.target.value as ProductStatus })}><option value="available">Disponible</option><option value="soldout">Agotado</option><option value="hidden">Oculto</option></select></Field>
      </div>
      <Field label="Descripción corta"><input value={f.description} onChange={e => set({ description: e.target.value })} /></Field>
      <ImageInput label="Foto" value={f.image} onChange={v => set({ image: v })} />
      <h3>¿Qué lleva? (por unidad)</h3>
      <Components list={comps} onChange={setComps} removable />
      <h3>Extras permitidos</h3>
      <div className="chips">{db.extras.filter(e => e.active).map(e => <button key={e.id} className={f.extraIds.includes(e.id) ? 'on' : ''} onClick={() => set({ extraIds: f.extraIds.includes(e.id) ? f.extraIds.filter(x => x !== e.id) : [...f.extraIds, e.id] })}>{e.name}</button>)}</div>
      <p className="note">Costo estimado <b>$ {calc.cost.toFixed(2)}</b> · Ganancia bruta <b>$ {calc.profit.toFixed(2)}</b> · Margen <b>{calc.margin.toFixed(0)}%</b></p>
      <button className="btn primary big block" onClick={save}>Guardar producto</button>
      {product && (confirming
        ? <><p className="warn">¿Eliminar "{product.name}"? Las ventas ya registradas se conservan.</p><button className="btn primary block" onClick={remove}>Sí, eliminar</button><button className="btn ghost block" onClick={() => setConfirming(false)}>No, conservar</button></>
        : <button className="btn ghost block" onClick={() => setConfirming(true)}><Trash2 size={18} /> Eliminar producto</button>)}
    </Modal>
  );
}

function ExtraForm({ extra, onClose }: { extra?: Extra; onClose: () => void }) {
  const [name, setName] = useState(extra?.name ?? '');
  const [price, setPrice] = useState(extra ? String(extra.priceUsdCents / 100) : '');
  const [active, setActive] = useState(extra?.active ?? true);
  const [comps, setComps] = useState<Comp[]>(toComps(extra?.components ?? []));
  const save = () => {
    if (run(d => {
      const p = parseNum(price);
      if (!name.trim() || !(p >= 0)) throw new Error('El extra necesita nombre y precio.');
      const data = { name: name.trim(), priceUsdCents: toCents(p), active, components: parseComps(comps).map(({ itemId, qty }) => ({ itemId, qty })) };
      const old = d.extras.find(e => e.id === extra?.id);
      if (old) Object.assign(old, data); else d.extras.push({ ...data, id: uid() });
    }, 'Extra guardado. Actívalo en cada producto que lo admita.')) onClose();
  };
  return (
    <Modal title={extra ? 'Editar extra' : 'Nuevo extra'} onClose={onClose}>
      <Field label="Nombre"><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Precio en $"><NumInput value={price} onChange={setPrice} /></Field>
      <h3>Consume del inventario</h3>
      <Components list={comps} onChange={setComps} />
      <label className="check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Activo</label>
      <button className="btn primary big block" onClick={save}>Guardar extra</button>
    </Modal>
  );
}

export default function Productos() {
  const db = useDB();
  const [tab, setTab] = useState<'productos' | 'extras'>('productos');
  const [product, setProduct] = useState<{ p?: Product } | null>(null);
  const [extra, setExtra] = useState<{ e?: Extra } | null>(null);
  return (
    <>
      <header className="page-head"><h1>Productos</h1><button className="btn primary" onClick={() => tab === 'productos' ? setProduct({}) : setExtra({})}>+ {tab === 'productos' ? 'Producto' : 'Extra'}</button></header>
      <Tabs value={tab} onChange={setTab} options={[['productos', 'Productos'], ['extras', 'Extras']]} />
      {tab === 'productos' ? (
        <>
          {!db.products.length && <Empty title="Aún no hay productos" text="Primero crea ingredientes en Inventario y luego arma tu carta." />}
          <div className="grid cards">{db.products.map(p => {
            const c = productCost(db, { ...p, priceUsdCents: productPrice(p, db.settings.rate).usdCents });
            return (
              <button className="card item" key={p.id} onClick={() => setProduct({ p })}>
                <Pic src={p.image} name={p.name} emoji={emojiFor(p.category)} />
                <div><h3>{p.name}</h3><small>{p.category}</small><strong>{p.priceBsCents ? bs(p.priceBsCents) : usd(p.priceUsdCents)}</strong>
                  <small>Costo ${c.cost.toFixed(2)} · Gana ${c.profit.toFixed(2)} ({c.margin.toFixed(0)}%)</small>
                  <span className={`badge ${p.status === 'available' ? 'ok' : p.status === 'soldout' ? 'out' : 'low'}`}>{p.status === 'available' ? 'Disponible' : p.status === 'soldout' ? 'Agotado' : 'Oculto'}</span></div>
              </button>
            );
          })}</div>
        </>
      ) : (
        <section className="card">{db.extras.map(e => <button className="row link" key={e.id} onClick={() => setExtra({ e })}><span>{e.name}{!e.active && ' (inactivo)'}</span><b>{usd(e.priceUsdCents)}</b></button>)}</section>
      )}
      {product && <ProductForm product={product.p} onClose={() => setProduct(null)} />}
      {extra && <ExtraForm extra={extra.e} onClose={() => setExtra(null)} />}
    </>
  );
}
