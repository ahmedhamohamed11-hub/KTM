"""Actual customer catalog, filters, readable series and explicit project save. Synthetic data only."""
import mimetypes
from os import environ
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
url = 'https://ktm-series.test/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'),
                                 args=['--no-sandbox','--disable-dev-shm-usage'])
    width=int(environ.get('KTM_SERIES_WIDTH','390'))
    page = browser.new_page(viewport={'width':width,'height':844},is_mobile=width<600,has_touch=width<900,service_workers='block')
    page.set_default_timeout(12000)

    def serve(route):
        u=urlsplit(route.request.url)
        if u.netloc!='ktm-series.test': return route.abort()
        file=root/(u.path.lstrip('/') or 'index.html')
        if not file.is_file(): return route.fulfill(status=404,body='Not found')
        return route.fulfill(path=file,content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')

    page.route('**/*',serve)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url)
    page.locator('.ktm-evap-hero').wait_for()
    await_init = """async ()=>{
      await db.clear('materials');await db.clear('projects');await db.clear('projectMaterials');
      await db.addLocalOnly('projects',{id:'demo-series-project',name:'Projekt A'});
      const c=document.createElement('canvas');c.width=100;c.height=50;
      const ctx=c.getContext('2d');ctx.fillStyle='#267792';ctx.fillRect(0,0,100,50);
      const photo=c.toDataURL('image/png');
      const dev={manufacturer:'LG',series:'DUALCOOL Premium TEST',bauart:'Innengerät',category:'Klimageräte',unit:'Stk',image:photo,notes:'Kühlen 2,5 / Heizen 3,2 kW · 307×895×235 mm · EK privat nicht anzeigen',costPrice:44};
      const items=[
        {...dev,id:'series-photo-1',name:'Innen 2,5 Test',articleNumber:'TEST-C1',size:'2,5 kW',sellingPrice:100},
        {...dev,id:'series-photo-2',name:'Innen 3,5 Test',articleNumber:'TEST-C2',size:'3,5 kW',sellingPrice:140},
        {...dev,id:'series-outdoor',name:'LG MU3R19.U23',articleNumber:'MU3R19.U23',bauart:'Multi-Split Außengerät',series:'Multi Split R32',size:'5,27 kW',sellingPrice:1000},
        {...dev,id:'series-indoor',name:'LG AA09SP.NS1',articleNumber:'AA09SP.NS1',series:'ARTCOOL AI Mirror',size:'2,5 kW',sellingPrice:300},
        {id:'series-pump',name:'Test Kondensatpumpe',category:'Kondensat',unit:'Stk',sellingPrice:50},
        {id:'series-copper',name:'Test Kupferbund',category:'Zubehör',unit:'Stk',sellingPrice:50},
        {id:'series-valve',name:'Test Einspritzventil',category:'Klimageräte',unit:'Stk',sellingPrice:30},
        {id:'series-screw',name:'Test Schrauben',category:'Zubehör',unit:'Stk',sellingPrice:4.5},
        {id:'series-stand',name:'Test Big Foot Konsole',category:'Befestigung & Montage',unit:'Set',sellingPrice:50},
        {id:'series-bracket',name:'Test Außenwandkonsole',category:'Befestigung & Montage',unit:'Stk',sellingPrice:60},
        {id:'series-dowel',name:'Test Dübel ohne Preis',category:'Zubehör',unit:'Stk',sellingPrice:0},
      ];
      for(const row of items)await db.addLocalOnly('materials',row);
      app.navigate('produktkatalog');
    }"""
    page.evaluate(await_init)
    page.get_by_role('heading',name='Produktkatalog',exact=True).last.wait_for()
    catalog=page.locator('section.pc-book')
    assert catalog.get_by_text('Material und Lieferantenliste verwalten',exact=True).count()==0
    assert catalog.get_by_text('Schiessl-Einkaufsrabatt',exact=False).count()==0
    results=page.locator('.km-items')
    group=results.locator('.pc-series-card').filter(has_text='DUALCOOL Premium TEST')
    c1=group.locator('summary').filter(has_text='TEST-C1')
    c1.wait_for()
    assert group.locator('summary').filter(has_text='TEST-C2').is_visible()
    assert group.locator('img').bounding_box()['y'] < c1.bounding_box()['y']
    c1.click()
    assert group.locator('details[open]').get_by_text('307 × 895 × 235 mm',exact=True).is_visible()
    assert '120,00' in group.inner_text()
    assert 'EK privat' not in group.inner_text() and 'EK netto' not in results.inner_text()
    assert 'Test Kondensatpumpe' in results.inner_text() and 'Test Kupferbund' in results.inner_text()
    assert 'Test Einspritzventil' not in results.inner_text() and 'Test Schrauben' not in results.inner_text()
    areas=page.get_by_role('navigation',name='Katalogbereiche')
    areas.get_by_role('button',name='Kältetechnik',exact=True).click()
    assert 'Test Einspritzventil' in results.inner_text() and 'Test Kondensatpumpe' not in results.inner_text()
    assert 'Test Kupferbund' not in results.inner_text()
    areas.get_by_role('button',name='Montagematerial',exact=True).click()
    assert 'Test Schrauben' in results.inner_text() and 'Test Kondensatpumpe' not in results.inner_text()
    quick=page.get_by_role('navigation',name='Häufig benötigte Artikel')
    quick.get_by_role('button',name='Big Foot & Standfüße').click()
    assert 'Test Big Foot Konsole' in results.inner_text() and 'Test Schrauben' not in results.inner_text()
    quick.get_by_role('button',name='Außenwandkonsolen').click()
    assert 'Test Außenwandkonsole' in results.inner_text() and 'Test Big Foot Konsole' not in results.inner_text()
    quick.get_by_role('button',name='Befestigungsmaterial').click()
    page.get_by_label('Preisstatus').select_option('missing')
    assert 'Test Dübel ohne Preis' in results.inner_text() and 'Preis fehlt' in results.inner_text()
    assert results.get_by_role('button',name='Zur Auswahl').count()==0
    page.get_by_label('Preisstatus').select_option('priced')
    results.get_by_role('button',name='Zur Auswahl').click()
    assert page.evaluate("db.getAll('projectMaterials')").__len__()==0
    page.get_by_role('button',name='Auswahl (1)').click()
    page.get_by_role('button',name='Projekt auswählen und übernehmen').click()
    page.get_by_role('combobox',name='Zielprojekt').select_option('demo-series-project')
    page.get_by_role('button',name='Übernehmen',exact=True).click()
    page.wait_for_function("async()=> (await db.getAll('projectMaterials')).length===1")
    row=page.evaluate("async()=> (await db.getAll('projectMaterials'))[0]")
    assert row['materialId']=='series-screw' and row['price']==5.4 and row['quantity']==1 and row['projectId']=='demo-series-project'
    areas.get_by_role('button',name='Klima',exact=True).click()
    results.locator('.pc-series-card').filter(has_text='MU3R19.U23').get_by_role('button',name='Multi-Split prüfen').click()
    builder=page.locator('[data-ktm-live-combination]')
    assert builder.locator('[data-ktm-combination=outdoor]').input_value()=='series-outdoor'
    inner=builder.locator('[data-ktm-combination=indoor]')
    inner.nth(0).select_option('series-indoor')
    inner.nth(1).select_option('series-indoor')
    state=builder.locator('.pc-multi-result')
    assert state.get_attribute('data-state')=='verified' and '5,28' in state.inner_text()
    inner.nth(2).select_option('series-indoor')
    inner.nth(3).select_option('series-indoor')
    assert state.get_attribute('data-state')=='blocked'
    inner.nth(2).select_option('')
    inner.nth(3).select_option('')
    builder.get_by_role('button',name='Kombination übernehmen').click()
    assert page.get_by_text('Geprüfte Multi-Split-Kombination').is_visible()
    assert page.locator('.pc-basket').get_by_role('button',name='Entfernen').count()==1
    page.get_by_role('button',name='Projekt auswählen und übernehmen').click()
    page.get_by_role('combobox',name='Zielprojekt').select_option('demo-series-project')
    page.get_by_role('button',name='Übernehmen',exact=True).click()
    page.wait_for_function("async()=> (await db.getAll('projectMaterials')).length===4")
    placed=page.evaluate("""async()=>{
      const rooms=await db.getAll('rooms');
      return (await db.getAll('projectMaterials')).map(r=>[r.materialId,r.quantity,rooms.find(x=>x.id===r.roomId)?.name??null]).sort();
    }""")
    assert placed==[['series-indoor',1,'Zimmer 1'],['series-indoor',1,'Zimmer 2'],['series-outdoor',1,'Außengerät'],['series-screw',1,None]],placed
    page.evaluate("openKtmProjectCatalog('demo-series-project')")
    current=page.locator('.modal-overlay').locator('.pc-book')
    current.locator('.pc-series-card').first.wait_for()
    assert current.get_by_role('heading',name='Produktkatalog').is_visible()
    assert current.get_by_text('Material und Lieferantenliste verwalten',exact=True).count()==0
    assert not errors,errors
    print('Kundenkatalog: Serienfoto, Modellfelder, Preis/Kundenansicht, getrennte Bereiche, Auswahl und Preisprüfung, tatsächliche Projektübernahme erfolgreich.')
