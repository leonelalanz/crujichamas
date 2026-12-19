import type { Currency } from './types';

export class DomainError extends Error {}
export const fail = (msg: string): never => { throw new DomainError(msg); };

/** No usa crypto.randomUUID porque no existe al abrir la app por http en la red local. */
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

/* Criterio de redondeo: dinero a 2 decimales (mitad hacia arriba), guardado como céntimos enteros.
   Cantidades a 3 decimales. Costos por unidad base a 8 decimales. */
const roundTo = (n: number, d: number) => {
  const f = 10 ** d;
  return Math.sign(n) * Math.round(Math.abs(n) * f * (1 + Number.EPSILON)) / f;
};
export const round3 = (n: number) => roundTo(n, 3);
export const round8 = (n: number) => roundTo(n, 8);
export const toCents = (n: number) => Math.round(roundTo(n, 2) * 100);
export const usdToBs = (usdCents: number, rate: number) => Math.round(roundTo(usdCents * rate, 4));
export const bsToUsd = (bsCents: number, rate: number) => Math.round(roundTo(bsCents / rate, 4));

const nf = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 3 });
export const money = (cents: number, c: Currency) => `${c === 'USD' ? '$' : 'Bs'} ${nf.format(cents / 100)}`;
export const usd = (cents: number) => money(cents, 'USD');
export const bs = (cents: number) => money(cents, 'BS');
/** Precio para el cliente: en Bs a la tasa del día. Sin tasa no se puede convertir y queda en $. */
export const clientPrice = (usdCents: number, rate: number | null) => rate ? bs(usdToBs(usdCents, rate)) : usd(usdCents);
export const qty = (n: number, unit = '') => `${qf.format(n)}${unit ? ' ' + unit : ''}`;

/** Acepta "1.234,56", "1234,56" y "1234.56". Devuelve NaN si no es un número. */
export function parseNum(s: string): number {
  let t = s.trim().replace(/\s/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const dateTime = (iso?: string | null) => iso ? new Date(iso).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' }) : '—';
