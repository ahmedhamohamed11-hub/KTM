"""Isolated browser: Bosch 5 m -> project -> offer and order, no production requests."""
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
    const cid='00000000-0000-4000-8000-000000000002', rid='00000000-0000-4000-8000-000000000003';
    for(const t of ['projects','customers','rooms','materials','projectMaterials','offers','orders']) await db.clear(t);
    await db.addLocalOnly('customers',{id:cid,firstName:'KTM',lastName:'Test'});
    await db.addLocalOnly('projects',{id:pid,title:'Bosch 5 m',customerId:cid, status:'Neu'});
    await db.addLocalOnly('rooms',{id:rid,projectId:pid,name:'Testzimmer'});
    const rows=[
      ['SET','Bosch Climate 3000i','Klimageräte','Stk','2,6',100,'Bosch','A00.7029',{bauart:'Klimaset'}],
      ['L1','Flüssigkeitsrohr','Kupfer & Rohrsysteme','Bund','1/4″',120,'Test','L1',{bundleLength:20,priceIncludesVat:true}],
      ['L2','Gasrohr','Kupfer & Rohrsysteme','m','3/8″',8,'Test','L2',{}],
      ['K1','Kommunikationskabel','Elektroinstallation','m','',2,'Test','K1',{}],
      ['S1','Kondensatschlauch','Kondensat','m','',3,'Test','S1',{}],
      ['KK1','Kabelkanal','Kabelkanäle','Stange','80×60',24,'Test','KK1',{bundleLength:2}]
    ];
    for(const [id,name,category,unit,size,sellingPrice,manufacturer,articleNumber,extra] of rows)
      await db.addLocalOnly('materials',{id,name,category,unit,size,sellingPrice,manufacturer,articleNumber,...extra});
    app.navigate('projects',pid);
  }""",PID)
  page.get_by_role('button',name='Klima kalkulieren').click()
  assert page.locator('#ktmStdProject').input_value()==PID
  page.locator('#ktmStdRoom').select_option(RID)
  page.locator('#ktmStdBrand').select_option('Bosch')
  page.locator('#ktmStdKW').select_option('2.6')
  page.locator('#ktmStdDiscount').fill('20')
  page.locator('#ktmStdDiscount').press('Tab')
  page.locator('#ktmStdConfirm').check()
  page.locator('#ktmStdAddProject').click()
  page.get_by_text('Materialliste im Projekt gespeichert.',exact=False).wait_for()
  project=page.locator('#projectDetail')
  project.wait_for()
  rows=page.evaluate("async()=> (await db.getAll('projectMaterials')).map(x=>[x.materialId,x.quantity,x.roomId])")
  assert len(rows)==6 and all(x[2]==RID for x in rows) and next(x[1] for x in rows if x[0]=='KK1')==5,rows
  project.get_by_role('button',name='Klima kalkulieren').click()
  page.locator('#ktmStdConfirm').check()
  page.locator('#ktmStdAddProject').click()
  page.get_by_text('Nichts doppelt hinzugefügt.',exact=False).wait_for()
  assert page.evaluate("async()=> (await db.getAll('projectMaterials')).length")==6
  page.evaluate("p=>app.navigate('projects',p)",PID)
  project.get_by_role('button',name='Angebot',exact=True).click()
  offer=page.locator('.modal-overlay').filter(has=page.locator('#offerNumberInput'))
  assert offer.locator('#offerDiscountRate').input_value()=='20'
  offer.locator('#offerPosList').get_by_text('Kabelkanal',exact=False).first.wait_for()
  offer.locator('#offerNumberInput').fill('TEST-KIT-1')
  offer.locator('.save-btn').click();offer.wait_for(state='detached')
  result=page.evaluate("async()=>{const [o]=await db.getAll('offers');return [o.positions.length,o.totalPrice]}")
  assert abs(result[1]-240)<0.05 and result[0]==6,result
  page.evaluate("p=>{document.querySelector('.modal-overlay')?.remove();app.navigate('projects',p)}",PID)
  project.get_by_role('button',name='Bestellung',exact=True).click()
  order=page.locator('.modal-overlay').filter(has=page.locator('#ordItems'))
  assert 'Kabelkanal' in order.locator('#ordItems').input_value()
  assert page.evaluate("async()=> (await db.getAll('orders')).length")==0
  assert not errors,errors
  print('OK 390 px: Bosch 5 m, sechs Artikel im gewählten Raum, kein Dublettensatz, Angebot übernimmt Rabatt und Bestellliste übernimmt dieselbe Materialliste.')
  b.close()
