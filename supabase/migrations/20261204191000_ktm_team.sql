-- Additive beta: no changes to legacy project, catalogue, order or invoice policies.
-- Run on a separate Supabase test project first. Neither price data nor accounts are seeded.
begin;
create schema if not exists ktm_internal;
revoke all on schema ktm_internal from public, anon, authenticated;

create table public.ktm_teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 80),
  ek_basis_points integer check(ek_basis_points between 0 and 10000),
  unique (id, owner_id)
);
create table public.ktm_team_members (
  team_id uuid not null,
  owner_id uuid not null default auth.uid(),
  member_id uuid not null references auth.users(id) on delete cascade,
  primary key (team_id, member_id),
  foreign key (team_id, owner_id) references public.ktm_teams(id, owner_id) on delete cascade,
  check(owner_id <> member_id)
);
create index ktm_team_member_lookup on public.ktm_team_members(member_id, team_id);

create table public.ktm_team_catalog_versions (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  owner_id uuid not null default auth.uid(),
  ordinal bigint generated always as identity unique,
  previous_id uuid,
  price_date date not null check(price_date between date '2000-01-01' and date '2100-01-01'),
  created_at timestamptz not null default clock_timestamp(),
  payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=7000000),
  fingerprint text generated always as (md5(payload::text)) stored,
  unique(team_id, fingerprint),
  foreign key (team_id, owner_id) references public.ktm_teams(id, owner_id) on delete cascade
);
create index ktm_team_catalog_latest on public.ktm_team_catalog_versions(team_id, ordinal desc);

create table public.ktm_team_project_versions (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null,
  owner_id uuid not null default auth.uid(),
  project_key uuid not null,
  ordinal bigint generated always as identity unique,
  previous_id uuid,
  label text not null check(length(btrim(label)) between 1 and 80),
  created_at timestamptz not null default clock_timestamp(),
  positions jsonb not null check(jsonb_typeof(positions)='array' and jsonb_array_length(positions) between 1 and 400 and octet_length(positions::text)<=200000),
  foreign key (team_id, owner_id) references public.ktm_teams(id, owner_id) on delete cascade
);
create index ktm_team_project_latest on public.ktm_team_project_versions(team_id,project_key,ordinal desc);

alter table public.ktm_teams enable row level security;
alter table public.ktm_team_members enable row level security;
alter table public.ktm_team_catalog_versions enable row level security;
alter table public.ktm_team_project_versions enable row level security;
revoke all on public.ktm_teams, public.ktm_team_members, public.ktm_team_catalog_versions, public.ktm_team_project_versions from public, anon, authenticated;
grant select on public.ktm_teams, public.ktm_team_members, public.ktm_team_catalog_versions, public.ktm_team_project_versions to authenticated;
grant insert(name), update(name,ek_basis_points) on public.ktm_teams to authenticated;
grant insert(team_id,member_id), delete on public.ktm_team_members to authenticated;
grant insert(team_id,previous_id,price_date,payload) on public.ktm_team_catalog_versions to authenticated;
grant insert(team_id,project_key,previous_id,label,positions) on public.ktm_team_project_versions to authenticated;

create policy ktm_teams_read on public.ktm_teams for select to authenticated using (
    owner_id = (select auth.uid()) or exists (
      select 1 from public.ktm_team_members m where m.team_id=id and m.member_id=(select auth.uid()))
);
create policy ktm_teams_add on public.ktm_teams for insert to authenticated with check(owner_id=(select auth.uid()));
create policy ktm_teams_change on public.ktm_teams for update to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create policy ktm_members_read on public.ktm_team_members for select to authenticated using(owner_id=(select auth.uid()) or member_id=(select auth.uid()));
create policy ktm_members_add on public.ktm_team_members for insert to authenticated with check(owner_id=(select auth.uid()));
create policy ktm_members_remove on public.ktm_team_members for delete to authenticated using(owner_id=(select auth.uid()));
create policy ktm_catalog_read on public.ktm_team_catalog_versions for select to authenticated using (
  owner_id=(select auth.uid()) or exists (
    select 1 from public.ktm_team_members m where m.team_id=ktm_team_catalog_versions.team_id and m.member_id=(select auth.uid()))
);
create policy ktm_catalog_add on public.ktm_team_catalog_versions for insert to authenticated with check(owner_id=(select auth.uid()));
create policy ktm_projects_read on public.ktm_team_project_versions for select to authenticated using (
  owner_id=(select auth.uid()) or exists (
    select 1 from public.ktm_team_members m where m.team_id=ktm_team_project_versions.team_id and m.member_id=(select auth.uid()))
);
create policy ktm_projects_add on public.ktm_team_project_versions for insert to authenticated with check(owner_id=(select auth.uid()));

