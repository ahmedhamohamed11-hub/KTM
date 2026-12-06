"""LG Standard II: exact catalogue aliases, automatic pipe sizing and persistent selection."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import expect, sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
  page=b.new_page(viewport={'width':390,'height':844})
  errors=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  def route(r):
    u=urlsplit(r.request.url)
    if u.netloc!='127.0.0.1:8765': r.abort();return
    f=ROOT/(u.path.lstrip('/') or 'index.html')
    if not f.is_file():r.fulfill(status=404,body='not found');return
    r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  page.route('**/*',route);page.set_default_timeout(12000)
  page.goto('http://127.0.0.1:8765/')
  page.locator('.ktm-evap-hero').wait_for()
  assert page.evaluate('() => !supabaseAvailable')


  page.evaluate("""async()=>{
    for(const t of ['materials','projects','rooms']) await db.clear(t);
    const mk=(id,name,manufacturer,size,articleNumber)=>({id,name,manufacturer,size,articleNumber,unit:'Set',category:'Klimageräte',sellingPrice:300});
    await db.addLocalOnly('materials',mk('lg25','Standard II Set 2,5 kW','LG','2,5','EZ09CYN.CSJI+EZ09CYU.CA3I'));
    await db.addLocalOnly('materials',mk('lg50','Standard II Set 5,0 kW','LG','5,0','EZ18CYN.CSK1+EZ18CYU.CL2I'));
    await db.addLocalOnly('materials',mk('lgset','LG Standard II Set 3,5 kW','LG','3,5','EZ12CYN.CSJI+EZ12CYU.CA3I'));
    await db.addLocalOnly('materials',mk('boschset','Climate 3000i Split-Set 2,6 kW','Bosch','2,6','A00.7029'));
    for(const [id,size,code] of [['liq','1/4','109545'],['gas1','3/8','525 0306'],['gas2','3/8','G2'],['half','1/2','109547']])
      await db.addLocalOnly('materials',{id,name:'Kupferrohr isoliert '+size+' '+id,size,articleNumber:code,
        unit:'m',category:'Kupfer & Rohrsysteme',sellingPrice:7,purchasePrice:3});
    await setSetting('dealerDiscounts',JSON.stringify({'Lieferant:Klimastore':50}));
    window.__ktmDealerDiscounts=null;
    await db.addLocalOnly('materials',{id:'small',name:'Kleinmaterial',articleNumber:'Universal',
      unit:'Satz',category:'Befestigung & Montage/Befestigungsmaterial',sellingPrice:6.5,purchasePrice:2.2});
    await db.addLocalOnly('materials',{id:'hose',name:'PVC-Kondensatschlauch Ø 16 mm',articleNumber:'116237',
      supplier:'Climastore',unit:'Bund',bundleLength:30,category:'Kondensat/Kondensatschläuche',
      sellingPrice:55.93,purchasePrice:0,priceIncludesVat:false});
    await db.addLocalOnly('materials',{id:'hose18',name:'PVC-Kondensatschlauch Ø 18 mm',articleNumber:'116238',
      supplier:'Climastore',unit:'Bund',bundleLength:30,category:'Kondensat/Kondensatschläuche',
      sellingPrice:67.14,purchasePrice:0,priceIncludesVat:false});
    app.navigate('calc');
  }""")
  page.locator('#ktmStdBrand').select_option('LG')
  page.locator('#ktmStdKW').select_option('2.5')
  gas=page.locator('[data-stdpart="gas"]')
  page.get_by_text('Material und Einzelpreise',exact=False).click()
  gas.wait_for()
  assert page.locator('[data-stdpart="gasDimension"]').count()==0
  assert 'LG-Datenblatt' in page.get_by_role('link',name='LG-Datenblatt',exact=False).inner_text()
  expect(page.locator('[data-stdpart="fluid"]')).to_have_value('liq')
  expect(gas).to_have_value('gas1')
  small=page.locator('[data-stdpart="small"]')
  small.select_option('small')
  expect(small).to_have_value('small')
  expect(small.locator('option:checked')).to_contain_text('6,50 € Liste netto/Satz')
  hose=page.locator('[data-stdpart="drain"]')
  expect(hose.locator('option:checked')).to_contain_text('1,86 € Liste netto/m')
  expect(hose.locator('xpath=ancestor::div[contains(@class,"ktm-std-row")]')).to_contain_text('0,93 € netto · 1,12 € brutto')
  hose.select_option('hose18')
  expect(hose).to_have_value('hose18')
  gas.select_option('gas2')
  page.locator('#ktmStdKW').select_option('5')
  expect(gas).to_have_value('half')
  page.locator('#ktmStdKW').select_option('3.5')
  expect(gas).to_have_value('gas2')
  page.wait_for_function("""async()=> !!(await getSetting('ktmPreferredCopperBySize',''))""")
  page.reload()
  page.locator('#ktmStdBrand').select_option('Bosch')
  page.locator('#ktmStdKW').select_option('2.6')
  page.get_by_text('Material und Einzelpreise',exact=False).click()
  gas.wait_for()
  assert "G2" in gas.locator("option:checked").inner_text()
  assert not errors, errors
  print('OK 390 px: catalogue pipe selection, Kleinmaterial in Satz, and hose list price distinguished from procurement.')
  b.close()
