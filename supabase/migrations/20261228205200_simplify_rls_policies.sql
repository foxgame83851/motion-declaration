-- Consolidate overlapping permissive policies while preserving access rules.
drop policy if exists "Active authorities are publicly readable" on public.authorities;
drop policy if exists "Admins can read all authorities" on public.authorities;
create policy "Public and admins can read authorities"
  on public.authorities for select
  to anon, authenticated
  using (
    is_active = true
    or (
      (select auth.uid()) is not null
      and (select private.is_admin())
    )
  );

drop policy if exists "Users can read own declarations or admins can read all" on public.declarations;
drop policy if exists "Admins can manage all declarations" on public.declarations;
drop policy if exists "Users can create own drafts" on public.declarations;
drop policy if exists "Users can update own drafts or corrections" on public.declarations;
drop policy if exists "Users can delete own drafts" on public.declarations;

create policy "Owners and admins can read declarations"
  on public.declarations for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy "Owners can create drafts and admins can create declarations"
  on public.declarations for insert to authenticated
  with check (
    (user_id = (select auth.uid()) and status = 'draft')
    or (select private.is_admin())
  );

create policy "Owners and admins can update declarations"
  on public.declarations for update to authenticated
  using (
    (user_id = (select auth.uid()) and status in ('draft', 'needs_correction'))
    or (select private.is_admin())
  )
  with check (
    (
      user_id = (select auth.uid())
      and status in ('draft', 'submitted', 'needs_correction')
    )
    or (select private.is_admin())
  );

create policy "Owners and admins can delete declarations"
  on public.declarations for delete to authenticated
  using (
    (user_id = (select auth.uid()) and status = 'draft')
    or (select private.is_admin())
  );
