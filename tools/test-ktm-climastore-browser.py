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
    page.evaluate("""async pid=>{
       for(const t of ['projects','materials','projectMaterials','offers']) await db.clear(t);
       await setSetting('dealerDiscounts',JSON.stringify({'Lieferant:Klimastore':12.5}));
       window.__ktmDealerDiscounts=null;
       await db.addLocalOnly('projects',{id:pid,title:'Synthetische Klima'});
       await db.addLocalOnly('materials',{id:'ktm-multi',name:'Samsung Test Multi Innengerät',manufacturer:'Samsung',articleNumber:'DEMO-09 (Multi)',unit:'Stk',sellingPrice:555});
       app.navigate('settings','catalog-lists');
    }""",PID)
    head='Lieferant;Hersteller;Serie;Kataloggruppe;Modellcode;Einheit;Listenpreis_netto_EUR;Preisstand;Quelle;Hinweis'
    one='Climastore;Samsung;Test;Multi-Split Innengerät;DEMO-09;Stk;200;Test;Fixture;'
    two='Climastore;Samsung;Test;Single-Split Innengerät;DEMO-09;Stk;300;Test;Fixture;'
    inp=page.locator('#stgCatalogClimastore')
    inp.set_input_files({'name':'test.csv','mimeType':'text/csv','buffer':(head+'\n'+one+'\n'+one).encode()})
    page.get_by_text('Doppelte Preiszeile für DEMO-09',exact=False).wait_for()
    inp.set_input_files({'name':'test.csv','mimeType':'text/plain','buffer':(head+'\n'+one+'\n'+two).encode()})
    page.get_by_text('Gespeichert: 2 Preiszeilen.',exact=True).wait_for()
    assert page.evaluate("""async()=> (await db.getAll('materials')).length===1 && (await db.getAll('offers')).length===0""")
    page.evaluate("pid=>openKtmProjectCatalog(pid)",PID)
    overlay=page.locator('.modal-overlay').filter(has_text='Climastore')
    overlay.locator('[data-pc=source]').select_option('clima')
    card=overlay.locator('.pc-series-model').filter(has_text='240,00')
    card.get_by_text('240,00',exact=False).wait_for()
    assert overlay.locator('.pc-series-model').filter(has_text='360,00').get_by_role('button',name='Zur Auswahl').count()==0
    card.get_by_role('button',name='Zur Auswahl').click()
    overlay.get_by_role('button',name='Auswahl (1)').click()
    overlay.get_by_role('button',name='In dieses Projekt übernehmen').click()
    page.wait_for_function("async()=> (await db.getAll('projectMaterials')).length===1")
    assert page.evaluate("""async()=> {
      const m=(await db.getAll('materials'))[0], row=(await db.getAll('projectMaterials'))[0];
      return m.sellingPrice===555 && row.materialId==='ktm-multi' && row.price===240 && row._ktmCatalogEkNet===175;
    }""")
    assert not errors, errors
    print('OK 390 px: private CSV, duplicates blocked, variant separation, project price snapshot without master edits.')
    browser.close()
