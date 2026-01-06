-- Create trigger function to automatically insert a row into public.profiles
-- whenever a new auth.user is created.

create function if not exists public.handle_new_user()
returns trigger as $$
begin
  -- insert a minimal profile for the new user; ignore if it already exists
  insert into public.profiles (id, email, created_at)
  values (new.id, new.email, now())
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

-- Attach trigger to auth.users table
drop trigger if exists auth_user_created on auth.users;
create trigger auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Backfill existing users that don't yet have a profile row
insert into public.profiles (id, email, created_at)
select u.id, u.email, now()
from auth.users u
where u.id not in (select id from public.profiles);

-- Optional: ensure email updates propagate (if email changes in auth.users)
create function if not exists public.handle_update_user()
returns trigger as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists auth_user_updated on auth.users;
create trigger auth_user_updated
after update on auth.users
for each row execute procedure public.handle_update_user();
