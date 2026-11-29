-- Program licenses for the members portal.
-- Browser clients can read their own license but cannot create or change one.
-- A trusted server process or an authorized administrator maintains licenses.

create table if not exists public.member_offerings (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  kind text not null check (kind in ('product', 'service')),
  name text not null check (char_length(trim(name)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.member_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  offering_id text not null references public.member_offerings(id) on update cascade,
  state text not null check (state in ('active', 'revoked')),
  grant_source text not null check (grant_source in ('manual', 'purchase', 'subscription')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at is null or expires_at > starts_at),
  unique (user_id, offering_id)
);

create index if not exists member_entitlements_user_created_idx
  on public.member_entitlements (user_id, created_at desc);
create index if not exists member_entitlements_offering_idx
  on public.member_entitlements (offering_id);

alter table public.member_offerings drop constraint if exists member_offerings_kind_check;
alter table public.member_offerings add constraint member_offerings_kind_check check (kind = 'program');

create table if not exists public.member_resources (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{0,99}$'),
  offering_id text not null references public.member_offerings(id) on update cascade on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  action_url text check (action_url is null or action_url ~ '^https://'),
  sort_order integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists member_resources_offering_order_idx
  on public.member_resources (offering_id, sort_order, title);

-- Learner progress for the first simple, three-asset program experience.
create table if not exists public.member_program_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  offering_id text not null references public.member_offerings(id) on update cascade on delete cascade,
  state text not null check (state in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, offering_id),
  check ((state = 'in_progress' and completed_at is null) or (state = 'completed' and completed_at is not null))
);

create table if not exists public.member_asset_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  resource_id text not null references public.member_resources(id) on update cascade on delete cascade,
  state text not null check (state in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, resource_id),
  check ((state = 'in_progress' and completed_at is null) or (state = 'completed' and completed_at is not null))
);

create index if not exists member_asset_progress_resource_idx
  on public.member_asset_progress (resource_id, state);

-- An administrator creates one unique journey when a learner joins a program.
create table if not exists public.member_program_instances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  offering_id text not null references public.member_offerings(id) on update cascade on delete cascade,
  state text not null default 'not_started' check (state in ('not_started', 'in_progress', 'completed')),
  joined_by uuid not null references auth.users(id),
  joined_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, offering_id),
  check ((state = 'completed' and completed_at is not null) or (state <> 'completed' and completed_at is null))
);

create table if not exists public.member_instance_asset_progress (
  instance_id uuid not null references public.member_program_instances(id) on delete cascade,
  resource_id text not null references public.member_resources(id) on update cascade on delete cascade,
  state text not null default 'not_started' check (state in ('not_started', 'in_progress', 'completed')),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (instance_id, resource_id),
  check ((state = 'completed' and completed_at is not null) or (state <> 'completed' and completed_at is null))
);

create index if not exists member_program_instances_user_idx
  on public.member_program_instances (user_id, joined_at desc);

alter table public.member_offerings enable row level security;
alter table public.member_entitlements enable row level security;
alter table public.member_resources enable row level security;
alter table public.member_program_progress enable row level security;
alter table public.member_asset_progress enable row level security;
alter table public.member_program_instances enable row level security;
alter table public.member_instance_asset_progress enable row level security;

drop policy if exists "MFA members can read offerings" on public.member_offerings;
create policy "MFA members can read offerings"
  on public.member_offerings for select to authenticated
  using ((select auth.uid()) is not null and ((select auth.jwt()) ->> 'aal') = 'aal2');

drop policy if exists "MFA members can read their entitlements" on public.member_entitlements;
create policy "MFA members can read their entitlements"
  on public.member_entitlements for select to authenticated
  using ((select auth.uid()) = user_id and ((select auth.jwt()) ->> 'aal') = 'aal2');

drop policy if exists "Members can read resources for active programs" on public.member_resources;
create policy "Members can read resources for active programs"
  on public.member_resources for select to authenticated
  using (
    published
    and ((select auth.jwt()) ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.member_entitlements e
      where e.user_id = (select auth.uid())
        and e.offering_id = member_resources.offering_id
        and e.state = 'active'
        and e.starts_at <= now()
        and (e.expires_at is null or e.expires_at > now())
    )
  );

