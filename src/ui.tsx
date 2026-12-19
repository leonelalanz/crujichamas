import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { parseNum } from './domain/util';

/* ───── Avisos ───── */
type Toast = { id: number; text: string; kind: 'ok' | 'error' };
let toasts: Toast[] = [];
let seq = 0;
const subs = new Set<() => void>();
const publish = (t: Toast[]) => { toasts = t; subs.forEach(f => f()); };
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  const id = ++seq;
  publish([...toasts, { id, text, kind }]);
  setTimeout(() => publish(toasts.filter(t => t.id !== id)), kind === 'error' ? 5500 : 3000);
}
export function Toasts() {
  const list = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => toasts);
  return <div className="toasts" role="status">{list.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay">
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X /></button></header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

/** Campo numérico que admite coma decimal. */
export function NumInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const bad = value !== '' && Number.isNaN(parseNum(value));
  return <input inputMode="decimal" value={value} placeholder={placeholder} aria-invalid={bad} onChange={e => onChange(e.target.value)} />;
}

export function Empty({ icon = '🍿', title, text, children }: { icon?: string; title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><h3>{title}</h3>{text && <p>{text}</p>}{children}</div>;
}

export function Pic({ src, name, emoji = '🍿' }: { src?: string; name: string; emoji?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return src && !broken
    ? <img className="pic" src={src} alt={name} loading="lazy" onError={() => setBroken(true)} />
    : <div className="pic placeholder" role="img" aria-label={name}>{emoji}</div>;
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="tabs">{options.map(([v, l]) => <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

/** Reduce la imagen antes de guardarla para no llenar el almacenamiento del navegador. */
export function ImageInput({ label, value, onChange, png, max = 600 }: { label: string; value?: string; onChange: (v: string) => void; png?: boolean; max?: number }) {
  const pick = async (file?: File) => {
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      onChange(c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.82));
    } catch { toast('No pude leer esa imagen. Usa JPG o PNG.', 'error'); }
  };
  return (
    <div className="field">
      <span>{label}</span>
      <div className="image-input">
        {value && <img src={value} alt="" />}
        <label className="btn ghost">Elegir imagen<input type="file" accept="image/*" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
        {value && <button type="button" className="btn ghost" onClick={() => onChange('')}>Quitar</button>}
      </div>
    </div>
  );
}

export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
