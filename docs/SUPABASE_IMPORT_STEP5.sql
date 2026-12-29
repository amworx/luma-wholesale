-- Step 5: import the live luma_store jsonb document into the per-table schema.
--
-- Read-only on the source (luma_store is left intact until step 6). Re-runnable:
-- everything upserts on its id, so running it twice is harmless.
--
-- Demo account rows from the old document are NOT imported as auth users
-- (no passwords are carried over). Orders keep customer_name/customer_phone;
-- customer_id is nulled unless it matches a real profile uuid.

begin;

-- 1. customer_groups
insert into public.customer_groups (id, name_ar, description_ar, active)
select g->>'id', coalesce(g->>'nameAr',''), coalesce(g->>'descriptionAr',''), coalesce((g->>'active')::boolean, true)
from public.luma_store, jsonb_array_elements(data->'customerGroups') g
on conflict (id) do update set name_ar = excluded.name_ar, description_ar = excluded.description_ar, active = excluded.active;

-- 2. categories (parents first, so the FK resolves)
insert into public.categories (id, name_ar, name_en, description_ar, icon, color, active, sort_order, parent_id)
select c->>'id', coalesce(c->>'nameAr',''), coalesce(c->>'nameEn',''), coalesce(c->>'descriptionAr',''),
       coalesce(c->>'icon','Sparkles'), coalesce(c->>'color','#b3123f'),
       coalesce((c->>'active')::boolean, true), coalesce((c->>'sortOrder')::integer, 0), null
from public.luma_store, jsonb_array_elements(data->'categories') c
on conflict (id) do update set name_ar = excluded.name_ar, name_en = excluded.name_en,
  description_ar = excluded.description_ar, icon = excluded.icon, color = excluded.color,
  active = excluded.active, sort_order = excluded.sort_order;

update public.categories c
set parent_id = (p->>'parentId')
from public.luma_store, jsonb_array_elements(data->'categories') p
where c.id = p->>'id' and p->>'parentId' is not null
  and exists (select 1 from public.categories x where x.id = p->>'parentId');

-- 3. products
insert into public.products (id, name_ar, name_en, description_ar, short_description_ar, category_id,
  brand, tags, images, shipping, shipping_fee, free_shipping_over, is_featured, is_new, is_active,
  rating, review_count, created_at, updated_at)
select p->>'id', coalesce(p->>'nameAr',''), coalesce(p->>'nameEn',''), coalesce(p->>'descriptionAr',''),
       coalesce(p->>'shortDescriptionAr',''),
       case when exists (select 1 from public.categories c where c.id = p->>'categoryId') then p->>'categoryId' else null end,
       coalesce(p->>'brand',''),
       coalesce((select array_agg(t) from jsonb_array_elements_text(coalesce(p->'tags','[]'::jsonb)) t), '{}'),
       coalesce(p->'images','[]'::jsonb),
       coalesce(p->>'shipping','standard'),
       coalesce((p->>'shippingFee')::bigint, 0),
       case when p->'freeShippingOver' is null or p->'freeShippingOver' = 'null'::jsonb then null else (p->>'freeShippingOver')::bigint end,
       coalesce((p->>'isFeatured')::boolean, false), coalesce((p->>'isNew')::boolean, false),
       coalesce((p->>'isActive')::boolean, true), coalesce((p->>'rating')::numeric(3,2), 5),
       coalesce((p->>'reviewCount')::integer, 0),
       coalesce((p->>'createdAt')::timestamptz, now()), coalesce((p->>'updatedAt')::timestamptz, now())
from public.luma_store, jsonb_array_elements(data->'products') p
on conflict (id) do update set name_ar = excluded.name_ar, name_en = excluded.name_en,
  description_ar = excluded.description_ar, short_description_ar = excluded.short_description_ar,
  category_id = excluded.category_id, brand = excluded.brand, tags = excluded.tags, images = excluded.images,
  shipping = excluded.shipping, shipping_fee = excluded.shipping_fee,
  free_shipping_over = excluded.free_shipping_over, is_featured = excluded.is_featured,
  is_new = excluded.is_new, is_active = excluded.is_active, rating = excluded.rating,
  review_count = excluded.review_count, updated_at = excluded.updated_at;

-- 4. product_variants + product_costs (cost goes only to the staff-only table)
insert into public.product_variants (id, product_id, name_ar, sku, barcode, retail_price, sale_price,
  stock, low_stock_threshold, weight_grams, color_hex, size_label, pack_size, moq)
