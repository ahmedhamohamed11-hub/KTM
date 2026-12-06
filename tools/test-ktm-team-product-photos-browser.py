"""Private photo UI across separate Windows/mobile browser contexts; only synthetic data."""
import base64
import hashlib
import json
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
codes = {'a'*64: 'Team-Fotos'}
remote = {}
published = set()
source_url = 'https://catalog-image.test/photo.png'
artifact_key = hashlib.sha256(json.dumps([sku, '["muster","p-9000"]'],separators=(',',':')).encode()).hexdigest()
fails = False
calls = []


def photo_rpc(route):
    req = route.request.post_data_json
    if 'p_action' not in req:
        key = req['p_key']
        if fails:
            return route.fulfill(status=503, json={'error': {'code': '503'}})
        data = (remote.get(key) if key in published else None) if key else {k: remote[k]['version'] for k in published}
        return route.fulfill(json={'data': data, 'error': None})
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
        elif action in ('put','publish') and prev != req['p_expected']:
            result = dict(result='conflict', version=prev)
        else:
            assert req['p_image'].startswith('data:image/jpeg;base64,/9j/')
            version = str(uuid.uuid4())
            remote[key] = dict(dataUrl=req['p_image'], label=req['p_label'], version=version)
            if action == 'publish': published.add(key)
            result = dict(result='saved', version=version)
    route.fulfill(json={'data': result, 'error': None})


def setup(browser, width, activation=None):
    context = browser.new_context(viewport={'width': width, 'height': 850}, service_workers='block',
                                  is_mobile=width < 400, has_touch=width < 400)
    page = context.new_page()
    page.set_default_timeout(12000)

    def serve(route):
        u = urlsplit(route.request.url)
        if route.request.url == source_url:
            raster = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAIAAAB/FOjAAAAAFklEQVR4nGNUdl3NQApgIkn1qAYiAQCwQQEjkSNRwQAAAABJRU5ErkJggg==')
            return route.fulfill(body=raster, content_type='image/png')
        if u.netloc != '127.0.0.1:8765':
            return route.abort()
        if u.path == '/assets/catalog-photo-sources-v2.json':
            return route.fulfill(json={artifact_key: [source_url,'Beispielfoto',None]})
        if u.path == '/test-photo-rpc':
            return photo_rpc(route)
        file = root / (u.path.lstrip('/') or 'index.html')
        if not file.is_file():
            return route.fulfill(status=404, body='Not found')
        if u.path == '/js/01-core-db-sync.js':
            mock = '''
              sb = {rpc:async (_fn,args)=>await (await fetch('/test-photo-rpc',{method:'POST',
                headers:{'content-type':'application/json'},body:JSON.stringify(args)})).json()};
            '''
            return route.fulfill(body=file.read_text()+mock, content_type='application/javascript')
        return route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')

    page.route('**/*', serve)
    page.goto(url+('?team-fotos=1#team-fotos='+activation if activation else ''))
    page.locator('.ktm-evap-hero').wait_for()
    page.evaluate('''async item=>{
      await db.clear('materials');
      await db.addLocalOnly('materials',item);
      app.navigate('materials');
    }''', test_item)
    page.locator('#matSearch').fill('Fotoabgleich')
    return page


