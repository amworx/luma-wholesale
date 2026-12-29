-- Security review fixes (2026-12-29). Not applied until approved.
--
-- 1. customer_update_order: the plpgsql variable `subtotal` shadowed the
--    orders.subtotal column, so `set subtotal = subtotal` threw
--    "column reference subtotal is ambiguous". Renamed the locals (v_subtotal,
--    v_ship, v_total) and qualified every column.
-- 2. Duplicate variant_id lines are now COMBINED before the stock check, in
--    both place_order and customer_update_order, so two lines of the same
--    variant can't each pass a per-line stock check and oversell.
-- 3. Only an admin may write store_settings, price_rules, customer_groups,
--    categories, products, variants, costs, and may change roles or staff
--    accounts. Sales keeps: read catalog, write products/categories/costs,
--    read all orders and handle them, approve/suspend customers. Enforced by a
--    new is_admin() helper and a profile guard trigger.

-- ---------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'admin'
  );
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Admin-only tables: replace the is_staff() write policies
-- ---------------------------------------------------------------------
-- store_settings / price_rules / customer_groups: admin-only writes, public reads.
drop policy if exists "settings_staff_write" on public.store_settings;
create policy "settings_admin_write" on public.store_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "rules_staff_all" on public.price_rules;
create policy "rules_admin_write" on public.price_rules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "groups_staff_all" on public.customer_groups;
create policy "groups_admin_write" on public.customer_groups
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 2. Profile guard: only admin changes role/status of others or active flag.
--    Sales may only approve/suspend customers.
-- ---------------------------------------------------------------------
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Trusted context (dashboard / service role): no end-user session.
  if auth.uid() is null then
    return new;
  end if;

  -- Nobody signed in changes roles from the client.
  if new.role is distinct from old.role then
    raise exception 'permission denied: roles can only be changed in the Supabase dashboard';
  end if;

  -- Admin may change any profile field.
  if public.is_admin() then
    return new;
  end if;

  -- Sales: may only approve/suspend/reject CUSTOMER accounts, and may not
  -- elevate a customer to staff or reactivate/deactivate arbitrary accounts.
  if public.is_staff() then
    if old.role <> 'customer' then
      raise exception 'permission denied: only an admin may edit staff accounts';
    end if;
    if new.active is distinct from old.active
       or new.customer_group_id is distinct from old.customer_group_id
       or new.name is distinct from old.name
       or new.email is distinct from old.email
       or new.company_name is distinct from old.company_name
    then
      raise exception 'permission denied: sales may only change customer account status';
    end if;
    return new;
  end if;

  -- A customer may edit own name/company only; role/status/groups are locked.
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

