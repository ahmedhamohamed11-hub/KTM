"""Offline KTM PDF-check regression at phone width, with an actual customer PDF.

Set KTM_PDF_NODE_MODULES to a folder containing jspdf@2.5.1 and jspdf-autotable@3.8.2.
Only the two pinned PDF assets are fulfilled from disk; all actual network is aborted.
"""
from pathlib import Path
from os import environ
from subprocess import check_output
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
pdf_deps = Path(environ.get('KTM_PDF_NODE_MODULES', root / 'node_modules'))
assets = {
    '/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js': pdf_deps / 'jspdf/dist/jspdf.umd.min.js',
    '/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js':
        pdf_deps / 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js',
}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM', '/usr/bin/chromium'),
                                 args=['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'])
    page = browser.new_page(viewport={'width': 390, 'height': 844},
                            accept_downloads=True, is_mobile=True, has_touch=True, service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route_local(route):
        u = urlsplit(route.request.url)
        if u.netloc == '127.0.0.1:8765':
            file = root / (u.path.lstrip('/') or 'index.html')
        elif u.netloc == 'cdnjs.cloudflare.com' and u.path in assets:
            file = assets[u.path]
        else:
            route.abort()
            return
        if not file.is_file():
            route.fulfill(status=404, body='Not found')
            return
        route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')

    page.route('**/*', route_local)
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:8765/')
    page.locator('.ktm-evap-hero').wait_for()
    assert page.evaluate('() => !supabaseAvailable && !!window.jspdf')
    page.evaluate("""async()=>{
      await db.clear('offers');
      const id='00000000-0000-4000-8000-000000000701';
      const material='00000000-0000-4000-8000-000000000702';
      const customer='00000000-0000-4000-8000-000000000703';
      await db.addLocalOnly('customers',{id:customer,firstName:'Kundentest',lastName:'Offline'});
      const rows=[
        {name:'Testkanal A',materialId:material,quantity:1,unit:'m',price:100,category:'Kabelkanäle'},
        {name:'Testkanal B',materialId:material,quantity:1,unit:'m',price:144,priceIncludesVat:true,category:'Kabelkanäle'},
        {name:'Testzubehör',quantity:1,unit:'Stk',price:0,category:'Zubehör'},
        {name:'Testmontage',quantity:1,unit:'Stk',price:50,category:'Arbeitsleistung'}
      ];
      await db.addLocalOnly('offers',{id,offerNumber:'TEST-PDF-701',customerId:customer,
        status:'Angebot offen',createdAt:'2026-01-03T08:00:00Z',vatEnabled:true,vatRate:0.20,
        discountEnabled:true,discountRate:0.10,discountScope:'material',agreedPrice:280,
        positions:rows.concat([{name:'Unvollständig',quantity:1,price:'',unit:''}])});
      app.navigate('offers');
    }""")
    offer_row = page.locator('.offer-row').filter(has_text='TEST-PDF-701')
    offer_row.locator('summary').click()
    pdf_button = offer_row.get_by_role('button', name='PDF', exact=True)
    pdf_button.click()
    gate = page.locator('[data-offer-pdf-check]')
    gate.get_by_text('Vor dem PDF korrigieren:', exact=True).wait_for()
    assert 'Verkaufspreis fehlt' in gate.inner_text() and 'Einheit fehlt' in gate.inner_text()
    assert not gate.locator('#pdfWithoutCustomer').count()
    page.locator('.modal-overlay').filter(has=gate).get_by_role('button', name='Abbrechen').click()

    page.evaluate("""async()=>{const [o]=await db.getAll('offers');o.positions.pop();await db.putLocalOnly('offers',o);}""")
    pdf_button.click()
    gate.get_by_text('Bitte prüfen:', exact=True).wait_for()
    assert 'unterschiedliche Netto-' in gate.inner_text()
    assert '0 €' in gate.inner_text() and '10 % auf Material und Geräte' in gate.inner_text()
    assert 'Berechnete Angebotssumme (brutto):' in gate.inner_text() and '297,60' in gate.inner_text()
    assert 'Vereinbarter Preis (separat):' in gate.inner_text() and '280,00' in gate.inner_text()
    assert 'im alten Layout mit beiden Beträgen' in gate.inner_text()
    assert not gate.locator('#pdfVorschauMit').count() and not gate.locator('#pdfVorschauOhne').count()
    assert 'Nur intern:' in gate.inner_text() and 'Einkaufspreis fehlt bei 3 Position(en)' in gate.inner_text()
    assert gate.locator('#pdfWithoutCustomer').is_disabled()
    gate.locator('[data-offer-pdf-confirm]').check()

    # A changed offer is checked again, never exported under an old confirmation.
    page.evaluate("""async()=>{const [o]=await db.getAll('offers');o.positions[1].unit='';await db.putLocalOnly('offers',o);}""")
    gate.locator('#pdfWithoutCustomer').click()
    gate.get_by_text('Vor dem PDF korrigieren:', exact=True).wait_for()
    assert 'Einheit fehlt' in gate.inner_text()
    page.locator('.modal-overlay').filter(has=gate).get_by_role('button', name='Angebot bearbeiten').click()
    page.get_by_role('heading', name='Angebot bearbeiten', exact=True).wait_for()
    page.locator('.modal-overlay').filter(has=page.get_by_role('heading', name='Angebot bearbeiten', exact=True)).get_by_role('button', name='Abbrechen').click()

    page.evaluate("""async()=>{const [o]=await db.getAll('offers');o.positions[1].unit='m';await db.putLocalOnly('offers',o);}""")
    pdf_button.click()
    gate.locator('[data-offer-pdf-confirm]').check()
    with page.expect_download() as downloaded:
        gate.locator('#pdfWithoutCustomer').click()
    pdf = downloaded.value.path()
    plain = check_output(['pdftotext', str(pdf), '-'], text=True)
    assert 'TEST-PDF-701' in plain and '297,60' in plain and '280,00' in plain and 'Vereinbarter Preis' in plain, plain
    assert not any(word in plain for word in ('Einkaufspreis', 'Nur intern', 'Kundentest', 'Bitte prüfen')), plain
    # Without a differing fixed price the new layout is still available.
    page.evaluate("""async()=>{const [o]=await db.getAll('offers');delete o.agreedPrice;await db.putLocalOnly('offers',o);}""")
    pdf_button.click()
    gate.locator('#pdfVorschauMit').wait_for()
    gate.locator('[data-offer-pdf-confirm]').check()
    with page.expect_download() as downloaded:
        gate.locator('#pdfWithoutCustomer').click()
    standard_pdf = check_output(['pdftotext', str(downloaded.value.path()), '-'], text=True)
    assert '297,60' in standard_pdf and 'Vereinbarter Preis' not in standard_pdf, standard_pdf
    assert not any(word in standard_pdf for word in ('Einkaufspreis', 'Nur intern', 'Kundentest', 'Bitte prüfen')), standard_pdf
    assert page.evaluate("""async()=>{const [o]=await db.getAll('offers');return o.positions.length===4
        && o.positions[2].price===0 && o.discountRate===0.1 && !('_synced' in o);}""")
    assert not errors, errors
    print('OK 390 px: Preis-/Einheitenprüfung, Warnfreigabe, erneute Prüfung nach Änderung, PDF ohne EK-Hinweis und ohne Kundendaten.')
    browser.close()
