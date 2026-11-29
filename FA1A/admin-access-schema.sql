-- FA1A: secure manual program-license administration.
-- Run in the Supabase SQL Editor after reviewing the first-admin setup steps in README.md.

create table if not exists public.fa1a_admin_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9][A-Za-z0-9._-]{19,63}$'),
  username_key text generated always as (lower(username)) stored unique,
  created_at timestamptz not null default now()
);

alter table public.fa1a_admin_logins enable row level security;
revoke all on public.fa1a_admin_logins from public, anon, authenticated;
grant select on public.fa1a_admin_logins to service_role;
grant select (user_id, role) on public.member_roles to service_role;
grant select (user_id, active) on public.member_access to service_role;
grant select (singleton, admin_locked) on public.member_security_control to service_role;
grant select (user_id) on public.member_quarantine to service_role;

create or replace function public.admin_program_entitlements()
returns table (
  user_id uuid,
  offering_id text,
  state text,
  starts_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.assert_admin_open();
  if auth.uid() is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Two-factor verification required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.member_roles r
    join public.member_access a using (user_id)
    where r.user_id = auth.uid() and r.role = 'superadmin' and a.active
  ) then
    raise exception 'Approved superadmin access required' using errcode = '42501';
  end if;
  return query
    select e.user_id, e.offering_id, e.state, e.starts_at, e.expires_at
    from public.member_entitlements e
    order by e.created_at desc;
end
$function$;

revoke all on function public.admin_program_entitlements() from public, anon;
grant execute on function public.admin_program_entitlements() to authenticated;

create or replace function public.admin_set_program_entitlement(
  target_id uuid,
  target_offering text,
  grant_access boolean,
  starts timestamptz default null,
  expires timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  resulting_state text;
begin
  perform public.assert_admin_open();
  if auth.uid() is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Two-factor verification required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.member_roles r
    join public.member_access a using (user_id)
    where r.user_id = auth.uid() and r.role = 'superadmin' and a.active
  ) then
    raise exception 'Approved superadmin access required' using errcode = '42501';
  end if;
  if target_id is null or target_offering is null or grant_access is null then
    raise exception 'Member, program and requested access state are required';
  end if;
  if not exists (select 1 from auth.users u where u.id = target_id) then
    raise exception 'Member account does not exist';
  end if;
  if exists (select 1 from public.member_quarantine q where q.user_id = target_id) then
    raise exception 'Quarantined accounts require project-owner recovery';
  end if;
  if not exists (select 1 from public.member_offerings o where o.id = target_offering and o.kind = 'program') then
    raise exception 'Program does not exist';
  end if;
  if grant_access and expires is not null and expires <= coalesce(starts, now()) then
    raise exception 'Expiry must be later than the access start';
  end if;

  resulting_state := case when grant_access then 'active' else 'revoked' end;
  insert into public.member_entitlements (user_id, offering_id, state, grant_source, starts_at, expires_at)
  values (target_id, target_offering, resulting_state, 'manual', coalesce(starts, now()), case when grant_access then expires else null end)
  on conflict (user_id, offering_id) do update
    set state = excluded.state,
        grant_source = 'manual',
        starts_at = excluded.starts_at,
        expires_at = excluded.expires_at;

  insert into public.member_admin_audit (actor_id, target_id, new_values)
  values (auth.uid(), target_id, jsonb_build_object(
    'operation', case when grant_access then 'grant_program_access' else 'revoke_program_access' end,
    'offering_id', target_offering,
    'starts_at', case when grant_access then coalesce(starts, now()) else null end,
    'expires_at', case when grant_access then expires else null end
  ));
end
$function$;

revoke all on function public.admin_set_program_entitlement(uuid, text, boolean, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_set_program_entitlement(uuid, text, boolean, timestamptz, timestamptz) to authenticated;