def connect(page, code, rejected=False):
    page.goto(url+'?team-fotos=1#team-fotos='+code)
    if rejected:
        page.get_by_text('Dieser Team-Foto-Link ist nicht mehr gültig.').wait_for()
        assert page.evaluate("localStorage.getItem('ktm-photo-team-access-v1')") is None
    else:
        page.wait_for_function("code=>localStorage.getItem('ktm-photo-team-access-v1')===code",arg=code)
    assert page.evaluate('location.hash+location.search') == ''
    page.locator('.ktm-evap-hero').wait_for()
    page.evaluate("app.navigate('materials')")
    page.locator('#matSearch').fill('Fotoabgleich')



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
    pc = setup(browser, 1200)
    guest = setup(browser, 390)
    expect_photo(guest, source_url)
    guest.get_by_role('button', name='Produktfoto vergrößern: Fotoabgleich Testgerät').tap()
    source_preview = guest.get_by_role('dialog', name='Fotoabgleich Testgerät')
    source_preview.wait_for(state='visible')
    assert source_preview.locator('img').get_attribute('src') == source_url
    assert source_preview.get_by_text('Beispielfoto', exact=True).is_visible()
    source_preview.get_by_role('button', name='Schließen').tap()
    source_preview.wait_for(state='detached')
    guest.get_by_role('button', name='Team-Fotos', exact=True).click()
    guest.get_by_role('button', name='Foto-Abgleich prüfen').click()
    guest.locator('[data-photo-check-result]').get_by_text('1 Bildzuordnungen',exact=False).wait_for()
    assert 'keinen privaten Fotozugang' in guest.locator('[data-photo-check-result]').inner_text()
    guest.get_by_role('button', name='Schließen', exact=True).click()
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
    dialog.get_by_role('button', name='Foto-Abgleich prüfen').click()
    dialog.get_by_text('1 private Team-Fotos erreichbar.',exact=False).wait_for()
    pc.evaluate("()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>window.__testCopiedPhotoLink=s}})")
    dialog.get_by_role('button', name='Privaten Foto-Link kopieren').click()
    dialog.get_by_text('Privater Foto-Link kopiert.',exact=False).wait_for()
    assert pc.evaluate("window.__testCopiedPhotoLink") == url+'?team-fotos=1#team-fotos='+'a'*64

    pc.get_by_role('button', name='Schließen', exact=True).click()
    first = next(iter(remote.values()))['dataUrl']
    assert not published
    expect_photo(guest, source_url)
    phone = setup(browser, 390, activation='a'*64)
    assert phone.evaluate('location.hash') == ''
    phone.wait_for_function("code=>localStorage.getItem('ktm-photo-team-access-v1')===code",arg='a'*64)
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
    guest.evaluate("dispatchEvent(new Event('online'))")
    expect_photo(guest, second)
    thumb = guest.get_by_role('button', name='Produktfoto vergrößern: Fotoabgleich Testgerät')
    thumb.tap()
    lightbox = guest.get_by_role('dialog', name='Fotoabgleich Testgerät')
    lightbox.wait_for(state='visible')
    assert lightbox.locator('img').get_attribute('src') == second
    assert lightbox.bounding_box()['width'] < 390
    for width, height in [(390,850),(820,1180),(1440,900),(844,390)]:
        guest.set_viewport_size({'width':width,'height':height})
        guest.wait_for_function('''() => {
            const b=document.querySelector('[data-kmp-lightbox]').getBoundingClientRect();
            const w=innerWidth,h=innerHeight;
            return b.left >= 0 && b.top >= 0 && b.right <= w+1 && b.bottom <= h+1
                && Math.abs(b.x+b.width/2-w/2)<1.5 && Math.abs(b.y+b.height/2-h/2)<1.5;
        }''',timeout=2000)
    guest.set_viewport_size({'width':390,'height':850})
    assert lightbox.locator('img').bounding_box()['height'] > thumb.locator('img').bounding_box()['height']
    lightbox.get_by_role('button', name='Schließen').tap()
    lightbox.wait_for(state='detached')
    assert thumb.evaluate('el=>document.activeElement===el')
    thumb.press('Enter')
    lightbox.wait_for(state='visible')
    guest.keyboard.press('Escape')
    lightbox.wait_for(state='detached')
    assert guest.locator('.modal-overlay').count() == 0
    phone.get_by_role('button', name='Team-Fotos', exact=True).click()
    phone.get_by_role('button', name='Dieses Gerät trennen').click()
    assert phone.evaluate("localStorage.getItem('ktm-photo-team-access-v1')") is None
    expect_photo(phone, second)
    assert pc.evaluate("async id=>(await db.get('materials',id)).sellingPrice", sku) == 10
    print('Team photo UI: denied invalid link, same link used on two devices, local-only before connecting, seed approval, private seed, public photo without a link, public fallback, queued offline publication, photo zoom on mobile and keyboard, refresh and disconnect passed.')
