-- Sites with their own welcome screen, user groups with permissions,
-- "Are you this person?" for returning visitors, and photo ID name checks.
-- Run after 0003. The website already live keeps working after this runs.

-- ---------------------------------------------------------------------------
-- Sites
-- ---------------------------------------------------------------------------

alter table public.sites
  add column welcome jsonb not null default '{}'::jsonb check (jsonb_typeof(welcome) = 'object'),
  add column id_required boolean not null default false,
  add column active boolean not null default true;

-- ---------------------------------------------------------------------------
-- User groups. Administrators can always do everything and tablets can only
-- run the reception screen; everyone else gets what their group allows.
-- ---------------------------------------------------------------------------

create table public.user_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  permissions text[] not null default '{}' check (permissions <@ array[
    'visits.view', 'visits.manage', 'visits.edit', 'visits.delete', 'visits.preregister',
    'visits.id', 'people.manage', 'notices.manage', 'sites.manage', 'audit.view']::text[]),
  all_sites boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index user_groups_name on public.user_groups (lower(name));
create unique index user_groups_one_default on public.user_groups (is_default) where is_default;

-- Same rights reception had before groups existed.
insert into public.user_groups (name, description, permissions, is_default) values
  ('Reception', 'Front desk staff',
   array['visits.view', 'visits.manage', 'visits.preregister', 'visits.id'], true);

alter table public.profiles add column group_id uuid references public.user_groups (id) on delete restrict;

-- Staff without a group use the default one.
create or replace function public.my_group() returns public.user_groups
language sql stable security definer set search_path = public as $$
  select g.* from public.profiles p
  join public.user_groups g on g.id = p.group_id or (p.group_id is null and g.is_default)
  where p.id = auth.uid() and p.active and p.role = 'reception'
$$;

create or replace function public.has_permission(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
      or coalesce(p = any ((public.my_group()).permissions), false)
$$;

create or replace function public.has_all_sites() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false) or coalesce((public.my_group()).all_sites, false)
$$;

create or replace function public.my_site_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from public.sites s
  where public.my_role() is not null and (public.has_all_sites() or s.id = public.my_site())
$$;

-- ---------------------------------------------------------------------------
-- Photo ID checks. The tablet compares the name on the ID with the name typed;
-- a person at reception has the final say.
-- ---------------------------------------------------------------------------

alter table public.visits
  add column id_check text not null default 'none'
    check (id_check in ('none', 'match', 'mismatch', 'unreadable', 'verified', 'rejected')),
  add column id_name text not null default '',
  add column id_checked_by uuid references auth.users (id) on delete set null,
  add column id_checked_at timestamptz;

create or replace function public.normal_name(t text) returns text
language sql immutable set search_path = public as $$
  select lower(regexp_replace(trim(t), '\s+', ' ', 'g'))
$$;
create index visits_normal_name on public.visits (public.normal_name(full_name));
create index visits_photo_path on public.visits (photo_path) where photo_path is not null;
create index visits_id_photo_path on public.visits (id_photo_path) where id_photo_path is not null;
create index visits_signature_path on public.visits (signature_path) where signature_path is not null;

create or replace function public.visits_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  -- The reception screen's own function may fill in a pre-registered visit.
  staff boolean := coalesce(public.my_role() = 'reception', false)
    and coalesce(current_setting('app.kiosk_sign_in', true), '') <> 'on';
  anonymising boolean;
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

  anonymising := new.anonymised_at is not null and old.anonymised_at is null;
  if staff and anonymising and not public.has_permission('visits.delete') then
    raise exception 'You do not have permission to anonymise visits.';
  end if;

  if staff and not anonymising and not public.has_permission('visits.edit') then
    if new.full_name is distinct from old.full_name
       or new.company is distinct from old.company
       or new.email is distinct from old.email
       or new.car_registration is distinct from old.car_registration
       or new.site_id is distinct from old.site_id
       or new.times_locked is distinct from old.times_locked
       or new.protected is distinct from old.protected
       or (old.signed_in_at is not null and new.signed_in_at is distinct from old.signed_in_at)
       or (old.signed_out_at is not null and new.signed_out_at is distinct from old.signed_out_at) then
      raise exception 'You do not have permission to edit visit details.';
    end if;
  end if;

  -- Record who confirmed or rejected an ID; the browser can't choose the name or time.
  if auth.uid() is not null and new.id_check is distinct from old.id_check
     and new.id_check in ('verified', 'rejected') then
    if not public.has_permission('visits.id') then
      raise exception 'You do not have permission to check IDs.';
    end if;
    new.id_checked_by := auth.uid();
    new.id_checked_at := now();
  elsif staff and not anonymising and (new.id_check is distinct from old.id_check
     or new.id_name is distinct from old.id_name
     or new.id_checked_by is distinct from old.id_checked_by
     or new.id_checked_at is distinct from old.id_checked_at) then
    raise exception 'An ID check can only be confirmed or rejected.';
  end if;
  return new;
