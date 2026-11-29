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

alter table public.member_offerings enable row level security;
alter table public.member_entitlements enable row level security;
alter table public.member_resources enable row level security;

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

insert into public.member_offerings (id, kind, name, description)
values ('sample-program', 'program', 'Sample program', 'Placeholder for the program and its deliberate course.')
on conflict (id) do update set kind = excluded.kind, name = excluded.name, description = excluded.description;

insert into public.member_resources (id, offering_id, title, description, sort_order, published)
values ('sample-course-placeholder', 'sample-program', 'Course content placeholder', 'The program’s deliberate course sequence and activities will appear here.', 1, true)
on conflict (id) do update set offering_id = excluded.offering_id, title = excluded.title,
  description = excluded.description, sort_order = excluded.sort_order, published = excluded.published;

comment on table public.member_offerings is
  'Programs offered through the members portal.';
comment on table public.member_entitlements is
  'One license per member and program; billing transactions are recorded separately.';
comment on table public.member_resources is
  'Course resources inside a program; visible only to members with active program access.';
