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

drop function if exists public.admin_program_entitlements();
create or replace function public.admin_program_entitlements()
returns table (
  user_id uuid,
  offering_id text,
  state text,
  starts_at timestamptz,
  expires_at timestamptz,
  instance_id uuid,
  instance_state text,
  joined_at timestamptz,
  completed_at timestamptz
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
    select e.user_id, e.offering_id, e.state, e.starts_at, e.expires_at,
      i.id, i.state, i.joined_at, i.completed_at
    from public.member_entitlements e
    left join public.member_program_instances i
      on i.user_id = e.user_id and i.offering_id = e.offering_id
    order by e.created_at desc;
end
$function$;

revoke all on function public.admin_program_entitlements() from public, anon;
grant execute on function public.admin_program_entitlements() to authenticated;

create or replace function public.admin_program_activity()
returns table (
  user_id uuid,
  user_email text,
  offering_id text,
  activity_label text,
  asset_title text,
  occurred_at timestamptz,
  details jsonb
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
  select activity.user_id, activity.user_email, activity.offering_id,
    activity.activity_label, activity.asset_title, activity.occurred_at, activity.details
  from (
    select a.target_id as user_id, u.email::text as user_email,
      a.new_values->>'offering_id' as offering_id,
      case a.new_values->>'operation'
        when 'join_program' then 'Program joined'
        when 'grant_program_access' then 'Program access granted'
        when 'revoke_program_access' then 'Program access revoked'
        else coalesce(a.new_values->>'operation', 'Administrative change')
      end as activity_label,
      null::text as asset_title, a.changed_at as occurred_at, a.new_values as details
    from public.member_admin_audit a
    left join auth.users u on u.id = a.target_id
    where a.new_values ? 'offering_id'
      and a.new_values->>'operation' in ('join_program', 'grant_program_access', 'revoke_program_access')
    union all
    select i.user_id, u.email::text, i.offering_id, 'Journey started', null::text,
      i.started_at, pg_catalog.jsonb_build_object('instance_id', i.id)
    from public.member_program_instances i
    join auth.users u on u.id = i.user_id
    where i.started_at is not null
    union all
    select i.user_id, u.email::text, i.offering_id, 'Journey completed', null::text,
      i.completed_at, pg_catalog.jsonb_build_object('instance_id', i.id)
    from public.member_program_instances i
    join auth.users u on u.id = i.user_id
    where i.completed_at is not null
    union all
    select i.user_id, u.email::text, i.offering_id, 'Asset started', r.title,
      p.started_at, pg_catalog.jsonb_build_object('instance_id', i.id, 'resource_id', r.id)
    from public.member_instance_asset_progress p
    join public.member_program_instances i on i.id = p.instance_id
    join public.member_resources r on r.id = p.resource_id
    join auth.users u on u.id = i.user_id
    where p.started_at is not null
    union all
    select i.user_id, u.email::text, i.offering_id, 'Asset completed', r.title,
      p.completed_at, pg_catalog.jsonb_build_object('instance_id', i.id, 'resource_id', r.id)
    from public.member_instance_asset_progress p
    join public.member_program_instances i on i.id = p.instance_id
    join public.member_resources r on r.id = p.resource_id
    join auth.users u on u.id = i.user_id
    where p.completed_at is not null
  ) as activity
  order by activity.occurred_at desc
  limit 200;
end
$function$;

revoke all on function public.admin_program_activity() from public, anon;
grant execute on function public.admin_program_activity() to authenticated;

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

create or replace function public.admin_join_program(
  target_id uuid,
  target_offering text,
  starts timestamptz default null,
  expires timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  new_instance_id uuid;
  asset_count integer;
  current_entitlement public.member_entitlements%rowtype;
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
  if target_id is null or target_offering is null then
    raise exception 'Member and program are required';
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
  if expires is not null and expires <= coalesce(starts, now()) then
    raise exception 'Expiry must be later than the access start';
  end if;
  if exists (select 1 from public.member_program_instances i where i.user_id = target_id and i.offering_id = target_offering) then
    raise exception 'This member is already joined to the program';
  end if;

  select count(*) into asset_count
  from public.member_resources r where r.offering_id = target_offering and r.published;
  if asset_count = 0 then raise exception 'The program has no published assets'; end if;

  select e.* into current_entitlement from public.member_entitlements e
  where e.user_id = target_id and e.offering_id = target_offering for update;
  if not found then
    insert into public.member_entitlements (user_id, offering_id, state, grant_source, starts_at, expires_at)
    values (target_id, target_offering, 'active', 'manual', coalesce(starts, now()), expires);
  elsif current_entitlement.state <> 'active'
    or current_entitlement.starts_at > coalesce(starts, now())
    or (current_entitlement.expires_at is not null and current_entitlement.expires_at <= coalesce(starts, now())) then
    update public.member_entitlements set state = 'active', grant_source = 'manual',
      starts_at = coalesce(starts, now()), expires_at = expires
    where id = current_entitlement.id;
  end if;

  insert into public.member_program_instances (user_id, offering_id, state, joined_by)
  values (target_id, target_offering, 'not_started', auth.uid())
  returning id into new_instance_id;

  insert into public.member_instance_asset_progress (instance_id, resource_id, state)
  select new_instance_id, r.id, 'not_started'
  from public.member_resources r
  where r.offering_id = target_offering and r.published
  order by r.sort_order, r.id;

  insert into public.member_admin_audit (actor_id, target_id, new_values)
  values (auth.uid(), target_id, jsonb_build_object(
    'operation', 'join_program',
    'offering_id', target_offering,
    'instance_id', new_instance_id,
    'asset_count', asset_count,
    'starts_at', coalesce(starts, now()),
    'expires_at', expires
  ));

  return new_instance_id;
end
$function$;

revoke all on function public.admin_join_program(uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_join_program(uuid, text, timestamptz, timestamptz) to authenticated;
