-- CXAI Front Desk: database schema, security rules and kiosk functions.
-- Run once in Supabase: SQL editor > New query > paste > Run.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  timezone text not null default 'America/Toronto',
  created_at timestamptz not null default now()
);

-- Portal users and kiosk devices. One row per Supabase auth user.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'reception' check (role in ('admin', 'reception', 'kiosk')),
  site_id uuid references public.sites (id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- People visitors can come to see. Hosts get the arrival email.
create table public.hosts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id),
  full_name text not null,
  email text not null default '',
  job_title text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Notices visitors read at sign-in (Health & Safety, Disclaimer).
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id),
  title text not null,
  body text not null,
  requires_signature boolean not null default false,
  sort_order int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.visits (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id),
  status text not null default 'signed_in' check (status in ('expected', 'signed_in', 'signed_out', 'cancelled')),
  full_name text not null,
  company text not null default '',
  email text not null default '',
  host_id uuid references public.hosts (id) on delete set null,
  car_registration text not null default '',
  photo_path text,
  id_photo_path text,
  signature_path text,
  notices_accepted jsonb not null default '[]'::jsonb,
  expected_at timestamptz,
  signed_in_at timestamptz,
  signed_out_at timestamptz,
  notes text not null default '',
  times_locked boolean not null default false,
  protected boolean not null default false,
  anonymised_at timestamptz,
  source text not null default 'kiosk' check (source in ('kiosk', 'dashboard', 'preregistration')),
  host_notified_at timestamptz,
  visitor_emailed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index visits_site_time on public.visits (site_id, coalesce(signed_in_at, expected_at, created_at) desc);
create index visits_status on public.visits (site_id, status);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  user_email text,
  action text not null,
  entity text not null,
  entity_id uuid,
  description text not null default '',
  changes jsonb
);
create index audit_log_at on public.audit_log (at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.my_site() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select site_id from public.profiles where id = auth.uid()),
    (select id from public.sites order by created_at limit 1)
  )
$$;

create or replace function public.is_staff() returns boolean
language sql stable as $$ select public.my_role() in ('admin', 'reception') $$;

create or replace function public.is_admin() returns boolean
language sql stable as $$ select public.my_role() = 'admin' $$;

-- New auth users get a profile. The very first user becomes the admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  first_user boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, email, full_name, role, site_id)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when first_user then 'admin'
         else coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'reception') end,
    (select id from public.sites order by created_at limit 1)
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Visit rules: locked times, protected records, what reception may change
-- ---------------------------------------------------------------------------

create or replace function public.visits_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r text := public.my_role();
begin
  if tg_op = 'DELETE' then
    if old.protected then
      raise exception 'This visit is protected and cannot be deleted.';
    end if;
    return old;
  end if;

  new.updated_at := now();

  if old.times_locked and new.times_locked then
    if new.signed_in_at is distinct from old.signed_in_at
       or (old.signed_out_at is not null and new.signed_out_at is distinct from old.signed_out_at) then
      raise exception 'Sign-in and sign-out times are locked for this visit.';
    end if;
  end if;

  if old.anonymised_at is not null and new.anonymised_at is null then
    raise exception 'An anonymised visit cannot be restored.';
  end if;

  if r = 'reception' then
    -- Reception can sign people in and out and write notes. Only admins edit the rest.
    if new.full_name is distinct from old.full_name
       or new.company is distinct from old.company
       or new.email is distinct from old.email
       or new.car_registration is distinct from old.car_registration
       or new.times_locked is distinct from old.times_locked
       or new.protected is distinct from old.protected
       or new.anonymised_at is distinct from old.anonymised_at
       or (old.signed_in_at is not null and new.signed_in_at is distinct from old.signed_in_at)
       or (old.signed_out_at is not null and new.signed_out_at is distinct from old.signed_out_at) then
      raise exception 'Only an administrator can edit visit details.';
    end if;
  end if;
  return new;
end $$;

create trigger visits_guard before update or delete on public.visits
  for each row execute function public.visits_guard();

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

