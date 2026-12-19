import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useDB } from '../store';
import { download, Field, Tabs } from '../ui';
import { inventoryRows, inventoryValue, presetRange, report, toCsv } from '../domain/reports';
import { getItem, stockStatus } from '../domain/inventory';
import { bs, dateTime, money, qty, usd } from '../domain/util';
import { KIND_LABEL } from './Inventario';
import type { ItemKind } from '../domain/types';

type Preset = 'hoy' | 'semana' | 'mes' | 'rango';
type View = 'ganancias' | 'ventas' | 'inventario' | 'gastos';

function Table({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {rows.length ? <div className="scroll"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : <p>Sin datos en este período.</p>}
    </section>
  );
}

export default function Reportes() {
  const db = useDB();
  const [preset, setPreset] = useState<Preset>('hoy');
  const [view, setView] = useState<View>('ganancias');
  const [custom, setCustom] = useState(presetRange('mes'));
  const range = preset === 'rango' ? custom : presetRange(preset);
  const r = report(db, range);
  const dollars = (c: number) => c / 100;

  const tables: Record<View, { title: string; head: string[]; rows: (string | number)[][]; csv: (string | number)[][] }[]> = (() => {
    const t = (title: string, head: string[], rows: (string | number)[][], csv = rows) => ({ title, head, rows, csv });
    const group = (title: string, g: Record<string, number>, label: string, isMoney = true) => {
      const e = Object.entries(g).sort((a, b) => b[1] - a[1]);
      return t(title, [label, isMoney ? '$' : 'Unidades'], e.map(([k, v]) => [k, isMoney ? usd(v) : v]), e.map(([k, v]) => [k, isMoney ? dollars(v) : v]));
    };
    const inv = inventoryRows(db);
    return {
      ganancias: [
        t('Ganancia estimada', ['Concepto', '$'], [
          ['Ingresos por ventas confirmadas', usd(r.revenue)], ['− Costo de productos vendidos', usd(r.cogs)], ['= Ganancia bruta', usd(r.gross)],
          ['− Gastos operativos', usd(r.opex)], ['− Mermas, pérdidas y ajustes', usd(r.losses)], ['= Ganancia estimada', usd(r.net)],
          ['Aparte: invertido en inventario', usd(r.invested)],
        ], [['Ingresos', dollars(r.revenue)], ['Costo de productos vendidos', dollars(r.cogs)], ['Ganancia bruta', dollars(r.gross)], ['Gastos operativos', dollars(r.opex)], ['Mermas y ajustes', dollars(r.losses)], ['Ganancia estimada', dollars(r.net)], ['Invertido en inventario', dollars(r.invested)]]),
      ],
      ventas: [
        group('Productos más vendidos', r.byProduct, 'Producto', false),
        group('Ventas por categoría', r.byCategory, 'Categoría'),
        t('Por método y moneda', ['Método', 'Monto', 'Equivale en $'], r.byMethod.map(m => [m.label, money(m.amountCents, m.currency), usd(m.usdCents)]), r.byMethod.map(m => [m.label, dollars(m.amountCents), dollars(m.usdCents)])),
        group('Ventas por día', r.byDay, 'Día'),
        t('Pagos móviles pendientes (todas las fechas)', ['Pedido', 'Fecha', 'Total'], r.pendingOrders.map(o => ['#' + o.number, dateTime(o.createdAt), usd(o.totalUsdCents)])),
        t('Pedidos cancelados', ['Pedido', 'Fecha', 'Total'], r.cancelled.map(o => ['#' + o.number, dateTime(o.createdAt), usd(o.totalUsdCents)])),
      ],
      inventario: [
        t('Existencias (estado actual)', ['Artículo', 'Tipo', 'Existencia', 'Reservado', 'Unidad', 'Estado', 'Valor $'], inv.map(x => [x.item.name, KIND_LABEL[x.item.kind], x.item.stock, x.reserved, x.item.baseUnit, { ok: 'Disponible', low: 'Bajo', out: 'Agotado' }[stockStatus(db, x.item)], dollars(x.valueCents)])),
        t('Desperdicios, pérdidas y ajustes del período', ['Fecha', 'Artículo', 'Cantidad', 'Motivo'], r.lossMoves.map(m => [dateTime(m.date), getItem(db, m.itemId).name, m.qty, m.reason])),
      ],
      gastos: [
        t('Compras de inventario por tipo', ['Tipo', '$'], Object.entries(r.purchaseByKind).map(([k, v]) => [KIND_LABEL[k as ItemKind], usd(v)]), Object.entries(r.purchaseByKind).map(([k, v]) => [KIND_LABEL[k as ItemKind], dollars(v)])),
        group('Gastos operativos por categoría', r.expenseByCategory, 'Categoría'),
      ],
    };
  })();

  const exportCsv = () => download(`crujichamas-${view}-${range.from}-a-${range.to}.csv`,
    toCsv([['Período', range.from, range.to], ['Tasas usadas', r.rates.join(' / ')], ...tables[view].flatMap(t => [[], [t.title], t.head, ...t.csv])]));

  return (
    <>
      <header className="page-head"><h1>Reportes</h1><div className="actions no-print"><button className="btn ghost" onClick={exportCsv}>Exportar CSV</button><button className="btn ghost" onClick={() => window.print()}>PDF / Imprimir</button></div></header>
      <div className="no-print">
        <Tabs value={preset} onChange={setPreset} options={[['hoy', 'Hoy'], ['semana', 'Semana'], ['mes', 'Mes'], ['rango', 'Rango']]} />
        {preset === 'rango' && <div className="form-grid">
          <Field label="Desde"><input type="date" value={custom.from} onChange={e => setCustom({ ...custom, from: e.target.value })} /></Field>
          <Field label="Hasta"><input type="date" value={custom.to} onChange={e => setCustom({ ...custom, to: e.target.value })} /></Field></div>}
      </div>
      <p><small>Del {range.from} al {range.to} · Tasas usadas: {r.rates.length ? r.rates.map(x => 'Bs ' + qty(x)).join(', ') : 'ninguna'}. La ganancia es <b>estimada</b>.{r.withoutRate > 0 && ` ${r.withoutRate} venta(s) sin tasa no suman en Bs.`}</small></p>
      <div className="stats">
        <div className="stat red"><span>Vendido</span><strong>{usd(r.revenue)}</strong><small>{bs(r.revenueBs)}</small></div>
        <div className="stat yellow"><span>Pedidos / unidades</span><strong>{r.sales.length} / {r.units}</strong></div>
        <div className="stat green"><span>Ganancia estimada</span><strong>{usd(r.net)}</strong></div>
        <div className="stat dark"><span>Inventario hoy</span><strong>{usd(inventoryValue(db))}</strong><small>Valor estimado</small></div>
      </div>
      <div className="no-print"><Tabs value={view} onChange={setView} options={[['ganancias', 'Ganancias'], ['ventas', 'Ventas'], ['inventario', 'Inventario'], ['gastos', 'Inversión y gastos']]} /></div>
      {view === 'ventas' && Object.keys(r.byDay).length > 0 && <section className="card">
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={Object.entries(r.byDay).sort().map(([d, v]) => ({ d: d.slice(5), v: v / 100 }))}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="d" /><YAxis width={40} /><Tooltip /><Bar dataKey="v" name="Ventas $" fill="#1f8a4c" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer></section>}
      <div className="grid two">{tables[view].map(t => <Table key={t.title} {...t} />)}</div>
    </>
  );
}
