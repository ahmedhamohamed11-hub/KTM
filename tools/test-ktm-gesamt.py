"""Chromium-Browserprüfung mit synthetischen Daten, ohne Server oder Internet. Requires Playwright; KTM_CHROMIUM optional."""
from playwright.sync_api import sync_playwright
from os import environ
from pathlib import Path
from urllib.parse import urlsplit
import mimetypes
from xml.etree import ElementTree as ET

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=environ.get('KTM_CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 390, 'height': 850}, accept_downloads=True)
    errors = []
    page.set_default_timeout(6500)
    page.on('pageerror', lambda e: errors.append(str(e)))
    root = Path(__file__).resolve().parents[1]
    def route_local(route):
        url = urlsplit(route.request.url)
        if url.netloc != '127.0.0.1:8765':
            route.abort()
            return
        f = root / (url.path.lstrip('/') or 'index.html')
        if not f.is_file():
            route.fulfill(status=404, body='Not found')
            return
        route.fulfill(path=f, content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
    page.route('**/*', route_local)
    page.goto('http://127.0.0.1:8765/')
    page.locator('#splash').wait_for(state='hidden')
    page.wait_for_function("() => typeof app !== 'undefined' && app.currentPage === 'dashboard' && !!document.querySelector('.dash-calc-btn')")
    page.evaluate("""async () => {
      for (const s of ['projects','customers','offers','invoices','orders','projectMaterials','materials','events']) await db.clear(s);
      await db.addLocalOnly('customers',{id:20,firstName:'Muster',lastName:'Kunde',company:'Test GmbH',street:'Teststraße',zip:'1010',city:'Wien'});
      await db.addLocalOnly('projects',{id:21,title:'Quattro-Test',customerId:20,status:'Neu'});
      await db.addLocalOnly('projects',{id:22,title:'Anderes Projekt',customerId:20,status:'Neu'});
      await db.addLocalOnly('materials',{id:24,name:'Kommunikationskabel',manufacturer:'Kabelmarke',articleNumber:'K-20',category:'Elektroinstallation',unit:'m',size:'4x1,5',bundleLength:20,sellingPrice:120, priceIncludesVat:true});
      await db.addLocalOnly('offers',{id:31,projectId:21,customerId:20,offerNumber:'TEST-ANGEBOT',status:'Angebot offen',createdAt:'2020-01-01',netMode:true,vatEnabled:false,vatRate:0,depositAmount:35,depositDate:'2020-01-02',discountEnabled:true,discountScope:'alles',discountRate:0.2,agreedPrice:100,positions:[
        {materialId:24,name:'Kommunikationskabel',category:'Elektroinstallation',unit:'m',quantity:5,price:20,discount:20},
        {name:'Montagestunde',category:'Arbeitsleistung',unit:'Std',quantity:1,price:45}
      ]});
      await db.addLocalOnly('offers',{id:32,projectId:22,offerNumber:'NUR EXTERN',status:'Angebot gesendet',sentAt:'2020-01-01',positions:[]});
    }""")
    def check(label):
        print('OK:', label)
    assert page.get_by_role('button', name='Suche öffnen').is_visible()
    page.get_by_role('button', name='Suche öffnen').click()
    assert page.locator('#globalSearch').is_visible()
    assert page.locator('.sidebar-nav button[data-page="projects"]').count() == 1
    page.evaluate("app.navigate('dashboard')")
    page.get_by_text('1 Angebot ohne Antwort', exact=True).wait_for()
    page.get_by_text('1 Angebot ohne Antwort', exact=True).click()
    page.get_by_text('NUR EXTERN', exact=True).wait_for()
    assert page.get_by_text('TEST-ANGEBOT', exact=True).count() == 0
    check('Handysuche, Menübuttons, nur tatsächlich versandtes Angebot im Dashboard')
    page.evaluate("listFilters.offers.status=''; app.navigate('offers')")
    page.get_by_title('Projekt öffnen').get_by_text('Quattro-Test', exact=True).click()
    page.locator('#projectDetail').wait_for()
    assert 'eintrag=21' in page.url
    page.get_by_role('button', name='Angebote (1)', exact=True).click()
    page.get_by_text('TEST-ANGEBOT', exact=True).wait_for()
    assert page.get_by_text('NUR EXTERN', exact=True).count() == 0
    page.go_back()
    page.locator('#projectDetail').wait_for()
    page.reload()
    page.locator('#projectDetail').wait_for()
    check('Projektlink, projektbezogene Angebotsliste, Zurück und Neuladen')
    page.evaluate("app.navigate('calc')")
    page.get_by_text('Kein passendes Gerät gefunden.', exact=True).wait_for()
    check('Schnellrechner ohne passende Geräte bleibt bedienbar')
    page.evaluate("app.navigate('katalogpflege')")
    page.get_by_role('navigation',name='Katalogpflege').get_by_role('button',name='Dubletten').click()
    page.get_by_role('navigation',name='Katalogpflege').get_by_role('button',name='Einkauf').wait_for()
    check('Katalogpflege-Reiter')
    result = page.evaluate("""() => previewMaterialImport([
        ['Artikelname','Hersteller','Artikelnummer','Kategorie','Einheit','Einkaufspreis','Verkaufspreis','Notizen','VK enthält USt.','Gebindelänge (m)','Größe'],
        ['Gleich','Firma','A','','m','3,50','5,40','','ja',20,'20mm'],
        ['Gleich','Firma','B','','m',3,5,'',false,20,'20mm'],
        ['Fehler','Firma','C','','m','falsch',5,'',false,20,'20mm']
      ],[{name:'Gleich',manufacturer:'Firma',articleNumber:'A',unit:'m',bundleLength:20,size:'20mm',purchasePrice:3.5,sellingPrice:5.4,priceIncludesVat:true}])""")
    assert result['same'] == 1 and len(result['add']) == 1 and len(result['issues']) == 1
    assert result['add'][0]['articleNumber'] == 'B'
    check('Excel erkennt Artikelnummer, Größe, Einheit, USt.-Basis und Gebinde; ungültige Zeile aussortiert')
    page.evaluate("app.createOrderFromOffer(31)")
    page.locator('#ordItems').wait_for()
    assert 'K-20' in page.locator('#ordItems').input_value()
    assert 'Liefergebinde 20 m' in page.locator('#ordItems').input_value()
    assert 'Montagestunde' not in page.locator('#ordItems').input_value()
    page.locator('.ord-mat-row').filter(has_text='Montagestunde').get_by_role('checkbox').check()
    assert 'Montagestunde' in page.locator('#ordItems').input_value()
    page.evaluate("document.querySelector('.modal-overlay').remove()")
    check('Bestellung übernimmt Artikel und Gebinde, Montage nur nach Auswahl')
    inv = page.evaluate("""async () => {
      await Promise.all([app.createInvoiceFromOffer(31),app.createInvoiceFromOffer(31)]);
      const rows = await db.getAll('invoices'); if (rows.length !== 1) throw Error('Doppelklick');
      const [i] = rows;
      const offer=await db.get('offers',31);offer.positions[0].name='Nachträglich geändert';offer.positions[0].price=999;
      await db.putLocalOnly('offers',offer);
      const c=await db.get('customers',20);c.company='Später geändert';await db.putLocalOnly('customers',c);
      i.dueDate='2020-01-03';await db.putLocalOnly('invoices',i);
      app.navigate('invoices');
      return i;
    }""")
    assert inv['totalPrice'] == 100 and inv['vatAmount'] == 0 and inv['snapshot']['customer']['company'] == 'Test GmbH'
    assert sum(x['net'] for x in inv['snapshot']['lines']) == 100
    page.locator('#invStatusFilter').select_option('Überfällig')
    page.get_by_role('table').get_by_text('Teilbezahlt', exact=True).wait_for()
    page.get_by_role('button',name='Mahnung').wait_for()
    page.on('dialog',lambda dialog: dialog.accept())
    with page.expect_download() as downloaded:
        page.get_by_role('button',name='XML-Vorschau').click()
    xml = ET.parse(downloaded.value.path()).getroot()
    ns = {'cbc':'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2','cac':'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'}
    assert xml.find('cac:TaxTotal/cbc:TaxAmount', ns).text == '0.00'
    assert xml.find('cac:LegalMonetaryTotal/cbc:PayableAmount', ns).text == '65.00'
    assert xml.find('cac:InvoiceLine/cac:Item/cbc:Name', ns).text == 'Kommunikationskabel'
    assert xml.find('cac:AccountingCustomerParty/cac:Party/cac:PartyName/cbc:Name', ns).text == 'Test GmbH'
    if environ.get('KTM_PDF_DEPS'):
        from subprocess import check_output
        deps = Path(environ['KTM_PDF_DEPS'])
        for script in ('jspdf/dist/jspdf.umd.min.js','jspdf-autotable/dist/jspdf.plugin.autotable.min.js'):
            page.add_script_tag(path=deps / script)
        with page.expect_download() as downloaded_pdf:
            page.get_by_role('button',name='PDF',exact=True).click()
        pdf_text = check_output(['pdftotext', downloaded_pdf.value.path(), '-']).decode()
        assert 'Kommunikationskabel' in pdf_text and 'Nachträglich geändert' not in pdf_text
        assert 'Test GmbH' in pdf_text and 'Restbetrag' in pdf_text and '65,00' in pdf_text
        check('Echtes Rechnungs-PDF erzeugt und Inhalt unabhängig ausgelesen')
    page.evaluate("""async id => {
      const writes=[];
      window.jspdf={jsPDF:class{
        constructor(){this.internal={pageSize:{getWidth:()=>210}};this.lastAutoTable={finalY:50};}
        autoTable(t){writes.push(t.body);} text(...t){writes.push(t[0]);} save(){window.pdfWrites=writes;}
        setFont(){} setFontSize(){} setDrawColor(){} setFillColor(){} setTextColor(){} roundedRect(){}
      }};
      pdfWatermark=()=>{};pdfHeader=()=>10;pdfInfoBoxes=(...t)=>{ writes.push(t[3]); return 20; };
      pdfFooterOnce=()=>{};pdfNewPageIfNeeded=(_d,y)=>y;
      await app.exportInvoicePDF(id);
    }""", inv['id'])
    assert 'Kommunikationskabel' in str(page.evaluate('window.pdfWrites'))
    assert 'Nachträglich geändert' not in str(page.evaluate('window.pdfWrites'))
    check('Rechnungsoriginal mit festem Stand, PDF-Daten, XML 0 € USt./65 € offen, Teilzahlung und Mahnung')
    assert page.evaluate("""async () => {
       const before = await db.getAll('materials');
       let rejected = 0;
       try { await db.importAllData({materials:[null]}); } catch { rejected++; }
       try { await db.importAllData({materials:[{id:89}], projects:[{id:90,bad:()=>0}]}); } catch { rejected++; }
       const intact=JSON.stringify(before)===JSON.stringify(await db.getAll('materials'));
       await db.importAllData({events:[{id:1,title:'Tagesliste Test',date:toLocalDateString(new Date())}]});
       return rejected===2 && intact && (await db.getAll('projects')).length===2;
     }""")
    page.evaluate("app.navigate('calendar')")
    page.locator('.ktm-calendar-agenda').get_by_text('Tagesliste Test',exact=False).wait_for()
    assert not page.locator('.cal-layout').is_visible()
    check('Backup prüft vorab, Transaktion rollt vollständig zurück, Kalender-Tagesliste am Handy')
    assert not errors, errors
    browser.close()
