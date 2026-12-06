"""Offline material-photo UI test at 390 px, using generated solid-color test images."""
import base64
import json
import mimetypes
from os import environ
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM', '/usr/bin/chromium'),
                                 args=['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'])
    page = browser.new_page(viewport={'width': 390, 'height': 844},
                            is_mobile=True, has_touch=True, service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route_local(route):
        u = urlsplit(route.request.url)
        if u.netloc != '127.0.0.1:8765':
            route.abort()
            return
        file = root / (u.path.lstrip('/') or 'index.html')
        if not file.is_file():
            route.fulfill(status=404, body='Not found')
            return
        route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')

    page.route('**/*', route_local)
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:8765/')
    page.locator('.ktm-evap-hero').wait_for()
    assert page.evaluate('() => !supabaseAvailable')
    old, photo = page.evaluate("""() => ['#5d6596','#19b15a'].map(color=>{
       const canvas=document.createElement('canvas');canvas.width=80;canvas.height=40;
       const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,80,40);return canvas.toDataURL('image/png');
    })""")
    page.evaluate("""async old=>{
       await db.clear('materials');
       const shared={manufacturer:'Muster',category:'Kabelkanäle',unit:'Stk',sellingPrice:10};
       await db.addLocalOnly('materials',{...shared,id:'00000000-0000-4000-8000-000000000421',name:'Bildtest Original Nord',articleNumber:'N-1.0',image:old});
       await db.addLocalOnly('materials',{...shared,id:'00000000-0000-4000-8000-000000000422',name:'Bildtest Ergänzung Süd',articleNumber:'S-1.0'});
       await db.addLocalOnly('materials',{...shared,id:'00000000-0000-4000-8000-000000000423',name:'Bildtest Doppelt A',articleNumber:'D-4'});
       await db.addLocalOnly('materials',{...shared,id:'00000000-0000-4000-8000-000000000424',name:'Bildtest Doppelt B',articleNumber:'D-4'});
       await db.addLocalOnly('materials',{...shared,id:'00000000-0000-4000-8000-000000000425',name:'Muster SKU-555',articleNumber:''});
       app.navigate('materials');
    }""",old)
    page.locator('#matSearch').fill('Bildtest')
    card = page.locator('.mat-product').filter(has_text='Bildtest Original Nord')
    assert card.locator('img').get_attribute('src') == old
    card.get_by_role('button', name='Produktfoto für Bildtest Original Nord verwalten').click()
    editor = page.locator('[data-kmp-editor]')
    save = page.locator('.modal-overlay').filter(has=editor).get_by_role('button',name='Speichern')
    assert save.is_disabled()
    editor.locator('[data-kmp-file]').set_input_files({
        'name':'test.png','mimeType':'image/png','buffer':base64.b64decode(photo.split(',')[1])
    })
    editor.locator('canvas').wait_for(state='visible')
    editor.get_by_text('Bildausschnitt wählen',exact=True).click()
    editor.get_by_label('Links abschneiden',exact=True).evaluate("""e=>{e.value=25;e.dispatchEvent(new Event('input',{bubbles:true}));}""")
    assert editor.locator('canvas').get_attribute('width') == '60'
    editor.locator('[data-kmp-confirm]').check()
    save.click()
    editor.wait_for(state='detached')
    page.wait_for_function("""()=>document.querySelector('[data-kmp-thumb="00000000-0000-4000-8000-000000000421"] img')?.src.startsWith('data:image/jpeg')""")
    assert page.evaluate("async old=> (await db.get('materials','00000000-0000-4000-8000-000000000421')).image===old",old)
    first = card.locator('img').get_attribute('src')

    page.get_by_role('button',name='Foto-Paket laden',exact=True).click()
    pack = page.locator('[data-kmp-pack]')
    entries = [
        {'manufacturer':'Muster','articleNumber':'N-1.0','dataUrl':old}, # keep manually attached photo
        {'manufacturer':'Muster','articleNumber':' S-1.0 ','dataUrl':photo},
        {'manufacturer':'Muster','articleNumber':'SKU-555','materialId':'00000000-0000-4000-8000-000000000425','dataUrl':photo},
        {'manufacturer':'Muster','articleNumber':'D-4','dataUrl':photo}, # ambiguous
        {'manufacturer':'Muster','articleNumber':'D4','dataUrl':photo}, # punctuation mismatch
        {'manufacturer':'Andere Marke','articleNumber':'S-1.0','dataUrl':photo}, # brand mismatch
        {'manufacturer':'Muster','articleNumber':'D-4','materialId':'00000000-0000-4000-8000-000000000424','dataUrl':'https://example.test/no.png'},
    ]
    picker = pack.locator('input[type=file]')
    assert {'text/plain','.txt','application/json','.json'} <= set(picker.get_attribute('accept').split(','))
    picker.set_input_files({'name':'not-a-pack.txt','mimeType':'text/plain','buffer':b'plain text'})
    pack.get_by_text('Das ist kein KTM-Foto-Paket.',exact=False).wait_for()
    assert page.locator('.modal-overlay').filter(has=pack).get_by_role('button',name='Speichern').is_disabled()
    picker.set_input_files({
        'name':'KTM-Foto-Paket.json.txt','mimeType':'text/plain','buffer':json.dumps({'version':1,'items':entries}).encode()
    })
    pack.get_by_text('2 eindeutige Zuordnung(en), 5 übersprungen.',exact=True).wait_for()
    pack.get_by_text('Muster · S-1.0 · Bildtest Ergänzung Süd',exact=True).wait_for()
    pack.locator('[data-kmp-pack-confirm]').check()
    page.locator('.modal-overlay').filter(has=pack).get_by_role('button',name='Speichern').click()
    pack.wait_for(state='detached')
    page.locator('[data-kmp-thumb="00000000-0000-4000-8000-000000000422"]').scroll_into_view_if_needed()
    page.wait_for_function("""()=>document.querySelector('[data-kmp-thumb="00000000-0000-4000-8000-000000000422"] img')?.src.startsWith('data:image/jpeg')""")
    assert card.locator('img').get_attribute('src') == first
    assert page.locator('[data-kmp-thumb="00000000-0000-4000-8000-000000000423"] img').count() == 0
    assert page.locator('[data-kmp-thumb="00000000-0000-4000-8000-000000000424"] img').count() == 0
    assert page.evaluate("""async()=> !(await db.get('materials','00000000-0000-4000-8000-000000000422')).image""")
    assert page.evaluate("""async()=> !!(await ktmLocalProductPhotos.get(JSON.stringify(['00000000-0000-4000-8000-000000000425',JSON.stringify(['muster','sku-555'])])))""")
    page.reload()
    page.locator('#matSearch').fill('Bildtest')
    page.locator('[data-kmp-thumb="00000000-0000-4000-8000-000000000421"]').scroll_into_view_if_needed()
    page.wait_for_function("""()=>document.querySelector('[data-kmp-thumb="00000000-0000-4000-8000-000000000421"] img')?.src.startsWith('data:image/jpeg')""")
    page.get_by_role('button',name='Foto-Paket laden',exact=True).click()
    replacement=[{'manufacturer':'Muster','articleNumber':'N-1.0','dataUrl':old,'label':'Serienfoto'}]
    pack.locator('input[type=file]').set_input_files({
        'name':'Originalfotos.json','mimeType':'application/json','buffer':json.dumps({'version':1,'items':replacement}).encode()
    })
    pack.get_by_text('0 eindeutige Zuordnung(en), 1 übersprungen.',exact=True).wait_for()
    pack.locator('[data-kmp-replace]').check()
    pack.get_by_text('1 eindeutige Zuordnung(en), 0 übersprungen. 1 vorhandene Fotos werden ersetzt.',exact=True).wait_for()
    pack.locator('[data-kmp-pack-confirm]').check()
    page.locator('.modal-overlay').filter(has=pack).get_by_role('button',name='Speichern').click()
    pack.wait_for(state='detached')
    card.scroll_into_view_if_needed()
    card.get_by_text('Serienfoto',exact=True).wait_for()
    assert card.locator('img').get_attribute('src') != first
    assert page.evaluate("""async first=>{
       const k=JSON.stringify(['00000000-0000-4000-8000-000000000421',JSON.stringify(['muster','n-1.0'])]);
       return (await ktmLocalProductPhotos.get(k)).dataUrl===first && (await ktmLocalProductPhotos.getDisplayed(k)).dataUrl!==first;
    }""",first)
    card.get_by_role('button', name='Produktfoto für Bildtest Original Nord verwalten').click()
    editor.get_by_role('button',name='Vorheriges Foto wiederherstellen').click()
    page.get_by_role('button',name='Wiederherstellen',exact=True).click()
    editor.wait_for(state='detached')
    page.wait_for_function("""first=>document.querySelector('[data-kmp-thumb="00000000-0000-4000-8000-000000000421"] img')?.src===first""",arg=first)
    card.get_by_role('button', name='Produktfoto für Bildtest Original Nord verwalten').click()
    editor.get_by_role('button', name='Lokales Foto entfernen').click()
    page.get_by_role('heading',name='Lokales Foto entfernen').wait_for()
    page.get_by_role('button',name='Foto entfernen',exact=True).click()
    editor.wait_for(state='detached')
    assert card.locator('img').get_attribute('src') == old
    example_fields={'manufacturer':'','articleNumber':'STD-1234','name':'Kabelkanal 80x60 mm','category':'Kabelkanäle','size':'80x60','unit':'Stk'}
    page.evaluate("""async m=>{await db.addLocalOnly('materials',{...m,id:'TEST-CABLE-1',sellingPrice:5});app.navigate('materials');}""",example_fields)
    page.get_by_role('button',name='Foto-Paket laden',exact=True).click()
    examples=[
       {'materialId':'TEST-CABLE-1','materialSnapshot':dict(example_fields,size='100x60'),'label':'Beispielfoto','dataUrl':photo},
       {'materialId':'TEST-WRONG-ID','materialSnapshot':example_fields,'label':'Beispielfoto','dataUrl':photo},
       {'materialId':'TEST-CABLE-1','materialSnapshot':example_fields,'label':'Beispielfoto','dataUrl':photo},
    ]
    pack.locator('input[type=file]').set_input_files({
     'name':'Materialfotos.json','mimeType':'application/json','buffer':json.dumps({'version':1,'items':examples}).encode()
    })
    pack.get_by_text('1 eindeutige Zuordnung(en), 2 übersprungen.',exact=True).wait_for()
    pack.locator('[data-kmp-pack-confirm]').check()
    page.locator('.modal-overlay').filter(has=pack).get_by_role('button',name='Speichern').click()
    pack.wait_for(state='detached')
    page.locator('#matSearch').fill('Kabelkanal 80x60')
    material_card=page.locator('.mat-product').filter(has_text='Kabelkanal 80x60 mm')
    material_card.scroll_into_view_if_needed()
    material_card.get_by_text('Beispielfoto',exact=True).wait_for()
    assert material_card.locator('img').get_attribute('src').startswith('data:image/jpeg')
    assert page.evaluate("""async()=>!(await db.get('materials','TEST-CABLE-1')).image""")
    assert not errors, errors
    print('OK 390 px: Bildzuschnitt, private exakte Foto-Paketzuordnung, lokale Speicherung und Rückfall auf bestehendes Foto.')
    browser.close()