select v->>'id', p->>'id', coalesce(v->>'nameAr',''), coalesce(v->>'sku',''), coalesce(v->>'barcode',''),
       coalesce((v->>'retailPrice')::bigint, 0),
       case when v->'salePrice' is null or v->'salePrice' = 'null'::jsonb then null else (v->>'salePrice')::bigint end,
       coalesce((v->>'stock')::integer, 0), coalesce((v->>'lowStockThreshold')::integer, 5),
       coalesce((v->>'weightGrams')::integer, 100), nullif(v->>'colorHex',''), nullif(v->>'sizeLabel',''),
       coalesce((v->>'packSize')::integer, 1), coalesce((v->>'moq')::integer, 1)
from public.luma_store, jsonb_array_elements(data->'products') p, jsonb_array_elements(p->'variants') v
on conflict (id) do update set product_id = excluded.product_id, name_ar = excluded.name_ar,
  sku = excluded.sku, barcode = excluded.barcode, retail_price = excluded.retail_price,
  sale_price = excluded.sale_price, stock = excluded.stock, low_stock_threshold = excluded.low_stock_threshold,
  weight_grams = excluded.weight_grams, color_hex = excluded.color_hex, size_label = excluded.size_label,
  pack_size = excluded.pack_size, moq = excluded.moq;

insert into public.product_costs (variant_id, cost_cents, updated_at)
select v->>'id', coalesce((v->>'costPrice')::bigint, 0), now()
from public.luma_store, jsonb_array_elements(data->'products') p, jsonb_array_elements(p->'variants') v
on conflict (variant_id) do update set cost_cents = excluded.cost_cents, updated_at = now();

-- 5. price_rules
insert into public.price_rules (id, scope, scope_id, product_id, variant_id, min_qty, price,
  discount_pct, valid_from, valid_to, active, note_ar)
select r->>'id', coalesce(r->>'scope','default'), nullif(r->>'scopeId',''),
  case when exists (select 1 from public.products p where p.id = r->>'productId') then r->>'productId' else null end,
  case when exists (select 1 from public.product_variants v where v.id = r->>'variantId') then r->>'variantId' else null end,
  coalesce((r->>'minQty')::integer, 1),
  case when r->'price' is null or r->'price' = 'null'::jsonb then null else (r->>'price')::bigint end,
  coalesce((r->>'discountPct')::numeric, 0),
  nullif(substr(coalesce(r->>'validFrom',''),1,10),'')::date,
  nullif(substr(coalesce(r->>'validTo',''),1,10),'')::date,
  coalesce((r->>'active')::boolean, true), coalesce(r->>'noteAr','')
from public.luma_store, jsonb_array_elements(data->'priceRules') r
on conflict (id) do update set scope = excluded.scope, scope_id = excluded.scope_id,
  product_id = excluded.product_id, variant_id = excluded.variant_id, min_qty = excluded.min_qty,
  price = excluded.price, discount_pct = excluded.discount_pct, valid_from = excluded.valid_from,
  valid_to = excluded.valid_to, active = excluded.active, note_ar = excluded.note_ar;

-- 6. store_settings (single row id = 1)
update public.store_settings s set
  store_name_ar = coalesce(ls.data->'settings'->>'storeNameAr', s.store_name_ar),
  store_name_en = coalesce(ls.data->'settings'->>'storeNameEn', s.store_name_en),
  tagline_ar = coalesce(ls.data->'settings'->>'taglineAr', s.tagline_ar),
  currency = 'SYP', currency_symbol = 'ل.س',
  currency_position = coalesce(ls.data->'settings'->>'currencyPosition', s.currency_position),
  exchange_rate = coalesce((ls.data->'settings'->>'exchangeRate')::bigint, s.exchange_rate),
  default_wholesale_pct = coalesce((ls.data->'settings'->>'defaultWholesalePct')::numeric, s.default_wholesale_pct),
  free_shipping_over = coalesce((ls.data->'settings'->>'freeShippingOver')::bigint, s.free_shipping_over),
  default_shipping_fee = coalesce((ls.data->'settings'->>'defaultShippingFee')::bigint, s.default_shipping_fee),
  contact_phone = coalesce(ls.data->'settings'->>'contactPhone', s.contact_phone),
  contact_email = coalesce(ls.data->'settings'->>'contactEmail', s.contact_email),
  address_ar = coalesce(ls.data->'settings'->>'addressAr', s.address_ar),
  instagram = coalesce(ls.data->'settings'->>'instagram', s.instagram),
  whatsapp = coalesce(ls.data->'settings'->>'whatsapp', s.whatsapp),
  maintenance_mode = coalesce((ls.data->'settings'->>'maintenanceMode')::boolean, s.maintenance_mode),
  announcements_ar = coalesce(ls.data->'settings'->'announcementsAr', s.announcements_ar),
  updated_at = now()
