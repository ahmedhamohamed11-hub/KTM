"""Offline supplier and brand discount settings at 390 px."""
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

    page.evaluate("""async()=>{
       await setSetting('dealerDiscounts',JSON.stringify({LG:25,Meterware:100,'4156':100,'Lieferant:Klimastore':12}));
       await ktmPrivatePrices.set('rebate','9');
       await db.clear('materials');
       await db.addLocalOnly('materials',{name:'Fixture',manufacturer:'Meterware',unit:'m',sellingPrice:100,purchasePrice:64});
       app.navigate('settings');
    }""")
    page.get_by_text('Händlerrabatte',exact=True).click()
    dialog=page.locator('.modal-overlay').filter(has_text='Einkaufsrabatte nach Lieferant und Marke')
    assert dialog.get_by_label('LG Einkaufsrabatt',exact=True).input_value() == '25'
    assert dialog.get_by_label('Schiessl Einkaufsrabatt',exact=True).input_value() == '9'
    assert dialog.get_by_label('Klimastore Einkaufsrabatt',exact=True).input_value() == '12'
    assert dialog.get_by_text('4156',exact=True).count() == 0
    assert dialog.get_by_text('Meterware',exact=True).count() == 0
    dialog.get_by_label('Klimastore Einkaufsrabatt',exact=True).fill('0')
    dialog.get_by_label('Schiessl Einkaufsrabatt',exact=True).fill('18')
    dialog.get_by_role('button',name='Speichern').click()
    dialog.wait_for(state='detached')
    assert page.evaluate("""async()=> {
      const o=JSON.parse(await getSetting('dealerDiscounts'));
      const p=await getDealerDiscounts();
      const m=(await db.getAll('materials'))[0];
      return o.LG===25 && o.Meterware===100 && o['4156']===100 && o['Lieferant:Klimastore']===0 &&
        !Object.hasOwn(o,'Lieferant:Schiessl') && p['Lieferant:Schiessl']===18 &&
        (await ktmPrivatePrices.get('rebate'))==='18' && m.purchasePrice===64;
    }""")
    assert not errors, errors
    print('OK 390 px: supplier and brand groups, explicit zero, legacy preservation, local Schiessl.')
    browser.close()
