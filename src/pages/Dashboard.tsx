import { Link } from 'react-router-dom';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useDB, useUser } from '../store';
import { Empty } from '../ui';
import { presetRange, report } from '../domain/reports';
import { orderStatus, STATUS_LABEL } from '../domain/orders';
import { availableQty, stockStatus } from '../domain/inventory';
import { bs, dateTime, qty, usd } from '../domain/util';

export default function Dashboard() {
  const db = useDB();
  const user = useUser()!;
  const r = report(db, presetRange('hoy'));
  const low = db.items.filter(i => i.active && stockStatus(db, i) !== 'ok');
  const top = Object.entries(r.byProduct).map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n).slice(0, 5);
  const last = [...db.orders].filter(o => o.stage !== 'draft').reverse().slice(0, 6);
  const admin = user.role === 'admin';
  const quick = [
    ...(user.role !== 'consulta' ? [['/vender', '🛒', 'Nueva venta']] : []),
    ...(admin ? [['/compras?nueva=compra', '🛍️', 'Registrar compra'], ['/compras?nueva=gasto', '💸', 'Registrar gasto'], ['/inventario', '📦', 'Inventario']] : []),
    ...(user.role !== 'vendedora' ? [['/reportes', '📊', 'Reportes']] : []),
  ];
  return (
    <>
      <header className="page-head">
        <div><h1>{r.sales.length >= 10 ? 'Hoy la rompimos 🔥' : '¡Vamos a vender algo sabroso!'}</h1>
          <p>Hola, {user.name}. Tasa: {db.settings.rate ? `Bs ${qty(db.settings.rate)} por $ (${dateTime(db.settings.rateUpdatedAt)})` : 'sin configurar ⚠️'}</p></div>
      </header>
      <div className="quick">{quick.map(([to, icon, label]) => <Link key={to} to={to}><b>{icon}</b>{label}</Link>)}</div>
      <div className="stats">
        <div className="stat red"><span>Ventas de hoy</span><strong>{usd(r.revenue)}</strong><small>{bs(r.revenueBs)}</small></div>
        <div className="stat yellow"><span>Pedidos</span><strong>{r.sales.length}</strong><small>{r.units} productos vendidos</small></div>
        {user.role !== 'vendedora' && <div className="stat green"><span>Ganancia estimada</span><strong>{usd(r.net)}</strong><small>Después de gastos y mermas</small></div>}
        <div className="stat dark"><span>Pagos por verificar</span><strong>{r.pendingOrders.length}</strong><small>{user.role !== 'consulta' && <Link to="/pedidos">Ver pedidos</Link>}</small></div>
      </div>
      <div className="grid two">
        <section className="card">
          <h2>Lo más vendido hoy</h2>
          {top.length ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={top} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" allowDecimals={false} hide /><YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 13 }} />
                <Tooltip /><Bar dataKey="n" name="Unidades" fill="#d7262f" radius={8} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty icon="🥤" title="Todavía no hay ventas hoy" text="El primer crujivaso del día te está esperando." />}
        </section>
        <section className="card">
          <h2>Métodos de pago de hoy</h2>
          {r.byMethod.length ? r.byMethod.map(m => <div className="row" key={m.label}><span>{m.label}</span><b>{m.currency === 'USD' ? usd(m.amountCents) : bs(m.amountCents)}</b></div>)
            : <Empty icon="💳" title="Sin cobros todavía" />}
        </section>
        <section className="card">
          <h2>Se está acabando</h2>
          {low.length ? low.map(i => <div className="row" key={i.id}><span>{i.name}</span><span className={`badge ${stockStatus(db, i)}`}>{stockStatus(db, i) === 'out' ? 'Agotado' : `Quedan ${qty(availableQty(db, i.id), i.baseUnit)}`}</span></div>)
            : <Empty icon="✅" title="Inventario al día" />}
        </section>
        <section className="card">
          <h2>Últimos pedidos</h2>
          {last.length ? last.map(o => <div className="row" key={o.id}><span>#{o.number} · {o.lines.map(l => `${l.qty}× ${l.name}`).join(', ')}<small>{STATUS_LABEL[orderStatus(o)]}</small></span><b>{usd(o.totalUsdCents)}</b></div>)
            : <Empty icon="🧾" title="Aún no hay pedidos" />}
        </section>
      </div>
    </>
  );
}