end $$;

create or replace function public.anonymise_visit(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission('visits.delete') then
    raise exception 'You do not have permission to anonymise visits.';
  end if;
  update public.visits set
    full_name = 'Anonymised visitor', company = '', email = '', car_registration = '',
    photo_path = null, id_photo_path = null, signature_path = null, notes = '', id_name = '',
    anonymised_at = now()
  where id = p_id and not protected and site_id in (select public.my_site_ids());
  if not found then raise exception 'Visit not found or protected.'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Security rules, now by permission and site
-- ---------------------------------------------------------------------------

alter table public.user_groups enable row level security;
create policy groups_read on public.user_groups for select
  using (public.is_admin() or id = (public.my_group()).id);
create policy groups_admin on public.user_groups for all
  using (public.is_admin()) with check (public.is_admin());
-- Staff without a group rely on the default one, so it can be edited but not deleted.
create policy groups_keep_default on public.user_groups as restrictive for delete using (not is_default);

drop policy sites_read on public.sites;
drop policy sites_admin on public.sites;
create policy sites_read on public.sites for select using (id in (select public.my_site_ids()));
create policy sites_update on public.sites for update
  using ((select public.has_permission('sites.manage')) and id in (select public.my_site_ids()));
create policy sites_insert on public.sites for insert
  with check (public.has_permission('sites.manage') and public.has_all_sites());

drop policy hosts_read on public.hosts;
drop policy hosts_admin on public.hosts;
create policy hosts_read on public.hosts for select
  using ((select public.is_staff()) and site_id in (select public.my_site_ids()));
create policy hosts_manage on public.hosts for all
  using ((select public.has_permission('people.manage')) and site_id in (select public.my_site_ids()))
  with check ((select public.has_permission('people.manage')) and site_id in (select public.my_site_ids()));

drop policy notices_read on public.notices;
drop policy notices_admin on public.notices;
create policy notices_read on public.notices for select using (site_id in (select public.my_site_ids()));
create policy notices_manage on public.notices for all
  using ((select public.has_permission('notices.manage')) and site_id in (select public.my_site_ids()))
  with check ((select public.has_permission('notices.manage')) and site_id in (select public.my_site_ids()));

drop policy visits_read on public.visits;
drop policy visits_insert on public.visits;
drop policy visits_update on public.visits;
drop policy visits_delete on public.visits;
create policy visits_read on public.visits for select
  using ((select public.has_permission('visits.view')) and site_id in (select public.my_site_ids()));
create policy visits_insert on public.visits for insert
  with check (site_id in (select public.my_site_ids()) and (
    (select public.has_permission('visits.manage'))
    or (status = 'expected' and (select public.has_permission('visits.preregister')))));
create policy visits_update on public.visits for update
  using (site_id in (select public.my_site_ids()) and (
    (select public.has_permission('visits.manage')) or (select public.has_permission('visits.edit'))
    or (status = 'expected' and (select public.has_permission('visits.preregister')))))
  with check (site_id in (select public.my_site_ids()) and (
    (select public.has_permission('visits.manage')) or (select public.has_permission('visits.edit'))
    or (status in ('expected', 'cancelled') and (select public.has_permission('visits.preregister')))));
create policy visits_delete on public.visits for delete
  using ((select public.has_permission('visits.delete')) and site_id in (select public.my_site_ids()));

-- The log covers every site, so it needs access to every site.
drop policy audit_read on public.audit_log;
create policy audit_read on public.audit_log for select
  using ((select public.has_permission('audit.view')) and (select public.has_all_sites()));

drop trigger audit_sites on public.sites;
create trigger audit_sites after insert or update on public.sites for each row execute function public.audit_settings();
create trigger audit_groups after insert or update or delete on public.user_groups for each row execute function public.audit_settings();

-- Visitor files follow the visit they belong to; ID photos need their own permission.
drop policy visit_files_read on storage.objects;
drop policy visit_files_delete on storage.objects;
create policy visit_files_read on storage.objects for select to authenticated
  using (bucket_id = 'visit-files' and (public.is_admin() or exists (
    select 1 from public.visits v
    where v.photo_path = objects.name or v.signature_path = objects.name
       or (v.id_photo_path = objects.name and public.has_permission('visits.id')))));
create policy visit_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'visit-files' and (public.is_admin() or (public.has_permission('visits.delete') and exists (
    select 1 from public.visits v
    where v.photo_path = objects.name or v.signature_path = objects.name or v.id_photo_path = objects.name))));

