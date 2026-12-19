import { useState } from 'react';
import { replaceDB, run, snapshot, useDB, useUser } from '../store';
import { download, Field, ImageInput, Modal, NumInput, toast } from '../ui';
import { emptyFrom, seed } from '../domain/seed';
import { dateTime, parseNum, qty, uid } from '../domain/util';
import type { Currency, DB, Role, Settings, User } from '../domain/types';

const ROLE_LABEL: Record<Role, string> = { admin: 'Administradora', vendedora: 'Vendedora', consulta: 'Consulta' };

function UserForm({ user, onClose }: { user?: User; onClose: () => void }) {
  const me = useUser()!;
  const [u, setU] = useState<User>(user ?? { id: uid(), name: '', role: 'vendedora', pin: '', canVerify: false, active: true });
  const set = (p: Partial<User>) => setU({ ...u, ...p });
  return (
    <Modal title={user ? 'Editar usuario' : 'Nuevo usuario'} onClose={onClose}>
      <Field label="Nombre"><input value={u.name} onChange={e => set({ name: e.target.value })} /></Field>
      <Field label="Rol"><select value={u.role} onChange={e => set({ role: e.target.value as Role })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="PIN (4 a 8 números)"><input type="password" inputMode="numeric" value={u.pin} onChange={e => set({ pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} /></Field>
      <label className="check"><input type="checkbox" checked={u.canVerify} onChange={e => set({ canVerify: e.target.checked })} /> Puede verificar pagos móviles</label>
      <label className="check"><input type="checkbox" checked={u.active} onChange={e => set({ active: e.target.checked })} /> Activo</label>
      <button className="btn primary big block" onClick={() => {
        if (run(d => {
          const name = u.name.trim();
          if (!name || u.pin.length < 4) throw new Error('Falta el nombre o el PIN es muy corto.');
          if (d.users.some(x => x.id !== u.id && x.name.toLowerCase() === name.toLowerCase())) throw new Error('Ya existe ese nombre.');
          d.users = d.users.some(x => x.id === u.id) ? d.users.map(x => x.id === u.id ? { ...u, name } : x) : [...d.users, { ...u, name }];
          if (!d.users.some(x => x.role === 'admin' && x.active)) throw new Error('Debe quedar al menos una administradora activa.');
          if (u.id === me.id && !u.active) throw new Error('No puedes desactivar tu propio usuario.');
        }, 'Usuario guardado')) onClose();
      }}>Guardar</button>
    </Modal>
  );
}

export default function Config() {
  const db = useDB();
  const [s, setS] = useState<Settings>(db.settings);
  const [rate, setRate] = useState('');
  const [editing, setEditing] = useState<{ u?: User } | null>(null);
  const set = (p: Partial<Settings>) => setS({ ...s, ...p });
  const [lists, setLists] = useState(() => ({ productCategories: s.productCategories.join(', '), itemCategories: s.itemCategories.join(', '), expenseCategories: s.expenseCategories.join(', ') }));
  const split = (v: string) => [...new Set(v.split(',').map(x => x.trim()).filter(Boolean))];

  const save = () => run(d => {
    const { rate: _r, rateUpdatedAt: _u, rateHistory: _h, ...rest } = s;
    Object.assign(d.settings, rest, { productCategories: split(lists.productCategories), itemCategories: split(lists.itemCategories), expenseCategories: split(lists.expenseCategories) });
  }, 'Ajustes guardados');

  const saveRate = () => {
    if (run((d, c) => {
      const n = parseNum(rate);
      if (!(n > 0)) throw new Error('Escribe una tasa mayor que cero.');
      const v = Math.round(n * 10000) / 10000;
      d.settings.rate = v; d.settings.rateUpdatedAt = c.now;
      d.settings.rateHistory.push({ rate: v, at: c.now, by: c.by });
    }, 'Tasa actualizada')) setRate('');
  };

  const restore = async (file?: File) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as DB;
      if (data.version !== 1 || !Array.isArray(data.users) || !Array.isArray(data.orders) || !data.settings || !data.users.some(u => u.role === 'admin' && u.active)) throw new Error();
      if (confirm('Esto reemplaza TODOS los datos actuales por los del respaldo. ¿Continuar?')) { replaceDB(data, 'Respaldo restaurado'); location.reload(); }
    } catch { toast('Ese archivo no es un respaldo válido.', 'error'); }
  };

  const text = (label: string, key: 'businessName' | 'contact' | 'pmBank' | 'pmPhone' | 'pmId' | 'pmHolder') =>
    <Field label={label}><input value={s[key]} onChange={e => set({ [key]: e.target.value })} /></Field>;

  return (
    <>
      <header className="page-head"><h1>Ajustes</h1><button className="btn primary" onClick={save}>Guardar cambios</button></header>
      <div className="grid two">
        <section className="card">
          <h2>Tasa del día</h2>
          <p className="amount">{db.settings.rate ? `Bs ${qty(db.settings.rate)} = $1` : 'Sin tasa ⚠️'}</p>
          <small>Actualizada: {dateTime(db.settings.rateUpdatedAt)}</small>
          <Field label="Nueva tasa (Bs por dólar)"><NumInput value={rate} onChange={setRate} /></Field>
          <button className="btn yellow" onClick={saveRate}>Actualizar tasa</button>
          <details><summary>Historial</summary>{[...db.settings.rateHistory].reverse().slice(0, 20).map((h, i) => <small key={i}>{dateTime(h.at)} · Bs {qty(h.rate)} · {h.by}</small>)}</details>
        </section>
        <section className="card">
          <h2>Negocio</h2>
          {text('Nombre', 'businessName')}{text('Contacto', 'contact')}
          <ImageInput label="Logo" value={s.logo} onChange={v => set({ logo: v || './img/logo.png' })} png />
          <Field label="Moneda predeterminada al cobrar"><select value={s.defaultCurrency} onChange={e => set({ defaultCurrency: e.target.value as Currency })}><option value="BS">Bolívares</option><option value="USD">Dólares</option></select></Field>
        </section>
        <section className="card">
          <h2>Pago móvil</h2>
          {text('Banco', 'pmBank')}{text('Teléfono', 'pmPhone')}{text('Cédula o RIF', 'pmId')}{text('Titular', 'pmHolder')}
          <ImageInput label="Código QR" value={s.pmQr} onChange={v => set({ pmQr: v })} png max={800} />
        </section>
        <section className="card">
          <h2>Categorías e inventario</h2>
          <p><small>Separa las categorías con comas. Las unidades (bolsa, lata, paquete...) y los mínimos se configuran en cada artículo del Inventario.</small></p>
          {(['productCategories', 'itemCategories', 'expenseCategories'] as const).map((k, i) => <Field key={k} label={['Categorías de la carta', 'Categorías de inventario', 'Categorías de gastos'][i]}><textarea value={lists[k]} onChange={e => setLists({ ...lists, [k]: e.target.value })} /></Field>)}
          <label className="check"><input type="checkbox" checked={s.allowStockOverride} onChange={e => set({ allowStockOverride: e.target.checked })} /> Permitir producir con faltantes (ajuste administrativo)</label>
        </section>
        <section className="card">
          <h2>Usuarios</h2>
          {db.users.map(u => <button className="row link" key={u.id} onClick={() => setEditing({ u })}><span>{u.name}{!u.active && ' (inactivo)'}</span><b>{ROLE_LABEL[u.role]}</b></button>)}
          <button className="btn ghost" onClick={() => setEditing({})}>+ Usuario</button>
        </section>
        <section className="card">
          <h2>Datos</h2>
          <p className="warn">Modo demostración: los datos viven solo en este navegador. Si borras los datos del navegador, se pierden. Descarga respaldos seguido.</p>
          <div className="actions">
            <button className="btn green" onClick={() => download(`respaldo-crujichamas-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(snapshot()), 'application/json')}>Descargar respaldo</button>
            <label className="btn ghost">Restaurar<input type="file" accept=".json" hidden onChange={e => { restore(e.target.files?.[0]); e.target.value = ''; }} /></label>
          </div>
          <div className="actions">
            <button className="btn danger" onClick={() => { if (prompt('Se borran productos, inventario, ventas y compras. Se conservan usuarios, logo y categorías. Escribe BORRAR para confirmar.') === 'BORRAR') { replaceDB(emptyFrom(snapshot()), 'Listo para tus datos reales'); location.reload(); } }}>Empezar de cero con mis datos</button>
            <button className="btn ghost" onClick={() => { if (prompt('Se reemplaza TODO por los datos de ejemplo. Escribe EJEMPLO para confirmar.') === 'EJEMPLO') { replaceDB(seed(), 'Datos de ejemplo restaurados'); location.reload(); } }}>Volver a los ejemplos</button>
          </div>
        </section>
      </div>
      {editing && <UserForm user={editing.u} onClose={() => setEditing(null)} />}
    </>
  );
}
