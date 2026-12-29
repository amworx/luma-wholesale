-- Currency redenomination + FX rate fix (2026-12-29).
--
-- Syria redenominated the Syrian pound: two zeros were removed, so 15,000 old
-- pounds became 150 new pounds. The Central Bank bulletin of 22/12/2026 quotes
-- the US dollar at 134.00 buy / 135.00 sell new pounds.
--
-- All stored selling amounts are still in OLD pounds (they were seeded at a
-- 15,000 rate). This migration:
--   1. Divides every SYP amount by 100 (the redenomination).
--   2. Sets store_settings.exchange_rate to 135 (the official sell rate).
--   3. Recomputes each order's line totals / subtotal / total from the new
--      unit prices so the arithmetic stays consistent to the pound.
--   4. Rewrites the announcement that mentioned the old free-shipping threshold.
--
-- Re-runnable: guarded by a marker row in store_settings (fx_redenominated).
-- USD costs (product_costs.cost_cents) are untouched.

begin;

alter table public.store_settings add column if not exists fx_redenominated boolean not null default false;

do $$
declare
  rate_new int := 135;
  o record;
  lit record;
  new_sub bigint;
  new_ship bigint;
begin
  if (select fx_redenominated from public.store_settings where id = 1) then
    raise notice 'already redenominated; nothing to do';
    return;
  end if;

  -- 1. Prices and shipping on the catalog.
  update public.products p set
    shipping_fee = round(p.shipping_fee / 100.0)::bigint,
    free_shipping_over = case when p.free_shipping_over is null then null
                              else round(p.free_shipping_over / 100.0)::bigint end;

  update public.product_variants v set
    retail_price = round(v.retail_price / 100.0)::bigint,
    sale_price = case when v.sale_price is null then null
                      else round(v.sale_price / 100.0)::bigint end;

  update public.price_rules r set
    price = case when r.price is null then null else round(r.price / 100.0)::bigint end;

  -- 2. Store settings: shipping + the new official rate.
  update public.store_settings s set
    default_shipping_fee = round(s.default_shipping_fee / 100.0)::bigint,
    free_shipping_over = round(s.free_shipping_over / 100.0)::bigint,
    exchange_rate = rate_new,
    announcements_ar = (
      select coalesce(jsonb_agg(
        to_jsonb(replace(replace(a, '١٬٥٠٠٬٠٠٠', '١٥٬٠٠٠'), '1,500,000', '15,000'))
      ), '[]'::jsonb)
      from jsonb_array_elements_text(s.announcements_ar) a
    ),
    fx_redenominated = true
  where s.id = 1;

  -- 3. Orders: unit prices first, then line totals, then the order totals.
  for lit in select * from public.order_items loop
    update public.order_items set
      unit_price = round(unit_price / 100.0)::bigint,
      line_total = round(unit_price / 100.0)::bigint * quantity
    where id = lit.id;
  end loop;

  for o in select * from public.orders loop
    select coalesce(sum(oi.line_total), 0) into new_sub
      from public.order_items oi where oi.order_id = o.id;
    new_ship := round(o.shipping_fee / 100.0)::bigint;

    update public.orders set
      subtotal = new_sub,
      shipping_fee = new_ship,
      discount = round(o.discount / 100.0)::bigint,
      total = new_sub + new_ship - round(o.discount / 100.0)::bigint,
      quoted_total = case when o.quoted_total is null then null
                          else round(o.quoted_total / 100.0)::bigint end
    where id = o.id;
  end loop;
end $$;

commit;
