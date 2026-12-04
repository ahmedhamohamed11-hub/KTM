"""Project hub isolated test at 390 px, no production requests."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
PID='00000000-0000-4000-8000-000000000001'
RID='00000000-0000-4000-8000-000000000003'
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
    r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  page.route('**/*',route);page.set_default_timeout(12000)
  page.goto('http://127.0.0.1:8765/')
  page.locator('.ktm-evap-hero').wait_for()
  assert page.evaluate('() => !supabaseAvailable')

  page.evaluate("""async pid=>{
    const room='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
    const separate='00000000-0000-4000-8000-000000000005';
    for(const t of ['projects','customers','rooms','materials','projectMaterials','offers','orders']) await db.clear(t);
    await db.addLocalOnly('projects',{id:pid,title:'Hub Test',status:'Neu'});
    await db.addLocalOnly('rooms',{id:room,projectId:pid,name:'Wohnzimmer'});
    await db.addLocalOnly('rooms',{id:other,projectId:pid,name:'Schlafzimmer'});
    await db.addLocalOnly('materials',{id:'SKU',name:'Kabelkanal',unit:'Stange',bundleLength:2,sellingPrice:20});
    for(const [id,pid2,rid,name,price,unit,quantity,basis] of [
      ['A',pid,room,'Kabelkanal',0,'m',3,true],
      ['B',pid,room,'Rohrisolierung',null,'m',4,false],
      ['C',pid,room,'Nicht gebraucht',0,'m',0,true],
      ['D',pid,other,'Wandkonsole',0,'Stk',1,true],
      ['E',pid,other,'Katalogpreis',null,'m',2,true],
      ['F',separate,room,'Fremdprojekt',0,'m',1,true],
      ['G',pid,other,'Falsche Preiseinheit',null,'kg',1,true]
    ]) await db.addLocalOnly('projectMaterials',{id,projectId:pid2,roomId:rid,name,price,unit,quantity,
       ...(['A','E','G'].includes(id)?{materialId:'SKU'}:{}),priceIncludesVat:basis});
    for(const [id,projectId,offerNumber,createdAt] of [
      ['offer1',pid,'ALT-ANGEBOT','2026-01-01'],
      ['offer2',pid,'NEU-ANGEBOT','2026-04-04'],
      ['offer3',separate,'FREMD-ANGEBOT','2026-11-11']
    ]) await db.addLocalOnly('offers',{id,projectId,offerNumber,createdAt,positions:[]});
    for(const [id,projectId,status,supplier,date] of [
      ['O1',pid,'Offen','Entwurf GmbH','2026-11-11'],
      ['O2',pid,'Bestellt','Lieferant B','2026-11-10'],
      ['O3',pid,'Storniert','Storno KG','2026-11-09'],
      ['O4',separate,'Bestellt','Fremd GmbH','2026-12-01']
    ]) await db.addLocalOnly('orders',{id,projectId,status,supplier,date,items:'Testring'});
    app.navigate('projects',pid);
  }""",PID)
  hub=page.locator('[data-project-hub]')
  hub.get_by_role('heading',name='Projekt auf einen Blick').wait_for()
  assert hub.get_by_text('Wohnzimmer: 2 Preise fehlen').is_visible()
  assert hub.get_by_text('Schlafzimmer: 2 Preise fehlen').is_visible()
  assert '1 bestellt · 1 offen · 1 storniert' in hub.inner_text()
  assert 'Fremd GmbH' not in hub.inner_text()
  assert hub.get_by_text('Weitere Bestellungen (1)').is_visible()
  hub.get_by_role('button',name='NEU-ANGEBOT').click()
  edit=page.locator('.modal-overlay').filter(has_text='NEU-ANGEBOT')
  edit.wait_for()
  edit.get_by_role('button',name='Abbrechen').click()
  hub.get_by_role('button',name='Lieferant B',exact=False).click()
  order=page.locator('.modal-overlay').filter(has=page.locator('#ordStatus'))
  assert order.locator('#ordStatus').input_value()=='Bestellt'
  assert order.locator('#ordItems').input_value()=='Testring'
  order.get_by_role('button',name='Abbrechen').click()
  hub.get_by_role('button',name='Wohnzimmer: 2 Preise fehlen').click()
  dialog=page.locator('.modal-overlay').filter(has_text='Verkaufspreise · Wohnzimmer')
  dialog.wait_for()
  assert dialog.locator('[data-hub-price]').count()==2
  assert 'Rohrisolierung' in dialog.inner_text()
  assert 'Wandkonsole' not in dialog.inner_text()
  dialog.locator('#hubPrice0').fill('0')
  dialog.get_by_role('button',name='Speichern').click()
  dialog.get_by_text('Bitte einen Preis über 0',exact=False).wait_for()
  dialog.locator('#hubPrice0').fill('15,50')
  dialog.get_by_role('button',name='Speichern').click()
  dialog.wait_for(state='detached')
  hub.get_by_text('Wohnzimmer: 1 Preis fehlt').wait_for()
  assert page.evaluate("""async()=>[(await db.get('projectMaterials','A')).price,
     (await db.get('materials','SKU')).sellingPrice,(await db.get('projectMaterials','B')).price,
     (await db.get('projectMaterials','F')).price]""")==[15.5,20,None,0]
  hub.get_by_role('button',name='Wohnzimmer: 1 Preis fehlt').click()
  dialog.wait_for()
  assert 'VK netto' in dialog.inner_text()
  dialog.locator('#hubPrice0').fill('12')
  dialog.get_by_role('button',name='Speichern').click()
  dialog.wait_for(state='detached')
  hub.get_by_role('button',name='Wohnzimmer: 1 Preis fehlt').wait_for(state='detached')
  assert page.evaluate("""async()=> (await db.get('projectMaterials','B')).priceIncludesVat""") is False
  assert not errors,errors
  print('OK 390 px: exakte Preispositionen je Raum, projektspezifische Netto/Brutto-Preise, letzter Angebotslink und echte Bestellstatus.')
  b.close()
