import { useState } from 'react';
import { run, useDB, useUser } from '../store';
import { Empty, Field, NumInput } from '../ui';
import { cashSummary, closeCash, openCash } from '../domain/orders';
import { bs, dateTime, parseNum, toCents, usd } from '../domain/util';

export default function Caja() {
  const db = useDB();
  const user = useUser()!;
  const open = db.sessions.find(s => !s.closedAt);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [note, setNote] = useState('');
  const cents = (v: string) => toCents(parseNum(v));
  const sum = open && cashSummary(db, open);
  const closed = db.sessions.filter(s => s.closedAt).reverse();
  const diff = (counted: string, expected: number, f: (n: number) => string) => {
    if (Number.isNaN(parseNum(counted))) return null;
    const d = cents(counted) - expected;
    return <p className={d === 0 ? 'change' : 'warn'}>{d === 0 ? '¡Cuadra perfecto! ✨' : `${d > 0 ? 'Sobran' : 'Faltan'} ${f(Math.abs(d))}`}</p>;
  };
  return (
    <>
      <header className="page-head"><h1>Caja</h1></header>
      <div className="grid two">
        {!open ? (
          <section className="card">
            <h2>Abrir caja</h2><p>Encargada: <b>{user.name}</b></p>
            <Field label="Fondo inicial en Bs"><NumInput value={a} onChange={setA} placeholder="0" /></Field>
            <Field label="Fondo inicial en $"><NumInput value={b} onChange={setB} placeholder="0" /></Field>
            <button className="btn primary big block" onClick={() => { if (run((d, c) => openCash(d, c, cents(a || '0'), cents(b || '0')), 'Caja abierta. ¡A vender!')) { setA(''); setB(''); } }}>Abrir caja</button>
          </section>
        ) : (
          <>
            <section className="card">
              <h2>Caja abierta</h2><small>{dateTime(open.openedAt)} · {open.openedBy}</small>
              <div className="row"><span>Efectivo esperado en Bs</span><b>{bs(sum!.expectedBsCents)}</b></div>
              <div className="row"><span>Efectivo esperado en $</span><b>{usd(sum!.expectedUsdCents)}</b></div>
              <h3>Aparte (no es efectivo)</h3>
              <div className="row"><span>Pago móvil verificado</span><b>{bs(sum!.pagoMovilBsCents)}</b></div>
              <div className="row"><span>Punto de venta</span><b>{bs(sum!.puntoBsCents)}</b></div>
              <div className="row"><span>Pago móvil por verificar ({sum!.pendingCount})</span><b>{bs(sum!.pendingBsCents)}</b></div>
            </section>
            <section className="card">
              <h2>Cerrar caja</h2>
              <Field label="Efectivo contado en Bs"><NumInput value={a} onChange={setA} /></Field>
              {diff(a, sum!.expectedBsCents, bs)}
              <Field label="Efectivo contado en $"><NumInput value={b} onChange={setB} /></Field>
              {diff(b, sum!.expectedUsdCents, usd)}
              <Field label="Observaciones"><textarea value={note} onChange={e => setNote(e.target.value)} /></Field>
              <button className="btn danger big block" onClick={() => { if (confirm('¿Cerrar la caja? No se puede reabrir.') && run((d, c) => closeCash(d, c, cents(a), cents(b), note), 'Caja cerrada')) { setA(''); setB(''); setNote(''); } }}>Cerrar caja</button>
            </section>
          </>
        )}
      </div>
      <section className="card">
        <h2>Cierres anteriores</h2>
        {!closed.length && <Empty icon="💰" title="Todavía no hay cierres" />}
        {closed.map(s => (
          <details className="history" key={s.id}>
            <summary><span>{dateTime(s.openedAt)} → {dateTime(s.closedAt)}<small>{s.closedBy}</small></span></summary>
            <div className="row"><span>Bs: esperado / contado / diferencia</span><b>{bs(s.expectedBsCents!)} / {bs(s.countedBsCents!)} / {bs(s.countedBsCents! - s.expectedBsCents!)}</b></div>
            <div className="row"><span>$: esperado / contado / diferencia</span><b>{usd(s.expectedUsdCents!)} / {usd(s.countedUsdCents!)} / {usd(s.countedUsdCents! - s.expectedUsdCents!)}</b></div>
            <div className="row"><span>Pago móvil / Punto / Pendiente</span><b>{bs(s.summary!.pagoMovilBsCents)} / {bs(s.summary!.puntoBsCents)} / {bs(s.summary!.pendingBsCents)}</b></div>
            {s.note && <p className="note">{s.note}</p>}
          </details>
        ))}
      </section>
    </>
  );
}
