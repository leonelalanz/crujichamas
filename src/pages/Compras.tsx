import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { run, useDB } from '../store';
import { Empty, Field, Modal, NumInput, Tabs } from '../ui';
import { addExpense, addPurchase, getItem, unitOptions } from '../domain/inventory';
import { inventoryValue } from '../domain/reports';
import { dayKey, money, parseNum, toCents, uid, usd } from '../domain/util';
import type { Currency } from '../domain/types';
import { ItemForm, KIND_LABEL } from './Inventario';

type Line = { itemId: string; qty: string; unitId: string; unitCost: string };
const emptyLine: Line = { itemId: '', qty: '', unitId: 'base', unitCost: '' };
const today = () => dayKey(new Date().toISOString());
/** Fecha elegida con la hora actual, para que no se corra de día por la zona horaria. */
const toIso = (day: string) => day === today() ? new Date().toISOString() : new Date(day + 'T12:00:00').toISOString();

function PurchaseForm({ onClose }: { onClose: () => void }) {
  const db = useDB();
  const [id] = useState(uid);
  const [date, setDate] = useState(today);
  const [supplier, setSupplier] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [rate, setRate] = useState(String(db.settings.rate ?? ''));
  const [note, setNote] = useState('');
  const [fromCash, setFromCash] = useState(false);
  const [lines, setLines] = useState<Line[]>([emptyLine]);
  const [creating, setCreating] = useState(false);
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => j === i ? { ...l, ...patch } : l));
  const lineTotal = (l: Line) => toCents((parseNum(l.qty) || 0) * (parseNum(l.unitCost) || 0));
  const save = () => {
    if (run((d, c) => addPurchase(d, c, {
      id, date: toIso(date), supplier: supplier.trim(), currency, rate: parseNum(rate) || null, note, fromCash,
      lines: lines.map(l => ({ itemId: l.itemId, unitId: l.unitId, qty: parseNum(l.qty), unitCost: parseNum(l.unitCost) })),
    }), 'Compra registrada y sumada al inventario')) onClose();
  };
  return (
    <Modal title="Registrar compra" onClose={onClose} wide>
      <div className="form-grid">
        <Field label="Fecha"><input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Proveedor (opcional)"><input value={supplier} onChange={e => setSupplier(e.target.value)} /></Field>
        <Field label="Moneda"><select value={currency} onChange={e => setCurrency(e.target.value as Currency)}><option value="USD">Dólares</option><option value="BS">Bolívares</option></select></Field>
        <Field label="Tasa (Bs por $)"><NumInput value={rate} onChange={setRate} /></Field>
      </div>
      {lines.map((l, i) => {
        const item = db.items.find(x => x.id === l.itemId);
        return (
          <div className="line-row" key={i}>
            <Field label="Artículo" hint={item && KIND_LABEL[item.kind]}>
              <select value={l.itemId} onChange={e => { const it = db.items.find(x => x.id === e.target.value); set(i, { itemId: e.target.value, unitId: it?.presentations[0]?.id ?? 'base' }); }}>
                <option value="">Elegir...</option>{db.items.filter(x => x.active && x.kind !== 'preparation').map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </Field>
            <Field label="Cantidad"><NumInput value={l.qty} onChange={v => set(i, { qty: v })} /></Field>
            <Field label="Unidad de compra"><select value={l.unitId} onChange={e => set(i, { unitId: e.target.value })}>{item ? unitOptions(getItem(db, item.id)).map(u => <option key={u.id} value={u.id}>{u.name}</option>) : <option value="base">—</option>}</select></Field>
            <Field label="Costo unitario"><NumInput value={l.unitCost} onChange={v => set(i, { unitCost: v })} /></Field>
            <Field label="Total"><output>{money(lineTotal(l), currency)}</output></Field>
            <button className="icon-btn" aria-label="Quitar línea" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></button>
          </div>
        );
      })}
      <div className="actions">
        <button className="btn ghost" onClick={() => setLines([...lines, emptyLine])}><Plus size={18} /> Otro artículo</button>
        <button className="btn ghost" onClick={() => setCreating(true)}>¿No está? Crear artículo</button>
      </div>
      <Field label="Observación (opcional)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={fromCash} onChange={e => setFromCash(e.target.checked)} /> Pagada con efectivo de la caja abierta</label>
      <div className="row total"><span>Total de la compra</span><b>{money(lines.reduce((s, l) => s + lineTotal(l), 0), currency)}</b></div>
      <button className="btn primary big block" onClick={save}>Guardar compra</button>
      {creating && <ItemForm onClose={() => setCreating(false)} />}
    </Modal>
  );
}

