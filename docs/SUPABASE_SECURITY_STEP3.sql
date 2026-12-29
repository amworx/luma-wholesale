-- Step 3 follow-up: profiles.email so staff can see and manage customer accounts.
-- (Email is otherwise only in auth.users.) Populated by the signup trigger.
alter table public.profiles add column if not exists email text not null default '';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, email, role, active, account_status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', ''),
    coalesce(new.email, ''),
    'customer',
    true,
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Backfill any profiles created before the column existed.
update public.profiles p
set email = coalesce(u.email, '')
from auth.users u
where u.id = p.id and (p.email is null or p.email = '');

-- Recreate the signup trigger so it uses the updated function.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
