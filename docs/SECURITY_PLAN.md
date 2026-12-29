# Luma — making the app safe for real use (plan)

Current state (the problem): the whole store lives in ONE row of `public.luma_store`
(jsonb) with RLS policies that allow `anon` to read AND write everything. Anyone with
the app URL can read cost prices, change products, edit orders, delete users. The login
is local-only: plaintext passwords in the browser, demo-account buttons, roles editable
from the client. That is a demo, not a store.

Goal: real accounts, per-table data, prices and permissions enforced by the database.
Budget stays $0 (Supabase free tier + static hosting). No new features, no UI redesign.

## Target tables (public schema)

| table | purpose | notes |
|---|---|---|
| `profiles` | one row per auth user: name, role, account_status, customer_group_id, company | `role` in `('admin','sales','customer')`, default `'customer'`. `id` = `auth.users.id`. Created by a trigger on signup. |
| `categories` | category tree | `parent_id`, `sort_order`, `active` |
| `products` | product rows | **no cost column here or in variants — see "cost prices" below** |
| `product_variants` | variant rows: sku, prices, stock, pack, moq | selling prices only; cost lives in `product_costs` |
| `product_costs` | purchase cost (USD cents) per variant | staff-only read; never granted to `anon` |
| `customer_groups` | group names/active | staff-managed, readable by authenticated |
| `price_rules` | wholesale/group/customer pricing rules | staff-managed; needed by the server to price orders |
| `store_settings` | single row: store identity, shipping, exchange rate, announcements | public read for storefront fields; staff write |
| `orders` | one row per order, totals snapshot, status, address, sales fields | customer reads own; staff reads all |
| `order_items` | one row per line: product/variant names, sku, unit price, qty, line total, tier, currency, exchange rate | snapshot, written by the order function only |
| `enquiries` | product questions/feedback | insert by anyone; staff reads all; customer reads own |

`favorites` and `cart` stay on the device (localStorage) — they are not personal data
that needs the server.

## Row Level Security (who can do what)

Helper: `is_staff()` = `security definer` function that returns true when the caller's
`profiles.role` is `admin` or `sales`, and the account is active.

**Visitors (`anon`)**
- `products`, `product_variants`, `categories`, `store_settings` (public columns): SELECT only.
- Cost prices: **never** readable. Enforced at the database, not the UI — see below.
- `orders`, `order_items`, `profiles`, `enquiries`: no access at all.
- No INSERT/UPDATE/DELETE on any table.

**Signed-in customers (`authenticated`, role `customer`)**
- Everything visitors can read, plus:
- `profiles`: SELECT own row. UPDATE own row **except** `role` and `account_status`.
- `orders` / `order_items`: SELECT only where the order belongs to them.
  Insert only through the order function (step 4), never a raw table insert.
- `orders` UPDATE: own order, only while `created_at` is under 24h old, and only the
  customer-changeable fields (items are handled through the same function in step 4).
- `enquiries`: INSERT own; SELECT own.
- Wholesale pricing rules are evaluated on the server, so customers never need to read
  `price_rules` directly.

**Staff (`is_staff()`)**
- Full SELECT/INSERT/UPDATE/DELETE on products, variants, costs, categories, groups,
  price rules, settings, enquiries.
- Full SELECT/UPDATE on all orders and order items (the existing sales workflow).
- `profiles`: SELECT all; UPDATE customers' status (approve/reject/suspend) but cannot
  self-promote (role changes are done in the Supabase dashboard only).

**Always**
- RLS enabled on every table. No `using (true)` write policy anywhere.
- `anon` and `authenticated` never hold `service_role`; the secret key never ships.

## Keep cost prices secret (the subtle part)

RLS filters rows, not columns, so `grant select on products` would leak cost if cost
were a column there. Two stacked measures:
1. **Cost lives in its own table** (`product_costs`, keyed by variant) with a staff-only
   SELECT policy. Storefront shop queries never need it, so `anon` literally has no
   privilege on that table.
2. **Column-level grants** on `product_variants`/`products` for `anon` — only the
   public columns are granted. A verification query as `anon` must fail on cost columns.

## Removing the demo login (step 3)

- Supabase Auth email/password replaces the local login.
- Delete: demo-account buttons, the seed `users` list with plaintext passwords, the
  localStorage `luma.session.v1` session, `store.login` / `registerCustomer`.
- `profiles.role` comes from the signup trigger (always `customer`). A customer cannot
  raise their own role — column grant and a trigger guard both block it.
- Demo accounts are not converted: staff accounts are created once in the Supabase
  dashboard (or with a one-off admin script) and their `profiles.role` set there.
  Customers sign up fresh.
- `account_status` starts `pending`; staff approve. The existing wholesale-eligibility
  check keeps working off `profiles.account_status`.

## Ordering through the server (step 4)

- One `security definer` RPC, e.g. `place_order(address jsonb, items jsonb)`:
  - takes only variant ids and quantities — never prices;
  - resolves the price from `price_rules` + `profiles` (customer/group/default) and
    the quantity (MOQ, pack size) **inside the function**;
  - rejects quantities that break MOQ/pack/stock, and inactive products;
  - writes `orders` + `order_items` with the price snapshot and the current
    `store_settings.exchange_rate`;
  - returns the created order.
- The client keeps its cart for UI, but the totals it shows are only a preview; the
  stored order is the server's numbers.
- `orders` and `order_items` have no customer INSERT policy — the function is the only
  write path.

## Moving data and retiring the old row (steps 5–6)

- One-time SQL import that reads the existing `luma_store` jsonb row and inserts it into
  the new tables (products, variants, categories, orders, items, enquiries, rules,
  groups, settings) — all current live data preserved, prices already in SYP.
- The app switches to the new tables. Realtime subscriptions move from `luma_store` to
  the tables that need live updates (orders, products/stock, settings).
- Final step: `drop table public.luma_store` — the old public-read/write policies go
  with it.

## Verification for every step

- `npm test` and `npm run build` after each step.
- Database checks run as an **anonymous** client and as a signed-in customer — not only
  in the dashboard, which bypasses RLS:
  - anon SELECT on `product_costs` → permission denied / 0 rows;
  - anon UPDATE on `products` → 0 rows changed;
  - customer A SELECT `orders` → only A's rows;
  - customer A UPDATE own `profiles.role` → rejected;
  - customer A call `place_order` with a forged price → price ignored, server price used.
- "Secure" is only claimed after those anonymous/other-customer tests pass.

## Order of work (one step per turn, with your OK between steps)

1. This plan.
2. Tables + RLS + column grants (+ a small `docs/SUPABASE_SECURITY.sql`).
3. Supabase Auth, demo login removed, roles locked down.
4. Server-side `place_order`.
5. App switched to the new tables, live data imported.
6. `luma_store` dropped.

Do not deploy any of this to the public site until you say so.
