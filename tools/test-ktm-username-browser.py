"""Login and account gate in Chromium with mock Auth; no network to real accounts."""
import mimetypes
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
MOCK=r"""
window.KTM_TEAM_STAGING={origin:location.origin,supabaseUrl:'https://test-ktm.invalid'};
const identities={
 'test-inhaber@ktm-login.example.com':{id:'00000000-0000-4000-8000-000000000001',role:'owner'},
 'test-techniker@ktm-login.example.com':{id:'00000000-0000-4000-8000-000000000002',role:'technician'},
 'test-fremd@ktm-login.example.com':{id:'00000000-0000-4000-8000-000000000003',role:null},
};
let active=null;
const owner=identities['test-inhaber@ktm-login.example.com'].id, member=identities['test-techniker@ktm-login.example.com'].id;
const team='00000000-0000-4000-8000-000000000100';
const shared={id:'00000000-0000-4000-8000-000000000101',project_key:'00000000-0000-4000-8000-000000000102',
 label:'Freigabetest · Bosch 5 m',created_at:'2026-12-04T12:00:00Z',
 positions:[{article:'TEST-PIPE',name:'Testleitung',qty:5,unit:'m',gross:12}]};
let teamMember=true;
window.mockRemoveTeamAccess=()=>{teamMember=false;};
const chain=(result)=>{
 const data=Array.isArray(result)?result:result?[result]:[];
 const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:data[0]??null}),
   then:(yes,no)=>Promise.resolve({data}).then(yes,no)};
 return q;
};
window.supabase={createClient:()=>({
  auth:{
    async getSession(){return {data:{session:active}};},
    async signInWithPassword({email,password}){
      if(!identities[email]||password!=='LOCAL-TEST-ONLY')return {data:{},error:{message:'Bad login'}};
      active={user:{id:identities[email].id,email}};return {data:{session:active}};
    },
    async getUser(){return {data:{user:active?.user}};},
    async signOut(){active=null;return {};},
    onAuthStateChange(){return {};}
  },
  from(t){
    if(t==='ktm_access_members'){
      const u=active?.user;if(!u||!identities[u.email].role)return chain(null);
      return chain({user_id:u.id,username:u.email.split('@')[0],member_role:identities[u.email].role});
    }
    if(active?.user.id===owner||active?.user.id===member&&teamMember){
      if(t==='ktm_teams')return chain([{id:team,name:'Isoliertes Testteam',owner_id:owner,ek_basis_points:null}]);
      if(t==='ktm_team_members')return chain([{member_id:member}]);
      if(t==='ktm_team_project_versions')return chain([shared]);
    }
    return chain(null);
  }
})};
"""
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
 for username in ['Test-Fremd','Test-Inhaber','Test-Techniker']:
  ctx=b.new_context(viewport={'width':390,'height':844})
  page=ctx.new_page()
  errors=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  def route(r):
   u=urlsplit(r.request.url)
   if 'supabase-js' in u.path:
    r.fulfill(body=MOCK,content_type='application/javascript');return
   if u.netloc!='127.0.0.1:8765': r.abort();return
   f=ROOT/(u.path.lstrip('/') or 'index.html')
   if not f.is_file():r.fulfill(status=404,body='not found');return
   if f.name=='01-core-db-sync.js':
    r.fulfill(body=f.read_text().replace('https://byajcepqydkyoegztcgj.supabase.co','https://test-ktm.invalid'),content_type='application/javascript');return
   r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  page.route('**/*',route);page.set_default_timeout(12000)
  page.goto('http://127.0.0.1:8765/')
  page.locator('#authUsername').wait_for()
  page.evaluate("()=>{window.__ktmStartApp=async()=>{Object.assign(app,ktmV2Extensions);await db.init();app.hideSplash();app.navigate('team');window.ownerFlowStarted=true;};}")
  assert not page.locator('.app-shell').is_visible()
  page.wait_for_function('() => !supabaseAvailable && !db.db && !window.ownerFlowStarted')
  page.locator('#authUsername').fill(username)
  page.locator('#authPass').fill('LOCAL-TEST-ONLY')
  page.get_by_role('button',name='Anmelden',exact=True).click()
  if username=='Test-Fremd':
   page.get_by_text('Anmeldung nicht möglich.',exact=False).wait_for()
   assert not page.locator('.app-shell').is_visible()
   page.wait_for_function('() => !supabaseAvailable && !db.db')
  elif username=='Test-Inhaber':
   page.wait_for_function('window.ownerFlowStarted===true')
   assert page.evaluate('() => supabaseAvailable && sb===window.__ktmAuth.client')
   assert page.evaluate('() => window.__ktmPrivateDbName.endsWith("000000000001")')
  else:
   page.get_by_role('heading',name='Team · Katalog und Projektübergabe',exact=True).wait_for()
   assert not page.locator('.sidebar').is_visible()
   assert page.evaluate('() => !supabaseAvailable && db.db.name.endsWith("000000000002")')
  if username!='Test-Fremd':
   page.get_by_text('Freigabetest · Bosch 5 m',exact=True).click()
   page.get_by_text('Testleitung · TEST-PIPE',exact=True).wait_for()
   page.get_by_text('5 m',exact=True).wait_for()
  if username=='Test-Techniker':
   assert not page.get_by_role('button',name='Zugriff geben').is_visible()
   page.evaluate("mockRemoveTeamAccess();app.navigate('team');")
   page.get_by_text('Freigabetest · Bosch 5 m',exact=True).wait_for(state='detached')
  assert not errors,errors
  ctx.close()
 b.close()
 print('OK 390 px: ohne Anmeldung kein Shell-/Datenzugriff; falsches Konto bleibt gesperrt; Inhaber und Techniker sehen denselben freigegebenen 5-m-Stand bei getrennten Browser-Daten; Entzug blendet den Stand aus.')
