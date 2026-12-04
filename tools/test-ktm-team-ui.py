"""App Team menu with a simulated signed-in member; network is blocked."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
 page=b.new_page(viewport={'width':390,'height':844})
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 def route(r):
  u=urlsplit(r.request.url)
  if u.netloc!='127.0.0.1:8765': r.abort();return
  f=ROOT/(u.path.lstrip('/') or 'index.html')
  if not f.is_file():r.fulfill(status=404,body='not found');return
  if f.name=='01-core-db-sync.js':
   r.fulfill(body=f.read_text().replace('https://byajcepqydkyoegztcgj.supabase.co','https://ktm-test.invalid'),content_type='application/javascript')
   return
  r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
 page.route('**/*',route);page.set_default_timeout(12000)
 page.goto('http://127.0.0.1:8765/')
 page.locator('.ktm-evap-hero').wait_for()
 assert page.evaluate('() => !supabaseAvailable')
 page.evaluate("""() => {
   const id='00000000-0000-4000-8000-000000000001', member='00000000-0000-4000-8000-000000000002', owner='00000000-0000-4000-8000-000000000003';
   const catalogue={id:'00000000-0000-4000-8000-000000000004',price_date:'2026-10-09',payload:{date:'2026-10-09',excluded:1,rows:[['TEST-KANAL','Test-Kabelkanal','Test-Material',2500,1,'PCE','070','TEST']]}};
   const snapshot={id:'00000000-0000-4000-8000-000000000005',project_key:'00000000-0000-4000-8000-000000000006',label:'Bosch 5 m',created_at:'2026-12-04T12:00:00Z',
     positions:[{article:'TEST-BOSCH',name:'Bosch Einbaugerät',qty:1,unit:'Stk',gross:120},{article:'TEST-LTG',name:'Leitung',qty:5,unit:'m',gross:12}]};
   const by={ktm_teams:[{id,name:'KTM Testteam',owner_id:owner,ek_basis_points:3000}],ktm_team_members:[{member_id:member}],
     ktm_team_catalog_versions:[catalogue],ktm_team_project_versions:[snapshot]};
   window.KTM_TEAM_STAGING={origin:location.origin,supabaseUrl:SUPABASE_URL};
   window.__ktmAuth={userId:member,client:{from(t){
       const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:()=>Promise.resolve({data:by[t][0]??null}),then:(yes,no)=>Promise.resolve({data:by[t]}).then(yes,no)};
       return q;
   }}};
   window.fakeRevokeTeam=()=>{by.ktm_teams=[];by.ktm_team_members=[];by.ktm_team_catalog_versions=[];by.ktm_team_project_versions=[];};
   app.navigate('team');
 }""")
 page.get_by_text('Bosch 5 m',exact=True).click()
 page.get_by_text('5 m',exact=True).wait_for()
 assert not page.get_by_role('button',name='Zugriff geben').is_visible()
 assert not page.locator('[data-team=upload]').is_visible()
 page.get_by_role('button',name='Diesen Teamkatalog in der App verwenden').click()
 page.get_by_role('button',name='Wieder meinen lokalen Katalog verwenden').wait_for()
 page.evaluate("app.navigate('produktkatalog')")
 page.get_by_text('Aktive Quelle: Team KTM Testteam',exact=True).wait_for()
 page.locator('[data-km=q]').fill('TEST-KANAL')
 page.get_by_text('EK netto 17,50',exact=False).wait_for()
 page.evaluate("fakeRevokeTeam();app.navigate('produktkatalog');")
 page.get_by_text('Teamkatalog nicht abrufbar.',exact=False).wait_for()
 assert not page.get_by_text('TEST-KANAL',exact=False).is_visible()
 assert not errors,errors
 print('OK 390 px: Mitglied sieht freigegebenen 5-m-Materialstand und gemeinsamen EK; nach simuliertem Widerruf keine alten Teamdaten im Katalog.')
 b.close()
