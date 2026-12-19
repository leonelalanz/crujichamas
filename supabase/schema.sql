-- Las Crujichamas · esquema inicial para Supabase (punto de partida, SIN PROBAR).
-- La aplicación todavía NO se conecta a esta base: falta escribir el adaptador y las funciones
-- transaccionales (ver README). Ejecutar en el SQL Editor de un proyecto nuevo.

create type app_role as enum ('admin', 'vendedora', 'consulta');

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role app_role not null default 'consulta',
  can_verify boolean not null default false,
  active boolean not null default true
);

create or replace function my_role() returns app_role
language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() and active $$;

create table settings (id boolean primary key default true check (id), data jsonb not null);
create table rate_history (id bigint generated always as identity primary key, rate numeric(14,4) not null check (rate > 0), at timestamptz not null default now(), by_user uuid references profiles(id));

create table items (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, category text not null,
  kind text not null check (kind in ('ingredient','packaging','supply','resale','preparation')),
  base_unit text not null check (base_unit in ('g','ml','und')),
  stock numeric(14,3) not null default 0,
  avg_cost numeric(16,8) not null default 0 check (avg_cost >= 0),
  min_stock numeric(14,3) not null default 0,
  active boolean not null default true, image_url text,
  presentations jsonb not null default '[]'
);

create table movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references items(id), type text not null,
  qty numeric(14,3) not null, unit_cost numeric(16,8) not null,
  at timestamptz not null default now(), by_user uuid references profiles(id),
  reason text not null, ref_id uuid
);
create index on movements (item_id, at);
create index on movements (ref_id);

-- Documentos con sus líneas en jsonb: conservan la foto histórica de precios, recetas y tasa.
create table purchases  (id uuid primary key, at timestamptz not null, data jsonb not null);
create table expenses   (id uuid primary key, at timestamptz not null, data jsonb not null);
create table recipes    (id uuid primary key default gen_random_uuid(), data jsonb not null);
create table productions(id uuid primary key, at timestamptz not null default now(), data jsonb not null);
create table products   (id uuid primary key default gen_random_uuid(), data jsonb not null);
create table extras     (id uuid primary key default gen_random_uuid(), data jsonb not null);

create table orders (
  id uuid primary key,              -- lo genera la app: repetir el envío no duplica el pedido
  number bigint generated always as identity,
  created_at timestamptz not null default now(),
  stage text not null check (stage in ('draft','open','preparing','delivered','cancelled')),
  stock_state text not null default 'none' check (stock_state in ('none','reserved','consumed','released','lost')),
  total_usd_cents bigint not null check (total_usd_cents >= 0),
  rate numeric(14,4), total_bs_cents bigint,
  lines jsonb not null, note text not null default '', cost_usd numeric(16,8) not null default 0,
  paid_at timestamptz, history jsonb not null default '[]', by_user uuid references profiles(id)
);

create table payments (
  id uuid primary key,
  order_id uuid not null references orders(id),
  method text not null check (method in ('pago_movil','efectivo','punto')),
  currency text not null check (currency in ('USD','BS')),
  amount_cents bigint not null check (amount_cents > 0), usd_cents bigint not null check (usd_cents > 0),
  tendered_cents bigint, change_cents bigint, change_currency text,
  reference text, phone text, note text,
  status text not null check (status in ('verified','pending','rejected')),
  at timestamptz not null default now(), by_user uuid references profiles(id),
  verified_by uuid references profiles(id), verified_at timestamptz,
  session_id uuid, refunded_at timestamptz, refund_session_id uuid
);

create table cash_sessions (id uuid primary key default gen_random_uuid(), opened_at timestamptz not null default now(), closed_at timestamptz, data jsonb not null);
create unique index one_open_cash on cash_sessions ((true)) where closed_at is null;

/* ── Seguridad: todo cerrado por defecto ── */
do $$
declare t text;
begin
  foreach t in array array['profiles','settings','rate_history','items','movements','purchases','expenses','recipes','productions','products','extras','orders','payments','cash_sessions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (my_role() = ''admin'') with check (my_role() = ''admin'')', t);
  end loop;
  -- Lectura para vendedora
  foreach t in array array['settings','items','products','extras','orders','payments','cash_sessions'] loop
    execute format('create policy seller_read on %I for select to authenticated using (my_role() = ''vendedora'')', t);
  end loop;
  -- Lectura para consulta (reportes)
  foreach t in array array['settings','items','movements','purchases','expenses','products','orders','payments'] loop
    execute format('create policy viewer_read on %I for select to authenticated using (my_role() = ''consulta'')', t);
  end loop;
end $$;

create policy own_profile on profiles for select to authenticated using (id = auth.uid());

-- La vendedora NO escribe directamente en pedidos, pagos ni inventario. Eso debe hacerse con
-- funciones "security definer" (crear_pedido, registrar_pago, verificar_pago, cambiar_estado,
-- cancelar_pedido, abrir_caja, cerrar_caja) que bloqueen las filas de inventario (for update).
