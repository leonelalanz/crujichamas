import { useSyncExternalStore } from 'react';
import type { DB, User } from './domain/types';
import { applyFlyerPrices, seed } from './domain/seed';
import { DomainError } from './domain/util';
import type { Ctx } from './domain/inventory';
import { toast } from './ui';

/* Modo demostración: todo se guarda en localStorage de ESTE navegador. */
const KEY = 'crujichamas-db-v1';
const SESSION = 'crujichamas-user';

function load(): DB {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { return applyFlyerPrices(JSON.parse(raw) as DB); }
    catch { localStorage.setItem(`${KEY}-corrupto-${Date.now()}`, raw); }
  }
  const db = seed();
  localStorage.setItem(KEY, JSON.stringify(db));
  return db;
}

let db = load();
let userId = sessionStorage.getItem(SESSION);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(f => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

window.addEventListener('storage', e => { if (e.key === KEY) { db = load(); emit(); } });

export const useDB = () => useSyncExternalStore(subscribe, () => db);
export function useUser(): User | null {
  const d = useDB();
  const id = useSyncExternalStore(subscribe, () => userId);
  return d.users.find(u => u.id === id && u.active) ?? null;
}

export function login(id: string, pin: string): boolean {
  const u = db.users.find(x => x.id === id && x.active);
  if (!u || u.pin !== pin) return false;
  userId = u.id; sessionStorage.setItem(SESSION, u.id); emit();
  return true;
}
export function logout() { userId = null; sessionStorage.removeItem(SESSION); emit(); }

function persist(next: DB) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { throw new DomainError('No se pudo guardar: el almacenamiento del navegador está lleno. Usa imágenes más pequeñas o descarga un respaldo.'); }
  db = next; emit();
}

/** Aplica un cambio sobre una copia: si algo falla, no se guarda nada. Devuelve true si se guardó. */
export function run(change: (draft: DB, ctx: Ctx) => void, okMessage?: string): boolean {
  try {
    db = load(); // otra pestaña pudo cambiar los datos
    const user = db.users.find(u => u.id === userId && u.active);
    if (!user) throw new DomainError('Inicia sesión de nuevo.');
    if (user.role === 'consulta') throw new DomainError('Tu usuario es de solo lectura.');
    const draft = structuredClone(db);
    change(draft, { by: user.name, now: new Date().toISOString() });
    persist(draft);
    if (okMessage) toast(okMessage);
    return true;
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Algo salió mal.', 'error');
    emit();
    return false;
  }
}

export function replaceDB(next: DB, message: string) {
  try { persist(next); toast(message); } catch (e) { toast((e as Error).message, 'error'); }
}
export const snapshot = () => db;
