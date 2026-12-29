-- Step 4: server-side pricing and order placement.
--
-- place_order(address, items) is the ONLY way a customer can create an order.
-- It takes variant ids and quantities only — never prices — and resolves the
-- unit price from price_rules + the caller's profile, then writes the orders and
-- order_items rows with a price and exchange-rate snapshot.
--
-- Mirrors src/data/pricing.ts exactly:
--   priority customer > group > default;
--   within a tier: most specific (variant > product > all), then highest min_qty;
--   dates inclusive; inactive groups/rules never apply;
--   fallback: default_wholesale_pct off sale/retail price (never full retail).
--
-- Re-runnable.

-- Order number sequence (existing demo orders were LM-1000..LM-1018).
create sequence if not exists public.order_number_seq start with 2000;

-- ---------------------------------------------------------------------
-- Internal price resolver. Same precedence as the client resolver.
-- Returns the unit price plus the tier label to snapshot on the order line.
-- Not granted to anon/authenticated: only place_order (definer) calls it.
-- ---------------------------------------------------------------------
create or replace function public.resolve_unit_price(
  p_variant_id text,
  p_product_id text,
  p_quantity integer,
  p_customer_id uuid
)
returns table (unit_price bigint, tier_label text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v record;
  base bigint;
  gid text;
  grp_active boolean;
  rule record;
  pct numeric;
  found_rule boolean;
begin
  select * into v from public.product_variants where id = p_variant_id;
  if not found then
    raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0002';
  end if;

  base := coalesce(v.sale_price, v.retail_price);

  -- Caller's customer group (inactive groups never confer group pricing).
  select p.customer_group_id into gid from public.profiles p where p.id = p_customer_id;
  grp_active := false;
  if gid is not null then
    select g.active into grp_active from public.customer_groups g where g.id = gid;
    if grp_active is null then grp_active := false; end if;
  end if;

  -- Try tiers in priority order.
  for i in 1..3 loop
    found_rule := false;

    select r.* into rule
    from public.price_rules r
    where r.active
      and (
        (i = 1 and r.scope = 'customer' and r.scope_id = p_customer_id::text)
        or (i = 2 and r.scope = 'group' and grp_active and r.scope_id = gid)
        or (i = 3 and r.scope = 'default')
      )
      and (r.valid_from is null or current_date >= r.valid_from)
      and (r.valid_to is null or current_date <= r.valid_to)
      and p_quantity >= r.min_qty
      and (r.product_id is null or r.product_id = p_product_id)
      and (r.variant_id is null or r.variant_id = p_variant_id)
    order by
      (case when r.variant_id is not null then 3 when r.product_id is not null then 2 else 1 end) desc,
      r.min_qty desc
    limit 1;

    found_rule := found;
    if found_rule then
      if rule.price is not null then
        unit_price := rule.price;
      else
        pct := greatest(0, least(100, coalesce(rule.discount_pct, 0)));
        unit_price := round(base * (1 - pct / 100));
      end if;
      tier_label := coalesce(nullif(rule.note_ar, ''),
        case i when 1 then 'سعر خاص بالعميل' when 2 then 'سعر المجموعة' else 'سعر الجملة' end);
      return next;
      return;
    end if;
  end loop;

  -- Genuine wholesale fallback: default discount off sale/retail, never full retail.
  select coalesce(s.default_wholesale_pct, 10) into pct from public.store_settings s where s.id = 1;
  pct := greatest(0, least(100, coalesce(pct, 10)));
  unit_price := round(base * (1 - pct / 100));
  tier_label := 'سعر الجملة الافتراضي';
  return next;
end;
$$;

revoke all on function public.resolve_unit_price(text, text, integer, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- place_order: create an order for the signed-in, approved customer.
-- p_address: jsonb of ShippingAddress fields.
-- p_items:   jsonb array of { variant_id, quantity }.
-- ---------------------------------------------------------------------
create or replace function public.place_order(p_address jsonb, p_items jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  prof record;
  st record;
  item jsonb;
  v record;
  qty integer;
  moq integer;
  pack integer;
  stock integer;
  pr record;
  line_total bigint;
  subtotal bigint := 0;
  ship_fee bigint;
  total bigint;
  new_order public.orders;
  created_items jsonb := '[]'::jsonb;
  order_num text;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select * into prof from public.profiles where id = uid;
  if not found or not prof.active or prof.role <> 'customer' or prof.account_status <> 'active' then
    raise exception 'NOT_ELIGIBLE' using errcode = 'P0001';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_ORDER' using errcode = 'P0001';
  end if;

  select * into st from public.store_settings where id = 1;

  -- First pass: validate every line and price it on the server.
  for item in select jsonb_array_elements(p_items)
  loop
    select pv.*, p.is_active as product_active, p.name_ar as product_name_ar
      into v
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = item->>'variant_id';

    if not found then
      raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0002';
    end if;
    if not v.product_active then
      raise exception 'PRODUCT_INACTIVE' using errcode = 'P0001';
    end if;

    qty := coalesce((item->>'quantity')::integer, 0);
    moq := greatest(1, coalesce(v.moq, 1));
    pack := greatest(1, coalesce(v.pack_size, 1));
    stock := greatest(0, coalesce(v.stock, 0));

    if qty <= 0 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    -- Mirrors checkQuantity(): a short-stock exception is allowed only for the
    -- exact remaining stock when stock is below MOQ.
    if stock > 0 and stock < moq then
      if qty <> stock then
        raise exception 'QUANTITY_INVALID' using errcode = 'P0001';
      end if;
    else
      if qty < moq then raise exception 'BELOW_MOQ' using errcode = 'P0001'; end if;
      if pack > 1 and (qty % pack) <> 0 then raise exception 'PACK_MULTIPLE' using errcode = 'P0001'; end if;
      if qty > stock then raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001'; end if;
    end if;

    select * into pr from public.resolve_unit_price(v.id, v.product_id, qty, uid);
    line_total := pr.unit_price * qty;
    subtotal := subtotal + line_total;

    created_items := created_items || jsonb_build_object(
      'product_id', v.product_id,
      'variant_id', v.id,
      'product_name_ar', v.product_name_ar,
      'variant_name_ar', v.name_ar,
      'unit_price', pr.unit_price,
      'quantity', qty,
      'line_total', line_total,
      'sku', v.sku,
      'price_tier', pr.tier_label
    );
  end loop;

  if subtotal >= coalesce(st.free_shipping_over, 0) then
    ship_fee := 0;
  else
    ship_fee := coalesce(st.default_shipping_fee, 0);
  end if;
  total := subtotal + ship_fee;

  order_num := 'LM-' || nextval('public.order_number_seq');

  insert into public.orders (
    order_number, customer_id, customer_name, customer_phone,
    subtotal, shipping_fee, discount, total, status, payment_method,
    address, notes
  ) values (
    order_num, uid,
    coalesce(p_address->>'fullName', ''),
    coalesce(p_address->>'phone', ''),
    subtotal, ship_fee, 0, total, 'new', 'pending',
    coalesce(p_address, '{}'::jsonb),
    coalesce(p_address->>'notes', '')
  )
  returning * into new_order;

  insert into public.order_items (
    order_id, product_id, variant_id, product_name_ar, variant_name_ar,
    unit_price, quantity, line_total, sku, price_tier, currency, exchange_rate
  )
  select
    new_order.id,
    it->>'product_id', it->>'variant_id', it->>'product_name_ar', it->>'variant_name_ar',
    (it->>'unit_price')::bigint, (it->>'quantity')::integer, (it->>'line_total')::bigint,
    it->>'sku', it->>'price_tier', 'SYP', coalesce(st.exchange_rate, 15000)
  from jsonb_array_elements(created_items) it;

  return new_order;
end;
$$;

revoke all on function public.place_order(jsonb, jsonb) from public, anon;
grant execute on function public.place_order(jsonb, jsonb) to authenticated;