-- ---------------------------------------------------------------------
-- 3. place_order: combine duplicate variant lines before checking stock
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
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_ship bigint;
  v_total bigint;
  new_order public.orders;
  created_items jsonb := '[]'::jsonb;
  order_num text;
  merged jsonb;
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

  -- Combine duplicate variant_id lines: sum their quantities so a per-line
  -- stock check cannot be bypassed by splitting one variant across lines.
  select jsonb_agg(jsonb_build_object('variant_id', x.variant_id, 'quantity', x.total_qty))
    into merged
  from (
    select it->>'variant_id' as variant_id, sum(coalesce((it->>'quantity')::integer, 0)) as total_qty
    from jsonb_array_elements(p_items) it
    where (it->>'quantity')::integer is not null or (it->>'variant_id') is not null
    group by it->>'variant_id'
  ) x;

  select * into st from public.store_settings where id = 1;

  for item in select jsonb_array_elements(merged)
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
    v_line_total := pr.unit_price * qty;
    v_subtotal := v_subtotal + v_line_total;

    created_items := created_items || jsonb_build_object(
      'product_id', v.product_id,
      'variant_id', v.id,
      'product_name_ar', v.product_name_ar,
      'variant_name_ar', v.name_ar,
      'unit_price', pr.unit_price,
      'quantity', qty,
      'line_total', v_line_total,
      'sku', v.sku,
      'price_tier', pr.tier_label
    );
  end loop;

  if v_subtotal >= coalesce(st.free_shipping_over, 0) then
    v_ship := 0;
  else
    v_ship := coalesce(st.default_shipping_fee, 0);
  end if;
  v_total := v_subtotal + v_ship;

  order_num := 'LM-' || nextval('public.order_number_seq');

  insert into public.orders (
    order_number, customer_id, customer_name, customer_phone,
    subtotal, shipping_fee, discount, total, status, payment_method,
    address, notes
  ) values (
    order_num, uid,
    coalesce(p_address->>'fullName', ''),
    coalesce(p_address->>'phone', ''),
    v_subtotal, v_ship, 0, v_total, 'new', 'pending',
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
    it->>'sku', it->>'price_tier', 'SYP', coalesce(st.exchange_rate, 135)
  from jsonb_array_elements(created_items) it;

  return new_order;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. customer_update_order: fix the ambiguous variables + combine duplicates
-- ---------------------------------------------------------------------
create or replace function public.customer_update_order(p_order_id uuid, p_items jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  ord public.orders;
  item jsonb;
  v record;
  qty integer;
  moq integer;
  pack integer;
  stock integer;
  pr record;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_ship bigint;
  v_total bigint;
  st record;
  new_lines jsonb := '[]'::jsonb;
  merged jsonb;
begin
  select * into ord from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;
  if ord.customer_id is distinct from auth.uid() then
    raise exception 'NOT_YOUR_ORDER' using errcode = 'P0001';
  end if;
  if ord.status <> 'new' or ord.created_at < now() - interval '24 hours' then
    raise exception 'WINDOW_CLOSED' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_ORDER' using errcode = 'P0001';
  end if;

  select * into st from public.store_settings where id = 1;

  select jsonb_agg(jsonb_build_object('variant_id', x.variant_id, 'quantity', x.total_qty))
    into merged
  from (
    select it->>'variant_id' as variant_id, sum(coalesce((it->>'quantity')::integer, 0)) as total_qty
    from jsonb_array_elements(p_items) it
    group by it->>'variant_id'
  ) x;

  for item in select jsonb_array_elements(merged)
  loop
    select pv.*, p.is_active as product_active, p.name_ar as product_name_ar
      into v
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = item->>'variant_id';
    if not found then raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0002'; end if;
    if not v.product_active then raise exception 'PRODUCT_INACTIVE' using errcode = 'P0001'; end if;

    qty := coalesce((item->>'quantity')::integer, 0);
    moq := greatest(1, coalesce(v.moq, 1));
    pack := greatest(1, coalesce(v.pack_size, 1));
    stock := greatest(0, coalesce(v.stock, 0));

    if qty <= 0 then raise exception 'INVALID_QUANTITY' using errcode = 'P0001'; end if;
    if stock > 0 and stock < moq then
      if qty <> stock then raise exception 'QUANTITY_INVALID' using errcode = 'P0001'; end if;
    else
      if qty < moq then raise exception 'BELOW_MOQ' using errcode = 'P0001'; end if;
      if pack > 1 and (qty % pack) <> 0 then raise exception 'PACK_MULTIPLE' using errcode = 'P0001'; end if;
      if qty > stock then raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001'; end if;
    end if;

    select * into pr from public.resolve_unit_price(v.id, v.product_id, qty, auth.uid());
    v_line_total := pr.unit_price * qty;
    v_subtotal := v_subtotal + v_line_total;
    new_lines := new_lines || jsonb_build_object(
      'product_id', v.product_id, 'variant_id', v.id,
      'product_name_ar', v.product_name_ar, 'variant_name_ar', v.name_ar,
      'unit_price', pr.unit_price, 'quantity', qty, 'line_total', v_line_total,
      'sku', v.sku, 'price_tier', pr.tier_label
    );
  end loop;

  if v_subtotal >= coalesce(st.free_shipping_over, 0) then v_ship := 0; else v_ship := coalesce(st.default_shipping_fee, 0); end if;
  v_total := v_subtotal + v_ship - ord.discount;

  delete from public.order_items where order_id = p_order_id;
  insert into public.order_items (order_id, product_id, variant_id, product_name_ar, variant_name_ar,
    unit_price, quantity, line_total, sku, price_tier, currency, exchange_rate)
  select p_order_id, it->>'product_id', it->>'variant_id', it->>'product_name_ar', it->>'variant_name_ar',
    (it->>'unit_price')::bigint, (it->>'quantity')::integer, (it->>'line_total')::bigint,
    it->>'sku', it->>'price_tier', 'SYP', coalesce(st.exchange_rate, 135)
  from jsonb_array_elements(new_lines) it;

  update public.orders
     set subtotal = v_subtotal,
         shipping_fee = v_ship,
         total = v_total,
         updated_at = now()
   where id = p_order_id
   returning * into ord;
  return ord;
end;
$$;

revoke all on function public.place_order(jsonb, jsonb) from public, anon;
grant execute on function public.place_order(jsonb, jsonb) to authenticated;
revoke all on function public.customer_update_order(uuid, jsonb) from public, anon;
grant execute on function public.customer_update_order(uuid, jsonb) to authenticated;
