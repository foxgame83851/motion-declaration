-- Block direct public sign-ups: only users created by the trusted invitation function may receive profiles.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'invitation_verified', 'false') <> 'true' then
    raise exception 'Registration requires a valid Motion Project invitation';
  end if;

  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Persistent IP-based throttling for the public invitation endpoint.
create table public.registration_rate_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.registration_rate_limits enable row level security;
revoke all on public.registration_rate_limits from public, anon, authenticated, service_role;

create or replace function public.consume_registration_attempt(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare current_attempts integer;
begin
  insert into public.registration_rate_limits (ip_hash)
  values (p_ip_hash)
  on conflict (ip_hash) do update set
    window_started_at = case
      when public.registration_rate_limits.window_started_at < now() - interval '15 minutes'
      then now() else public.registration_rate_limits.window_started_at end,
    attempts = case
      when public.registration_rate_limits.window_started_at < now() - interval '15 minutes'
      then 1 else public.registration_rate_limits.attempts + 1 end,
    updated_at = now()
  returning attempts into current_attempts;

  return current_attempts <= 10;
end;
$$;

revoke all on function public.consume_registration_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_registration_attempt(text) to service_role;
