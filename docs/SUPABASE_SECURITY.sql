-- Luma wholesale: real per-table schema + Row Level Security (step 2 of the hardening plan).
--
-- Replaces the single public-read/write `luma_store` jsonb row with real tables
-- whose access is enforced by the database, not by the UI.
--
-- What this file does (and does not) do:
--   * Creates tables + RLS + grants. It does NOT import data (step 5) and does
--     NOT switch the app over yet (step 5). The old `luma_store` row stays.
--   * Auth in the app is still the demo login until step 3, so for now nobody
--     can write through these policies except a Supabase Auth user. That is the
--     point: the new tables are closed by default while the migration proceeds.
--
-- Apply (Management SQL endpoint):
--   POST https://api.supabase.com/v1/projects/<ref>/database/query  {"query": "<this file>"}
-- or `supabase db query --file docs/SUPABASE_SECURITY.sql` once linked.

-- ======================================================================
-- 1. Tables
-- ======================================================================

-- profiles: one row per Supabase Auth user. Role/status live here, not in the
-- client. id = auth.users.id.
create table if not exists public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  name              text not null default '',
  role              text not null default 'customer' check (role in ('admin','sales','customer')),
  active            boolean not null default true,
  account_status    text not null default 'pending' check (account_status in ('pending','active','suspended','rejected')),
  customer_group_id text,
  company_name      text not null default '',
  avatar_color      text not null default '#c9953f',
  created_at        timestamptz not null default now()
);

create table if not exists public.customer_groups (
  id            text primary key,
  name_ar       text not null default '',
  description_ar text not null default '',
  active        boolean not null default true
);

create table if not exists public.categories (
  id            text primary key,
  name_ar       text not null default '',
  name_en       text not null default '',
  description_ar text not null default '',
  icon          text not null default 'Sparkles',
  color         text not null default '#b3123f',
  active        boolean not null default true,
  sort_order    integer not null default 0,
  parent_id     text references public.categories(id) on delete set null
);

create table if not exists public.products (
  id                   text primary key,
  name_ar              text not null default '',
  name_en              text not null default '',
  description_ar       text not null default '',
  short_description_ar text not null default '',
  category_id          text references public.categories(id) on delete set null,
  brand                text not null default '',
  tags                 text[] not null default '{}',
  images               jsonb not null default '[]'::jsonb,
  shipping             text not null default 'standard' check (shipping in ('standard','express','free','local_pickup')),
  shipping_fee         bigint not null default 0,          -- SYP
  free_shipping_over   bigint,                              -- SYP, null = none
  is_featured          boolean not null default false,
  is_new               boolean not null default false,
  is_active            boolean not null default true,
  rating               numeric(3,2) not null default 5,
  review_count         integer not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- Product variants. NOTE: no cost column here. Purchase cost lives in
-- product_costs so that the anonymous role can be granted SELECT on the
-- shopper-facing columns of this table without any possibility of reading cost.
create table if not exists public.product_variants (
  id                  text primary key,
  product_id          text not null references public.products(id) on delete cascade,
  name_ar             text not null default '',
  sku                 text not null default '',
  barcode             text not null default '',
  retail_price        bigint not null default 0,            -- SYP
  sale_price          bigint,                               -- SYP, null = no sale
  stock               integer not null default 0,
  low_stock_threshold integer not null default 5,
  weight_grams        integer not null default 100,
  color_hex           text,
  size_label          text,
  pack_size           integer not null default 1,
  moq                 integer not null default 1
);

create index if not exists product_variants_product_id_idx on public.product_variants(product_id);

-- Purchase cost in USD cents. Staff-only. The anonymous role is never granted
-- any privilege on this table. It is separate from product_variants on purpose:
-- column grants would protect it too, but a separate table means a shop query
-- that joins variants can never leak cost by accident.
create table if not exists public.product_costs (
  variant_id text primary key references public.product_variants(id) on delete cascade,
  cost_cents bigint not null default 0,                     -- USD cents
  updated_at timestamptz not null default now()
);

create table if not exists public.price_rules (
  id           text primary key,
  scope        text not null check (scope in ('default','group','customer')),
  scope_id     text,
  product_id   text references public.products(id) on delete cascade,
  variant_id   text references public.product_variants(id) on delete cascade,
  min_qty      integer not null default 1,
  price        bigint,                                      -- SYP, null = use discount_pct
  discount_pct numeric(5,2) not null default 0,
  valid_from   date,
  valid_to     date,
  active       boolean not null default true,
  note_ar      text not null default ''
);

create table if not exists public.store_settings (
  id                       integer primary key check (id = 1),
  store_name_ar            text not null default 'لُما',
  store_name_en            text not null default 'Luma',
  tagline_ar               text not null default '',
  currency                 text not null default 'SYP',
  currency_symbol          text not null default 'ل.س',
  currency_position        text not null default 'after',
  exchange_rate            bigint not null default 15000,
  default_wholesale_pct    numeric(5,2) not null default 10,
  free_shipping_over       bigint not null default 1500000,
  default_shipping_fee     bigint not null default 120000,
  contact_phone            text not null default '',
  contact_email            text not null default '',
  address_ar               text not null default '',
  instagram                text not null default '',
  whatsapp                 text not null default '',
  maintenance_mode         boolean not null default false,
  announcements_ar         jsonb not null default '[]'::jsonb,
  updated_at               timestamptz not null default now()
);

create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  order_number   text not null unique,
  customer_id    uuid references public.profiles(id) on delete set null,
  customer_name  text not null default '',
  customer_phone text not null default '',
  subtotal       bigint not null default 0,                 -- SYP
  shipping_fee   bigint not null default 0,                 -- SYP
  discount       bigint not null default 0,                 -- SYP
  total          bigint not null default 0,                 -- SYP
  status         text not null default 'new' check (status in ('new','processing','shipped','delivered','cancelled','returned')),
  payment_method text not null default 'pending' check (payment_method in ('cod','card','bank_transfer','pending')),
  address        jsonb not null default '{}'::jsonb,
  handled_by     text not null default '',
  handling_notes text not null default '',
  quoted_total   bigint,                                    -- SYP
  handled_at     timestamptz,
  notes          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists orders_customer_id_idx on public.orders(customer_id);

create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  product_id    text,
  variant_id    text,
  product_name_ar text not null default '',
  variant_name_ar text not null default '',
  image         text not null default '',
  unit_price    bigint not null default 0,                  -- SYP snapshot
  quantity      integer not null default 0,
  line_total    bigint not null default 0,                  -- SYP snapshot
  sku           text not null default '',
  price_tier    text not null default '',
  currency      text not null default 'SYP',
  exchange_rate bigint not null default 15000               -- SYP per USD at submission
);