function ExpenseForm({ onClose }: { onClose: () => void }) {
  const db = useDB();
  const [id] = useState(uid);
  const [f, setF] = useState({ date: today(), category: db.settings.expenseCategories[0] ?? 'Otros', description: '', currency: 'USD' as Currency, rate: String(db.settings.rate ?? ''), amount: '', fromCash: false });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  return (
    <Modal title="Registrar gasto" onClose={onClose}>
      <div className="form-grid">
        <Field label="Fecha"><input type="date" value={f.date} max={today()} onChange={e => set({ date: e.target.value })} /></Field>
        <Field label="Categoría"><select value={f.category} onChange={e => set({ category: e.target.value })}>{db.settings.expenseCategories.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Moneda"><select value={f.currency} onChange={e => set({ currency: e.target.value as Currency })}><option value="USD">Dólares</option><option value="BS">Bolívares</option></select></Field>
        <Field label="Monto"><NumInput value={f.amount} onChange={v => set({ amount: v })} /></Field>
        <Field label="Tasa (Bs por $)"><NumInput value={f.rate} onChange={v => set({ rate: v })} /></Field>
      </div>
      <Field label="Descripción"><input value={f.description} onChange={e => set({ description: e.target.value })} /></Field>
      <label className="check"><input type="checkbox" checked={f.fromCash} onChange={e => set({ fromCash: e.target.checked })} /> Pagado con efectivo de la caja abierta</label>
      <button className="btn primary big block" onClick={() => { if (run((d, c) => addExpense(d, c, { ...f, id, date: toIso(f.date), rate: parseNum(f.rate) || null, amount: parseNum(f.amount) }), 'Gasto registrado')) onClose(); }}>Guardar gasto</button>
    </Modal>
  );
}

export default function Compras() {
  const db = useDB();
  const [params, setParams] = useSearchParams();
  const form = params.get('nueva');
  const [tab, setTab] = useState<'compras' | 'gastos'>('compras');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [type, setType] = useState('');
  const [supplier, setSupplier] = useState('');
  const inDates = (d: string) => (!from || dayKey(d) >= from) && (!to || dayKey(d) <= to);
  const purchases = db.purchases.filter(p => inDates(p.date) && (!type || p.lines.some(l => l.kind === type)) && p.supplier.toLowerCase().includes(supplier.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date));
  const expenses = db.expenses.filter(e => inDates(e.date) && (!type || e.category === type)).sort((a, b) => b.date.localeCompare(a.date));
  const close = () => setParams({});
  return (
    <>
      <header className="page-head"><h1>Compras y gastos</h1>
        <div className="actions"><button className="btn primary" onClick={() => setParams({ nueva: 'compra' })}>+ Compra</button><button className="btn yellow" onClick={() => setParams({ nueva: 'gasto' })}>+ Gasto</button></div></header>
      <div className="stats">
        <div className="stat red"><span>Invertido en compras</span><strong>{usd(purchases.reduce((s, p) => s + p.totalUsdCents, 0))}</strong><small>Según los filtros</small></div>
        <div className="stat yellow"><span>Gastos operativos</span><strong>{usd(expenses.reduce((s, e) => s + e.usdCents, 0))}</strong><small>Según los filtros</small></div>
        <div className="stat green"><span>Valor del inventario</span><strong>{usd(inventoryValue(db))}</strong><small>Estimado a costo promedio</small></div>
      </div>
      <Tabs value={tab} onChange={v => { setTab(v); setType(''); }} options={[['compras', 'Historial de compras'], ['gastos', 'Historial de gastos']]} />
      <div className="form-grid">
        <Field label="Desde"><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
        <Field label="Hasta"><input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
        <Field label="Tipo"><select value={type} onChange={e => setType(e.target.value)}><option value="">Todos</option>
          {tab === 'compras' ? Object.entries(KIND_LABEL).filter(([k]) => k !== 'preparation').map(([k, v]) => <option key={k} value={k}>{v}</option>) : db.settings.expenseCategories.map(c => <option key={c}>{c}</option>)}</select></Field>
        {tab === 'compras' && <Field label="Proveedor"><input value={supplier} onChange={e => setSupplier(e.target.value)} /></Field>}
      </div>
      <section className="card">
        {tab === 'compras' ? (purchases.length ? purchases.map(p => (
          <details className="history" key={p.id}>
            <summary><span>{new Date(p.date).toLocaleDateString('es-VE')} · {p.supplier || 'Sin proveedor'}<small>{p.lines.map(l => l.name).join(', ')}</small></span><b>{money(p.totalCents, p.currency)}</b></summary>
            {p.lines.map((l, i) => <div className="row" key={i}><span>{l.qty} {l.unitName} de {l.name}<small>{money(l.unitCostCents, p.currency)} c/u</small></span><b>{money(l.totalCents, p.currency)}</b></div>)}
            <small>Registró {p.by}{p.rate ? ` · tasa ${p.rate}` : ''}{p.note && ` · ${p.note}`}{p.fromCash && ' · pagada desde caja'}</small>
          </details>
        )) : <Empty icon="🛍️" title="Sin compras con esos filtros" />)
          : (expenses.length ? expenses.map(e => <div className="row" key={e.id}><span>{new Date(e.date).toLocaleDateString('es-VE')} · {e.category}<small>{e.description}{e.rate ? ` · tasa ${e.rate}` : ''}</small></span><b>{money(e.amountCents, e.currency)}</b></div>) : <Empty icon="💸" title="Sin gastos con esos filtros" />)}
      </section>
      {form === 'compra' && <PurchaseForm onClose={close} />}
      {form === 'gasto' && <ExpenseForm onClose={close} />}
    </>
  );
}
