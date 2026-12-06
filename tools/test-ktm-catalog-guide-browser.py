"""Private, isolated end-to-end test at phone width, no external traffic."""
from pathlib import Path
from os import environ
from io import BytesIO
import zipfile
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
PID='00000000-0000-4000-8000-000000000001'
RID='00000000-0000-4000-8000-000000000003'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
    page=browser.new_page(viewport={'width':390,'height':844})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    def route_local(route):
        u=urlsplit(route.request.url)
        if u.netloc!='127.0.0.1:8765':
            route.abort();return
        f=root/(u.path.lstrip('/') or 'index.html')
        if not f.is_file():route.fulfill(status=404,body='not found');return
        route.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
    page.route('**/*',route_local)
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:8765/')
    page.locator('.ktm-evap-hero').wait_for()
    assert page.evaluate("() => !supabaseAvailable")
    page.evaluate("""async()=>{
      await db.clear('materials');
      const records=[
        {articleNumber:'DEMO-S',name:'Single-Split Set Demo',manufacturer:'LG',category:'Klimageräte',bauart:'Single-Split Komplettset'},
        {articleNumber:'MU4R77.TEST',name:'LG Test Außengerät',manufacturer:'LG',category:'Klimageräte'},
        {articleNumber:'UNKNOWN-A',name:'LG Typ unklar',manufacturer:'LG',category:'Klimageräte'},
        {articleNumber:'BOSCH-1',name:'Bosch Single-Split Gerät',manufacturer:'Bosch',category:'Klimageräte'},
        {articleNumber:'AC-1',name:'LG Kabeladapter',manufacturer:'LG',category:'Zubehör'},
        {articleNumber:'FTXF25F',name:'Daikin FTXF25F',manufacturer:'Daikin',category:'Klimageräte'}
      ];
      for(const row of records)await db.addLocalOnly('materials',{...row,unit:'Stk',sellingPrice:100});
      app.navigate('produktkatalog');
    }""")
    page.get_by_role('button',name='Klimageräte',exact=True).click()
    page.get_by_text('Klimageräte: Marke wählen',exact=True).wait_for()
    assert page.locator('.km-card:visible').count()==0
    page.get_by_role('button',name='LG',exact=True).click()
    assert page.locator('.km-card:visible').count()==0
    page.get_by_role('button',name='Single-Split',exact=True).click()
    assert page.locator('.km-card:visible').count()==1
    page.locator('.km-card').get_by_text('Single-Split Set Demo',exact=True).wait_for()
    page.locator('.km-card').get_by_text('Symbolbild',exact=True).wait_for()
    page.get_by_role('button',name='Multi-Split',exact=True).click()
    assert page.locator('.km-card:visible').count()==1
    page.locator('.km-card').get_by_text('LG Test Außengerät',exact=True).wait_for()
    page.get_by_role('button',name='Zuordnung offen',exact=True).click()
    page.locator('.km-card').get_by_text('LG Typ unklar',exact=True).wait_for()
    page.get_by_role('button',name='Andere Marke',exact=True).click()
    page.get_by_role('button',name='Bosch',exact=True).click()
    page.get_by_role('button',name='Single-Split',exact=True).click()
    page.locator('.km-card').get_by_text('Bosch Single-Split Gerät',exact=True).wait_for()
    page.get_by_role('button',name='Alle Warengruppen',exact=True).click()
    page.locator('.km-card').get_by_text('LG Kabeladapter',exact=True).wait_for()
    ref=page.locator('.km-card').filter(has_text='Daikin FTXF25F')
    assert ref.get_by_role('link',name='Serienfoto bei Daikin',exact=False).get_attribute('href').endswith('/FTXF-F.html')
    assert ref.locator('img').count()==0
    assert page.locator('.km-card').filter(has_text='LG Kabeladapter').locator('.pc-photo-source').count()==0
    page.get_by_role('button',name='Foto-Paket laden',exact=True).click()
    pack=page.locator('[data-kmp-pack]')
    pack.wait_for()
    import json
    pic=page.evaluate("""()=>{const c=document.createElement('canvas');c.width=30;c.height=15;const t=c.getContext('2d');t.fillStyle='red';t.fillRect(0,0,30,15);return c.toDataURL('image/png');}""")
    pack.locator('input[type=file]').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps({'version':1,'items':[{'manufacturer':'Bosch','articleNumber':'BOSCH-1','dataUrl':pic,'label':'Serienfoto'}]}).encode()})
    pack.get_by_text('1 eindeutige Zuordnung(en), 0 übersprungen.',exact=True).wait_for()
    pack.locator('[data-kmp-pack-confirm]').check()
    page.locator('.modal-overlay').filter(has=pack).get_by_role('button',name='Speichern').click()
    pack.wait_for(state='detached')
    card=page.locator('.km-card').filter(has_text='Bosch Single-Split Gerät')
    card.scroll_into_view_if_needed()
    card.get_by_text('Serienfoto',exact=True).wait_for()
    assert card.locator('img').count()==1
    assert not errors,errors
    print('OK 390 px: guided brand and split browse, unknown isolation, placeholder and local series label.')
    browser.close()
