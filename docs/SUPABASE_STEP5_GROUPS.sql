-- Step 5 fix: a signed-in customer needs to read their own customer group
-- (id, name, active) so the cart preview matches the server price resolver.
-- Group rows hold no secrets (a name and an active flag); the pricing rules
-- themselves stay restricted to default/own-group/own-customer by rules_own_read.
drop policy if exists "groups_auth_read" on public.customer_groups;
create policy "groups_auth_read" on public.customer_groups
  for select to authenticated using (true);

grant select on public.customer_groups to authenticated;
