"""Isolated room-load preselection test at 390px. Never contacts production."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parents[1]
PID = '00000000-0000-4000-8000-000000000001'

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM', '/usr/bin/chromium'),
                                 args=['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'])
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route_local(route):
        u = urlsplit(route.request.url)
        if u.netloc != '127.0.0.1:8765':
            route.abort()
            return
        f = root / (u.path.lstrip('/') or 'index.html')
        if not f.is_file():
            route.fulfill(status=404, body='not found')
            return
        route.fulfill(path=f, content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')

    page.route('**/*', route_local)
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:8765/')
    page.locator('.ktm-evap-hero').wait_for()
    assert page.evaluate('() => !supabaseAvailable')
    page.evaluate("""async pid=>{
      for(const t of ['projects','rooms','projectMaterials']) await db.clear(t);
      await db.addLocalOnly('projects',{id:pid,title:'Multi Test',status:'Neu'});
      for(const [i,name,length] of [[1,'Wohnzimmer',6],[2,'Büro',4],[3,'Schlafzimmer',4],[4,'Gast',4]]) {
        const id='00000000-0000-4000-9000-00000000000'+i;
        await db.addLocalOnly('rooms',{id,projectId:pid,name,length,width:5});
      }
      app.navigate('projects',pid);
    }""", PID)
    page.locator('#projectDetail').get_by_role('button', name='Material hinzufügen', exact=True).click()
    panel = page.locator('.pc-host .pc')
    panel.get_by_role('button',name='Multi-Split zusammenstellen').click()
    panel.get_by_text('Vorauswahl nach Raum-Kühllast (vier Innengeräte)',exact=True).click()
    results = panel.locator('[data-pc-recommendations]')
    results.get_by_text('7 + 7 + 7 + 9', exact=False).first.wait_for()
    assert panel.get_by_label('Wohnzimmer · Kühllast (kW)').input_value() == '2.4'
    assert 'Richtwerte aus den Projekt-Raummaßen' in panel.locator('[data-pc-load-note]').inner_text()
    assert 'nicht automatisch übernommen' in results.inner_text()
    assert panel.locator('[data-pc-room]').first.input_value() == ''
    assert not panel.get_by_role('button', name='Kombination übernehmen').is_visible()
    assert page.evaluate("async()=> (await db.getAll('projectMaterials')).length") == 0
    panel.locator('[data-pc=preselectTotal]').fill('8')
    results.get_by_text('Keine passende Vorauswahl', exact=False).wait_for()
    panel.locator('[data-pc=preselectTotal]').fill('6')
    panel.get_by_label('Wohnzimmer · Kühllast (kW)').fill('7.1')
    results.get_by_text('Keine passende Vorauswahl', exact=False).wait_for()
    assert not errors, errors
    print('OK 390 px: Raum-Richtwerte, exakte LG-Zeile, keine automatische Gerätewahl oder Speicherung, Summen-/Raumlast-Grenzfälle.')
    browser.close()
