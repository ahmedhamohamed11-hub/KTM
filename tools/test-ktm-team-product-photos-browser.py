"""Private photo UI across separate Windows/mobile browser contexts; only synthetic data."""
import base64
import mimetypes
import uuid
from os import environ
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
url = 'http://127.0.0.1:8765/'
sku = '00000000-0000-4000-8000-000000000426'
test_item = dict(id=sku, name='Fotoabgleich Testgerät', manufacturer='Muster',
                 articleNumber='P-9000', category='Kabelkanäle', unit='Stk', sellingPrice=10)
codes = {'a'*64: 'Ahmed', 'b'*64: 'Suhaib'}
remote = {}
fails = False
calls = []


def photo_rpc(route):
    req = route.request.post_data_json
    action, key, code = (req[k] for k in ('p_action', 'p_key', 'p_code'))
    calls.append((action, code in codes))
    if code not in codes:
        return route.fulfill(json={'error': {'code': '42501'}, 'data': None})
    if fails:
        return route.fulfill(status=503, json={'error': {'code': '503'}})
    if action == 'list':
        result = dict(name=codes[code], team='test-photo-team', photos={k: x['version'] for k, x in remote.items()})
    elif action == 'get':
        result = remote.get(key)
    else:
        prev = remote.get(key, {}).get('version')
        if action == 'seed' and prev:
            result = dict(result='exists', version=prev)
        elif action == 'put' and prev != req['p_expected']:
            result = dict(result='conflict', version=prev)
        else:
            assert req['p_image'].startswith('data:image/jpeg;base64,/9j/')
            version = str(uuid.uuid4())
            remote[key] = dict(dataUrl=req['p_image'], label=req['p_label'], version=version)
            result = dict(result='saved', version=version)
    route.fulfill(json={'data': result, 'error': None})


def setup(browser, width):
    context = browser.new_context(viewport={'width': width, 'height': 850}, service_workers='block',
                                  is_mobile=width < 400, has_touch=width < 400)
    page = context.new_page()
    page.set_default_timeout(12000)

    def serve(route):
        u = urlsplit(route.request.url)
        if u.netloc != '127.0.0.1:8765':
            return route.abort()
        if u.path == '/test-photo-rpc':
            return photo_rpc(route)
        file = root / (u.path.lstrip('/') or 'index.html')
        if not file.is_file():
            return route.fulfill(status=404, body='Not found')
        return route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')

    page.route('**/*', serve)
    page.goto(url)
    page.locator('.ktm-evap-hero').wait_for()
    page.evaluate('''async item=>{
      sb = {rpc:async (_fn,args)=>await (await fetch('/test-photo-rpc',{method:'POST',
          headers:{'content-type':'application/json'},body:JSON.stringify(args)})).json()};
      await db.clear('materials');
      await db.addLocalOnly('materials',item);
      app.navigate('materials');
    }''', test_item)
    page.locator('#matSearch').fill('Fotoabgleich')
    return page


def connect(page, code, rejected=False):
    page.get_by_role('button', name='Team-Fotos', exact=True).click()
    dialog = page.locator('[data-kmp-team-dialog]')
    dialog.get_by_label('Foto-Code').fill(code)
    page.get_by_role('button', name='Verbinden', exact=True).click()
    if rejected:
        dialog.get_by_text('Foto-Code ungültig oder gesperrt.').wait_for()
        page.get_by_role('button', name='Abbrechen', exact=True).click()
    else:
        dialog.wait_for(state='detached')


def upload(page, color):
    card = page.locator('.mat-product').filter(has_text='Fotoabgleich Testgerät')
    card.get_by_role('button', name='Produktfoto für Fotoabgleich Testgerät verwalten').click()
    dialog = page.locator('[data-kmp-editor]')
    data = page.evaluate('''color=>{
      const c=document.createElement('canvas');c.width=80;c.height=40;
      const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,80,40);
      return c.toDataURL('image/png').split(',')[1];
    }''', color)
    dialog.locator('[data-kmp-file]').set_input_files(
        {'name': 'synthetic.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(data)}
    )
    dialog.locator('canvas').wait_for(state='visible')
    dialog.locator('[data-kmp-confirm]').check()
    page.get_by_role('button', name='Speichern', exact=True).click()
    dialog.wait_for(state='detached')


def expect_photo(page, src):
    page.wait_for_function('''([id,src])=>document.querySelector('[data-kmp-thumb="'+id+'"] img')?.src===src''',
                           arg=[sku, src])


with sync_playwright() as pw:
    executable = environ.get('KTM_CHROMIUM', '/usr/bin/chromium')
    browser = pw.chromium.launch(executable_path=executable, args=['--no-sandbox', '--disable-dev-shm-usage'])
    pc, phone = setup(browser, 1200), setup(browser, 390)
    upload(pc, '#127650')
    assert not calls and not remote
    connect(pc, 'c'*64, rejected=True)
    connect(pc, 'a'*64)
    assert not remote
    pc.get_by_role('button', name='Team-Fotos', exact=True).click()
    dialog = pc.locator('[data-kmp-team-dialog]')
    seed = dialog.get_by_role('button', name='Vorhandene Fotos teilen')
    assert seed.is_disabled()
    dialog.locator('[data-team-rights]').check()
    seed.click()
    dialog.get_by_text('1 Fotos geteilt, 0 bereits im Team.').wait_for()
    pc.get_by_role('button', name='Schließen', exact=True).click()
    first = next(iter(remote.values()))['dataUrl']
    connect(phone, 'b'*64)
    expect_photo(phone, first)
    fails = True
    upload(pc, '#b04311')
    assert next(iter(remote.values()))['dataUrl'] == first
    fails = False
    pc.evaluate("dispatchEvent(new Event('online'))")
    for _ in range(100):
        pc.wait_for_timeout(50)
        if next(iter(remote.values()))['dataUrl'] != first:
            break
    second = next(iter(remote.values()))['dataUrl']
    assert second != first
    phone.evaluate("dispatchEvent(new Event('online'))")
    expect_photo(phone, second)
    phone.get_by_role('button', name='Team-Fotos', exact=True).click()
    phone.get_by_role('button', name='Dieses Gerät trennen').click()
    phone.wait_for_function('''id=>!document.querySelector('[data-kmp-thumb="'+id+'"] img')''', arg=sku)
    assert pc.evaluate("async id=>(await db.get('materials',id)).sellingPrice", sku) == 10
    print('Team photo UI: denied code, local-only before connecting, seed approval, mobile display, queued offline edit, refresh and disconnect passed.')
