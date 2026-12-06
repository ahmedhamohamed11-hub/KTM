"""Browser fixtures for the real-model combination form (no DB or network)."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

script = Path(__file__).resolve().parents[1] / 'js/36-ktm-model-combination.js'
exe = os.getenv('KTM_CHROMIUM', '/tmp/ktm-chrome/chrome-headless-shell-linux64/chrome-headless-shell')

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=exe, args=['--no-sandbox'])
    p = browser.new_page(viewport={'width': 390, 'height': 850})
    p.set_default_timeout(5000)
    p.set_content('<main id="demo"></main>')
    p.add_script_tag(path=str(script))
    p.evaluate('''() => {
      const row=(id,articleNumber,bauart='')=>({id,name:'LG '+articleNumber,articleNumber,bauart,
        manufacturer:'LG',category:'Klimageräte',sellingPrice:100,unit:'Stk'});
      window.r={
        a:row('a','MU3R19.U23'), b:row('b','AA09SP.NS1'), h:row('h','AA18SP.NS1'),
        c:row('c','AA12SP.NS1'), x:row('x','MU3R19.U24A0','Multi-Split Außengerät'),
        s:row('s','AA09SP.U18','Single-Split Außengerät'),
        unknown:row('u','AA09SP.NS10','Innengerät'),
      };
      window.applied=[];
      window.picker=ktmModelCombination.mount(document.querySelector('#demo'),Object.values(r), {
        onApply:(lines,desc)=>applied.push([lines,desc]), priceOf:m=>({s:m.sellingPrice})
      });
    }''')
    box=p.locator('.pc-multi-result')
    close=p.get_by_role('button',name='Kombination übernehmen')
    assert box.get_attribute('data-state') == 'incomplete'
    assert p.evaluate("picker.setOutdoor(r.a)")
    assert not p.get_by_label('Außengerät').get_by_role('option',name='LG AA09SP.U18').count()
    for i in [1,2]:
        p.get_by_label(f'Innengerät {i}',exact=True).select_option('b')
    assert box.get_attribute('data-state') == 'verified'
    assert '5,28 kW' in box.inner_text()
    assert p.get_by_text('LG-Quelle zur Prüfung').get_attribute('href').endswith('#page=2')
    close.click()
    assert p.evaluate("applied[0][0].map(({m,qty,p})=>[m.id,qty,p.s])") == [['a', 1, 100], ['b', 2, 100]]
    p.get_by_label('Gleichzeitige Kühllast').fill('5.9')
    assert box.get_attribute('data-state') == 'blocked'
    assert not close.count()
    p.get_by_label('Gleichzeitige Kühllast').fill('')
    p.get_by_label('Innengerät 2',exact=True).select_option('h')
    assert box.get_attribute('data-state') == 'blocked'
    p.get_by_label('Innengerät 2',exact=True).select_option('u')
    assert box.get_attribute('data-state') == 'unknown'
    p.get_by_label('Innengerät 2',exact=True).select_option('b')
    p.get_by_label('Innengerät 3',exact=True).select_option('c')
    assert box.get_attribute('data-state') == 'verified'
    p.get_by_label('Innengerät 4',exact=True).select_option('b')
    assert box.get_attribute('data-state') == 'blocked'
    assert '3 Anschlüsse' in box.inner_text()
    p.get_by_label('Innengerät 4',exact=True).select_option('')
    assert p.evaluate("picker.setOutdoor(r.x)")
    assert box.get_attribute('data-state') == 'verified'
    assert '5,27 kW' in box.inner_text()
    assert p.get_by_text('LG-Quelle zur Prüfung').get_attribute('href').endswith('#page=83')
    assert close.count()==1
    p.get_by_label('Innengerät 2',exact=True).select_option('u')
    assert box.get_attribute('data-state') == 'unknown'
    assert not close.count()
    p.get_by_label('Innengerät 2',exact=True).select_option('b')
    p.evaluate("r.a.sellingPrice=0")
    assert p.evaluate("picker.setOutdoor(r.a)")
    assert box.get_attribute('data-state') == 'verified'
    assert not close.count()
    assert 'Katalogpreis' in p.locator('.pc-multi-package').inner_text()
    browser.close()

print('Multi-Split live form: exact variant, 5.28-kW row, unsupported variant, load/connection check and price-gated quantity transfer passed.')
