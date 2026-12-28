-- Secure one-time invitation reservation and redemption.
alter table public.access_codes
  add column reservation_token uuid,
  add column reserved_until timestamptz;

create or replace function private.reserve_invitation(
  p_code_hash text,
  p_reservation_token uuid
)
returns table (
  invitation_id uuid,
  full_name text,
  authority_id uuid,
  position_title text,
  municipality text
)
language sql
security definer
set search_path = ''
as $$
  update public.access_codes ac
  set reservation_token = p_reservation_token,
      reserved_until = now() + interval '5 minutes'
  where ac.code_hash = p_code_hash
    and ac.used_at is null
    and ac.expires_at > now()
    and (ac.reserved_until is null or ac.reserved_until < now())
  returning ac.id, ac.full_name, ac.authority_id, ac.position_title, ac.municipality;
$$;

create or replace function private.release_invitation(p_reservation_token uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  update public.access_codes
  set reservation_token = null, reserved_until = null
  where reservation_token = p_reservation_token and used_at is null;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

create or replace function private.complete_invitation(
  p_reservation_token uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  update public.access_codes
  set used_at = now(),
      used_by = p_user_id,
      reservation_token = null,
      reserved_until = null
  where reservation_token = p_reservation_token
    and reserved_until > now()
    and used_at is null;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

revoke all on function private.reserve_invitation(text, uuid) from public, anon, authenticated;
revoke all on function private.release_invitation(uuid) from public, anon, authenticated;
revoke all on function private.complete_invitation(uuid, uuid) from public, anon, authenticated;

grant execute on function private.reserve_invitation(text, uuid) to service_role;
grant execute on function private.release_invitation(uuid) to service_role;
grant execute on function private.complete_invitation(uuid, uuid) to service_role;
