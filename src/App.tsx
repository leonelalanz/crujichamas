import { useState, type ReactElement } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { BarChart3, Boxes, ChefHat, ClipboardList, Home, LogOut, Package, Settings as Cog, ShoppingBag, ShoppingCart, Smartphone, Wallet } from 'lucide-react';
import { login, logout, useDB, useUser } from './store';
import { Toasts } from './ui';
import type { Role } from './domain/types';
import Dashboard from './pages/Dashboard';
import Sell from './pages/Sell';
import Orders from './pages/Orders';
import Compras from './pages/Compras';
import Inventario from './pages/Inventario';
import Recetas from './pages/Recetas';
import Productos from './pages/Productos';
import Reportes from './pages/Reportes';
import Caja from './pages/Caja';
import Config from './pages/Config';
import Carta from './pages/Carta';

const NAV: { to: string; label: string; icon: typeof Home; roles: Role[]; el: ReactElement }[] = [
  { to: '/', label: 'Inicio', icon: Home, roles: ['admin', 'vendedora', 'consulta'], el: <Dashboard /> },
  { to: '/vender', label: 'Vender', icon: ShoppingCart, roles: ['admin', 'vendedora'], el: <Sell /> },
  { to: '/pedidos', label: 'Pedidos', icon: ClipboardList, roles: ['admin', 'vendedora'], el: <Orders /> },
  { to: '/caja', label: 'Caja', icon: Wallet, roles: ['admin', 'vendedora'], el: <Caja /> },
  { to: '/compras', label: 'Compras', icon: ShoppingBag, roles: ['admin'], el: <Compras /> },
  { to: '/inventario', label: 'Inventario', icon: Boxes, roles: ['admin'], el: <Inventario /> },
  { to: '/recetas', label: 'Recetas', icon: ChefHat, roles: ['admin'], el: <Recetas /> },
  { to: '/productos', label: 'Productos', icon: Package, roles: ['admin'], el: <Productos /> },
  { to: '/reportes', label: 'Reportes', icon: BarChart3, roles: ['admin', 'consulta'], el: <Reportes /> },
  { to: '/config', label: 'Ajustes', icon: Cog, roles: ['admin'], el: <Config /> },
];

function Login() {
  const db = useDB();
  const users = db.users.filter(u => u.active);
  const [id, setId] = useState(users[0]?.id ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  return (
    <div className="login">
      <form className="card" onSubmit={e => { e.preventDefault(); if (!login(id, pin)) { setError(true); setPin(''); } }}>
        <img src={db.settings.logo} alt={db.settings.businessName} />
        <h1>¡Vamos a vender algo sabroso!</h1>
        <div className="tabs">{users.map(u => <button type="button" key={u.id} className={u.id === id ? 'on' : ''} onClick={() => { setId(u.id); setError(false); }}>{u.name}</button>)}</div>
        <input type="password" inputMode="numeric" autoFocus placeholder="PIN" value={pin} onChange={e => { setPin(e.target.value); setError(false); }} />
        {error && <p className="error-text">Ese PIN no es. ¡Prueba otra vez!</p>}
        <button className="btn primary big">Entrar</button>
        {db.sample && <small>Demostración. PIN de ejemplo: Administradora 1234 · Vendedora 1111 · Consulta 2222</small>}
      </form>
    </div>
  );
}

export default function App() {
  const db = useDB();
  const user = useUser();
  const { pathname } = useLocation();
  if (!user) return <><Login /><Toasts /></>;
  if (pathname === '/carta') return <><Carta /><Toasts /></>;
  const allowed = NAV.filter(n => n.roles.includes(user.role));
  return (
    <div className="shell">
      <nav className="side">
        <img src={db.settings.logo} alt={db.settings.businessName} className="side-logo" />
        {allowed.map(n => <NavLink key={n.to} to={n.to} end={n.to === '/'}><n.icon size={24} /><span>{n.label}</span></NavLink>)}
        {user.role !== 'consulta' && <NavLink to="/carta"><Smartphone size={24} /><span>Carta</span></NavLink>}
        <button onClick={logout}><LogOut size={24} /><span>Salir</span></button>
      </nav>
      <main>
        {db.sample && <div className="demo-banner">🧪 Demostración con datos de ejemplo. Se guarda solo en este navegador.</div>}
        <Routes>
          {allowed.map(n => <Route key={n.to} path={n.to} element={n.el} />)}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Toasts />
    </div>
  );
}
