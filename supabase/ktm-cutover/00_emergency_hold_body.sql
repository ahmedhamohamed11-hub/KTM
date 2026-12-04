-- Production contingency only: approval to pause the KTM Cloud Sync required.
-- Standalone DO body. Wrap in one transaction, SET LOCAL lock_timeout, and pass
-- the reviewed approval marker. No rows deleted, copied, or altered.
do $$
declare
  t text;
  names constant text[] := array['customers','equipment','events','images','invoices','maintenance','materials','offers','orders','project_materials','projects','refrigerant_log','rooms','settings'];
begin
  if current_setting('ktm.hold_approved',true) is distinct from 'APPROVED_KTM_CLOUD_HOLD' then
    raise exception 'Kein bestätigter KTM-Cloud-Stopp.';
  end if;
  foreach t in array names loop
    execute format('lock table public.%I in access exclusive mode',t);
  end loop;
  foreach t in array names loop
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy ktm_temporary_hold on public.%I as restrictive for all to anon,authenticated using(false) with check(false)',t);
  end loop;
end$$;