create index if not exists order_items_order_id_idx on public.order_items(order_id);

create table if not exists public.enquiries (
  id             uuid primary key default gen_random_uuid(),
  product_id     text references public.products(id) on delete set null,
  product_name_ar text not null default '',
  customer_id    uuid references public.profiles(id) on delete set null,
  customer_name  text not null default '',
  customer_phone text not null default '',
  type           text not null default 'info' check (type in ('info','feedback')),
  message        text not null default '',
  handled        boolean not null default false,
  created_at     timestamptz not null default now()
);

-- ======================================================================
-- 2. Helper functions
-- ======================================================================

-- MUST be security definer: it reads profiles, and the profiles policy calls
-- is_staff(), so a invoker-rights version recurses infinitely. This still only
-- answers "is the CALLER staff" via auth.uid(), so nothing else can be read.
create or replace function public.is_staff()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.active
      and p.role in ('admin','sales')
  );
$$;

grant execute on function public.is_staff() to anon, authenticated;

-- ======================================================================
-- 3. Enable RLS on every table
-- ======================================================================

alter table public.profiles        enable row level security;
alter table public.customer_groups enable row level security;
alter table public.categories      enable row level security;
alter table public.products        enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_costs   enable row level security;
alter table public.price_rules     enable row level security;
alter table public.store_settings  enable row level security;
alter table public.orders          enable row level security;
alter table public.order_items     enable row level security;
alter table public.enquiries       enable row level security;

-- ======================================================================
-- 4. Policies: public / shopper-readable data
-- ======================================================================

-- Idempotent re-run: drop this file's policies on these tables before recreating.
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in (
        'profiles','customer_groups','categories','products','product_variants',
        'product_costs','price_rules','store_settings','orders','order_items','enquiries'
      )
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Categories: public read of active categories; staff manage all.
create policy "categories_public_read" on public.categories
  for select to anon, authenticated using (active);
create policy "categories_staff_write" on public.categories
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Products: public read of active products; staff manage all.
create policy "products_public_read" on public.products
  for select to anon, authenticated using (is_active);
create policy "products_staff_write" on public.products
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Variants: public read through the parent product; column grants below hide
-- cost (there is no cost column here anyway). Staff manage all.
create policy "variants_public_read" on public.product_variants
  for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.is_active));
create policy "variants_staff_write" on public.product_variants
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Purchase cost: staff only. No policy for anon at all.
create policy "costs_staff_read" on public.product_costs
  for select to authenticated using (public.is_staff());
create policy "costs_staff_write" on public.product_costs
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Customer groups: staff only.
create policy "groups_staff_all" on public.customer_groups
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Price rules: staff only. Ordering (step 4) reads them in a security definer
-- function, so customers never need direct access.
create policy "rules_staff_all" on public.price_rules
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Store settings: public read (storefront needs name/shipping/exchange rate),
-- staff write. The settings row contains no secrets.
create policy "settings_public_read" on public.store_settings
  for select to anon, authenticated using (true);
create policy "settings_staff_write" on public.store_settings
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- ======================================================================
-- 5. Policies: orders and order items
-- ======================================================================

