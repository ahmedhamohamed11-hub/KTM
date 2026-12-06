"""Quattro new + existing customer, draft recovery and validated materials. All external traffic blocked."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import expect, sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CID='00000000-0000-4000-8000-000000000075'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
 page=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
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
 assert page.evaluate("()=>history.state.ktmRoute.page==='dashboard'")
 page.locator('[data-bnav=calc]').click()
 page.get_by_label('Anlagentyp').wait_for()
 assert page.get_by_role('button',name='Kühllast (Überschlag)',exact=True).count()==0
 single=page.locator('.ktm-inline-heat')
 single.get_by_label('Fläche (m²)').fill('25')
 single.get_by_text('Raummaße, Fenster und Personen',exact=True).click()
 single.get_by_label('Fenster (Anzahl)').fill('2')
 single.get_by_label('Personen (Anzahl)').fill('2')
 assert '1,42 kW' in single.locator('[data-heat-out]').inner_text()
 before=page.evaluate("()=>history.length")
 page.get_by_label('Anlagentyp').select_option('multi')
 assert page.evaluate("()=>history.length")==before
 assert page.evaluate("()=>history.state.ktmRoute.page==='calc' && history.state.ktmRoute.mode==='multi'")
 room=page.locator('.kq-room').first
 room.get_by_label('Fläche (m²)').fill('100')
 room.get_by_text('Raummaße, Fenster und Personen',exact=True).click()
 room.get_by_label('Fenster (Anzahl)').fill('0')
 room.get_by_label('Personen (Anzahl)').fill('0')
 assert '4,20 kW' in room.locator('[data-heat-out]').inner_text()
 assert page.locator('[data-kq=brand]').input_value()==''
 page.locator('[data-bnav=projects]').click()
 page.evaluate("()=>history.back()")
 page.wait_for_function("()=>app.currentPage==='calc' && app.ktmRoute.mode==='multi'")
 assert room.get_by_label('Fläche (m²)').input_value()=='100'
 page.evaluate("()=>history.back()")
 page.locator('.ktm-evap-hero').wait_for()
 assert page.evaluate("()=>app.currentPage==='dashboard'")
 page.evaluate("""async cid=>{
    for(const t of ['projects','customers','rooms','materials','projectMaterials','offers','orders']) await db.clear(t);
    await db.addLocalOnly('customers',{id:cid,firstName:'Kunde',lastName:'Bestand'});
    const rows=[
      ['out','LG Außengerät','MU4R27.U42','Klimageräte','Stk','',100],
      ['in','LG Innengerät','AA09SP.NS1','Klimageräte','Stk','',0],
      ['f','Kupferrohr isoliert 1/4″','F','Kupfer & Rohrsysteme/Isoliert','m','',2],
      ['g','Isoliertes Kupferrohr · Gas','G','Kupfer & Rohrsysteme','m','3/8″',3],
      ['c','Kommunikationskabel','C','Elektroinstallation','m','',4],
      ['d','Kondensatschlauch','D','Kondensat','m','',5],
      ['k','Kabelkanal','K','Kabelkanäle/Montage','Stange','80x60',6,2],
      ['z','H07RN-F 3G2,5','X040322--C','Elektroinstallation','Bund','3G2,5',231.94,100],
      ['c25','Leitungsschutzschalter Schrack AMPARO C25 · 1+N · 6 kA','AM617625--','Elektroinstallation','Stk','',27.25],
      ['e','Elektroanschluss','','Arbeitsleistung','Stk','',50],
      ['m','Arbeitsleistung Montage','','Arbeitsleistung','Stk','',1000],
      ['b','Wandkonsole','B','Befestigung & Montage','Stk','',8]
    ];
    for(const [id,name,articleNumber,category,unit,size,sellingPrice,bundleLength] of rows)
       await db.addLocalOnly('materials',{id,name,articleNumber,category,unit,size,sellingPrice,bundleLength,manufacturer:category==='Klimageräte'?'LG':'Muster'});
    app.navigate('calc');
 }""",CID)
 page.get_by_label('Anlagentyp').select_option('multi')
 def f(k):return page.locator('[data-kq='+k+']')
 f('mode').select_option('new')
 f('first').fill('Anna');f('last').fill('Test')
 assert f('title').get_attribute('placeholder')=='Klima – Anna Test'
 assert page.locator('.kq-rooms .kq-room').count()==2
 assert f('brand').is_disabled()
 f('roomCount').select_option('4')
 page.wait_for_function("() => document.querySelectorAll('.kq-rooms .kq-room').length===4")
 for i in range(4):
  page.locator('.kq-rooms .kq-room').nth(i).get_by_label('Fläche (m²)').fill('10')
 f('brand').select_option('LG')
 f('outdoor').select_option('MU4R27.U42')
 for i in range(4):
  page.locator('[data-kq-model]').nth(i).select_option('AA09SP.NS1')
 for i,value in enumerate([5,6,7,8]):
  page.locator('[data-kr=length]').nth(i).fill(str(value))
 f('mains').fill('15')
 page.locator('[data-ktm-elec=cableVerified]').check()
 assert page.locator('[data-kq-mains-article] select').is_visible()
 page.get_by_text('Absicherung und Elektroarbeit',exact=True).click()
 page.locator('[data-ktm-elec=existing]').fill('B20')
 page.locator('[data-ktm-elec=existing]').press('Tab')
 page.locator('[data-ktm-elec=swap]').check()
 page.locator('[data-ktm-elec=replacement]').fill('C25')
 page.locator('[data-ktm-elec=replacement]').press('Tab')
 assert page.locator('[data-ktm-elec=montage]').is_checked()
 expect_amount=page.locator('[data-ktm-elec=montage]').locator('..').inner_text()
 assert '1.000,00' in expect_amount or '1000,00' in expect_amount
 page.get_by_text('Pauschale ändern',exact=True).click()
 montage_net=page.locator('[data-ktm-elec=montageNet]')
 expect(montage_net).to_have_value('1000')
 page.locator('[data-ktm-elec=montagePreset]').select_option('6')
 expect(montage_net).to_have_value('1500')
 montage_net.fill('925,55')
 montage_net.press('Tab')
 assert page.locator('.kq-room').first.get_by_label('Fläche (m²)').input_value()=='10'
 page.get_by_text('Kabelkanal: Kaufmenge',exact=True).click()
 assert page.locator('.kq-duct').inner_text().find('Angebot: 26 m Bedarf · Bestellung: 13 Stangen à 2 m')>=0
 assert page.locator('.kq-prices form').count()==1  # four identical rooms, one missing SKU
 assert 'Vor der Übernahme fehlt:' in page.locator('.kq-blockers').inner_text()
 f('confirm').check()
 assert f('commit').is_disabled()
 f('draft').click()
 page.get_by_text('Multi-Split-Entwurf gespeichert.',exact=False).last.wait_for()
 page.locator('#projectDetail').get_by_role('heading',name='Klima – Anna Test').wait_for()
 assert page.evaluate("async()=> (await db.getAll('projectMaterials')).length")==0
 pid=page.evaluate("async()=> (await db.getAll('projects'))[0].id")
 page.get_by_role('button',name='Berechnung weiterbearbeiten').click()
 assert f('mains').input_value()=='15'
 assert page.locator('.kq-room').first.get_by_label('Fläche (m²)').input_value()=='10'
 assert page.locator('[data-kr=length]').nth(2).input_value()=='7'
 price=page.locator('.kq-prices form')
 assert price.get_by_text('Listenpreis netto (€ je Stk)').is_visible()
 price.locator('[name=net]').fill('0')
 price.locator('[name=source]').fill('Musterpreisliste')
 price.get_by_role('button',name='Listenpreis im Katalog speichern').click()
 page.get_by_text('Einen positiven Netto-Listenpreis',exact=False).wait_for()
 assert page.evaluate("async()=> (await db.get('materials','in')).sellingPrice")==0
 price.locator('[name=net]').fill('90,50')
 price.get_by_role('button',name='Listenpreis im Katalog speichern').click()
 page.get_by_text('Netto-Listenpreis im Katalog gespeichert.',exact=False).wait_for()
 assert price.count()==0
 assert page.evaluate("async()=>{const m=await db.get('materials','in');return m.sellingPrice===90.5 && !m.priceIncludesVat && m.notes.includes('Musterpreisliste');}")
 assert page.locator('[data-kr=length]').nth(2).input_value()=='7'
 page.locator('.kq-template summary').click()
 f('templateName').fill('LG Quattro mit Wandkonsole')
 f('templateSave').click()
 page.get_by_text('Montagevorlage gespeichert.',exact=False).wait_for()
 assert page.evaluate("async()=> {const [t]=JSON.parse(await getSetting('_ktmQuattroTemplates'));return t.materials.duct==='k' && t.mount==='bracket' && !t.rooms && !t.customerId && !t.mains;}")
 f('confirm').check()
 f('commit').click()
 page.get_by_text('Multi-Split-Material im Projekt gespeichert.',exact=False).wait_for()
 panel=page.locator('#projectDetail')
 panel.get_by_role('heading',name='Außengerät · LG MU4R27.U42').wait_for()
 assert panel.get_by_role('heading',name='🚪 Räume (4)').is_visible()
 groups=page.evaluate("""async p=>{
   const rs=await db.getByIndex('rooms','projectId',p),pm=await db.getByIndex('projectMaterials','projectId',p);
   return Object.fromEntries(rs.map(r=>[r.name,pm.filter(x=>x.roomId===r.id).map(x=>[x.materialId,x.quantity]).sort()]));
 }""",pid)
 assert groups['Außengerät']==[['b',1],['c25',1],['e',1],['m',1],['out',1],['z',15]],groups
 assert ['g',5] in groups['Wohnzimmer'] and ['c',7] in groups['Kinderzimmer 1']
 assert len(groups)==5
 assert page.evaluate("async()=> (await db.getAll('projectMaterials')).find(x=>x.materialId==='m').price")==1110.66
 assert page.evaluate("async()=> (await db.get('materials','m')).sellingPrice")==1000
 assert page.evaluate("async()=> (await db.getAll('customers')).length")==2
 panel.get_by_role('button',name='Bestellung',exact=True).click()
 page.wait_for_function("document.querySelector('#ordItems')?.value.includes('13 Stangen')")
 assert page.evaluate("async()=> (await db.getAll('orders')).length")==0
 page.evaluate("document.querySelector('.modal-overlay')?.remove(); app.navigate('quattro');")
 f('customerId').select_option(CID)
 for i in range(2):
  page.locator('.kq-rooms .kq-room').nth(i).get_by_label('Fläche (m²)').fill('10')
 f('brand').select_option('LG')
 # A saved template cannot select an unavailable copper SKU while no matching set is checked.
 assert f('brand').input_value()=='LG'
 assert f('customerId').input_value()==CID
 assert page.locator('.kq-rooms .kq-room').count()==2
 f('draft').click()
 page.get_by_text('Multi-Split-Entwurf gespeichert.',exact=False).last.wait_for()
 page.locator('#projectDetail').get_by_role('heading',name='Klima – Kunde Bestand').wait_for()
 assert page.evaluate("async()=> (await db.getAll('customers')).length")==2
 page.evaluate("app.navigate('calc')")
 page.get_by_role('button',name='Neues Projekt für Kunden',exact=True).click()
 page.locator('#stdCustomerId').select_option(CID)
 page.locator('.modal-overlay').get_by_role('button',name='Speichern',exact=True).click()
 page.locator('.modal-overlay').wait_for(state='detached')
 page.wait_for_function("""()=>document.querySelector('#ktmStdProject option:checked')?.textContent.includes('Klima – Kunde Bestand')""")
 assert not errors,errors
 print('OK 390 px: neuer/bestehender Kunde, Entwurf bei Nullpreis, Wiederaufnahme, vier Räume, korrekt getrennte Zuleitung/Konsole, Bestellung nach Gebinde.')
 b.close()
