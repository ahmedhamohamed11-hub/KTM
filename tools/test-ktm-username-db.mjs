import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {aliasFor,validMembership,cacheName}=require('../js/00-ktm-username-auth.js');
const {PGlite}=await import(process.env.KTM_PGLITE || '@electric-sql/pglite');
const db=new PGlite();
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003';
const owner='test-inhaber',tech='test-techniker';
assert.equal(aliasFor(' TEST-Inhaber '),owner+'@ktm-login.example.com');
assert.equal(aliasFor('name@example.org'),null);
assert.notEqual(cacheName(A),cacheName(B));
assert.equal(validMembership({user:{id:A,email:aliasFor(owner)}},{user_id:B,username:owner,member_role:'owner'}),false);
assert.equal(validMembership({user:{id:A,email:aliasFor(owner)}},{user_id:A,username:owner,member_role:'owner'}),true);
assert.equal(validMembership({user:{id:A,email:aliasFor(tech)}},{user_id:A,username:owner,member_role:'owner'}),false);
const tables=['customers','equipment','events','images','invoices','maintenance','materials','offers','orders','project_materials','projects','refrigerant_log','rooms','settings'];
await db.exec(`
create role authenticated; create role anon; create schema auth;
create table auth.users(id uuid primary key,email text);
insert into auth.users values ('${A}','${aliasFor(owner)}'),('${B}','${aliasFor(tech)}'),('${C}','test@other.example');
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid() to authenticated,anon;`);
for(const t of tables)await db.exec(`create table public.${t}(id int primary key,tenant_id uuid);
grant all on public.${t} to anon,authenticated,public;
insert into public.${t} values (1,null);
create policy legacy_open on public.${t} as permissive for all to public using(true) with check(true);`);
await db.exec(await readFile('supabase/ktm-cutover/01_members_preview.sql','utf8'));
await db.query('insert into public.ktm_access_members values ($1,$2,$3),($4,$5,$6)',[A,owner,'owner',B,tech,'technician']);
const cutover=await readFile('supabase/ktm-cutover/02_reviewed_cutover_body.sql','utf8');
await assert.rejects(db.exec(cutover),/Kein bestätigter/);
const counts=Object.fromEntries(tables.map(t=>[t,1]));
function setup(c){
  return `begin; set local lock_timeout='5s'; set local ktm.cutover_approved='APPROVED_KTM_CUTOVER'; 
  set local ktm.cutover_owner='${A}'; set local ktm.cutover_technician='${B}';
  set local ktm.cutover_expected_unowned='${JSON.stringify(c)}';`;
}
await db.exec(setup({...counts,projects:0}));
await assert.rejects(db.exec(cutover),/Altbestand hat sich geändert/);
await db.exec('rollback;');
assert.equal((await db.query('select tenant_id from projects')).rows[0].tenant_id,null);
const hold=await readFile('supabase/ktm-cutover/00_emergency_hold_body.sql','utf8');
await assert.rejects(db.exec(hold),/Kein bestätigter/);
await db.exec("begin; set local ktm.hold_approved='APPROVED_KTM_CLOUD_HOLD';");
await db.exec(hold);await db.exec('commit;');
assert.equal((await db.query('select count(*) as count from projects')).rows[0].count,1);
assert.deepEqual((await db.query("select has_table_privilege('anon','projects','SELECT') as anon,has_table_privilege('authenticated','projects','SELECT') as signed")).rows,[{anon:false,signed:false}]);
await db.exec(setup(counts));
await db.exec(cutover);
await db.exec('commit;');
async function session(u,role='authenticated'){await db.exec(`reset role; set role ${role}; select set_config('request.jwt.claim.sub','${u}',false);`);}
await session(A);
for(const t of tables)assert.equal((await db.query(`select tenant_id from ${t}`)).rows[0].tenant_id,A);
await db.query('insert into projects values (2,$1)',[A]);
await assert.rejects(db.query('insert into projects values (3,$1)',[B]),/row-level/i);
await session(B);
assert.equal((await db.query('select username from ktm_access_members')).rows[0].username,tech);
for(const t of tables)assert.equal((await db.query(`select * from ${t}`)).rows.length,0);
await assert.rejects(db.query('insert into projects values (3,$1)',[B]),/row-level/i);
await session(C);
assert.equal((await db.query('select * from ktm_access_members')).rows.length,0);
assert.equal((await db.query('select * from projects')).rows.length,0);
await session('','anon');
await assert.rejects(db.query('select * from projects'),/permission denied/i);
await db.close();
console.log('OK: Benutzername, Kontentrennung im Browser-Cache und SQL-Rechte. Änderungsstopp bei anderem Altbestand; nur Inhaber sieht Altprojekte.');