revoke all on public.member_offerings, public.member_entitlements, public.member_resources from anon, authenticated;
grant select on public.member_offerings, public.member_entitlements, public.member_resources to authenticated;
revoke all on public.member_program_progress, public.member_asset_progress from anon, authenticated;
grant select on public.member_program_progress, public.member_asset_progress to authenticated;
revoke all on public.member_program_instances, public.member_instance_asset_progress from anon, authenticated;
grant select on public.member_program_instances, public.member_instance_asset_progress to authenticated;

drop policy if exists "MFA members can read their program progress" on public.member_program_progress;
create policy "MFA members can read their program progress"
  on public.member_program_progress for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'aal') = 'aal2');

drop policy if exists "MFA members can read their asset progress" on public.member_asset_progress;
create policy "MFA members can read their asset progress"
  on public.member_asset_progress for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'aal') = 'aal2');

drop policy if exists "MFA members can read their program instances" on public.member_program_instances;
create policy "MFA members can read their program instances"
  on public.member_program_instances for select to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'aal') = 'aal2');

drop policy if exists "MFA members can read asset progress for their instances" on public.member_instance_asset_progress;
create policy "MFA members can read asset progress for their instances"
  on public.member_instance_asset_progress for select to authenticated
  using (
    ((select auth.jwt()) ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.member_program_instances i
      where i.id = member_instance_asset_progress.instance_id
        and i.user_id = (select auth.uid())
    )
  );