create or replace function public.audit_visits() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  mail text := (select email from public.profiles where id = auth.uid());
  who text;
  diff jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'INSERT' then
    who := new.full_name;
    insert into public.audit_log (user_id, user_email, action, entity, entity_id, description)
    values (uid, mail, case new.status when 'expected' then 'pre-registered' else 'signed in' end,
            'visit', new.id, who);
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (user_id, user_email, action, entity, entity_id, description)
    values (uid, mail, 'deleted', 'visit', old.id, old.full_name);
    return old;
  end if;

  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k not in ('updated_at', 'host_notified_at', 'visitor_emailed_at')
       and to_jsonb(new) -> k is distinct from to_jsonb(old) -> k then
      diff := diff || jsonb_build_object(k, jsonb_build_array(to_jsonb(old) -> k, to_jsonb(new) -> k));
    end if;
  end loop;
  if diff = '{}'::jsonb then return new; end if;

  insert into public.audit_log (user_id, user_email, action, entity, entity_id, description, changes)
  values (uid, mail,
          case
            when new.anonymised_at is not null and old.anonymised_at is null then 'anonymised'
            when new.status = 'signed_out' and old.status <> 'signed_out' then 'signed out'
            when new.status = 'signed_in' and old.status <> 'signed_in' then 'signed in'
            else 'edited' end,
          'visit', new.id, new.full_name, diff);
  return new;
end $$;

create trigger audit_visits after insert or update or delete on public.visits
  for each row execute function public.audit_visits();

