-- Newer Supabase projects no longer give the app's roles access to tables
-- automatically. Row level security (in 0001) still decides which rows each
-- person can see; these grants only let the app ask at all.

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- The edge functions' server account.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- The daily keep-awake ping reads sites without logging in (it gets no rows).
grant select on public.sites to anon;

-- Make sure the first account is an administrator.
insert into public.profiles (id, email, role, site_id)
select u.id, u.email, 'admin', (select id from public.sites order by created_at limit 1)
from auth.users u
where u.created_at = (select min(created_at) from auth.users)
on conflict (id) do update set role = 'admin', active = true;