-- Customers read their own orders; staff read all. No customer INSERT:
-- orders are created by the place_order() function in step 4.
create policy "orders_own_read" on public.orders
  for select to authenticated
  using (customer_id = auth.uid() or public.is_staff());

-- Customers do NOT get a direct UPDATE policy on orders: totals and prices are
-- server-owned. Customer order changes (24h window) go through a checked
-- database function (step 4), so no client can rewrite an order total.
-- All updates below are staff-only.

create policy "orders_staff_write" on public.orders
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "order_items_own_read" on public.order_items
  for select to authenticated
  using (
    exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid())
    or public.is_staff()
  );
create policy "order_items_staff_write" on public.order_items
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- ======================================================================
-- 6. Policies: profiles and enquiries
-- ======================================================================

-- A user reads their own profile; staff read all. Updates: the owner can
-- change their own name/company only (role and account_status are protected
-- by a trigger below); staff can change status of customers.
create policy "profiles_own_read" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_staff());
create policy "profiles_own_update" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles_staff_all" on public.profiles
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Enquiries: anyone (signed-in customer) can create one, a customer reads their
-- own, staff read/handle all.
create policy "enquiries_insert_own" on public.enquiries
  for insert to authenticated with check (customer_id = auth.uid());
create policy "enquiries_own_read" on public.enquiries
  for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy "enquiries_staff_all" on public.enquiries
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- ======================================================================
-- 7. Column-level grants (least privilege for the anonymous role)
-- ======================================================================

-- anon can read ONLY the shopper-facing columns, and nothing with cost.
-- (The table-level revoke is what actually denies; the column grant is the
--  precise allow-list.)
revoke all on public.products          from anon, authenticated;
revoke all on public.product_variants  from anon, authenticated;
revoke all on public.categories        from anon, authenticated;
revoke all on public.store_settings    from anon, authenticated;
revoke all on public.product_costs     from anon, authenticated;
revoke all on public.price_rules       from anon, authenticated;
revoke all on public.customer_groups   from anon, authenticated;
revoke all on public.orders            from anon, authenticated;
revoke all on public.order_items       from anon, authenticated;
revoke all on public.profiles          from anon, authenticated;
revoke all on public.enquiries         from anon, authenticated;

-- Public catalog columns
grant select (
  id, name_ar, name_en, description_ar, short_description_ar, category_id,
  brand, tags, images, shipping, shipping_fee, free_shipping_over,
  is_featured, is_new, is_active, rating, review_count, created_at, updated_at
) on public.products to anon, authenticated;

grant select (
  id, product_id, name_ar, sku, barcode, retail_price, sale_price, stock,
  low_stock_threshold, weight_grams, color_hex, size_label, pack_size, moq
) on public.product_variants to anon, authenticated;

grant select on public.categories to anon, authenticated;
grant select on public.store_settings to anon, authenticated;

-- Authenticated users get their own row access through RLS; the table-level
-- grants let the policies evaluate. Cost stays staff-only (no anon grant at all).
grant select, update on public.profiles to authenticated;
grant select on public.orders to authenticated;
-- granted UPDATE on orders for staff write path only (RLS limits it to is_staff())
grant update on public.orders to authenticated;
grant select on public.order_items to authenticated;
grant select, insert on public.enquiries to authenticated;
grant select on public.product_costs to authenticated;

-- Staff write paths are gated by RLS (is_staff()). Grant the base privileges
-- so the policies can run; a customer's statements match zero rows.
grant select, insert, update, delete on
  public.products, public.product_variants, public.categories,
  public.price_rules, public.customer_groups, public.store_settings,
  public.product_costs, public.orders, public.order_items, public.enquiries
to authenticated;

-- ======================================================================
-- 8. Triggers: role/status cannot be self-edited; profiles auto-created
-- ======================================================================

-- Guard: a non-staff user may not change their own role, account_status, or
-- active flag. A staff user may approve/suspend customers but may NOT change
-- any account's role through the app (role changes go through the dashboard).
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Trusted context (Supabase dashboard SQL / service role): there is no
  -- end-user session, so staff setup and promotions are allowed here.
  if auth.uid() is null then
    return new;
  end if;
  -- No signed-in user changes any role; role changes happen only in the dashboard.
  if new.role is distinct from old.role then
    raise exception 'permission denied: roles can only be changed in the Supabase dashboard';
  end if;
  if public.is_staff() then
    return new; -- staff may approve/suspend customers
  end if;
  if new.account_status is distinct from old.account_status
     or new.active is distinct from old.active
     or new.customer_group_id is distinct from old.customer_group_id
  then
    raise exception 'permission denied: privileged profile fields cannot be changed';
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- Signup trigger: every new auth user gets a customer profile (never admin),
-- starting as pending until staff approve them.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, role, active, account_status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', ''),
    'customer',
    true,
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ======================================================================
-- 9. Single settings row (empty defaults; real values imported in step 5)
-- ======================================================================
insert into public.store_settings (id) values (1) on conflict (id) do nothing;
