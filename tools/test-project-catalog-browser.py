"""Private, isolated end-to-end test at phone width, no external traffic."""
from pathlib import Path
from os import environ
from io import BytesIO
import zipfile
from urllib.parse import urlsplit
import mimetypes
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
PID='00000000-0000-4000-8000-000000000001'
RID='1001'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=environ.get('KTM_CHROMIUM','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote'])
    page=browser.new_page(viewport={'width':int(environ.get('KTM_TEST_WIDTH','390')),'height':760})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    def route_local(route):
        u=urlsplit(route.request.url)
        if u.netloc!='127.0.0.1:8765':
            route.abort();return
        f=root/(u.path.lstrip('/') or 'index.html')
        if not f.is_file():route.fulfill(status=404,body='not found');return
        route.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
    page.route('**/*',route_local)
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:8765/')
    page.locator('.ktm-evap-hero').wait_for()
    assert page.evaluate("() => !supabaseAvailable")
    awaitable="""async (projectId)=>{
      for(const t of ['materials','customers','projects','rooms','offers','projectMaterials']) await db.clear(t);
      const customerId='00000000-0000-4000-8000-000000000002';
      await db.addLocalOnly('customers',{id:customerId,firstName:'KTM',lastName:'Test'});
      await db.addLocalOnly('projects',{id:projectId,title:'Projekt Katalog Test',customerId,status:'Neu'});
      await db.addLocalOnly('rooms',{id:'1001',projectId,name:'Wohnzimmer'});
      for(const [id,name,val] of [['zero','SELTENER NULL ARTIKEL',0],['AA09SP.NS1','LG AA09SP Innengerät',100],['AA09SP.U18','LG AA09SP Außengerät',200]]) await db.addLocalOnly('materials',{id,articleNumber:id,name,sellingPrice:val,unit:'Stk',category:val?'Klimageräte':'Montage'});
      app.navigate('projects',projectId);
    }"""
    page.evaluate(awaitable,PID)
    page.locator('#projectDetail').wait_for()
    page.evaluate("app.navigate('materials')")
    page.get_by_role('button',name='Kundenrabatt einstellen',exact=True).click()
    field=page.get_by_label('Standard-Kundenrabatt (%)')
    assert field.input_value()=='0'
    field.fill('100')
    page.get_by_role('button',name='Kundenrabatt speichern').click()
    page.get_by_text('Bitte einen Rabatt zwischen 0 und 99,99 % eingeben.',exact=True).wait_for()
    field.fill('20,00')
    page.get_by_role('button',name='Kundenrabatt speichern').click()
    page.get_by_text('Gespeichert: 20 %.',exact=True).wait_for()
    page.evaluate("app.navigate('settings','catalog-lists')")
    page.locator('#stgCatalogSchiessl').wait_for()
    data=BytesIO()
    with zipfile.ZipFile(data,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('DATANORM.001',b'V;050;A;20261009;EUR;Artikeldaten Neuanlage;Copyright;Schiessl;\r\nA;N;723.6168;Kabelkanal;Optimal Duct 80x60 mm (1Stk=2m);PCE;1;1;2000;060;714;\r\nA;N;723.ZERO;Nullpreis;Testartikel;PCE;1;1;0;060;714;\r\n')
        z.writestr('DATANORM.WRG',b'S;714;;Klimakomponenten;\r\n')
    page.locator('#stgCatalogSchiessl').set_input_files({'name':'DNEU5.zip','mimeType':'application/zip','buffer':data.getvalue()})
    page.locator('#stgCatalogSchiesslStatus').get_by_text('1 Artikel.',exact=False).wait_for()
    page.evaluate("async()=>{await setSetting('dealerDiscounts',JSON.stringify({'Lieferant:Schiessl':30}));window.__ktmDealerDiscounts=null;}")
    page.evaluate("p=>app.navigate('projects',p)",PID)
    pr=page.locator('#projectDetail')
    pr.wait_for()
    assert pr.get_by_role('button',name='Angebot',exact=True).count()==1
    assert pr.get_by_role('button',name='Bestellung',exact=True).count()==1
    assert not pr.get_by_role('button',name='Projekt löschen').is_visible()
    pr.get_by_text('Weitere Aktionen',exact=True).click()
    assert pr.get_by_role('button',name='Projekt löschen').is_visible()
    page.locator('#projectDetail').get_by_role('button',name='Material hinzufügen',exact=True).click()
    panel=page.locator('.pc-host .pc')
    assert panel.locator('[data-pc=source]').input_value()=='own'
    panel.locator('[data-km=q]').fill('AA09SP')
    panel.get_by_text('LG AA09SP Innengerät',exact=True).wait_for()
    panel.get_by_role('navigation',name='Katalogbereiche').get_by_role('button',name='Alle',exact=True).click()
    panel.locator('[data-km=q]').fill('SELTENER NULL ARTIKEL')
    assert panel.get_by_text('Keine passenden Artikel.',exact=False).is_visible()
    panel.locator('[data-pc=state]').select_option('missing')
    panel.get_by_text('SELTENER NULL ARTIKEL',exact=True).wait_for()
    assert not panel.get_by_role('button',name='Zur Auswahl',exact=True).count()
    panel.locator('[data-pc=state]').select_option('priced')
    panel.locator('[data-pc=source]').select_option('dn')
    panel.locator('[data-pc=room]').select_option(RID)
    panel.locator('[data-km=q]').fill('723.6168')
    assert panel.locator('[data-pc=ek]').count()==0
    assert panel.locator('[data-pc=vk]').count()==0
    panel.locator('.pc-series-model').get_by_text('19,20',exact=False).wait_for()
    panel.get_by_role('button',name='Zur Auswahl',exact=True).click()
    actions=page.locator('.pc-project-actions')
    review=actions.get_by_role('button',name='Auswahl prüfen (1)',exact=True)
    # The only scrollable part is the modal body. The next action stays in the viewport.
    page.locator('.modal-body').filter(has=panel).evaluate('(el)=>{el.scrollTop=el.scrollHeight}')
    assert review.is_visible() and review.bounding_box()['y']+review.bounding_box()['height']<=760
    assert page.evaluate("async()=> (await db.getAll('projectMaterials')).length")==0
    review.click()
    assert panel.locator('[data-pc-destination]').inner_text()=='Ziel: Wohnzimmer'
    qty=panel.locator('[data-pc-quantity]')
    qty.fill('3')
    qty.blur()
    actions.get_by_role('button',name='Ins Projekt übernehmen',exact=True).click()
    panel.get_by_text('1 Position hinzugefügt.',exact=False).wait_for()
    first=page.evaluate("async()=>{const [p]=await db.getAll('projectMaterials');return [p._ktmCatalogEkNet,p.price,p.quantity,p.roomId]}")
    assert first==[14,24,3,RID],first
    assert panel.locator('[data-pc=room]').input_value()==RID
    panel.locator('[data-pc=source]').select_option('own')
    assert panel.locator('[data-pc=ek]').count()==0
    panel.get_by_role('navigation',name='Katalogbereiche').get_by_role('button',name='Klima',exact=True).click()
    panel.locator('[data-pc=split]').select_option('single')
    panel.locator('[data-km=q]').fill('AA09SP')
    set_row=panel.locator('.pc-series-model').filter(has_text='AA09SP.NS1 + AA09SP.U18')
    set_row.get_by_role('button',name='Zur Auswahl',exact=True).click()
    panel.get_by_role('button',name='Auswahl (2)').click()
    actions.get_by_role('button',name='Ins Projekt übernehmen',exact=True).click()
    panel.get_by_text('3 Positionen hinzugefügt.',exact=False).wait_for()
    page.get_by_role('button',name='Zurück zum Projekt',exact=True).click()
    page.locator('.pc-host').wait_for(state='detached')
    assert page.evaluate("async()=> (await db.getAll('projectMaterials')).filter(x=>['AA09SP.NS1','AA09SP.U18'].includes(x.materialId)).length")==2
    page.locator('#projectDetail').get_by_role('button',name='Material hinzufügen',exact=True).click()
    panel.get_by_role('button',name='Multi-Split zusammenstellen').click()
    panel.get_by_text('Vorauswahl nach Raum-Kühllast (vier Innengeräte)',exact=True).click()
    panel.locator('[data-pc=multiModel]').select_option('2')
    for i in range(4):panel.locator('[data-pc-room]').nth(i).select_option('18')
    assert 'Nicht zulässig' in panel.locator('.pc-multi-result').last.inner_text(),panel.locator('.pc-multi-result').last.inner_text()
    awaitable2="""async()=>await db.addLocalOnly('materials',{id:'MU4R27.U42',articleNumber:'MU4R27.U42',name:'LG Außengerät Quattro',sellingPrice:800,unit:'Stk',category:'Klimageräte'})"""
    page.evaluate(awaitable2)
    page.locator('.modal-overlay').get_by_role('button',name='Zurück zum Projekt',exact=True).click()
    page.locator('#projectDetail').get_by_role('button',name='Material hinzufügen',exact=True).click()
    panel.get_by_role('button',name='Multi-Split zusammenstellen').click()
    panel.get_by_text('Vorauswahl nach Raum-Kühllast (vier Innengeräte)',exact=True).click()
    for i in range(4):panel.locator('[data-pc-room]').nth(i).select_option('9')
    assert '7,90 kW' in panel.locator('.pc-multi-result').last.inner_text()
    panel.locator('[data-pc=load]').fill('8')
    assert not panel.get_by_role('button',name='Kombination übernehmen').is_visible()
    panel.locator('[data-pc=load]').fill('7')
    panel.get_by_role('button',name='Kombination übernehmen').click()
    plan=panel.locator('[data-pc-placement]')
    assert plan.count()==5 and plan.nth(1).input_value()==RID
    plan.nth(2).select_option(RID)
    actions.get_by_role('button',name='Ins Projekt übernehmen',exact=True).click()
    page.get_by_text('Bitte für jedes Innengerät ein anderes Zimmer wählen.',exact=False).wait_for()
    assert page.evaluate("async()=> (await db.getAll('projectMaterials')).filter(x=>x.note.includes('Multi-Split')).length")==0
    assert page.evaluate("async()=> (await db.getAll('rooms')).length")==1
    plan.nth(2).select_option('')
    panel.get_by_role('button',name='Zurück zum Katalog',exact=True).click()
    panel.locator('[data-pc=source]').select_option('dn')
    panel.locator('[data-km=q]').fill('723.6168')
    panel.get_by_role('button',name='Zur Auswahl',exact=True).click()
    actions.get_by_role('button',name='Auswahl prüfen (2)',exact=True).click()
    cable=panel.locator('[data-pc-accessory]')
    cable.first.select_option('1')
    panel.get_by_role('button',name='Für weiteres Zimmer auswählen',exact=True).click()
    cable.nth(1).select_option('2')
    panel.locator('[data-pc-quantity]').nth(1).fill('2')
    panel.locator('[data-pc-quantity]').nth(1).blur()
    actions.get_by_role('button',name='Ins Projekt übernehmen',exact=True).click()
    panel.get_by_text('7 Positionen hinzugefügt.',exact=False).wait_for()

    page.get_by_role('button',name='Zurück zum Projekt',exact=True).click()
    page.locator('.pc-host').wait_for(state='detached')
    multi=page.evaluate("""async()=>{
      const rooms=await db.getAll('rooms');
      return (await db.getAll('projectMaterials')).filter(x=>x.note.includes('Multi-Split')).map(x=>[rooms.find(r=>r.id===x.roomId)?.name,x.quantity]).sort();
    }""")
    assert multi==[['Außengerät',1],['Wohnzimmer',1],['Zimmer 2',1],['Zimmer 3',1],['Zimmer 4',1]],multi
    const_links=page.evaluate("""async()=>{
      const rs=await db.getAll('rooms'), ms=await db.getAll('materials'), item=ms.find(m=>m.articleNumber==='723.6168');
      return (await db.getAll('projectMaterials')).filter(l=>l.materialId===item.id).map(x=>[rs.find(r=>r.id===x.roomId)?.name,x.quantity]).sort();
    }""")
    assert const_links==[['Wohnzimmer',1],['Wohnzimmer',3],['Zimmer 2',2]],const_links
    page.locator('#projectDetail').get_by_role('button',name='Angebot',exact=True).click()
    offer=page.locator('.modal-overlay').filter(has=page.locator('#offerNumberInput'))
    offer.locator('#offerPosList').get_by_text('Optimal Duct',exact=False).first.wait_for()
    assert offer.locator('#offerDiscountRate').input_value()=='20'
    offer.locator('#offerDiscountRate').fill('5')
    offer.locator('#offerNumberInput').fill('TEST-KATALOG-001')
    offer.locator('.save-btn').click()
    offer.wait_for(state='detached')
    saved=page.evaluate("async()=>{const [o]=await db.getAll('offers');return o.positions.find(x=>x.articleNumber==='723.6168')}")
    assert page.evaluate('async()=>await getMaterialCustomerDiscount()')==20
    assert saved['purchasePriceNet']==14 and saved['price']==24 and saved['priceIncludesVat'] is True,saved
    page.evaluate("""async(projectId)=>{
      const x=(await db.getByIndex('projectMaterials','projectId',projectId)).find(p=>p._ktmCatalogEkNet===14&&p.quantity===3);
      await db.add('projectMaterials',{...x,id:generateUUID(),quantity:1});
      await app.updateProjectMaterial(x.id,'price','27');
    }""",PID)
    safe=page.evaluate("""async()=>{
      const material=(await db.getAll('materials')).find(m=>m.articleNumber==='723.6168');
      const [offer]=await db.getAll('offers');
      return [material.sellingPrice,(await db.getAll('projectMaterials')).filter(x=>x.materialId===material.id).map(x=>x.price).sort(),offer.positions.find(x=>x.articleNumber==='723.6168').price]
    }""")
    assert safe==[20,[24,24,24,27],24],safe
    page.evaluate("app.navigate('materials')")
    page.locator('#matPriceF').wait_for()
    assert page.locator('#matPriceF').input_value()=='priced'
    page.locator('#matPriceF').select_option('missing')
    page.get_by_text('SELTENER NULL ARTIKEL',exact=True).wait_for()
    assert page.get_by_text('Preis fehlt',exact=True).is_visible()
    assert page.evaluate("async()=>!!(await db.get('materials','zero'))")
    page.evaluate("app.navigate('settings','catalog-lists')")
    page.get_by_text('Katalogunterlagen und lokale Produktfotos',exact=True).click()
    page.get_by_role('button',name='Eigene Katalogseiten (z. B. Tecno)').click()
    page.locator('#katalogFile').set_input_files({'name':'Test-Tecno.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4\n%%EOF'})
    page.locator('#katBrandInput').fill('Tecno')
    page.locator('#katBrandOk').click()
    page.get_by_role('link',name='Test-Tecno.pdf').wait_for()
    assert page.evaluate("async()=> (await db.getAll('catalogPages')).some(x=>x.brand==='Tecno'&&x.kind==='pdf')")
    page.evaluate("""async()=>{
      await db.addLocalOnly('materials',{id:'ek-m',name:'Isolierung',unit:'m',sellingPrice:2});
      await db.addLocalOnly('materials',{id:'ek-duplicate',name:'Isolierung',unit:'Rolle',bundleLength:20,sellingPrice:40});
      await db.addLocalOnly('offers',{id:'ek-offer',offerNumber:'TEST-EK',positions:[
        {name:'Material',description:'Saugleitung',quantity:68,unit:'m',price:10},
        {name:'Material',description:'Ablauf',quantity:12,unit:'m',price:10},
        {name:'Isolierung',materialId:'ek-m',quantity:5,unit:'m',price:3}]});
      await app.showMissingEkQuick('ek-offer');
    }""")
    quick=page.locator('.modal-overlay').filter(has_text='Fehlende Einkaufspreise')
    quick.get_by_text('Saugleitung',exact=True).wait_for()
    quick.locator('#mek0').fill('2.25')
    quick.locator('[data-mek="0"]').click()
    quick.get_by_text('Pos. 1 · Saugleitung · EK gespeichert').wait_for()
    quick.locator('#mek2').fill('1.50')
    quick.locator('#mekCatalog2').check()
    quick.locator('[data-mek="2"]').click()
    quick.get_by_text('Pos. 3 · Isolierung · EK gespeichert').wait_for()
    costs=page.evaluate("""async()=>[...(await db.get('offers','ek-offer')).positions.map(p=>p.purchasePriceNet),
     (await db.get('materials','ek-m')).purchasePrice,(await db.get('materials','ek-duplicate')).purchasePrice]""")
    assert costs==[2.25,None,1.5,1.5,None],costs
    quick.get_by_role('button',name='Abbrechen').click()
    async_setup="""async()=>{
      await setMaterialCustomerDiscount('1');
      Object.assign(SA_STATE,{customerId:'00000000-0000-4000-8000-000000000002',rabatt:null,bruttoAnzeige:false,zeilen:[
       {name:'Artikel',materialId:'AA09SP.NS1',menge:1,einheit:'Stk',vkNetto:100,ekNetto:60,category:'Klimageräte'},
       {name:'Montagestunde',materialId:'test-labor',menge:1,einheit:'Stk',vkNetto:50,category:'Arbeitsleistung'}
      ]});
      app.navigate('schnellangebot');
    }"""
    page.evaluate(async_setup)
    assert page.locator('#saRabatt').input_value()=='1'
    assert '149,00' in page.locator('.sa-sum-gesamt').inner_text()
    page.locator('#saBrutto').check()
    page.wait_for_function("document.querySelector('.sa-sum-gesamt')?.textContent.includes('178,80')")
    page.locator('#saErstellen').click()
    page.wait_for_function("()=>app.currentPage==='offers'")
    result=page.evaluate("async()=>{const a=(await db.getAll('offers')).find(x=>x.positions.some(p=>p.name==='Montagestunde'));return [a.discountRate,a.totalPrice,a.positions[1].category];}")
    assert result==[.01,178.8,'Arbeitsleistung'],result
    assert not errors,errors
    page.evaluate("app.navigate('calc')")
    page.get_by_role('heading',name='Schnellberechnung',level=2,exact=True).wait_for()
    assert page.locator('#ktmStdDiscount').input_value()=='1'
    print('OK: Projektkatalog, Nullpreisfilter, EK 30% gespeichert, VK separat, Kanal übernommen, LG-Paar atomar und unzulässiges 4×5 kW geprüft.')
    browser.close()
