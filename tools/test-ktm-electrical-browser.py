"""Isolated browser: Single-Split electrical quote and transfer, no production requests."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
import re
from playwright.sync_api import expect, sync_playwright
ROOT=Path(__file__).resolve().parents[1]
PID='00000000-0000-4000-8000-000000000001'
RID='1001'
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
    const cid='00000000-0000-4000-8000-000000000002', rid='1001';
    for(const t of ['projects','customers','rooms','materials','projectMaterials','offers','orders']) await db.clear(t);
    await db.addLocalOnly('customers',{id:cid,firstName:'KTM',lastName:'Test'});
    await db.addLocalOnly('projects',{id:pid,title:'Bosch 5 m',customerId:cid, status:'Neu'});
    await db.addLocalOnly('rooms',{id:rid,projectId:pid,name:'Testzimmer'});
    await db.addLocalOnly('rooms',{id:'00000000-0000-4000-8000-000000000004',projectId:pid,name:'Büro'});
    const rows=[
      ['LG','Standard II Set 5 kW','Klimageräte','Stk','5',1500,'LG','EZ18CYN.CSK1+EZ18CYU.CL2I',{bauart:'Klimaset'}],
      ['H','Kupferrohr isoliert 1/2″','Kupfer & Rohrsysteme','m','1/2',6,'Test','109547',{purchasePrice:3}],
      ['Z','H07RN-F 3G2,5','Elektroinstallation','Bund','3G2,5',231.94,'Schrack','X040322--C',{bundleLength:100}],
      ['LS','Leitungsschutzschalter 20A/C','Elektroinstallation','Stk','',18.8,'Test','530 0454',{}],
      ['E','Elektroanschluss','Arbeitsleistung','Stk','',50,'Test','',{}],
      ['P','Arbeitsleistung Montage','Arbeitsleistung','Stk','',1000,'Test','',{}],
      ['SET','Bosch Climate 3000i','Klimageräte','Stk','2,6',100,'Bosch','A00.7029',{bauart:'Klimaset'}],
      ['L1','Kupferrohr isoliert 1/4″ · 0,8 mm','Kupfer & Rohrsysteme/Kupferrohre','Bund','1/4″',346.08,'Test','109545',{bundleLength:50,purchasePrice:173.04,priceIncludesVat:false}],
      ['L2','Cupex Gel Kupferrohr 3/8″ · Wand 0,8 mm','Kupfer & Rohrsysteme/Kupferrohre','m','',7.82,'Test','525 0306',{purchasePrice:3.91}],
      ['L3','Isoliertes Kupferrohr 3/8″ · andere Serie','Kupfer & Rohrsysteme/Kupferrohre','m','3/8″',5,'Test','ANDERS',{}],
      ['K1','Kommunikationskabel 4x1,5 mm2','Elektroinstallation','m','',2,'Test','K1',{customData:{ktmEkBenchmark:{net:2.33,unit:'m',url:'https://example.test/price',label:'Preisquelle Test'}}}],
      ['K2','Kommunikationsleitung andere Ausführung','Elektroinstallation','m','',5,'Test','K2',{}],
      ['K5','H05VV 5G 1,5gr','Elektroinstallation/Anschlussleitungen','Bund','',168.05,'Test','530 0320',{bundleLength:100}],
      ['KC','PVC-Mantelleitung 4 × 1,5 mm² · Climastore','Elektroinstallation/Anschlussleitungen','Bund','',119.05,'','105634',{bundleLength:50,purchasePrice:59.53,dealerDiscount:50,supplier:'Climastore'}],
      ['S1','Kondensatschlauch','Kondensat/Kondensatschläuche','m','',3,'Test','S1',{}],
      ['KK1','Kabelkanal','Kabelkanäle','Stange','80×60',24,'Test','KK1',{bundleLength:2}],
      ['KM1','Optimal Kanal 80×60','Kabelkanäle/Rohrleitungskanäle','m','',10.7,'Test','410 0200',{}],
      ['F1','LC Standfuß 600','Befestigung & Montage/Standfüße','Stk','',38.29,'SUMO','109334',{}],
      ['F2','Sumo LC Standfuß 600','Befestigung & Montage/Standfüße','Set','',38.29,'SUMO','109 334',{}],
      ['WC1','Wandkonsole Außengerät','Befestigung & Montage/Konsolen','Stk','',30,'Test','WC1',{}]
    ];
    for(const [id,name,category,unit,size,sellingPrice,manufacturer,articleNumber,extra] of rows)
      await db.addLocalOnly('materials',{id,name,category,unit,size,sellingPrice,manufacturer,articleNumber,...extra});
    app.navigate('projects',pid);
  }""",PID)
  project=page.locator('#projectDetail')
  project.get_by_role('button',name='Klima kalkulieren').click()
  page.locator('#ktmStdRoom').select_option(RID)
  page.locator('#ktmStdBrand').select_option('LG')
  page.locator('#ktmStdKW').select_option('5')
  expect(page.locator('[data-std-electrical]')).to_contain_text('Circuit Breaker 20 A')
  expect(page.locator('[data-std-electrical]')).to_contain_text('B-/C-Charakteristik hier nicht angegeben')
  expect(page.locator('[data-stdpart="comm"]')).to_have_value('KC')
  expect(page.locator('[data-stdpart="comm"]').locator('xpath=ancestor::div[contains(@class,"ktm-std-row")]')).to_contain_text('1,19 € netto · 1,43 € brutto je m')
  page.locator('[data-stdpart="comm"]').select_option('K1')
  expect(page.get_by_text('Online-Vergleich (kein bestätigter EK):')).to_contain_text('2,33 € netto/m')
  expect(page.get_by_text('Bei diesem LG-Set nennt der',exact=False)).to_contain_text('4 × 1,0 mm² inkl. Schutzleiter')
  comm=page.locator('[data-stdpart="comm"]')
  comm.select_option('K5')
  expect(comm).to_have_value('K5')
  expect(comm.locator('xpath=ancestor::div[contains(@class,"ktm-std-row")]')).to_contain_text('Kalkulations-EK: 1,00 € netto · 1,20 € brutto je m')
  comm.select_option('K1')
  expect(page.locator('[data-stdpart="duct"]')).to_have_value('KM1')
  page.locator('#ktmStdProject').select_option('')
  page.locator('#ktmStdSave').click()
  expect(page.locator('#ktmStdSaveStatus')).to_contain_text('ein Projekt wählen oder anlegen')
  page.locator('#ktmStdProject').select_option(PID)
  page.locator('#ktmStdRoom').select_option(RID)
  def e(key): return page.locator('[data-ktm-elec="'+key+'"]')
  def fill(key,value):
    e(key).fill(value);e(key).press('Tab')
  def configure():
    expect(e('cable')).to_have_value('Z')
    fill('length','12.5')
    e('cableVerified').check()
    fill('existing','B16')
    expect(page.locator('[data-std-electrical]')).to_contain_text('weicht von der Herstellerangabe ab')
    e('swap').check()
    fill('replacement','C20')
    e('montage').check()
    expect(e('montageNet')).to_have_value('300')
    fill('montageNet','325,50')
  configure()
  page.locator('#ktmStdRoom').select_option('00000000-0000-4000-8000-000000000004')
  expect(e('length')).to_have_value('')
  expect(e('cableVerified')).not_to_be_checked()
  expect(e('swap')).not_to_be_checked()
  page.locator('#ktmStdRoom').select_option(RID)
  configure()
  page.locator('#ktmStdDiscount').fill('20')
  page.locator('#ktmStdDiscount').press('Tab')
  page.locator('#ktmStdConfirm').check()
  page.locator('#ktmStdSave').click()
  page.get_by_text('Angebotsentwurf angelegt.',exact=False).wait_for()
  quote=page.evaluate("""async()=>Object.fromEntries((await db.getAll('offers'))[0].positions.map(x=>[x.materialId,[x.quantity,x.unit,x.discount]]))""")
  assert page.evaluate("async()=> (await db.getAll('offers'))[0].positions.find(x=>x.materialId==='P').price")==325.5
  assert page.evaluate("async()=> (await db.getAll('offers'))[0].positions.find(x=>x.materialId==='K1').purchasePriceNet")==1
  assert quote['Z']==[12.5,'m',20] and quote['LS']==[1,'Stk',20] and quote['E']==[1,'Stk',0] and quote['P']==[1,'Stk',0],quote
  page.evaluate("p=>{document.querySelector('.modal-overlay')?.remove();app.navigate('projects',p)}",PID)
  project.get_by_role('button',name='Klima kalkulieren').click()
  page.locator('#ktmStdConfirm').check()
  page.locator('#ktmStdAddProject').click()
  page.get_by_text('Materialliste im Projekt gespeichert.',exact=False).wait_for()
  grouped=page.evaluate("""async p=>{
    const rooms=await db.getByIndex('rooms','projectId',p), lines=await db.getByIndex('projectMaterials','projectId',p);
    return Object.fromEntries(rooms.map(r=>[r.name,lines.filter(l=>l.roomId===r.id).map(l=>[l.materialId,l.quantity]).sort()]));
  }""",PID)
  assert grouped['Außengerät · Testzimmer']==[['E',1],['LS',1],['Z',12.5]],grouped
  assert ['P',1] in grouped['Testzimmer'],grouped
  assert page.evaluate("async()=> (await db.getAll('projectMaterials')).find(x=>x.materialId==='P').price")==390.6
  assert page.evaluate("async()=> (await db.get('materials','P')).sellingPrice")==1000
  assert not errors,errors
  print('OK 390 px: Single-Split LS/cable confirmation reset between rooms, labor in offer, separate exterior project group.')
  b.close()
