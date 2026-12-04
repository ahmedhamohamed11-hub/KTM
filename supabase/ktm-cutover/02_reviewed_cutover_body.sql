-- Run inside a single explicit transaction ON THE VERIFIED DATABASE ONLY AFTER
-- approval, backup, account login tests, and reviewed per-table ownership counts.
-- With no required local parameters the script intentionally refuses to act.
-- This file is NOT under supabase/migrations, to prevent auto-applying it.
do $$
declare
  owner uuid;
  technician uuid;
  expected jsonb;
  table_name text;
  pending bigint;
  foreign_owners bigint;
  names constant text[] := array['customers','equipment','events','images','invoices','maintenance','materials','offers','orders','project_materials','projects','refrigerant_log','rooms','settings'];
begin
  if current_setting('ktm.cutover_approved',true) is distinct from 'APPROVED_KTM_CUTOVER' then
    raise exception 'Kein bestätigter KTM-Umschaltvorgang.';
  end if;
  owner:=nullif(current_setting('ktm.cutover_owner',true),'')::uuid;
  technician:=nullif(current_setting('ktm.cutover_technician',true),'')::uuid;
  expected:=nullif(current_setting('ktm.cutover_expected_unowned',true),'')::jsonb;
  if owner is null or technician is null or owner=technician or expected is null or jsonb_typeof(expected)<>'object'
  then raise exception 'Zwei getrennte Konten und geprüfte Altbestände erforderlich.';end if;
  if not exists (select 1 from public.ktm_access_members m join auth.users u on u.id=m.user_id
      where m.user_id=owner and m.member_role='owner' and lower(u.email)=m.username||'@ktm-login.example.com')
     or not exists (select 1 from public.ktm_access_members m join auth.users u on u.id=m.user_id
      where m.user_id=technician and m.member_role='technician' and lower(u.email)=m.username||'@ktm-login.example.com')
  then raise exception 'Bestätigte Login-Konten stimmen nicht mit der KTM-Liste überein.';end if;

  -- Same stable lock order for verification, backfill, and role changes.
  -- No data rows can change between the approved counts and the cutover.
  foreach table_name in array names loop
    execute format('lock table public.%I in access exclusive mode',table_name);
  end loop;
  foreach table_name in array names loop
    execute format('select count(*) filter (where tenant_id is null), count(*) filter (where tenant_id is not null and tenant_id <> $1) from public.%I',table_name)
      into pending,foreign_owners using owner;
    if foreign_owners<>0 or not(expected ? table_name)
       or coalesce((expected->>table_name) !~ '^[0-9]+$',true)
       or (expected->>table_name)::bigint<>pending
    then raise exception 'Altbestand hat sich geändert oder enthält andere Eigentümer: %',table_name;end if;
  end loop;

  foreach table_name in array names loop
    execute format('update public.%I set tenant_id=$1 where tenant_id is null',table_name) using owner;
    execute format('alter table public.%I enable row level security',table_name);
    execute format('drop policy if exists ktm_temporary_hold on public.%I',table_name);
    execute format('revoke all on public.%I from public, anon, authenticated',table_name);
    execute format('grant select,insert,update,delete on public.%I to authenticated',table_name);
    -- This restrictive policy is ANDed with any old permissive policies. Do not copy
    -- ownership from client/user metadata. The technician only sees Team shares.
    execute format('create policy ktm_private_owner_guard on public.%I as restrictive for all to authenticated
      using (tenant_id=(select auth.uid()) and exists(select 1 from public.ktm_access_members m
        where m.user_id=(select auth.uid()) and m.member_role=''owner''))
      with check (tenant_id=(select auth.uid()) and exists(select 1 from public.ktm_access_members m
        where m.user_id=(select auth.uid()) and m.member_role=''owner''))',table_name);
    execute format('create policy ktm_private_owner_allow on public.%I for all to authenticated
      using (tenant_id=(select auth.uid())) with check(tenant_id=(select auth.uid()))',table_name);
  end loop;
end$$;
