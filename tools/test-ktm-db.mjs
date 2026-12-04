import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const db=new PGlite();
await db.exec(`
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated;
create table offers (id uuid primary key);
create table invoices (
  id uuid primary key, tenant_id uuid, invoice_number text, offer_id uuid, project_id uuid, customer_id uuid,
  date date, due_date date, skonto_rate numeric, skonto_days integer, subtotal numeric, vat_rate numeric,
  vat_amount numeric, total_price numeric, status text, payments jsonb, notes text, created_at timestamptz, updated_at timestamptz
);
alter table invoices enable row level security;
create policy mine on invoices using(tenant_id=auth.uid()) with check(tenant_id=auth.uid());
grant select,insert,update,delete on invoices to authenticated;
insert into invoices(id, invoice_number) values ('af000000-0000-0000-0000-000000000001','R-'||extract(year from now() at time zone 'Europe/Vienna')::int||'-9999');
`);
await db.exec(await readFile(new URL('../db/01-rechnungen-und-versand.sql', import.meta.url),'utf8'));
await db.exec("set role authenticated; set request.jwt.claim.sub='bf000000-0000-0000-0000-000000000001';");
const mk = (n,offer=n)=> ({id:`ac000000-0000-0000-0000-00000000000${n}`,offer_id:`dc000000-0000-0000-0000-00000000000${offer}`,snapshot:{version:1},subtotal:100,total_price:100,vat_amount:0,date:'2026-12-04'});
const issue = async r => (await db.query('select public.ktm_issue_invoice($1::jsonb) i',[JSON.stringify(r)])).rows[0].i;
const first = await issue(mk(1));
assert.match(first.invoice_number,/-10000$/);
const [second, third] = await Promise.all([issue(mk(2)),issue(mk(3))]);
assert.notEqual(second.invoice_number,third.invoice_number);
await assert.rejects(issue(mk(4,3)),/bereits eine Rechnung/);
await assert.rejects(db.exec(`delete from invoices where id='${second.id}'`),/nicht gelöscht/);
await assert.rejects(db.exec(`update invoices set total_price=999 where id='${second.id}'`),/unveränderlich/);
await db.exec(`update invoices set status='Storniert' where id='${second.id}'`);
const fourth=await issue(mk(4));
assert.match(fourth.invoice_number,/-10003$/);
assert.equal((await issue(mk(1))).invoice_number,first.invoice_number);
await db.exec("set role anon");
await assert.rejects(issue(mk(5)),/permission denied/);
console.log('OK: PostgreSQL-Testschema – Start ab Altnummer, eindeutige Vergabe, Doppelklick, Storno ohne Wiedervergabe, Originalsperre und Anmeldung.');
await db.close();
