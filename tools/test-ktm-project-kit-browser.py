"""Isolated browser: Bosch 5 m -> project -> offer and order, no production requests."""
from pathlib import Path
from os import environ
from urllib.parse import urlsplit
import mimetypes
import re
from playwright.sync_api import expect, sync_playwright
ROOT=Path(__file__).resolve().parents[1]
PID='00000000-0000-4000-8000-000000000001'
RID='00000000-0000-4000-8000-000000000003'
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
  page.evaluate("""async pid=>{
    const cid='00000000-0000-4000-8000-000000000002', rid='00000000-0000-4000-8000-000000000003';
    for(const t of ['projects','customers','rooms','materials','projectMaterials','offers','orders']) await db.clear(t);
    await db.addLocalOnly('customers',{id:cid,firstName:'KTM',lastName:'Test'});
    await db.addLocalOnly('projects',{id:pid,title:'Bosch 5 m',customerId:cid, status:'Neu'});
    await db.addLocalOnly('rooms',{id:rid,projectId:pid,name:'Testzimmer'});
    const rows=[
      ['SET','Bosch Climate 3000i','Klimageräte','Stk','2,6',100,'Bosch','A00.7029',{bauart:'Klimaset'}],
      ['L1','Kupferrohr isoliert 1/4″ · 0,8 mm','Kupfer & Rohrsysteme/Kupferrohre','Bund','1/4″',346.08,'Test','109545',{bundleLength:50,purchasePrice:173.04,priceIncludesVat:false}],
      ['L2','Cupex Gel Kupferrohr 3/8″ · Wand 0,8 mm','Kupfer & Rohrsysteme/Kupferrohre','m','',7.82,'Test','525 0306',{purchasePrice:3.91}],
      ['L3','Isoliertes Kupferrohr 3/8″ · andere Serie','Kupfer & Rohrsysteme/Kupferrohre','m','3/8″',5,'Test','ANDERS',{}],
      ['K1','Kommunikationskabel','Elektroinstallation','m','',2,'Test','K1',{}],
      ['S1','Kondensatschlauch','Kondensat/Kondensatschläuche','m','',3,'Test','S1',{}],
      ['KK1','Kabelkanal','Kabelkanäle','Stange','80×60',24,'Test','KK1',{bundleLength:2}],
      ['KM1','Optimal Kanal 80×60','Kabelkanäle/Rohrleitungskanäle','m','',10.7,'Test','410 0200',{}],
      ['F1','LC Standfuß 600','Befestigung & Montage/Standfüße','Stk','',38.29,'SUMO','109334',{}],
      ['F2','Sumo LC Standfuß 600','Befestigung & Montage/Standfüße','Set','',38.29,'SUMO','109 334',{}],
      ['WC1','Wandkonsole Außengerät','Befestigung & Montage/Konsolen','Stk','',30,'Test','WC1',{}],
      ['WCMS','Konsole MS253 - 450mm','Befestigung & Montage/Konsolen','Stk','',50,'Rodigas','105 0011',{}],
      ['FC','Bodenkonsole Höhe 250 mm','Befestigung & Montage/Konsolen','Stk','',66,'Test','115 0038',{}]
    ];
    for(const [id,name,category,unit,size,sellingPrice,manufacturer,articleNumber,extra] of rows)
      await db.addLocalOnly('materials',{id,name,category,unit,size,sellingPrice,manufacturer,articleNumber,...extra});
    app.navigate('projects',pid);
  }""",PID)
  page.get_by_role('button',name='Klima kalkulieren').click()
  assert page.locator('#ktmStdProject').input_value()==PID
  page.locator('#ktmStdRoom').select_option(RID)
  page.locator('#ktmStdBrand').select_option('Bosch')
  page.locator('#ktmStdKW').select_option('2.6')
  assert page.locator('[data-stdpart="fluid"]').input_value()=='L1'
  assert page.locator('[data-stdpart="gas"]').input_value()=='L2'
  assert page.locator('[data-stdpart="drain"]').input_value()=='S1'
  page.locator('[data-ktm-elec=length]').fill('0')
  page.locator('[data-ktm-elec=length]').press('Tab')
  page.locator('[data-ktm-elec=montage]').uncheck()
  page.get_by_text('Material und Einzelpreise',exact=False).click()
  page.get_by_text('Kabelkanal: Kaufmenge',exact=True).click()
  helper=page.get_by_label('Kabelkanal aus dem Materialstamm (optional)')
  helper.select_option('KK1')
  expect(page.locator('[data-stdpart="duct"]')).to_have_value('KK1')
  helper.select_option('KM1')
  expect(page.locator('[data-stdpart="duct"]')).to_have_value('KM1')
  page.locator('#ktmStdAddProject').click()
  expect(page.locator('#ktmStdSaveStatus')).to_contain_text('mit dem Häkchen bestätigen')
  foot=page.locator('[data-stdpart="mount"]')
  assert foot.locator('option[value="F2"]').count()==0
  foot.select_option('F1')
  row=foot.locator('xpath=ancestor::div[contains(@class,"ktm-std-row")]')
  expect(row).to_contain_text(re.compile(r'2 Stk.*76,58',re.S))
  foot.select_option('WC1')
  expect(row).to_contain_text('1 Stk')
  expect(foot.locator('option[value="WCMS"]').locator('xpath=..')).to_have_attribute('label','Wandkonsolen · 1 je Außengerät')
  foot.select_option('FC')
  expect(row).to_contain_text('1 Stk')
  foot.select_option('omit')
  footer=page.get_by_label('Kabelkanal aus dem Materialstamm (optional)')
  assert footer.input_value()=='KM1'
  assert '53,50' in page.locator('[data-std-duct]').inner_text()
  page.get_by_label('Verifizierte Länge pro Stange (m)').fill('2')
  assert '3 × 2 m = 6 m' in page.locator('[data-std-duct]').inner_text()
  page.locator('[data-stdpart="duct"]').select_option('KK1')
  page.locator('summary').get_by_text('Kundenrabatt',exact=True).click()
  page.locator('#ktmStdDiscount').fill('20')
  page.locator('#ktmStdDiscount').press('Tab')
  page.locator('#ktmStdConfirm').check()
  page.locator('#ktmStdAddProject').click()
  page.get_by_text('Materialliste im Projekt gespeichert.',exact=False).wait_for()
  project=page.locator('#projectDetail')
  project.wait_for()
  rows=page.evaluate("async()=> (await db.getAll('projectMaterials')).map(x=>[x.materialId,x.quantity,x.roomId])")
  assert len(rows)==6 and all(x[2]==RID for x in rows) and next(x[1] for x in rows if x[0]=='KK1')==5,rows
  costs=page.evaluate("async()=>Object.fromEntries((await db.getAll('projectMaterials')).map(x=>[x.materialId,x._ktmCatalogEkNet]))")
  assert abs(costs['L1']-3.4608)<1e-8 and costs['L2']==3.91,costs
  project.get_by_role('button',name='Klima kalkulieren').click()
  page.locator('#ktmStdConfirm').check()
  page.locator('#ktmStdAddProject').click()
  expect(page.locator('#ktmStdSaveStatus')).to_contain_text('Nichts doppelt hinzugefügt.')
  assert page.evaluate("async()=> (await db.getAll('projectMaterials')).length")==6
  page.evaluate("p=>app.navigate('projects',p)",PID)
  project.get_by_role('button',name='Angebot',exact=True).click()
  offer=page.locator('.modal-overlay').filter(has=page.locator('#offerNumberInput'))
  assert offer.locator('#offerDiscountRate').input_value()=='20'
  offer.locator('#offerPosList').get_by_text('Kabelkanal',exact=False).first.wait_for()
  offer.locator('#offerNumberInput').fill('TEST-KIT-1')
  offer.locator('.save-btn').click();offer.wait_for(state='detached')
  result=page.evaluate("async()=>{const [o]=await db.getAll('offers');return [o.positions.length,o.totalPrice]}")
  assert abs(result[1]-248.36)<0.05 and result[0]==6,result
  page.evaluate("p=>{document.querySelector('.modal-overlay')?.remove();app.navigate('projects',p)}",PID)
  project.get_by_role('button',name='Bestellung',exact=True).click()
  order=page.locator('.modal-overlay').filter(has=page.locator('#ordItems'))
  assert 'Kabelkanal' in order.locator('#ordItems').input_value()
  assert page.evaluate("async()=> (await db.getAll('orders')).length")==0
  # Regression: one percent versus 100%, decimal quantities, and only the draft gets edited.
  page.evaluate("p=>{document.querySelector('.modal-overlay')?.remove();app.navigate('projects',p)}",PID)
  page.evaluate("""async p=>{
    for(const [id,title,qty] of [['zero','Nicht übernehmen',0],['free1','Sonderleistung A',1],['free2','Sonderleistung B',1]])
      await db.addLocalOnly('projectMaterials',{id,projectId:p,name:title,quantity:qty,unit:'Stk',price:12,priceIncludesVat:true});
  }""",PID)
  project.get_by_role('button',name='Angebot',exact=True).click()
  offer=page.locator('.modal-overlay').filter(has=page.locator('#offerNumberInput'))
  item=offer.locator('.offer-pos-item').filter(has_text='Kabelkanal')
  item.wait_for()
  assert not offer.locator('#offerPosList').get_by_text('Nicht übernehmen').count()
  assert offer.locator('#offerPosList').get_by_text('Sonderleistung A').count()==1
  assert offer.locator('#offerPosList').get_by_text('Sonderleistung B').count()==1
  item.locator('.offer-qty-input').fill('5.5')
  item.locator('.offer-price-input').fill('16.75')
  offer.locator('tr[data-add="K1"]').click()
  offer.locator('[data-room="'+RID+'"]').click()
  item.wait_for(state='detached')
  assert offer.locator('#offerPosList').get_by_text('Kommunikationskabel').count()==1
  offer.locator('[data-room="'+RID+'"]').click()
  item.wait_for()
  assert item.locator('.offer-qty-input').input_value()=='5.5'
  assert item.locator('.offer-price-input').input_value()=='16.75'
  assert offer.locator('#offerPosList').get_by_text('Kommunikationskabel').count()==2
  total=offer.locator('#offerSummaryBox .total span').last
  euro=lambda a: float(''.join(c for c in a.replace('.','').replace(',','.') if c.isdigit() or c=='.'))
  offer.locator('#offerDiscountRate').fill('0')
  before=euro(total.inner_text())
  offer.locator('#offerDiscountRate').fill('1')
  after=euro(total.inner_text())
  assert abs(after-before*.99)<0.02 and after>0,(before,after)
  offer.locator('#offerNumberInput').fill('TEST-KIT-AUDIT')
  offer.locator('.save-btn').click();offer.wait_for(state='detached')
  outcome=page.evaluate("""async()=>{
    const o=(await db.getAll('offers')).find(x=>x.offerNumber==='TEST-KIT-AUDIT'),p=o.positions.find(p=>p.materialId==='KK1');
    return [p.quantity,p.price,o.discountRate,o.totalPrice,(await db.get('materials','KK1')).sellingPrice,
      o.positions.some(p=>Object.hasOwn(p,'_projectSelection'))];
  }""")
  assert outcome[:3]==[5.5,16.75,.01] and abs(outcome[3]-after)<0.02 and outcome[4:]==[24,False],outcome
  outcomes=page.evaluate("""()=>{
    const m={id:'bundle',name:'Stange',unit:'Stange',bundleLength:2,sellingPrice:24,priceIncludesVat:true,dealerDiscount:0};
    const base={name:'Stange',materialId:m.id,unit:'Stange',price:24,priceIncludesVat:true,category:'Kabelkanäle'};
    const grossAndNet={positions:[{...base,quantity:1,purchasePriceNet:15},
       {...base,quantity:1,price:20,priceIncludesVat:false,purchasePriceNet:18}]};
    return [ekPerSalesUnit(m,{},'m').ek,ekPerSalesUnit(m,{},'Stange').ek,ekPerSalesUnit(m,{},'Stk').known,
       recomputeOffer(grossAndNet).total,offerProfitCore(grossAndNet,[m],{}).materialCost,
       offerProfitCore({positions:[{...base,quantity:2}]},[m],{}).materialCost,
       mergeOfferPositions([{...base,quantity:.125},{...base,quantity:.125}])[0].quantity];
  }""")
  assert outcomes==[10,20,False,48,33,40,.25],outcomes
  assert not errors,errors
  print('OK 390 px: Bosch-Projekt, Bestellung, 1 %-Rabatt, 5,5 m, Raumwechsel, getrennte EK-Rechenwerte und unveränderter Katalog.')
  b.close()