from public.luma_store ls
where ls.id = 'main' and s.id = 1;

-- 7. orders (customer_id nulled unless it is a real profile uuid)
insert into public.orders (id, order_number, customer_id, customer_name, customer_phone,
  subtotal, shipping_fee, discount, total, status, payment_method, address,
  handled_by, handling_notes, quoted_total, handled_at, notes, created_at, updated_at)
select
  gen_random_uuid(),
  o->>'orderNumber',
  case when p.id is not null then p.id else null end,
  coalesce(o->>'customerName',''), coalesce(o->>'customerPhone',''),
  coalesce((o->>'subtotal')::bigint, 0), coalesce((o->>'shippingFee')::bigint, 0),
  coalesce((o->>'discount')::bigint, 0), coalesce((o->>'total')::bigint, 0),
  coalesce(o->>'status','new'), coalesce(o->>'paymentMethod','pending'),
  coalesce(o->'address','{}'::jsonb),
  coalesce(o->>'handledBy',''), coalesce(o->>'handlingNotes',''),
  case when o->'quotedTotal' is null or o->'quotedTotal' = 'null'::jsonb then null else (o->>'quotedTotal')::bigint end,
  nullif(substr(coalesce(o->>'handledAt',''),1,19),'')::timestamptz,
  coalesce(o->>'notes',''),
  coalesce((o->>'createdAt')::timestamptz, now()), coalesce((o->>'updatedAt')::timestamptz, now())
from public.luma_store, jsonb_array_elements(data->'orders') o
left join public.profiles p on p.id::text = o->>'customerId'
on conflict (order_number) do nothing;

-- 8. order_items, matched to the order by its order number
insert into public.order_items (order_id, product_id, variant_id, product_name_ar, variant_name_ar,
  image, unit_price, quantity, line_total, sku, price_tier, currency, exchange_rate)
select ord.id, l->>'productId', l->>'variantId', coalesce(l->>'productNameAr',''),
       coalesce(l->>'variantNameAr',''), coalesce(l->>'image',''),
       coalesce((l->>'unitPrice')::bigint, 0), coalesce((l->>'quantity')::integer, 0),
       coalesce((l->>'lineTotal')::bigint, 0), coalesce(l->>'sku',''), coalesce(l->>'priceTier',''),
       'SYP', coalesce((l->>'exchangeRate')::bigint, (select exchange_rate from public.store_settings where id = 1), 15000)
from public.luma_store,
     jsonb_array_elements(data->'orders') o,
     jsonb_array_elements(o->'lines') l,
     public.orders ord
where ord.order_number = o->>'orderNumber'
  and not exists (
    select 1 from public.order_items oi
    where oi.order_id = ord.id and oi.variant_id = l->>'variantId' and oi.unit_price = (l->>'unitPrice')::bigint
  );

-- 9. enquiries
insert into public.enquiries (id, product_id, product_name_ar, customer_id, customer_name,
  customer_phone, type, message, handled, created_at)
select gen_random_uuid(), nullif(e->>'productId',''), coalesce(e->>'productNameAr',''),
  null, coalesce(e->>'customerName',''), coalesce(e->>'customerPhone',''),
  coalesce(e->>'type','info'), coalesce(e->>'message',''),
  coalesce((e->>'handled')::boolean, false), coalesce((e->>'createdAt')::timestamptz, now())
from public.luma_store, jsonb_array_elements(data->'enquiries') e
where not exists (
  select 1 from public.enquiries x where x.message = coalesce(e->>'message','') and x.customer_name = coalesce(e->>'customerName','')
);

-- Order numbers created after this point continue above the imported ones.
select setval('public.order_number_seq',
  greatest(2000, coalesce((select max(substring(order_number from 4)::bigint) from public.orders where order_number like 'LM-%'), 1000) + 1),
  false);

commit;
