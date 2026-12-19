import { useState } from 'react';
import { run, useDB, useUser } from '../store';
import { Empty, Field, Modal, Tabs } from '../ui';
import { cancelOrder, confirmDraft, deleteDraft, dueIn, orderStatus, remainingUsd, reviewPayment, setStage, STATUS_LABEL } from '../domain/orders';
import { METHOD_LABEL } from '../domain/reports';
import { bs, dateTime, money, usd } from '../domain/util';
import type { Order } from '../domain/types';
import { PayModal } from './Pay';

function CancelModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const prepared = order.stage === 'preparing' || order.stage === 'delivered';
  const [lost, setLost] = useState(true);
  const [reason, setReason] = useState('');
  const paid = order.payments.some(p => p.status !== 'rejected' && !p.refundedAt);
  return (
    <Modal title={`Cancelar pedido #${order.number}`} onClose={onClose}>
      {prepared && <><label className="check"><input type="radio" checked={lost} onChange={() => setLost(true)} /> Ya se preparó: registrar ingredientes como pérdida</label>
        <label className="check"><input type="radio" checked={!lost} onChange={() => setLost(false)} /> Los ingredientes se pueden recuperar: devolver al inventario</label></>}
      {paid && <p className="warn">⚠️ Este pedido tiene pagos. Al cancelar quedan marcados como devueltos: <b>devuelve el dinero al cliente</b>.</p>}
      <Field label="Motivo"><input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      <button className="btn danger big block" onClick={() => { if (run((d, c) => cancelOrder(d, c, order.id, lost, reason), 'Pedido cancelado')) onClose(); }}>Sí, cancelar pedido</button>
    </Modal>
  );
}

export default function Orders() {
  const db = useDB();
  const user = useUser()!;
  const [tab, setTab] = useState<'activos' | 'verificar' | 'fiados' | 'todos'>('activos');
  const [paying, setPaying] = useState<string | null>(null);
  const [cancel, setCancel] = useState<Order | null>(null);
  const pending = (o: Order) => o.stage !== 'cancelled' && o.payments.some(p => p.status === 'pending');
  const owes = (o: Order) => !!o.fiado && o.stage !== 'cancelled' && remainingUsd(o) > 0;
  const debts = db.orders.filter(owes);
  const list = [...db.orders].reverse().filter(o =>
    tab === 'todos' ? true : tab === 'verificar' ? pending(o) : tab === 'fiados' ? owes(o) : o.stage !== 'cancelled' && (o.stage !== 'delivered' || pending(o) || remainingUsd(o) > 0));
  const canVerify = user.role === 'admin' || user.canVerify;

  return (
    <>
      <header className="page-head"><h1>Pedidos</h1></header>
      <Tabs value={tab} onChange={setTab} options={[['activos', 'Activos'], ['verificar', `Por verificar (${db.orders.filter(pending).length})`], ['fiados', `Fiados (${debts.length})`], ['todos', 'Todos']]} />
      {tab === 'fiados' && debts.length > 0 && <p className="note">Te deben <b>{usd(debts.reduce((s, o) => s + remainingUsd(o), 0))}</b></p>}
      {!list.length && <Empty icon="🧾" title="Nada pendiente por aquí" text="¡Buen trabajo!" />}
      <div className="grid cards">
        {list.map(o => {
          const st = orderStatus(o);
          return (
            <article className="card" key={o.id}>
              <div className="row"><h2>#{o.number}</h2><span className={`badge s-${st}`}>{STATUS_LABEL[st]}</span></div>
              <small>{dateTime(o.createdAt)} · {o.by}</small>
              {o.lines.map(l => <p key={l.id}><b>{l.qty}× {l.name}</b><small>{[...l.extras.map(e => '+ ' + e.name), ...l.removed.map(x => 'sin ' + x.name)].join(' · ')}</small></p>)}
              {o.fiado && <p className="note">📒 Fiado a <b>{o.fiado.name}</b>{o.fiado.phone && ` · ${o.fiado.phone}`}{remainingUsd(o) > 0 && ` · debe ${o.rate ? money(dueIn(o, 'BS'), 'BS') : usd(remainingUsd(o))}`}</p>}
              {o.note && <p className="note">📝 {o.note}</p>}
              <div className="row total"><span>Total</span><b>{usd(o.totalUsdCents)}{o.totalBsCents !== null && <small>{bs(o.totalBsCents)}</small>}</b></div>
              {o.payments.map(p => (
                <div className="payment" key={p.id}>
                  <span>{METHOD_LABEL[p.method]} {money(p.amountCents, p.currency)}{p.reference && ` · ref. ${p.reference}`}
                    <small>{p.refundedAt ? 'Devuelto' : p.status === 'pending' ? 'Pendiente de verificación' : p.status === 'rejected' ? `Rechazado por ${p.verifiedBy}` : p.verifiedBy ? `Verificado por ${p.verifiedBy}, ${dateTime(p.verifiedAt)}` : 'Recibido'}</small></span>
                  {p.status === 'pending' && !p.refundedAt && canVerify && o.stage !== 'cancelled' && <span className="actions">
                    <button className="btn small green" onClick={() => run((d, c) => reviewPayment(d, c, o.id, p.id, 'verified'), 'Pago verificado ✅')}>Llegó</button>
                    <button className="btn small danger" onClick={() => confirm('¿Rechazar este pago móvil?') && run((d, c) => reviewPayment(d, c, o.id, p.id, 'rejected'), 'Pago rechazado')}>No llegó</button>
                  </span>}
                </div>
              ))}
              <div className="actions">
                {o.stage === 'draft' && <>
                  <button className="btn primary" onClick={() => { if (run((d, c) => confirmDraft(d, c, o.id))) setPaying(o.id); }}>Confirmar y cobrar</button>
                  <button className="btn ghost" onClick={() => confirm('¿Borrar este borrador?') && run(d => deleteDraft(d, o.id))}>Borrar</button></>}
                {o.stage !== 'draft' && o.stage !== 'cancelled' && remainingUsd(o) > 0 && <button className="btn primary" onClick={() => setPaying(o.id)}>Cobrar</button>}
                {o.stage === 'open' && (remainingUsd(o) === 0 || o.fiado) && <button className="btn yellow" onClick={() => (st !== 'verificando' || confirm('El pago móvil todavía no está verificado. ¿Preparar de todos modos?')) && run((d, c) => setStage(d, c, o.id, 'preparing'), '¡A preparar! 👩‍🍳')}>Preparar</button>}
                {o.stage === 'preparing' && <button className="btn green" onClick={() => run((d, c) => setStage(d, c, o.id, 'delivered'), '¡Entregado! 🎉')}>Entregado</button>}
                {o.stage !== 'draft' && o.stage !== 'cancelled' && <button className="btn ghost" onClick={() => setCancel(o)}>Cancelar</button>}
              </div>
              <details><summary>Historial</summary>{o.history.map((h, i) => <small key={i}>{dateTime(h.at)} · {h.status} · {h.by}{h.note && ` · ${h.note}`}</small>)}</details>
            </article>
          );
        })}
      </div>
      {paying && <PayModal orderId={paying} onClose={() => setPaying(null)} />}
      {cancel && <CancelModal order={cancel} onClose={() => setCancel(null)} />}
    </>
  );
}
