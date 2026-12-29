-- Rename the remaining plpgsql locals in place_order so none of them can shadow
-- a table column (the same class of bug that broke customer_update_order's
-- `set subtotal = subtotal`).
--
-- Every local now carries a `v_` prefix (v_uid, v_qty, v_stock, ...), matching
-- the convention customer_update_order uses. Behaviour is unchanged.
--
-- Re-runnable.

create or replace function public.place_order(p_address jsonb, p_items jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof record;
  v_st record;
  v_item jsonb;
  v_var record;
  v_qty integer;
  v_moq integer;
  v_pack integer;
  v_stock integer;
  v_pr record;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_ship bigint;
  v_total bigint;
  v_order public.orders;
  v_created_items jsonb := '[]'::jsonb;
  v_order_num text;
  v_merged jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found or not v_prof.active or v_prof.role <> 'customer' or v_prof.account_status <> 'active' then
    raise exception 'NOT_ELIGIBLE' using errcode = 'P0001';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_ORDER' using errcode = 'P0001';
  end if;

  -- Combine duplicate variant_id lines: sum their quantities so a per-line
  -- stock check cannot be bypassed by splitting one variant across lines.
  select jsonb_agg(jsonb_build_object('variant_id', x.variant_id, 'quantity', x.total_qty))
    into v_merged
  from (
    select it->>'variant_id' as variant_id, sum(coalesce((it->>'quantity')::integer, 0)) as total_qty
    from jsonb_array_elements(p_items) it
    where (it->>'quantity')::integer is not null or (it->>'variant_id') is not null
    group by it->>'variant_id'
  ) x;

  select * into v_st from public.store_settings where id = 1;

  for v_item in select jsonb_array_elements(v_merged)
  loop
    select pv.*, p.is_active as product_active, p.name_ar as product_name_ar
      into v_var
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
     where pv.id = v_item->>'variant_id';
    if not found then
      raise exception 'VARIANT_NOT_FOUND' using errcode = 'P0002';
    end if;
    if not v_var.product_active then
      raise exception 'PRODUCT_INACTIVE' using errcode = 'P0001';
    end if;

    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    v_moq := greatest(1, coalesce(v_var.moq, 1));
    v_pack := greatest(1, coalesce(v_var.pack_size, 1));
    v_stock := greatest(0, coalesce(v_var.stock, 0));

    if v_qty <= 0 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    if v_stock > 0 and v_stock < v_moq then
      if v_qty <> v_stock then
        raise exception 'QUANTITY_INVALID' using errcode = 'P0001';
      end if;
    else
      if v_qty < v_moq then raise exception 'BELOW_MOQ' using errcode = 'P0001'; end if;
      if v_pack > 1 and (v_qty % v_pack) <> 0 then raise exception 'PACK_MULTIPLE' using errcode = 'P0001'; end if;
      if v_qty > v_stock then raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001'; end if;
    end if;

    select * into v_pr from public.resolve_unit_price(v_var.id, v_var.product_id, v_qty, v_uid);
    v_line_total := v_pr.unit_price * v_qty;
    v_subtotal := v_subtotal + v_line_total;

    v_created_items := v_created_items || jsonb_build_object(
      'product_id', v_var.product_id,
      'variant_id', v_var.id,
      'product_name_ar', v_var.product_name_ar,
      'variant_name_ar', v_var.name_ar,
      'unit_price', v_pr.unit_price,
      'quantity', v_qty,
      'line_total', v_line_total,
      'sku', v_var.sku,
      'price_tier', v_pr.tier_label
    );
  end loop;

  if v_subtotal >= coalesce(v_st.free_shipping_over, 0) then
    v_ship := 0;
  else
    v_ship := coalesce(v_st.default_shipping_fee, 0);
  end if;
  v_total := v_subtotal + v_ship;

  v_order_num := 'LM-' || nextval('public.order_number_seq');

  insert into public.orders (
    order_number, customer_id, customer_name, customer_phone,
    subtotal, shipping_fee, discount, total, status, payment_method,
    address, notes
  ) values (
    v_order_num, v_uid,
    coalesce(p_address->>'fullName', ''),
    coalesce(p_address->>'phone', ''),
    v_subtotal, v_ship, 0, v_total, 'new', 'pending',
    coalesce(p_address, '{}'::jsonb),
    coalesce(p_address->>'notes', '')
  )
  returning * into v_order;

  insert into public.order_items (
    order_id, product_id, variant_id, product_name_ar, variant_name_ar,
    unit_price, quantity, line_total, sku, price_tier, currency, exchange_rate
  )
  select
    v_order.id,
    it->>'product_id', it->>'variant_id', it->>'product_name_ar', it->>'variant_name_ar',
    (it->>'unit_price')::bigint, (it->>'quantity')::integer, (it->>'line_total')::bigint,
    it->>'sku', it->>'price_tier', 'SYP', coalesce(v_st.exchange_rate, 135)
  from jsonb_array_elements(v_created_items) it;

  return v_order;
end;
$$;

revoke all on function public.place_order(jsonb, jsonb) from public, anon;
grant execute on function public.place_order(jsonb, jsonb) to authenticated;
