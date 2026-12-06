-- Isolated photo-only access. No change to existing Supabase Auth, app tables or policies.
create schema ktm_team_photo;
revoke all on schema ktm_team_photo from public, anon, authenticated;

create table ktm_team_photo.members (
  secret_hash bytea primary key check (octet_length(secret_hash) = 32),
  team uuid not null,
  display_name text not null,
  enabled boolean not null default true
);
create table ktm_team_photo.photos (
  team uuid not null,
  photo_key text not null check (photo_key ~ '^[0-9a-f]{64}$'),
  image text not null check (octet_length(image) between 32 and 1600023),
  label text check (label in ('Serienfoto','Beispielfoto')),
  version uuid not null default gen_random_uuid(),
  primary key (team, photo_key)
);
alter table ktm_team_photo.members enable row level security;
alter table ktm_team_photo.photos enable row level security;
revoke all on all tables in schema ktm_team_photo from public, anon, authenticated;

create function ktm_team_photo.access_photo(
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
  if p_action is null or p_action not in ('seed','put') then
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
  if p_action = 'put' and old_version is distinct from p_expected then
    -- A network retry of an already stored upload is a success, not a conflict.
    if exists (select 1 from ktm_team_photo.photos where team=member.team and photo_key=p_key
                and image=p_image and label is not distinct from p_label) then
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

  insert into ktm_team_photo.photos(team,photo_key,image,label)
    values (member.team,p_key,p_image,p_label)
    on conflict (team,photo_key) do update
      set image=excluded.image,label=excluded.label,version=excluded.version
    returning * into photo;
  return jsonb_build_object('result','saved','version',photo.version);
end;
$$;
revoke all on function ktm_team_photo.access_photo(text,text,text,text,text,uuid) from public, anon, authenticated;
grant usage on schema ktm_team_photo to anon, authenticated;
grant execute on function ktm_team_photo.access_photo(text,text,text,text,text,uuid) to anon, authenticated;

-- The Data API exposes only this invoker wrapper; the schema above is not exposed.
create function public.ktm_product_photo_v1(
  p_code text, p_action text, p_key text default null,
  p_image text default null, p_label text default null, p_expected uuid default null
) returns jsonb language sql security invoker set search_path = ''
as $$ select ktm_team_photo.access_photo(p_code,p_action,p_key,p_image,p_label,p_expected); $$;
revoke all on function public.ktm_product_photo_v1(text,text,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.ktm_product_photo_v1(text,text,text,text,text,uuid) to anon, authenticated;