create or replace function public.audit_settings() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (user_id, user_email, action, entity, entity_id, description)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          lower(tg_op), tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id', null)::uuid,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'full_name',
                   (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'title',
                   (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'name',
                   (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'email', ''));
  return coalesce(new, old);
end $$;

create trigger audit_hosts after insert or update or delete on public.hosts for each row execute function public.audit_settings();
create trigger audit_notices after insert or update or delete on public.notices for each row execute function public.audit_settings();
create trigger audit_sites after update on public.sites for each row execute function public.audit_settings();
create trigger audit_profiles after update or delete on public.profiles for each row execute function public.audit_settings();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.sites enable row level security;
alter table public.profiles enable row level security;
alter table public.hosts enable row level security;
alter table public.notices enable row level security;
alter table public.visits enable row level security;
alter table public.audit_log enable row level security;

create policy sites_read on public.sites for select using (public.my_role() is not null);
create policy sites_admin on public.sites for update using (public.is_admin());

create policy profiles_self on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_admin on public.profiles for update using (public.is_admin());
create policy profiles_admin_delete on public.profiles for delete using (public.is_admin() and id <> auth.uid());

create policy hosts_read on public.hosts for select using (public.is_staff());
create policy hosts_admin on public.hosts for all using (public.is_admin()) with check (public.is_admin());

create policy notices_read on public.notices for select using (public.my_role() is not null);
create policy notices_admin on public.notices for all using (public.is_admin()) with check (public.is_admin());

create policy visits_read on public.visits for select using (public.is_staff());
create policy visits_insert on public.visits for insert with check (public.is_staff());
create policy visits_update on public.visits for update using (public.is_staff());
create policy visits_delete on public.visits for delete using (public.is_admin());

create policy audit_read on public.audit_log for select using (public.is_admin());

-- Stop people from making themselves admin.
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    raise exception 'Only an administrator can change users.';
  end if;
  if old.id = auth.uid() and new.role <> 'admin' then
    raise exception 'You cannot remove your own administrator role.';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- ---------------------------------------------------------------------------
-- Kiosk functions. The reception tablet signs in as a "kiosk" user and can
-- only do these things: it never reads the visit list or anyone's email.
-- ---------------------------------------------------------------------------

create or replace function public.require_kiosk() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() not in ('kiosk', 'admin', 'reception') then
    raise exception 'This device is not set up as a reception kiosk.';
  end if;
  return public.my_site();
end $$;

create or replace function public.kiosk_hosts()
returns table (id uuid, full_name text, job_title text)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.require_kiosk();
begin
  return query select h.id, h.full_name, h.job_title from public.hosts h
    where h.site_id = s and h.active order by h.full_name;
end $$;

create or replace function public.kiosk_notices()
returns table (id uuid, title text, body text, requires_signature boolean)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.require_kiosk();
begin
  return query select n.id, n.title, n.body, n.requires_signature from public.notices n
    where n.site_id = s and n.active order by n.sort_order, n.title;
end $$;

-- Today's pre-registered visitors whose name matches what was typed.
create or replace function public.kiosk_find_expected(q text)
returns table (id uuid, full_name text, company text, host_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.require_kiosk();
  tz text := (select timezone from public.sites where sites.id = s);
begin
  if length(trim(q)) < 3 then return; end if;
  return query select v.id, v.full_name, v.company, v.host_id from public.visits v
    where v.site_id = s and v.status = 'expected'
      and (v.expected_at at time zone tz)::date = (now() at time zone tz)::date
      and lower(v.full_name) like lower(trim(q)) || '%'
    order by v.full_name limit 5;
end $$;

create or replace function public.kiosk_sign_in(
  p_id uuid, p_expected_id uuid, p_full_name text, p_company text, p_email text,
  p_host_id uuid, p_car_registration text, p_photo_path text, p_id_photo_path text,
  p_signature_path text, p_notices jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.require_kiosk();
  vid uuid;
begin
  if length(trim(p_full_name)) = 0 then raise exception 'Name is required.'; end if;
  if p_expected_id is not null and exists (
    select 1 from public.visits where id = p_expected_id and site_id = s and status = 'expected') then
    update public.visits set
      status = 'signed_in', signed_in_at = now(), full_name = trim(p_full_name),
      company = trim(p_company), email = trim(p_email), host_id = p_host_id,
      car_registration = trim(p_car_registration), photo_path = p_photo_path,
      id_photo_path = p_id_photo_path, signature_path = p_signature_path,
      notices_accepted = p_notices
    where id = p_expected_id
    returning id into vid;
  else
    insert into public.visits (id, site_id, status, full_name, company, email, host_id,
      car_registration, photo_path, id_photo_path, signature_path, notices_accepted,
      signed_in_at, source, created_by)
    values (p_id, s, 'signed_in', trim(p_full_name), trim(p_company), trim(p_email), p_host_id,
      trim(p_car_registration), p_photo_path, p_id_photo_path, p_signature_path, p_notices,
      now(), 'kiosk', auth.uid())
    returning id into vid;
  end if;
  return vid;
end $$;

-- People signed in right now whose name matches what was typed.
create or replace function public.kiosk_signed_in(q text)
returns table (id uuid, full_name text, signed_in_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare s uuid := public.require_kiosk();
begin
  if length(trim(q)) < 2 then return; end if;
  return query select v.id, v.full_name, v.signed_in_at from public.visits v
    where v.site_id = s and v.status = 'signed_in'
      and lower(v.full_name) like '%' || lower(trim(q)) || '%'
    order by v.full_name limit 10;
end $$;

create or replace function public.kiosk_sign_out(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.require_kiosk();
  t timestamptz := now();
begin
  update public.visits set status = 'signed_out', signed_out_at = t
    where id = p_id and site_id = s and status = 'signed_in';
  if not found then raise exception 'That visit is not signed in.'; end if;
  return t;
end $$;

-- Admin only: blank a visitor's personal details. Files are removed by the app first.
create or replace function public.anonymise_visit(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an administrator can anonymise visits.'; end if;
  update public.visits set
    full_name = 'Anonymised visitor', company = '', email = '', car_registration = '',
    photo_path = null, id_photo_path = null, signature_path = null, notes = '',
    anonymised_at = now()
  where id = p_id and not protected;
  if not found then raise exception 'Visit not found or protected.'; end if;
end $$;

revoke all on function public.kiosk_sign_in, public.kiosk_sign_out, public.kiosk_signed_in,
  public.kiosk_find_expected, public.kiosk_hosts, public.kiosk_notices, public.anonymise_visit from anon;

-- ---------------------------------------------------------------------------
-- File storage: visitor photos, ID photos and signatures (private bucket)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('visit-files', 'visit-files', false, 2097152, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy visit_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'visit-files' and public.my_role() in ('kiosk', 'admin', 'reception'));
create policy visit_files_read on storage.objects for select to authenticated
  using (bucket_id = 'visit-files' and public.is_staff());
create policy visit_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'visit-files' and public.is_admin());

-- Live updates for the dashboard.
alter publication supabase_realtime add table public.visits;
