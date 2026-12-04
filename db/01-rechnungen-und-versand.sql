-- ZUERST im Staging mit dem echten Schema und authentifiziertem Testkonto prüfen.
-- Diese Migration führt keine Änderungen an bestehenden Rechnungsinhalten durch.
-- Alt-Dubletten führen absichtlich zum Abbruch, nicht zu stiller Umnummerierung.
begin;
alter table public.invoices add column if not exists snapshot jsonb;
alter table public.offers add column if not exists sent_at timestamptz;
create unique index if not exists ktm_invoice_number_unique
    on public.invoices ((coalesce(tenant_id::text, 'legacy')), invoice_number) where invoice_number is not null and invoice_number <> '';

create table if not exists public.ktm_invoice_counter (
  tenant_id uuid not null,
  yr integer not null,
  primary key (tenant_id, yr),
  last_number bigint not null check (last_number > 0)
);
alter table public.ktm_invoice_counter enable row level security;
revoke all on public.ktm_invoice_counter from public, anon, authenticated;

-- Funktion reserviert nur Nummern; sicher getrennt von der Anlage der Rechnung.
-- Bei einem gescheiterten Insert wird die Reservierung in derselben Transaktion zurückgerollt.
create or replace function public.ktm_reserve_invoice_number(y integer)
returns text
language plpgsql security definer set search_path = ''
as $$
declare n bigint;
begin
  if auth.uid() is null or y is distinct from extract(year from now() at time zone 'Europe/Vienna')::integer then
    raise exception 'Rechnungsnummer nicht verfügbar';
  end if;
  insert into public.ktm_invoice_counter as cnt (tenant_id, yr, last_number)
    select auth.uid(), y, coalesce(max(substring(invoice_number from 8)::bigint), 0) + 1
    from public.invoices where (tenant_id = auth.uid() or tenant_id is null) and invoice_number ~ ('^R-' || y::text || '-[0-9]{1,14}$')
    on conflict (tenant_id, yr) do update set last_number = greatest(cnt.last_number + 1, excluded.last_number)
    returning last_number into n;
  return 'R-' || y || '-' || lpad(n::text, greatest(4, length(n::text)), '0');
end;
$$;
revoke all on function public.ktm_reserve_invoice_number(integer) from public, anon;
grant execute on function public.ktm_reserve_invoice_number(integer) to authenticated;

create or replace function public.ktm_issue_invoice(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare r public.invoices; saved public.invoices;
begin
  if auth.uid() is null or jsonb_typeof(p->'snapshot') is distinct from 'object' then
    raise exception 'Rechnung benötigt Anmeldung und gespeicherten Stand';
  end if;
  r := jsonb_populate_record(null::public.invoices, p);
  if exists (select 1 from public.invoices i where i.id = r.id) then
    select * into saved from public.invoices i where i.id = r.id;
    return to_jsonb(saved);
  end if;
  r.invoice_number := public.ktm_reserve_invoice_number(extract(year from now() at time zone 'Europe/Vienna')::integer);
  if exists (select 1 from public.invoices i where i.tenant_id = auth.uid()
      and i.offer_id = r.offer_id and i.status is distinct from 'Storniert'
      and i.id::text is distinct from (p->>'acknowledged_id')) then
    raise exception 'Zu diesem Angebot gibt es bereits eine Rechnung. Bitte Liste synchronisieren.';
  end if;
  insert into public.invoices (id, tenant_id, invoice_number, offer_id, project_id, customer_id, date, due_date,
    skonto_rate, skonto_days, subtotal, vat_rate, vat_amount, total_price, status, payments, notes, snapshot, created_at, updated_at)
  values (r.id, auth.uid(), r.invoice_number, r.offer_id, r.project_id, r.customer_id, r.date, r.due_date,
    r.skonto_rate, r.skonto_days, r.subtotal, r.vat_rate, r.vat_amount, r.total_price, 'Offen', r.payments, r.notes, r.snapshot, now(), now())
  returning * into saved;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.ktm_issue_invoice(jsonb) from public, anon;
grant execute on function public.ktm_issue_invoice(jsonb) to authenticated;

-- Markiert Änderungen an bestehenden Rechnungen nicht als neues Original.
create or replace function public.ktm_keep_invoice_document()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Rechnungen dürfen nicht gelöscht werden'; end if;
  if new.invoice_number is distinct from old.invoice_number then raise exception 'Rechnungsnummer ist unveränderlich'; end if;
  if old.snapshot is not null and (new.snapshot, new.total_price, new.subtotal, new.vat_amount, new.date, new.due_date, new.offer_id, new.project_id, new.customer_id, new.vat_rate, new.skonto_rate, new.skonto_days, new.notes)
     is distinct from (old.snapshot, old.total_price, old.subtotal, old.vat_amount, old.date, old.due_date, old.offer_id, old.project_id, old.customer_id, old.vat_rate, old.skonto_rate, old.skonto_days, old.notes) then
    raise exception 'Originaldaten sind unveränderlich';
  end if;
  return new;
end;
$$;
drop trigger if exists ktm_invoice_document on public.invoices;
create trigger ktm_invoice_document before update or delete on public.invoices
for each row execute function public.ktm_keep_invoice_document();
commit;
