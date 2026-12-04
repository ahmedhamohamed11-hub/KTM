"""Isolated browser Backup page at 390px. Blocks all real network requests."""
import json
import mimetypes
from os import environ
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
test_id = '22000000-0000-4000-8000-000000000001'
fixture = {'id': test_id, 'offerNumber': 'BACKUP-ONLY-TEST', 'agreedPrice': 123.45, '_synced': False}
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=environ.get('KTM_CHROMIUM', '/usr/bin/chromium'),
        args=['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote']
    )
    page = browser.new_page(viewport={'width': 390, 'height': 844}, accept_downloads=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route(request):
        url = urlsplit(request.request.url)
        if url.netloc != '127.0.0.1:8765':
            request.abort()
            return
        f = root / (url.path.lstrip('/') or 'index.html')
        if not f.is_file():
            request.fulfill(status=404, body='not found')
            return
        if f == root / 'index.html':
            html = f.read_text()
            if 'js/29-ktm-backup.js' not in html:
                html = html.replace('<script defer src="js/01-core-db-sync.js',
                                    '<script defer src="js/29-ktm-backup.js"></script>\n'
                                    '<script defer src="js/01-core-db-sync.js', 1)
            request.fulfill(body=html, content_type='text/html; charset=utf-8')
            return
        request.fulfill(path=f, content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')

    page.route('**/*', route)
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:8765/')
    page.locator('.ktm-evap-hero').wait_for()
    assert page.evaluate('() => !supabaseAvailable')
    page.evaluate("async row=>{await db.putLocalOnly('offers',row);app.navigate('backup');}", fixture)
    page.get_by_role('heading', name='Backup und Wiederherstellungsprobe').wait_for()
    page.wait_for_function("getKtmSyncStatus().mode === 'local' && ktmSyncState.inventory?.writes > 0")
    with page.expect_download() as downloaded:
        page.get_by_role('button', name='Backup erstellen').click()
    backup = downloaded.value
    assert backup.suggested_filename.startswith('KTM_Backup_')
    saved = json.loads(backup.path().read_text())
    assert saved['version'] == '2.2'
    assert any(o['id'] == test_id and o['agreedPrice'] == 123.45 and o['_synced'] is False for o in saved['offers'])
    upload = page.get_by_label('KTM-Backup-Datei')
    upload.set_input_files(backup.path())
    page.get_by_text('Bestanden:', exact=False).wait_for()
    assert 'Testdatenbank wurde entfernt' in page.locator('[data-kbk-check]').text_content()
    assert page.evaluate('async()=>!(await indexedDB.databases()).some(db=>db.name.startsWith("KTM_BackupProbe_"))')
    assert page.evaluate("async id=>(await db.get('offers',id)).agreedPrice",test_id) == 123.45
    upload.set_input_files({'name':'broken.json','mimeType':'application/json','buffer':b'{"version":"2.2"}'})
    page.get_by_text('Probe nicht bestanden:', exact=False).wait_for()
    assert not errors, errors
    browser.close()
    print('OK: 390px Backup-Seite, lokaler Upload-Hinweis, gültiger JSON-Download, echte temporäre IndexedDB-Probe mit Cleanup, ungültige Datei abgelehnt.')