create function ktm_internal.guard_catalog_version() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare last_row record;
declare entries jsonb;
begin
  if new.owner_id is distinct from auth.uid() or not exists(
    select 1 from public.ktm_teams w where w.id=new.team_id and w.owner_id=new.owner_id
  ) then raise exception 'Kein Schreibzugriff auf diesen Katalog.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ktm-catalog:'||new.team_id::text,0));
  select v.id,v.price_date into last_row from public.ktm_team_catalog_versions v
    where v.team_id=new.team_id order by v.ordinal desc limit 1;
  if last_row.id is distinct from new.previous_id then
    raise exception 'Preisstand geändert; Vorschau erneut laden.' using errcode='40001';
  end if;
  if last_row.price_date > new.price_date then raise exception 'Der Preisstand ist älter als der aktive Katalog.'; end if;
  entries:=new.payload->'rows';
  if new.payload->>'date' is distinct from pg_catalog.to_char(new.price_date,'YYYY-MM-DD')
     or pg_catalog.jsonb_typeof(entries) is distinct from 'array'
     or pg_catalog.jsonb_typeof(new.payload->'excluded') is distinct from 'number'
     or (new.payload->>'excluded') !~ '^[0-9]{1,6}$'
     or (new.payload - 'rows' - 'date' - 'excluded') <> '{}'::jsonb then
     raise exception 'Ungültige Katalogdaten.'; end if;
  if pg_catalog.jsonb_array_length(entries) not between 1 and 150000 then raise exception 'Ungültige Artikelanzahl.'; end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(entries) as r(v)
    where case when pg_catalog.jsonb_typeof(v) <> 'array' then true
      else pg_catalog.jsonb_array_length(v) <> 8
        or coalesce(pg_catalog.length(v->>0),0) not between 1 and 40
        or coalesce(pg_catalog.length(v->>1),0) not between 1 and 250
        or coalesce((v->>3) !~ '^[1-9][0-9]{0,11}$',true)
        or coalesce((v->>4) not in ('1','100'),true)
        or pg_catalog.jsonb_typeof(v->3) is distinct from 'number'
        or pg_catalog.jsonb_typeof(v->4) is distinct from 'number'
        or exists (select 1 from pg_catalog.unnest(array[0,1,2,5,6,7]) i where pg_catalog.jsonb_typeof(v->i) is distinct from 'string')
      end
  ) then raise exception 'Artikel ohne gültige Nummer, Bezeichnung, Preis oder Preiseinheit.'; end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(entries) as r(v)
    group by pg_catalog.upper(pg_catalog.btrim(v->>0)) having count(*)>1
  ) then raise exception 'Doppelte Artikelnummer im Katalog.'; end if;
  return new;
end $$;

create function ktm_internal.guard_project_version() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare last_id uuid;
begin
  if new.owner_id is distinct from auth.uid() or not exists(
    select 1 from public.ktm_teams w where w.id=new.team_id and w.owner_id=new.owner_id
  ) then raise exception 'Kein Schreibzugriff auf dieses Projekt.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ktm-project:'||new.team_id::text||':'||new.project_key::text,0));
  select v.id into last_id from public.ktm_team_project_versions v
    where v.team_id=new.team_id and v.project_key=new.project_key order by v.ordinal desc limit 1;
  if last_id is distinct from new.previous_id then raise exception 'Projekt wurde inzwischen geändert; neu laden.' using errcode='40001'; end if;
  if pg_catalog.jsonb_typeof(new.positions) is distinct from 'array' or exists(
    select 1 from pg_catalog.jsonb_array_elements(new.positions) as r(v)
    where case when pg_catalog.jsonb_typeof(v)<>'object' then true
    else (v - 'article' - 'name' - 'qty' - 'unit' - 'gross') <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v->'article') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v->'name') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v->'unit') is distinct from 'string'
      or coalesce(pg_catalog.length(v->>'name'),0) not between 1 and 250
      or coalesce(pg_catalog.length(v->>'article'),0) not between 1 and 60
      or coalesce(pg_catalog.length(v->>'unit'),0) not between 1 and 24
      or pg_catalog.jsonb_typeof(v->'qty') is distinct from 'number'
      or pg_catalog.jsonb_typeof(v->'gross') is distinct from 'number'
      or (v->>'qty')::numeric not between 0.000001 and 1000000000
      or (v->>'gross')::numeric not between 0.01 and 1000000000
    end
  ) then raise exception 'Ungültige Materialposition; keine Kundendaten freigeben.'; end if;
  return new;
end $$;
revoke all on function ktm_internal.guard_catalog_version(),ktm_internal.guard_project_version() from public, anon, authenticated;
create trigger ktm_catalog_before_insert before insert on public.ktm_team_catalog_versions for each row execute function ktm_internal.guard_catalog_version();
create trigger ktm_project_before_insert before insert on public.ktm_team_project_versions for each row execute function ktm_internal.guard_project_version();
commit;
