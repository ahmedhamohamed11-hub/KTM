-- Only explicitly published product photos are visible without a team code.
-- Existing team photos and the initial recovered pack stay private.
alter table ktm_team_photo.photos add column catalog_public boolean not null default false;
create table ktm_team_photo.catalog_visibility (
    singleton boolean primary key default true check(singleton),
    team uuid not null
);
alter table ktm_team_photo.catalog_visibility enable row level security;
revoke all on ktm_team_photo.catalog_visibility from public, anon, authenticated;
insert into ktm_team_photo.catalog_visibility(team)
select min(team::text)::uuid from ktm_team_photo.members where enabled having count(distinct team)=1;
create or replace function ktm_team_photo.access_photo(
  p_code text, p_action text, p_key text, p_image text, p_label text, p_expected uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare member ktm_team_photo.members%rowtype;
        photo ktm_team_photo.photos%rowtype;
        old_version uuid;
        old_size integer;
        total_size bigint;
        photo_count bigint;
begin
  if p_code is null or length(p_code) <> 64 or p_code !~ '^[0-9a-f]{64}$' then
    raise insufficient_privilege using message = 'Fotozugang ungültig.';
  end if;
  select * into member from ktm_team_photo.members
    where secret_hash = pg_catalog.sha256(pg_catalog.decode(p_code,'hex')) and enabled;
  if not found then
    raise insufficient_privilege using message = 'Fotozugang ungültig.';
  end if;

  if p_action = 'list' then
    return jsonb_build_object('name',member.display_name,
      'team',member.team,'photos',coalesce((
        select jsonb_object_agg(photo_key, version) from ktm_team_photo.photos where team = member.team
      ),'{}'::jsonb));
  end if;
  if p_key is null or length(p_key) <> 64 or p_key !~ '^[0-9a-f]{64}$' then
    raise invalid_parameter_value using message = 'Artikel nicht eindeutig.';
  end if;
  if p_action = 'get' then
    select * into photo from ktm_team_photo.photos where team=member.team and photo_key=p_key;
    if not found then return 'null'::jsonb; end if;
    return jsonb_build_object('dataUrl',photo.image,'label',photo.label,'version',photo.version);
  end if;
  if p_action is null or p_action not in ('seed','put','publish') then
    raise invalid_parameter_value using message = 'Unbekannte Fotoaktion.';
  end if;

  if p_image is null or octet_length(p_image) not between 32 and 1600023
     or left(p_image,27) <> 'data:image/jpeg;base64,/9j/'
     or substring(p_image from 24) !~ '^[A-Za-z0-9+/]+={0,2}$'
     or (length(p_image)-23) % 4 <> 0
     or (p_label is not null and p_label not in ('Serienfoto','Beispielfoto')) then
    raise invalid_parameter_value using message = 'Ungültiges Foto oder Foto zu groß.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(member.team::text, 701340));
  select version, octet_length(image) into old_version, old_size from ktm_team_photo.photos
    where team = member.team and photo_key = p_key;
  if old_version is not null and p_action = 'seed' then
    return jsonb_build_object('result','exists','version',old_version);
  end if;
  if p_action in ('put','publish') and old_version is distinct from p_expected then
    -- A network retry of an already stored upload is a success, not a conflict.
    if exists (select 1 from ktm_team_photo.photos where team=member.team and photo_key=p_key
                and image=p_image and label is not distinct from p_label and catalog_public = (p_action='publish')) then
      return jsonb_build_object('result','saved','version',old_version);
    end if;
    return jsonb_build_object('result','conflict','version',old_version);
  end if;
  select count(*), coalesce(sum(octet_length(image)),0) into photo_count,total_size
    from ktm_team_photo.photos where team = member.team;
  if (old_version is null and photo_count >= 2500)
    or total_size-coalesce(old_size,0)+octet_length(p_image) > 160000000 then
    raise check_violation using message = 'Der Team-Fotospeicher ist voll.';
  end if;

  insert into ktm_team_photo.photos(team,photo_key,image,label,catalog_public)
    values (member.team,p_key,p_image,p_label,(p_action='publish'))
    on conflict (team,photo_key) do update
      set image=excluded.image,label=excluded.label,catalog_public=excluded.catalog_public,version=excluded.version
    returning * into photo;
  return jsonb_build_object('result','saved','version',photo.version);
end;
$$;

create function ktm_team_photo.read_catalog_photo(p_key text default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
select case when p_key is null then
  (select coalesce(jsonb_object_agg(p.photo_key,p.version),'{}'::jsonb)
   from ktm_team_photo.photos p join ktm_team_photo.catalog_visibility v using(team)
   where p.catalog_public)
when p_key ~ '^[0-9a-f]{64}$' and length(p_key)=64 then
  (select jsonb_build_object('dataUrl',p.image,'label',p.label,'version',p.version)
   from ktm_team_photo.photos p join ktm_team_photo.catalog_visibility v using(team)
   where p.catalog_public and p.photo_key=p_key)
else null end;
$$;
revoke all on function ktm_team_photo.read_catalog_photo(text) from public, anon, authenticated;
grant execute on function ktm_team_photo.read_catalog_photo(text) to anon, authenticated;
create function public.ktm_catalog_product_photo_v1(p_key text default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select ktm_team_photo.read_catalog_photo(p_key); $$;
revoke all on function public.ktm_catalog_product_photo_v1(text) from public, anon, authenticated;
grant execute on function public.ktm_catalog_product_photo_v1(text) to anon, authenticated;
