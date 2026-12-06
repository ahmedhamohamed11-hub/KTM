"""Integrated calculator geometry and suggestions at 390 px, no production requests."""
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
    await db.addLocalOnly('projects',{id:pid,title:'Raumtest',customerId:cid,status:'Neu'});
    await db.addLocalOnly('rooms',{id:rid,projectId:pid,name:'Büro',length:5,width:4,height:3});
    await db.addLocalOnly('rooms',{id:'other',projectId:pid,name:'Lager'});
    for(const [id,name,manufacturer,size,bauart,price,articleNumber] of [
      ['s13','Nur kleine Setgröße 1.3','Bosch','1,3','Klimaset',100,'S13'],
      ['s15','Komplettset 1.5','Bosch','1,5','Klimaset',200,'S15'],
      ['s20','Komplettset 2.0','Bosch','2,0','Klimaset',300,'S20'],
      ['s25','Komplettset 2.5','Bosch','2,5','Klimaset',400,'S25'],
      ['bad','Kein Preis','Bosch','1,6','Klimaset',0,'BAD'],
      ['wrong','Fremde Marke','LG','1,5','Klimaset',300,'WRONG'],
      ['multi','Multi-Split einzel','Bosch','1,8','Klimaset',200,'MULTI'],
      ['wrongClass','Bosch Nur Innengerät','Bosch','1,9','Innengerät Single-Split',100,'WRONGCLASS'],
      ['multi-od','LG Außen','LG','7,9','Außengerät Multi-Split',500,'MU4R27.U42'],
      ['multi-i1','LG Innen A','LG','2,5','Innengerät Multi-Split',300,'AA09SP.NS1'],
      ['multi-i2','LG Innen B','LG','3,5','Innengerät Multi-Split',300,'AA12SP.NS1'],
      ['unsupported','LG ohne Kombinationsnachweis','LG','1,5','Innengerät Multi-Split',300,'PM05SK.NSA']
    ]) await db.addLocalOnly('materials',{id,name,manufacturer,size,bauart,sellingPrice:price,articleNumber,unit:'Stk',category:'Klimageräte'});
    for(const [id,name,category,size] of [
      ['liquid','Isoliertes Kupferrohr · Flüssigkeit','Kupfer & Rohrsysteme','1/4'],
      ['gas','Isoliertes Kupferrohr · Gas','Kupfer & Rohrsysteme','3/8'],
      ['c','Kommunikationskabel','Elektroinstallation',''],
      ['d','Kondensatschlauch','Kondensat',''],
      ['k','Kabelkanal','Kabelkanäle','']
    ]) await db.addLocalOnly('materials',{id,name,category,size,unit:'m',sellingPrice:6});
    app.navigate('calc',pid);
  }""",PID)
  page.locator('#ktmStdRoom').select_option(RID)
  heat=page.locator('.ktm-inline-heat').filter(has=page.locator('.ktm-heat'))
  assert heat.get_by_label('Raumlänge (m)').input_value()=='5'
  assert heat.get_by_label('Raumbreite (m)').input_value()=='4'
  assert heat.get_by_label('Raumhöhe (m)').input_value()=='3'
  heat.get_by_label('Fenster (Anzahl)').fill('2')
  heat.get_by_label('Personen (Anzahl)').fill('1')
  assert '20 m² Fläche · 60 m³ Volumen' in heat.locator('[data-heat-geometry]').inner_text()
  assert '1,29 kW' in heat.locator('[data-heat-out]').inner_text()
  heat.get_by_label('Raumhöhe (m)').fill('2.5')
  assert '1,12 kW' in heat.locator('[data-heat-out]').inner_text()
  page.locator('#ktmStdRoom').select_option('other')
  page.wait_for_function("""() => document.querySelector('[data-heat="roomLength"]')?.value==='' """)
  assert heat.get_by_label('Raumlänge (m)').input_value()==''
  page.locator('#ktmStdRoom').select_option(RID)
  page.wait_for_function("""() => document.querySelector('[data-heat="roomLength"]')?.value==='5' """)
  assert heat.get_by_label('Raumhöhe (m)').input_value()=='2.5'
  assert heat.get_by_label('Fenster (Anzahl)').input_value()=='2'
  page.locator('#ktmStdBrand').select_option('Bosch')
  page.locator('#ktmRequestedKW').fill('1.5')
  box=page.locator('[data-std-suggestions]')
  assert 'Komplettset 1.5' in box.inner_text()
  assert 'Komplettset 2.0' in box.inner_text()
  assert 'Komplettset 2.5' in box.inner_text()
  assert 'Setgröße 1.3' not in box.inner_text()
  assert 'Fremde Marke' not in box.inner_text()
  assert page.locator('#ktmStdKW').input_value()==''
  page.locator('#ktmRequestedKW').fill('1.4')
  assert 'Unter Richtwert / Wunsch – nur zur Prüfung' in box.inner_text()
  assert 'Setgröße 1.3' in box.inner_text()
  assert 'Komplettset 1.5' in box.inner_text()
  assert 'Komplettset 2.0' in box.inner_text()
  assert 'Kein Preis' not in box.inner_text()
  assert 'Multi-Split einzel' not in box.inner_text()
  assert box.locator('li').filter(has_text='Setgröße 1.3').locator('button').count()==0
  box.locator('li').filter(has_text='Komplettset 1.5').get_by_role('button',name='Set wählen').click()
  page.wait_for_function("()=>document.querySelector('#ktmStdKW').value==='1.5'")
  assert page.locator('#ktmStdKW').input_value()=='1.5'
  assert page.locator('#ktmStdSet').input_value()=='s15'
  page.locator('[data-stdpart="fluid"]').select_option('liquid')
  page.wait_for_function("""()=>document.querySelector('[data-stdpart="fluid"]')?.value==='liquid'""")
  page.locator('[data-stdpart="gas"]').select_option('gas')
  page.wait_for_function("""()=>document.querySelector('[data-stdpart="gas"]')?.value==='gas'""")
  page.locator('#ktmStdConfirm').check()
  page.get_by_role('button',name='Direkt zum Angebotsentwurf').click()
  page.get_by_text('Angebotsentwurf angelegt',exact=False).wait_for()
  assert page.evaluate("""async rid=>{const r=await db.get('rooms',rid),offers=await db.getAll('offers');return [r.tech.ktmHeatInputs.roomLength,r.tech.ktmHeatInputs.height,offers.length];}""",RID)==['5','2.5',1]
  page.evaluate("p=>{document.querySelector('.modal-overlay')?.remove();app.navigate('calc',p);}",PID)
  page.locator('#ktmSystemType').select_option('multi')
  rooms=page.locator('.kq-room')
  rooms.first.wait_for()
  for i in range(4):
    card=rooms.nth(i)
    card.locator('.ktm-heat summary').click()
    for name,value in [('Raumlänge (m)',str(4+i/10)),('Raumbreite (m)','4'),('Raumhöhe (m)','2.7'),('Fenster (Anzahl)','2'),('Personen (Anzahl)','1')]:
      card.get_by_label(name).fill(value)
  combo=page.locator('[data-kq-suggestions]')
  assert 'LG MU4R27.U42' in combo.inner_text()
  assert 'LG AA09SP.NS1' in combo.inner_text()
  assert 'nicht je Raum' in combo.inner_text()
  assert 'PM05SK' not in combo.inner_text()
  assert 'Bosch' not in combo.inner_text()
  assert rooms.nth(1).get_by_label('Raumlänge (m)').input_value()=='4.1'
  rooms.first.get_by_label('Raumlänge (m)').fill('30')
  assert 'Keine aus dem eigenen Katalog belegte LG-Kombination' in combo.inner_text()
  assert rooms.first.locator('[data-kr="model"]').input_value()=='AA09SP.NS1'
  rooms.first.get_by_label('Raumlänge (m)').fill('4')
  # A separate new Quattro draft keeps measured room data even after opening another view.
  page.get_by_role('button',name='Neues Quattro-Projekt').click()
  page.locator('[data-kq="customerId"]').select_option('00000000-0000-4000-8000-000000000002')
  rooms.first.locator('.ktm-heat summary').click()
  rooms.first.get_by_label('Raumlänge (m)').fill('5.5')
  rooms.first.get_by_label('Raumbreite (m)').fill('4')
  rooms.first.get_by_label('Raumhöhe (m)').fill('2.8')
  page.get_by_role('button',name='Projekt als Entwurf speichern').click()
  page.locator('[data-project-hub]').wait_for()
  record=page.evaluate("""async()=>{const p=(await db.getAll('projects')).find(x=>x.calcData?.quattro);const h=p.calcData.quattro.input.rooms[0].heat;const r=await db.get('rooms',p.calcData.quattro.roomIds[0]);return [h.roomLength,h.roomWidth,h.height,r.length,r.width,r.height];}""")
  assert record==['5.5','4','2.8',5.5,4,2.8],record
  page.get_by_role('button',name='Berechnung weiterbearbeiten').click()
  assert rooms.first.get_by_label('Raumlänge (m)').input_value()=='5.5'
  assert rooms.first.get_by_label('Raumhöhe (m)').input_value()=='2.8'
  assert not errors,errors
  print('OK 390 px: Fläche und Volumen, Höhe wirkt im Überschlag, isolierte Raumdaten, exakte/kleinere/nächstgrößere Single-Sets, begrenzte LG-Multi-Vorauswahl und Quattro-Entwurf.')
  b.close()
