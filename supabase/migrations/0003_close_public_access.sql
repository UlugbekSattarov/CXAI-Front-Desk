-- Security fix. The reception tablet's functions could be called by anyone on
-- the internet without logging in: the role check let "no role" through, and
-- Postgres lets everybody run new functions unless told otherwise.
-- Safe to run on the live database: signed-in tablets and staff are unaffected.

create or replace function public.require_kiosk() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') not in ('kiosk', 'admin', 'reception') then
    raise exception 'This device is not set up as a reception kiosk.';
  end if;
  return public.my_site();
end $$;

create or replace function public.anonymise_visit(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() is not true then raise exception 'Only an administrator can anonymise visits.'; end if;
  update public.visits set
    full_name = 'Anonymised visitor', company = '', email = '', car_registration = '',
    photo_path = null, id_photo_path = null, signature_path = null, notes = '',
    anonymised_at = now()
  where id = p_id and not protected;
  if not found then raise exception 'Visit not found or protected.'; end if;
end $$;

revoke execute on function
  public.require_kiosk(),
  public.kiosk_hosts(),
  public.kiosk_notices(),
  public.kiosk_find_expected(text),
  public.kiosk_sign_in(uuid, uuid, text, text, text, uuid, text, text, text, text, jsonb),
  public.kiosk_signed_in(text),
  public.kiosk_sign_out(uuid),
  public.anonymise_visit(uuid)
from public, anon;

grant execute on function
  public.require_kiosk(),
  public.kiosk_hosts(),
  public.kiosk_notices(),
  public.kiosk_find_expected(text),
  public.kiosk_sign_in(uuid, uuid, text, text, text, uuid, text, text, text, text, jsonb),
  public.kiosk_signed_in(text),
  public.kiosk_sign_out(uuid),
  public.anonymise_visit(uuid)
to authenticated, service_role;
