-- Motion Project declaration portal: initial schema and access controls.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.authorities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  authority_type text not null check (authority_type in ('regional_state', 'municipal')),
  municipality text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'declarant' check (role in ('declarant', 'admin')),
  authority_id uuid references public.authorities(id) on delete set null,
  position_title text,
  municipality text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.access_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  full_name text not null,
  authority_id uuid references public.authorities(id) on delete set null,
  position_title text not null,
  municipality text,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint access_codes_use_consistency check (
    (used_at is null and used_by is null) or (used_at is not null and used_by is not null)
  )
);

create table public.declarations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  declarant_name text not null,
  authority_id uuid references public.authorities(id) on delete set null,
  authority_name text not null default '',
  position_title text not null default '',
  municipality text,
  reporting_year integer not null check (reporting_year between 2000 and 2100),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'under_review', 'needs_correction', 'accepted')),
  content jsonb not null default '{}'::jsonb,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  review_comment text,
  pdf_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index declarations_user_id_idx on public.declarations(user_id);
create index declarations_year_status_idx on public.declarations(reporting_year, status);
create index access_codes_expires_at_idx on public.access_codes(expires_at);

create table public.public_registry (
  declaration_id uuid primary key references public.declarations(id) on delete cascade,
  declarant_name text not null,
  authority_name text not null,
  position_title text not null,
  municipality text,
  reporting_year integer not null,
  status text not null check (status in ('submitted', 'under_review', 'needs_correction', 'accepted')),
  submitted_at timestamptz
);

create index public_registry_year_idx on public.public_registry(reporting_year);

create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create trigger declarations_set_updated_at
  before update on public.declarations
  for each row execute function private.set_updated_at();

create or replace function private.sync_public_registry()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.public_registry where declaration_id = old.id;
    return old;
  end if;
  if new.status = 'draft' then
    delete from public.public_registry where declaration_id = new.id;
  else
    insert into public.public_registry (
      declaration_id, declarant_name, authority_name, position_title,
      municipality, reporting_year, status, submitted_at
    )
    values (
      new.id, new.declarant_name, new.authority_name, new.position_title,
      new.municipality, new.reporting_year, new.status, new.submitted_at
    )
    on conflict (declaration_id) do update set
      declarant_name = excluded.declarant_name,
      authority_name = excluded.authority_name,
      position_title = excluded.position_title,
      municipality = excluded.municipality,
      reporting_year = excluded.reporting_year,
      status = excluded.status,
      submitted_at = excluded.submitted_at;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_public_registry() from public, anon, authenticated;

create trigger declarations_sync_public_registry
  after insert or update or delete on public.declarations
  for each row execute function private.sync_public_registry();

alter table public.authorities enable row level security;
alter table public.profiles enable row level security;
alter table public.access_codes enable row level security;
alter table public.declarations enable row level security;
alter table public.public_registry enable row level security;

revoke all on public.authorities from anon, authenticated;
revoke all on public.profiles from anon, authenticated;
revoke all on public.access_codes from anon, authenticated;
revoke all on public.declarations from anon, authenticated;
revoke all on public.public_registry from anon, authenticated;

grant select on public.authorities to anon, authenticated;
grant insert, update, delete on public.authorities to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.access_codes to authenticated;
grant select, insert, update, delete on public.declarations to authenticated;
grant select on public.public_registry to anon, authenticated;

create policy "Active authorities are publicly readable"
  on public.authorities for select to anon, authenticated using (is_active = true);
create policy "Admins can read all authorities"
  on public.authorities for select to authenticated using ((select private.is_admin()));
create policy "Admins can create authorities"
  on public.authorities for insert to authenticated with check ((select private.is_admin()));
create policy "Admins can update authorities"
  on public.authorities for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins can delete authorities"
  on public.authorities for delete to authenticated using ((select private.is_admin()));

create policy "Users can read own profile or admins can read all"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "Admins can update profiles"
  on public.profiles for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Admins can manage access codes"
  on public.access_codes for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Users can read own declarations or admins can read all"
  on public.declarations for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "Users can create own drafts"
  on public.declarations for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'draft');
create policy "Users can update own drafts or corrections"
  on public.declarations for update to authenticated
  using (user_id = (select auth.uid()) and status in ('draft', 'needs_correction'))
  with check (user_id = (select auth.uid()) and status in ('draft', 'submitted', 'needs_correction'));
create policy "Users can delete own drafts"
  on public.declarations for delete to authenticated
  using (user_id = (select auth.uid()) and status = 'draft');
create policy "Admins can manage all declarations"
  on public.declarations for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Public can read registry summaries"
  on public.public_registry for select to anon, authenticated using (true);

comment on table public.declarations is
  'Private full declaration data. Access is restricted by RLS to its owner and administrators.';
comment on table public.public_registry is
  'Public-safe summary only; full declaration content is never stored in this table.';
comment on table public.access_codes is
  'Invitation codes are stored as hashes; plaintext codes must never be stored here.';
