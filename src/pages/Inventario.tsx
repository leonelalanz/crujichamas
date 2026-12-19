import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { run, useDB } from '../store';
import { Empty, Field, ImageInput, Modal, NumInput, Pic, Tabs } from '../ui';
import { adjustStock, move, reservedQty, stockStatus, unitOptions, getItem } from '../domain/inventory';
import { dateTime, parseNum, qty, uid, usd } from '../domain/util';
import type { BaseUnit, Item, ItemKind } from '../domain/types';

export const KIND_LABEL: Record<ItemKind, string> = { ingredient: 'Ingrediente', packaging: 'Empaque', resale: 'Producto listo para vender', supply: 'Insumo operativo', preparation: 'Preparación' };
const MOVE_LABEL = { initial: 'Existencia inicial', purchase: 'Compra', production_in: 'Producción', production_out: 'Usado en producción', sale: 'Venta', return: 'Devolución', loss: 'Pérdida', waste: 'Desperdicio', adjust: 'Ajuste' };

export function ItemForm({ item, onClose }: { item?: Item; onClose: () => void }) {
  const db = useDB();
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState(item?.category ?? db.settings.itemCategories[0] ?? 'General');
  const [kind, setKind] = useState<ItemKind>(item?.kind ?? 'ingredient');
  const [baseUnit, setUnit] = useState<BaseUnit>(item?.baseUnit ?? 'g');
  const [min, setMin] = useState(String(item?.minStock ?? 0));
  const [image, setImage] = useState(item?.image ?? '');
  const [pres, setPres] = useState(item?.presentations.map(p => ({ ...p, qtyBase: String(p.qtyBase) })) ?? []);
  const [stock, setStock] = useState('');
  const [cost, setCost] = useState('');
  const save = () => {
    if (run((d, ctx) => {
      if (!name.trim()) throw new Error('Ponle un nombre.');
      if (d.items.some(i => i.id !== item?.id && i.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('Ya existe un artículo con ese nombre.');
      const minStock = parseNum(min);
      if (!(minStock >= 0)) throw new Error('El mínimo no es válido.');
      const presentations = pres.map(p => ({ id: p.id, name: p.name.trim(), qtyBase: parseNum(p.qtyBase) }));
      if (presentations.some(p => !p.name || !(p.qtyBase > 0))) throw new Error('Cada presentación necesita nombre y equivalencia.');
      const data = { name: name.trim(), category, kind, minStock, image, presentations };
      if (item) Object.assign(getItem(d, item.id), data);
      else {
        const id = uid();
        d.items.push({ ...data, id, baseUnit, stock: 0, avgCost: 0, active: true });
        const s = stock ? parseNum(stock) : 0, c = cost ? parseNum(cost) : 0;
        if (!(s >= 0 && c >= 0)) throw new Error('Existencia o costo inicial no válido.');
        if (s > 0) move(d, ctx, id, 'initial', s, 'Existencia inicial', undefined, c);
      }
    }, 'Artículo guardado')) onClose();
  };
  return (
    <Modal title={item ? 'Editar artículo' : 'Nuevo artículo'} onClose={onClose}>
      <Field label="Nombre"><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <div className="form-grid">
        <Field label="Tipo"><select value={kind} onChange={e => setKind(e.target.value as ItemKind)}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Categoría"><select value={category} onChange={e => setCategory(e.target.value)}>{db.settings.itemCategories.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Unidad base" hint={item ? 'No se cambia para no dañar el historial' : undefined}><select value={baseUnit} disabled={!!item} onChange={e => setUnit(e.target.value as BaseUnit)}><option value="g">Gramos</option><option value="ml">Mililitros</option><option value="und">Unidades</option></select></Field>
        <Field label={`Mínimo (${baseUnit})`}><NumInput value={min} onChange={setMin} /></Field>
        {!item && <><Field label={`Existencia inicial (${baseUnit})`}><NumInput value={stock} onChange={setStock} /></Field>
          <Field label={`Costo en $ por ${baseUnit}`}><NumInput value={cost} onChange={setCost} /></Field></>}
      </div>
      <h3>Equivalencias de compra</h3>
      <p><small>Ej.: "bolsa" = gramos que trae; "lata" = gramos escurridos; "paquete" = número de vasos.</small></p>
      {pres.map((p, i) => (
        <div className="line-row two" key={p.id}>
          <Field label="Presentación"><input value={p.name} onChange={e => setPres(pres.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></Field>
          <Field label={`Equivale a (${baseUnit})`}><NumInput value={p.qtyBase} onChange={v => setPres(pres.map((x, j) => j === i ? { ...x, qtyBase: v } : x))} /></Field>
          <button className="icon-btn" aria-label="Quitar" onClick={() => {
            if (db.recipes.some(r => r.ingredients.some(g => g.unitId === p.id))) alert('Una receta usa esta presentación. Cámbiala en la receta primero.');
            else setPres(pres.filter((_, j) => j !== i));
          }}><Trash2 /></button>
        </div>
      ))}
      <button className="btn ghost" onClick={() => setPres([...pres, { id: uid(), name: '', qtyBase: '' }])}><Plus size={18} /> Presentación</button>
      <ImageInput label="Imagen (opcional)" value={image} onChange={setImage} max={400} />
      <button className="btn primary big block" onClick={save}>Guardar</button>
    </Modal>
  );
}

function Detail({ item, onClose, onEdit }: { item: Item; onClose: () => void; onEdit: () => void }) {
  const db = useDB();
  const [mode, setMode] = useState<'waste' | 'count'>('waste');
  const [value, setValue] = useState('');
  const [unitId, setUnitId] = useState('base');
  const [reason, setReason] = useState('');
  const factor = unitOptions(item).find(u => u.id === unitId)?.factor ?? 1;
  const moves = db.movements.filter(m => m.itemId === item.id).slice(-30).reverse();
  return (
    <Modal title={item.name} onClose={onClose} wide>
      <div className="row"><span>Existencia<small>Reservado en pedidos: {qty(reservedQty(db, item.id), item.baseUnit)}</small></span><b>{qty(item.stock, item.baseUnit)}</b></div>
      <div className="row"><span>Costo promedio</span><b>$ {item.avgCost.toFixed(4)} / {item.baseUnit}</b></div>
      <div className="actions"><button className="btn ghost" onClick={onEdit}>Editar</button>
        <button className="btn ghost" onClick={() => { if (run(d => { const i = getItem(d, item.id); i.active = !i.active; }, item.active ? 'Desactivado' : 'Activado')) onClose(); }}>{item.active ? 'Desactivar' : 'Activar'}</button></div>
      <h3>Registrar merma o ajuste</h3>
      <Tabs value={mode} onChange={setMode} options={[['waste', 'Pérdida o desperdicio'], ['count', 'Ajustar a lo que conté']]} />
      <div className="form-grid">
        <Field label={mode === 'waste' ? 'Cantidad perdida' : 'Cantidad real que hay'}><NumInput value={value} onChange={setValue} /></Field>
        <Field label="Unidad"><select value={unitId} onChange={e => setUnitId(e.target.value)}>{unitOptions(item).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Motivo"><input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      </div>
      <button className="btn primary" onClick={() => { if (run((d, c) => adjustStock(d, c, item.id, mode, parseNum(value) * factor, reason), 'Movimiento registrado')) { setValue(''); setReason(''); } }}>Registrar</button>
      <h3>Movimientos recientes</h3>
      {moves.length ? moves.map(m => <div className="row" key={m.id}><span>{MOVE_LABEL[m.type]}<small>{dateTime(m.date)} · {m.by} · {m.reason}</small></span><b className={m.qty < 0 ? 'neg' : 'pos'}>{m.qty > 0 ? '+' : ''}{qty(m.qty, item.baseUnit)}</b></div>) : <p>Sin movimientos.</p>}
    </Modal>
  );
}

export default function Inventario() {
  const db = useDB();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<{ item?: Item } | null>(null);
  const list = db.items.filter(i => i.name.toLowerCase().includes(q.toLowerCase()) && (!kind || i.kind === kind)
    && (status === 'inactive' ? !i.active : i.active && (!status || stockStatus(db, i) === status)));
  const current = db.items.find(i => i.id === open);
  return (
    <>
      <header className="page-head"><h1>Inventario</h1><button className="btn primary" onClick={() => setForm({})}>+ Artículo</button></header>
      <div className="form-grid">
        <Field label="Buscar"><input value={q} onChange={e => setQ(e.target.value)} /></Field>
        <Field label="Tipo"><select value={kind} onChange={e => setKind(e.target.value)}><option value="">Todos</option>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Estado"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">Activos</option><option value="low">Bajo</option><option value="out">Agotado</option><option value="inactive">Desactivados</option></select></Field>
      </div>
      {!list.length && <Empty icon="📦" title="No hay artículos aquí" />}
      <div className="grid cards">
        {list.map(i => {
          const s = stockStatus(db, i);
          return (
            <button className="card item" key={i.id} onClick={() => setOpen(i.id)}>
              <Pic src={i.image} name={i.name} emoji={i.kind === 'packaging' ? '🥡' : i.kind === 'preparation' ? '🥗' : '🧂'} />
              <div><h3>{i.name}</h3><small>{i.category} · {KIND_LABEL[i.kind]}</small>
                <strong>{qty(i.stock, i.baseUnit)}</strong>
                <small>Valor {usd(Math.round(Math.max(0, i.stock) * i.avgCost * 100))}</small>
                <span className={`badge ${s}`}>{s === 'ok' ? 'Disponible' : s === 'low' ? '¡Se está acabando!' : 'Agotado'}</span></div>
            </button>
          );
        })}
      </div>
      {current && <Detail item={current} onClose={() => setOpen(null)} onEdit={() => { setForm({ item: current }); setOpen(null); }} />}
      {form && <ItemForm item={form.item} onClose={() => setForm(null)} />}
    </>
  );
}