-- Welcome screen backgrounds. Nothing private, so the bucket is public.
-- Files are kept in a folder named after the site.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-assets', 'site-assets', true, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
create policy site_assets_read on storage.objects for select to authenticated
  using (bucket_id = 'site-assets' and split_part(name, '/', 1) in (select s::text from public.my_site_ids() s));
create policy site_assets_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'site-assets' and public.has_permission('sites.manage')
    and split_part(name, '/', 1) in (select s::text from public.my_site_ids() s));
create policy site_assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-assets' and public.has_permission('sites.manage')
    and split_part(name, '/', 1) in (select s::text from public.my_site_ids() s));

-- ---------------------------------------------------------------------------
-- Create a site, optionally starting from another site's notices and welcome screen
-- ---------------------------------------------------------------------------

create or replace function public.create_site(p_name text, p_address text, p_timezone text, p_copy_from uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not (public.has_permission('sites.manage') and public.has_all_sites()) then
    raise exception 'You do not have permission to create sites.';
  end if;
  if length(trim(p_name)) = 0 then raise exception 'The site needs a name.'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown time zone.';
  end if;
  insert into public.sites (name, address, timezone, welcome, id_required)
  values (trim(p_name), trim(p_address), p_timezone,
    -- A background picture belongs to the other site's folder, so it isn't copied.
    coalesce((select welcome - 'imagePath' from public.sites where id = p_copy_from), '{}'::jsonb),
    coalesce((select id_required from public.sites where id = p_copy_from), false))
  returning id into new_id;
  insert into public.notices (site_id, title, body, requires_signature, sort_order, active)
    select new_id, title, body, requires_signature, sort_order, active
    from public.notices where site_id = p_copy_from;
  return new_id;
end $$;

-- ---------------------------------------------------------------------------
-- Reception tablet: "Are you this person?"
-- ---------------------------------------------------------------------------

-- "jane@acme.com" becomes "j***@acme.com", so the tablet never shows a full address.
create or replace function public.email_hint(e text) returns text
language sql immutable set search_path = public as $$
  select case when position('@' in e) > 1 then left(e, 1) || '***' || substring(e from position('@' in e)) else '' end
$$;

-- Staff who open the reception screen themselves need the right to sign people in.
create or replace function public.require_kiosk() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') <> 'kiosk' and not public.has_permission('visits.manage') then
    raise exception 'This device is not set up as a reception kiosk.';
  end if;
  return public.my_site();
end $$;

-- Today's pre-registered visitors, then people who have visited before.
-- Past visitors only show for an exact full name, so nobody can browse them.
create or replace function public.kiosk_find_people(q text)
returns table (kind text, id uuid, full_name text, company text, host_id uuid, email_hint text, last_visit timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  s uuid := public.require_kiosk();
  tz text := (select timezone from public.sites where sites.id = s);
  n text := public.normal_name(q);
begin
  if length(n) < 3 then return; end if;
  return query
  with expected as (
    select v.* from public.visits v
    where v.site_id = s and v.status = 'expected'
      and (v.expected_at at time zone tz)::date = (now() at time zone tz)::date
      and starts_with(public.normal_name(v.full_name), n)
    order by v.full_name limit 5
  ), past as (
    -- One row per person: the same name with the same email (or company, without one).
    select distinct on (coalesce(nullif(lower(v.email), ''), lower(v.company))) v.*
    from public.visits v
    where position(' ' in n) > 0 and public.normal_name(v.full_name) = n
      and v.signed_in_at is not null and v.anonymised_at is null
      and not exists (select 1 from expected e where public.normal_name(e.full_name) = n
        and (e.email = '' or v.email = '' or lower(e.email) = lower(v.email)))
    order by coalesce(nullif(lower(v.email), ''), lower(v.company)), v.signed_in_at desc
  )
  select 'expected', e.id, e.full_name, e.company,
    (select h.id from public.hosts h where h.id = e.host_id and h.active),
    public.email_hint(e.email), null::timestamptz from expected e
  union all
  (select 'returning', p.id, p.full_name, p.company,
    (select h.id from public.hosts h where h.id = p.host_id and h.active and h.site_id = s),
    public.email_hint(p.email), p.signed_in_at from past p order by p.signed_in_at desc limit 5);
end $$;

-- Same as before, plus: reuse the email on file (p_known_id) and record the ID check.
-- The new arguments are optional, so an older reception screen still works.
drop function public.kiosk_sign_in(uuid, uuid, text, text, text, uuid, text, text, text, text, jsonb);
create function public.kiosk_sign_in(
  p_id uuid, p_expected_id uuid, p_full_name text, p_company text, p_email text,
  p_host_id uuid, p_car_registration text, p_photo_path text, p_id_photo_path text,
  p_signature_path text, p_notices jsonb,
  p_known_id uuid default null, p_id_check text default 'none', p_id_name text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s uuid := public.require_kiosk();
  mail text := trim(coalesce(p_email, ''));
  vid uuid;
begin
  if length(trim(p_full_name)) = 0 then raise exception 'Name is required.'; end if;
  if p_id_check not in ('none', 'match', 'mismatch', 'unreadable') then raise exception 'Unknown ID check result.'; end if;
  if mail = '' and p_known_id is not null then
    select v.email into mail from public.visits v
      where v.id = p_known_id and v.anonymised_at is null
        and public.normal_name(v.full_name) = public.normal_name(p_full_name)
        and (v.signed_in_at is not null or v.site_id = s);
    mail := coalesce(mail, '');
  end if;
  if p_expected_id is not null and exists (
    select 1 from public.visits where id = p_expected_id and site_id = s and status = 'expected') then
    perform set_config('app.kiosk_sign_in', 'on', true);
    update public.visits set
      status = 'signed_in', signed_in_at = now(), full_name = trim(p_full_name),
      company = trim(p_company), email = mail, host_id = p_host_id,
      car_registration = trim(p_car_registration), photo_path = p_photo_path,
      id_photo_path = p_id_photo_path, signature_path = p_signature_path,
      notices_accepted = p_notices, id_check = p_id_check, id_name = left(trim(p_id_name), 200)
    where id = p_expected_id
    returning id into vid;
    perform set_config('app.kiosk_sign_in', '', true);
  else
    insert into public.visits (id, site_id, status, full_name, company, email, host_id,
      car_registration, photo_path, id_photo_path, signature_path, notices_accepted,
      signed_in_at, source, created_by, id_check, id_name)
    values (p_id, s, 'signed_in', trim(p_full_name), trim(p_company), mail, p_host_id,
      trim(p_car_registration), p_photo_path, p_id_photo_path, p_signature_path, p_notices,
      now(), 'kiosk', auth.uid(), p_id_check, left(trim(p_id_name), 200))
    returning id into vid;
  end if;
  return vid;
end $$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.user_groups to authenticated;
grant all on public.user_groups to service_role;

revoke execute on function
  public.kiosk_find_people(text),
  public.kiosk_sign_in(uuid, uuid, text, text, text, uuid, text, text, text, text, jsonb, uuid, text, text),
  public.create_site(text, text, text, uuid)
from public, anon;
grant execute on function
  public.kiosk_find_people(text),
  public.kiosk_sign_in(uuid, uuid, text, text, text, uuid, text, text, text, text, jsonb, uuid, text, text),
  public.create_site(text, text, text, uuid)
to authenticated, service_role;

-- The release pipeline asks this before it updates the live website, so the
-- site never goes live ahead of its database. Raise it in every new migration.
create or replace function public.schema_version() returns int
language sql immutable as $$ select 4 $$;
grant execute on function public.schema_version() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
