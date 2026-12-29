-- Step 5 follow-ups: the app now reads catalog/pricing directly, and a customer
-- must be able to cancel or edit their own order inside the 24h window without
-- gaining a general UPDATE grant on orders (prices stay server-owned).

-- 1. Pricing rules a customer may read: default-scope rules (public wholesale
--    tiers) plus the rules that target their own group or their own account.
--    Cost prices remain secret; this reveals no other customer's pricing.
drop policy if exists "rules_public_default_read" on public.price_rules;
create policy "rules_public_default_read" on public.price_rules
  for select to anon, authenticated using (scope = 'default');

drop policy if exists "rules_own_read" on public.price_rules;
create policy "rules_own_read" on public.price_rules
  for select to authenticated
  using (
    (scope = 'group' and scope_id in (
        select p.customer_group_id from public.profiles p where p.id = auth.uid() and p.customer_group_id is not null
      ))
    or (scope = 'customer' and scope_id = auth.uid()::text)
  );

grant select on public.price_rules to anon, authenticated;

-- 2. A visitor may send a product enquiry without an account (customer_id null).
drop policy if exists "enquiries_insert_any" on public.enquiries;
create policy "enquiries_insert_any" on public.enquiries
  for insert to anon, authenticated
  with check (customer_id is null or customer_id = auth.uid());

grant select, insert on public.enquiries to anon;
grant usage, select on all sequences in schema public to anon, authenticated;

-- 3. Customer self-service on their own order, inside 24h, status 'new'.
--    The order total is recomputed here from the current server prices.

create or replace function public.customer_cancel_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  ord public.orders;
begin
  select * into ord from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;
  if ord.customer_id is distinct from auth.uid() then
    raise exception 'NOT_YOUR_ORDER' using errcode = 'P0001';
  end if;
  if ord.status <> 'new' or ord.created_at < now() - interval '24 hours' then
    raise exception 'WINDOW_CLOSED' using errcode = 'P0001';
  end if;

  update public.orders
     set status = 'cancelled', updated_at = now()
   where id = p_order_id
   returning * into ord;
  return ord;
end;
$$;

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
  pr record;
  line_total bigint;
  subtotal bigint := 0;
  ship_fee bigint;
  st record;
  new_lines jsonb := '[]'::jsonb;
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

  for item in select jsonb_array_elements(p_items)
  loop
    select pv.*, p.is_active as product_active, p.name_ar as product_name_ar
      into v
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = item->>'variant_id';
    if not found then raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0002'; end if;
    if not v.product_active then raise exception 'PRODUCT_INACTIVE' using errcode = 'P0001'; end if;

    qty := coalesce((item->>'quantity')::integer, 0);
    if qty <= 0 then raise exception 'INVALID_QUANTITY' using errcode = 'P0001'; end if;
    if greatest(0, coalesce(v.stock,0)) > 0 and greatest(0, coalesce(v.stock,0)) < greatest(1, coalesce(v.moq,1)) then
      if qty <> greatest(0, coalesce(v.stock,0)) then raise exception 'QUANTITY_INVALID' using errcode = 'P0001'; end if;
    else
      if qty < greatest(1, coalesce(v.moq,1)) then raise exception 'BELOW_MOQ' using errcode = 'P0001'; end if;
      if greatest(1, coalesce(v.pack_size,1)) > 1 and (qty % greatest(1, coalesce(v.pack_size,1))) <> 0 then
        raise exception 'PACK_MULTIPLE' using errcode = 'P0001';
      end if;
      if qty > greatest(0, coalesce(v.stock,0)) then raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001'; end if;
    end if;

    select * into pr from public.resolve_unit_price(v.id, v.product_id, qty, auth.uid());
    line_total := pr.unit_price * qty;
    subtotal := subtotal + line_total;
    new_lines := new_lines || jsonb_build_object(
      'product_id', v.product_id, 'variant_id', v.id,
      'product_name_ar', v.product_name_ar, 'variant_name_ar', v.name_ar,
      'unit_price', pr.unit_price, 'quantity', qty, 'line_total', line_total,
      'sku', v.sku, 'price_tier', pr.tier_label
    );
  end loop;

  if subtotal >= coalesce(st.free_shipping_over, 0) then ship_fee := 0; else ship_fee := coalesce(st.default_shipping_fee, 0); end if;

  delete from public.order_items where order_id = p_order_id;
  insert into public.order_items (order_id, product_id, variant_id, product_name_ar, variant_name_ar,
    unit_price, quantity, line_total, sku, price_tier, currency, exchange_rate)
  select p_order_id, it->>'product_id', it->>'variant_id', it->>'product_name_ar', it->>'variant_name_ar',
    (it->>'unit_price')::bigint, (it->>'quantity')::integer, (it->>'line_total')::bigint,
    it->>'sku', it->>'price_tier', 'SYP', coalesce(st.exchange_rate, 15000)
  from jsonb_array_elements(new_lines) it;

  update public.orders
     set subtotal = subtotal, shipping_fee = ship_fee, total = subtotal + ship_fee - discount, updated_at = now()
   where id = p_order_id
   returning * into ord;
  return ord;
end;
$$;

revoke all on function public.customer_cancel_order(uuid) from public, anon;
revoke all on function public.customer_update_order(uuid, jsonb) from public, anon;
grant execute on function public.customer_cancel_order(uuid) to authenticated;
grant execute on function public.customer_update_order(uuid, jsonb) to authenticated;
