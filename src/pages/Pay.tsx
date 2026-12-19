import { useState } from 'react';
import { run, useDB } from '../store';
import { Field, Modal, NumInput, Tabs } from '../ui';
import { addPayment, fiar, orderStatus, quotePayment, remainingUsd, STATUS_LABEL, type PaymentInput } from '../domain/orders';
import { bs, money, parseNum, toCents, uid, usd, usdToBs } from '../domain/util';
import type { Currency, PayMethod } from '../domain/types';

export function PayModal({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const db = useDB();
  const o = db.orders.find(x => x.id === orderId);
  const [method, setMethod] = useState<PayMethod | 'fiar'>('pago_movil');
  const [debtor, setDebtor] = useState('');
  const [currency, setCurrency] = useState<Currency>(db.settings.defaultCurrency);
  const [changeCur, setChangeCur] = useState<Currency>('BS');
  const [split, setSplit] = useState(false);
  const [part, setPart] = useState('');
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [payId, setPayId] = useState(uid);
  if (!o) return null;
  const rest = remainingUsd(o);
  const cur: Currency = method === 'efectivo' ? (o.rate ? currency : 'USD') : 'BS';

  if (rest === 0) return (
    <Modal title={`Pedido #${o.number}`} onClose={onClose}>
      <div className="success"><div>🎉</div><h3>{STATUS_LABEL[orderStatus(o)]}</h3>
        {o.payments.filter(p => p.changeCents).map(p => <p key={p.id} className="change">Entrega de vuelto: <b>{money(p.changeCents!, p.changeCurrency!)}</b></p>)}
      </div>
      <button className="btn primary big block" onClick={onClose}>Listo</button>
    </Modal>
  );

  const fiando = method === 'fiar';
  const input: PaymentInput = {
    id: payId, method: fiando ? 'punto' : method, currency: cur, reference, phone, note,
    amountCents: split && part ? toCents(parseNum(part) || 0) : undefined,
    tenderedCents: method === 'efectivo' ? toCents(parseNum(tendered) || 0) : undefined,
    changeCurrency: o.rate ? changeCur : cur,
  };
  const blocked = cur === 'BS' && !o.rate;
  const q = blocked || fiando ? null : quotePayment(o, input);
  const target = q ? (split && part ? input.amountCents! : q.due) : 0;
  const lacking = method === 'efectivo' && q ? Math.max(0, target - input.tenderedCents!) : 0;

  const pay = () => {
    if (method === 'fiar') {
      if (run((d, ctx) => fiar(d, ctx, o.id, debtor, phone), 'Anotado como fiado')) onClose();
      return;
    }
    if (run((d, ctx) => addPayment(d, ctx, o.id, input), method === 'pago_movil' ? 'Registrado: pendiente de verificación' : '¡Pago registrado!')) {
      setPayId(uid()); setPart(''); setTendered(''); setReference(''); setPhone(''); setNote(''); setSplit(false);
    }
  };
  const s = db.settings;
  return (
    <Modal title={`Cobrar pedido #${o.number}`} onClose={onClose}>
      <div className="row total"><span>Falta por cobrar</span><b>{usd(rest)}{o.rate && <small>{bs(rest === o.totalUsdCents ? o.totalBsCents! : usdToBs(rest, o.rate))} · tasa {o.rate}</small>}</b></div>
      <Tabs value={method} onChange={setMethod} options={[['pago_movil', '📱 Pago móvil'], ['efectivo', '💵 Efectivo'], ['punto', '💳 Punto'], ...(o.fiado ? [] : [['fiar', '📒 Fiar'] as ['fiar', string]])]} />
      {o.fiado && <p className="note">📒 Fiado a <b>{o.fiado.name}</b></p>}
      {!o.rate && !fiando && <p className="warn">⚠️ Este pedido no tiene tasa: solo se puede cobrar en efectivo en dólares.</p>}

      {!fiando && <label className="check"><input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)} /> Pago mixto: cobrar solo una parte con este método</label>}
      {split && !fiando && <Field label={`Monto de esta parte (${cur === 'USD' ? '$' : 'Bs'})`}><NumInput value={part} onChange={setPart} /></Field>}

      {method === 'efectivo' && <>
        {o.rate && <Tabs value={cur} onChange={setCurrency} options={[['BS', 'Bolívares'], ['USD', 'Dólares']]} />}
        {q && <div className="amount">{money(target, cur)}</div>}
        <Field label="Monto entregado"><NumInput value={tendered} onChange={setTendered} /></Field>
        {o.rate && <Field label="Moneda del vuelto"><select value={changeCur} onChange={e => setChangeCur(e.target.value as Currency)}><option value="BS">Bolívares</option><option value="USD">Dólares</option></select></Field>}
        {lacking > 0 ? <p className="warn">Faltan {money(lacking, cur)}</p> : q && <p className="change">Vuelto: <b>{money(q.changeCents, q.changeCurrency)}</b></p>}
      </>}

      {method === 'pago_movil' && q && <>
        <div className="pm">
          {s.pmQr ? <img src={s.pmQr} alt="QR de pago móvil" /> : <div className="qr-missing">Carga tu QR en Ajustes</div>}
          <div><p>{s.pmBank}<br />{s.pmPhone}<br />{s.pmId}<br />{s.pmHolder}</p><div className="amount">{bs(target)}</div></div>
        </div>
        <Field label="Últimos 4 dígitos de la referencia"><input inputMode="numeric" maxLength={4} value={reference} onChange={e => setReference(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Teléfono del pagador (opcional)"><input inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} /></Field>
        <p className="warn">Escanear y anotar la referencia <b>no confirma</b> que el dinero llegó. Quedará pendiente hasta que se verifique en el banco.</p>
      </>}

      {method === 'punto' && q && <>
        <div className="amount">{bs(target)}</div>
        <Field label="Número de ticket o comprobante"><input value={reference} onChange={e => setReference(e.target.value)} /></Field>
      </>}

      {fiando ? <>
        <Field label="¿A quién se le fía?"><input value={debtor} onChange={e => setDebtor(e.target.value)} /></Field>
        <Field label="Teléfono (opcional)"><input inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} /></Field>
      </> : <Field label="Observación (opcional)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>}
      <button className="btn primary big block" disabled={fiando ? !debtor.trim() : blocked || lacking > 0 || (split && !part)} onClick={pay}>
        {fiando ? 'Anotar como fiado' : method === 'punto' ? 'El punto aprobó: registrar' : method === 'pago_movil' ? 'Registrar pago móvil' : 'Cobrar'}
      </button>
      <button className="btn ghost block" onClick={onClose}>Cobrar después</button>
    </Modal>
  );
}
