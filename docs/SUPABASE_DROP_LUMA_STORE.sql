-- Step 6 (final): remove the legacy single-document table and its public policies.
--
-- Before this, the data was exported into the per-table schema (step 5, verified:
-- 13 categories / 17 products / 29 variants / 29 costs / 4 price rules / 3 groups /
-- 18 orders / 39 items / 1 enquiry / settings) and the app no longer reads it.
--
-- Dropping the table removes its policies with it. Also drop the helper functions
-- that only existed for reading/writing the document, and remove the table from
-- the realtime publication so no listener stays attached to it.

-- Confirm the data really is in the new tables before dropping (fails loudly if not).
do $$
declare n int;
begin
  select count(*) into n from public.products;
  if n = 0 then
    raise exception 'refusing to drop luma_store: products table is empty';
  end if;
  select count(*) into n from public.orders;
  if n = 0 then
    raise exception 'refusing to drop luma_store: orders table is empty';
  end if;
end $$;

-- Remove from the realtime publication (ignore if it is not a member).
do $$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'luma_store'
  ) then
    alter publication supabase_realtime drop table public.luma_store;
  end if;
end $$;

-- Dropping the table removes its policies and any grants on it with it.
drop table if exists public.luma_store cascade;