create or replace function public.member_set_instance_asset_state(
  target_instance_id uuid, target_resource_id text, target_state text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := auth.uid();
  target_offering_id text;
  current_asset_state text;
  all_assets_complete boolean;
begin
  if current_user_id is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Complete two-factor verification first' using errcode = '42501';
  end if;
  if target_state not in ('in_progress', 'completed') then
    raise exception 'Choose Start or Complete';
  end if;

  select i.offering_id into target_offering_id
  from public.member_program_instances i
  where i.id = target_instance_id and i.user_id = current_user_id;
  if target_offering_id is null then raise exception 'Program journey not found'; end if;
  if not exists (
    select 1 from public.member_entitlements e
    where e.user_id = current_user_id and e.offering_id = target_offering_id
      and e.state = 'active' and e.starts_at <= now()
      and (e.expires_at is null or e.expires_at > now())
  ) then raise exception 'Active program access is required'; end if;

  select p.state into current_asset_state
  from public.member_instance_asset_progress p
  join public.member_resources r on r.id = p.resource_id
  where p.instance_id = target_instance_id and p.resource_id = target_resource_id
    and r.offering_id = target_offering_id and r.published
  for update of p;
  if current_asset_state is null then raise exception 'This asset is not part of the journey'; end if;
  if current_asset_state = 'completed' then return; end if;
  if target_state = 'completed' and current_asset_state <> 'in_progress' then
    raise exception 'Start this asset before completing it';
  end if;

  update public.member_instance_asset_progress
  set state = target_state,
      started_at = coalesce(started_at, now()),
      completed_at = case when target_state = 'completed' then now() else null end,
      updated_at = now()
  where instance_id = target_instance_id and resource_id = target_resource_id;

  update public.member_program_instances
  set state = 'in_progress', started_at = coalesce(started_at, now()), updated_at = now()
  where id = target_instance_id and state = 'not_started';

  select not exists (
    select 1 from public.member_instance_asset_progress p
    join public.member_resources r on r.id = p.resource_id
    where p.instance_id = target_instance_id and r.published and p.state <> 'completed'
  ) into all_assets_complete;
  if all_assets_complete then
    update public.member_program_instances
    set state = 'completed', completed_at = coalesce(completed_at, now()), updated_at = now()
    where id = target_instance_id;
  end if;
end
$function$;

revoke all on function public.member_set_instance_asset_state(uuid, text, text) from public, anon;
grant execute on function public.member_set_instance_asset_state(uuid, text, text) to authenticated;

create or replace function public.member_set_asset_state(target_resource_id text, target_state text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  target_offering_id text;
  all_assets_complete boolean;
begin
  if current_user_id is null or (auth.jwt() ->> 'aal') <> 'aal2' then
    raise exception 'Complete two-factor verification first';
  end if;
  if target_state not in ('in_progress', 'completed') then
    raise exception 'Choose Start or Complete';
  end if;

  select r.offering_id into target_offering_id
  from public.member_resources r
  where r.id = target_resource_id and r.published;
  if target_offering_id is null then raise exception 'This asset is not available'; end if;

  if not exists (
    select 1 from public.member_entitlements e
    where e.user_id = current_user_id and e.offering_id = target_offering_id
      and e.state = 'active' and e.starts_at <= now()
      and (e.expires_at is null or e.expires_at > now())
  ) then raise exception 'Active program access is required'; end if;

  insert into public.member_asset_progress (user_id, resource_id, state, started_at, completed_at, updated_at)
  values (current_user_id, target_resource_id, target_state, now(),
    case when target_state = 'completed' then now() else null end, now())
  on conflict (user_id, resource_id) do update set
    state = case when member_asset_progress.state = 'completed' then 'completed' else excluded.state end,
    completed_at = case
      when member_asset_progress.state = 'completed' then member_asset_progress.completed_at
      when excluded.state = 'completed' then now()
      else null end,
    updated_at = now();

  insert into public.member_program_progress (user_id, offering_id, state, started_at, completed_at, updated_at)
  values (current_user_id, target_offering_id, 'in_progress', now(), null, now())
  on conflict (user_id, offering_id) do update set updated_at = now();

  select not exists (
    select 1 from public.member_resources r
    where r.offering_id = target_offering_id and r.published
      and not exists (
        select 1 from public.member_asset_progress p
        where p.user_id = current_user_id and p.resource_id = r.id and p.state = 'completed'
      )
  ) into all_assets_complete;

  if all_assets_complete then
    update public.member_program_progress
      set state = 'completed', completed_at = coalesce(completed_at, now()), updated_at = now()
      where user_id = current_user_id and offering_id = target_offering_id;
  end if;
end;
$$;

revoke all on function public.member_set_asset_state(text, text) from public, anon;
grant execute on function public.member_set_asset_state(text, text) to authenticated;

insert into public.member_offerings (id, kind, name, description)
values ('sample-program', 'program', 'Sample program', 'Placeholder for the program and its deliberate course.')
on conflict (id) do update set kind = excluded.kind, name = excluded.name, description = excluded.description;

insert into public.member_offerings (id, kind, name, description)
values ('learning-program', 'program', 'Learning Program', 'A guided program made up of three starter assets.')
on conflict (id) do update set kind = excluded.kind, name = excluded.name, description = excluded.description;

insert into public.member_resources (id, offering_id, title, description, sort_order, published)
values ('sample-course-placeholder', 'sample-program', 'Course content placeholder', 'The program’s deliberate course sequence and activities will appear here.', 1, true)
on conflict (id) do update set offering_id = excluded.offering_id, title = excluded.title,
  description = excluded.description, sort_order = excluded.sort_order, published = excluded.published;

insert into public.member_resources (id, offering_id, title, description, sort_order, published)
values
  ('learning-asset-1', 'learning-program', 'Asset 1', 'A starter asset in this program.', 1, true),
  ('learning-asset-2', 'learning-program', 'Asset 2', 'A starter asset in this program.', 2, true),
  ('learning-asset-3', 'learning-program', 'Asset 3', 'A starter asset in this program.', 3, true)
on conflict (id) do update set offering_id = excluded.offering_id, title = excluded.title,
  description = excluded.description, sort_order = excluded.sort_order, published = excluded.published;

comment on table public.member_offerings is
  'Programs offered through the members portal.';
comment on table public.member_entitlements is
  'One license per member and program; billing transactions are recorded separately.';
comment on table public.member_resources is
  'Assets inside a program; visible only to members with active program access.';
comment on table public.member_asset_progress is
  'Per-member state and timestamps for each program asset.';
comment on table public.member_program_progress is
  'Legacy per-member program progress; new joins use member_program_instances.';
comment on table public.member_program_instances is
  'One administrator-created program journey per learner and program.';
comment on table public.member_instance_asset_progress is
  'Per-asset states belonging to one learner program instance.';
