-- Invitation role is assigned by the trusted administrator, never by the registrant.
alter table public.access_codes
  add column account_role text not null default 'declarant'
  check (account_role in ('declarant', 'admin'));

drop function if exists public.reserve_invitation(text, uuid);\n\ncreate function public.reserve_invitation(
  p_code_hash text, p_reservation_token uuid
)
returns table (
  invitation_id uuid,
  full_name text,
  authority_id uuid,
  position_title text,
  municipality text,
  account_role text
)
language sql security definer set search_path = ''
as $$
  update public.access_codes ac
  set reservation_token = p_reservation_token,
      reserved_until = now() + interval '5 minutes'
  where ac.code_hash = p_code_hash
    and ac.used_at is null
    and ac.expires_at > now()
    and (ac.reserved_until is null or ac.reserved_until < now())
  returning ac.id, ac.full_name, ac.authority_id, ac.position_title, ac.municipality, ac.account_role;
$$;

revoke all on function public.reserve_invitation(text, uuid) from public, anon, authenticated;
grant execute on function public.reserve_invitation(text, uuid) to service_role;
