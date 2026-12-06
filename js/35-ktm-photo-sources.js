/*
 * Public source-page references only. No vendor images are embedded, copied, or fetched automatically.
 * Match solely a known manufacturer's public product or a documented family. Never derive
 * external requests from project names, prices, customer data or unknown material descriptions.
 */
(function(root){
    'use strict';
    const map=new Map();
    const clean=x=>String(x??'').trim();
    const key=(brand,id)=>brand.toUpperCase()+'|'+id.toUpperCase();
    const add=(brand,codes,url,label='Produktseite mit Foto')=>{
        for(const code of codes)map.set(key(brand,code),Object.freeze({url,label,brand}));
    };
    const made=(a,b,c)=>b.map(n=>a+n+c);
    const daikin=(models,slug,label)=>add('Daikin',models,'https://www.daikin.at/de_at/produktsuche/product.html/'+slug+'.html',label);
    const daikinCatalog='https://www.daikin.at/content/dam/Affiliates/DACE/DACE-AT/document-library/catalogues/ac/split/Daikin_Katalog_Split_SkyAir_2025.pdf';
    const sizes=['20','25','35','42','50','60','71'];
    daikin(made('FTXF',sizes,'F'),'FTXF-F','Serienfoto bei Daikin');
    daikin(made('RXF',['20','25','35','42','50'],'F'),'RXF-F','Serienfoto bei Daikin');
    add('Daikin',['RXF60D9','RXF71D9'],daikinCatalog+'#page=38','Sensira im Herstellerkatalog');
    add('Daikin',sizes.map((n,i)=>'FTXF'+n+'F+RXF'+n+(i>4?'D9':'F')),daikinCatalog+'#page=38','Gerätekombination im Herstellerkatalog');
    daikin(made('FTXM',sizes,'A'),'FTXM-A','Serienfotos bei Daikin');
    daikin(['CTXM15A'],'CTXM-A');
    daikin(['CVXM20B'],'CVXM-B');
    daikin(made('FVXM',['25','35','50'],'B'),'FVXM-B','Serienfoto bei Daikin');
    daikin(['RXM25A9','RXM35A9','RXM50A8','RXM60A','RXM71A'],'RXM-A','Serie bei Daikin');
    daikin(['FVXM25B+RXM25A9','FVXM35B+RXM35A9'],'FVXM-B---RXM-A9','Gerätekombination bei Daikin');
    daikin(['FVXM50B+RXM50A8'],'FVXM-B---RXM-A','Gerätekombination bei Daikin');
    daikin(made('FTXP',['20','25','35','50'],'N9'),'FTXP-N9','Serienfoto bei Daikin');
    daikin(['RXP20N9','RXP25N9','RXP35N9','RXP60N9','RXP71N9'],'RXP-N9','Serienfoto bei Daikin');
    for(const [code,slug] of Object.entries({'2MXM40A9':'2MXM-A9','2MXM50A8':'2MXM-A8','3MXM40A8':'3MXM-A','3MXM52A8':'3MXM-A','3MXM68A8':'3MXM-A','4MXM68A8':'4MXM-A','4MXM80A8':'4MXM-A','5MXM90A8':'5MXM-A'}))
        daikin([code],slug,'Multi-Split-Serie bei Daikin');
    const bosch='https://www.bosch-homecomfort.com/at/de/ocs/wohngebaeude/';
    add('Bosch',['A00.7029','A00.7030','A00.7031','7733701735','7733701736','7733701737'],bosch+'climate-3000i-19079699-p/','Herstellerfoto der Set-Serie');
    add('Bosch',['781.0002','781.0004','781.0006'],bosch+'climate-3000i-wandhaengende-inneneinheit-19100046-p/','Herstellerfoto der Innengeräte-Serie');
    add('Bosch',['781.3001','781.3002','781.3003','781.3004'],bosch+'climate-5000-m-19706175-p/','Herstellerfoto der Außengeräte-Serie');
    const samsung='https://samsung-climatesolutions.com/gb/b2c/products/fjm/';
    for(const n of ['07','09','12','18']){
        add('Samsung',['AR60F'+n+'C1AWN/EU'],samsung+'windfree-comfort-s2.ar60f'+n+'c1awneu.html');
        add('Samsung',['AR50F'+n+'C1BHN/EU'],samsung+'luzon-s2.ar50f'+n+'c1bhneu.html');
    }
    for(const code of ['AJ040TXJ2KG/EU','AJ050TXJ2KG/EU','AJ052TXJ3KG/EU','AJ068TXJ3KG/EU','AJ080TXJ4KG/EU','AJ100TXJ5KG/EU'])
        add('Samsung',[code],'https://www.samsung.com/ua/system-air-conditioners/free-joint-multi/ajf600e-'+code.toLowerCase().replace('/','-')+'/');
    for(const n of ['09','12','18']){
        const url='https://www.lg.com/cz/bytove-klimatizace/bytove-klimatizace/aa'+n+'sp/';
        add('LG',['AA'+n+'SP.NS1'],url,n==='09'?'Foto beim Hersteller':'Serienfoto beim Hersteller');
        add('LG',['AA'+n+'SP'],url,'Produktfotos der Set-Serie');
    }
    add('LG',['PZ09EYN.CSJ1'],'https://www.lg.com/fr/climatiseurs/pz09eyn/','Serienfoto beim Hersteller');
    const lgMulti='https://www.lg.com/content/dam/channel/wcms/at/images/business/klimaanlagen/Klimakatalog_Raumklimageraete.pdf#page=210';
    add('LG',['MU2R15.U18A0','MU2R17.U18A0','MU3R19.U24A0','MU3R21.U24A0','MU4R25.U24A0','MU4R27.U24A0','MU5R30.U36A0','MU5R36.U36A0'],lgMulti,'Außengeräte im LG-Katalog');
    add('LG',['MU4R27.U42'],'https://www.lg.com/de/business/klimaanlagen/multi-split/mu4r27/','Serienfoto beim Hersteller');
    const lgPc='https://www.lg.com/content/dam/channel/wcms/hu/business/download/airsolution/LG%20RAC%20CATALOGUE%202025_ENG_20250204_175123_.pdf#page=26';
    add('LG',['PC09SC.NSJT','PC12SC.NSJT'],lgPc,'Modellreihe im LG-Katalog');
    for(const [code,id] of Object.entries({HB25XU0AG:'000000000020015485',HB35XU0AG:'000000000020015486',
        HB50BP0AG:'000000000020015487','2AMW52U4RXC':'000000000020009682',
        '3AMW72U4RJC':'000000000020009684','4AMW81U4RJC':'000000000020011325'}))
        add('Hisense',[code],'https://ro.hisense.com/produse/climatizare/aere-conditionate/multi-split/AIR-CONDITIONER-'+code+'-HSN/p/'+id);
    add('Bosch',['781.5002','7736606771'],'https://www.schiessl-kaelte.com/de_DE/Shop/Klimageraete-Kaltwasser/Klimageraete/Zubehoer/Ersatzteile/Kommunikationssysteme/Bosch-Internet-Gateway-WLAN-Modul-IP-Gateway-G10-3~p2335478','Symbolfoto auf der Schiessl-Artikelseite');
    const duct='https://www.schiessl-kaelte.com/de_AT/Shop/Montagematerial/Installationsmaterial/Installationskanaele/Castel-Eng.Installations-Kabelkanal-Optimal-Duct-80x60-mm-1Stk-2m-RAL9003~p1944394';
    add('Castel Engineering',['723.6168','ODF.80'],duct,'Produktfoto bei Schiessl');
    add('Schiessl',['723.6168'],duct,'Produktfoto bei Schiessl');
    const danfoss='https://designcenter.danfoss.com/products/climate-solutions-for-cooling/valves/solenoid-valves/solenoid-valves-fluorinated-refrigerants-and-hydrocarbons/evr/p/032L1213';
    add('Danfoss',['032L1213','47-32032L1213'],danfoss,'Serienfoto bei Danfoss');
    const lgHu='https://www.lg.com/content/dam/channel/wcms/hu/business/download/airsolution/LG%20RAC%20CATALOGUE%202025_ENG_20250204_175123_.pdf';
    const lgGlobal='https://www.lg.com/content/dam/channelbtb/lgcom/global/business/download/airsolution/2026%20LG%20Air%20Conditioner%20Catalogue_20261027_130651_.pdf';
    const inCatalog=(codes,url,page)=>add('LG',codes,url+'#page='+page,'Serienfoto im LG-Katalog');
    inCatalog(['AC09BK.NSJ','AC12BK.NSJ','AC18BK.NSK','AC24BK.NSK','AM07BK.NSJ'],lgGlobal,69);
    inCatalog(['H09S1PA.NS1','H12S1PA.NS1'],lgHu,24);
    inCatalog(['H09S1DA.NS1','H12S1DA.NS1','H18S1DA.NS1','H24S1DA.NS1'],lgHu,25);
    inCatalog(['PC18SC.NSKT','PC24SC.NSKT','S09EC.NSJS','S12EC.NSJS','S18EC.NSKS','S24EC.NSKS'],lgHu,26);
    inCatalog(['EZ09CYN.CSJ1','EZ12CYN.CSJ1','EZ18CYN.CSK1','EZ24CYN.CSK1',
        'MJ05PC.NSJ','MJ07PC.NSJ','MJ09PC.NSJ','MJ12PC.NSJ','MJ15PC.NSJ','MJ18PC.NSK','MJ24PC.NSK'],lgGlobal,72);
    inCatalog(['DM07S0DA.NS0','FM41AH.U34','FM49AH.U34','FM57AH.U34',
        'PZ12EYN.CSJ1','PZ18EYN.CSK1','PZ24EYN.CSK1','PM05SK.NSA','PM07SK.NSA','PM15SK.NSJ'],lgGlobal,48);
    const samsungSet='https://samsung-climatesolutions.com/content/dam/dtnl-aem-samsung-seace/fr/fr-fr/documents/documentation-commerciale/rac/SAMSUNG%20-%20Fiche%20Mural%20WindFree%E2%84%A2%20COMFORT%20S2%20-%202025.pdf';
    const kaelteShop='https://www.kaeltetechnik-shop.at/';
    for(const [n,kw] of [['09','25'],['12','35'],['18','5'],['24','65']]){
        add('Samsung',['AR60F'+n+'C1AWN/EU+AR60F'+n+'C1AWX/EU'],
            kaelteShop+'Klimaanlage-Wind-Free-Standard-'+kw+'kW-RAC-AR60F'+n+'C1AWN-EU1-Samsung','WindFree-Komplettset beim Fachhändler');
        add('Samsung',['AR60F'+n+'C1AWX/EU'],
            kaelteShop+'Aussengeraet-Wind-Free-Standard-'+kw+'kW-RAC-AR60F'+n+'C1AWX-EU-Samsung','Außengerät beim Fachhändler');
        add('Samsung',['AR50F'+n+'C1BHX/EU'],
            kaelteShop+'Aussengeraet-Airise-Living-'+kw+'kW-RAC-AR50F'+n+'C1BHX-EU-Samsung','Außengerät beim Fachhändler');
    }
    add('Samsung',['AR60F24C1AWN/EU'],samsungSet+'#page=1','Serienfoto im Samsung-Datenblatt');
    add('Samsung',['AR50F24C1BHN/EU+AR50F24C1BHX/EU'],
        'https://www.dynoair24.de/klimaanlagen/klimaanlage-sets/monosplit-und-multisplit-set/monosplit-klimaanlagen/wandgeraete/samsung-set-airise-living-ar50f24c1bhn-ar50f24c1bhx-wandgeraet-6-5-kw-raumgroesse-65-75-m-r32','Set auf der Händler-Artikelseite');
    add('Samsung',['MIM-H04EN','MWR-SH11N'],
        'https://www.samsung.com/at/business/climate/controls/','Artikelabbildung auf der Samsung-Zubehörseite');
    const danRoot='https://designcenter.danfoss.com/products/climate-solutions-for-cooling/';
    for(const code of ['114X0105','114X0225','114X0449','114X0565'])
        add('Danfoss',[code,'46-'+code],danRoot+'condensing-units/optyma/optyma/p/'+code,'Danfoss-Produktseite mit Abbildung');
    add('Danfoss',['068N5603','47-32068N5603'],danRoot+'valves/expansion-valves/thermostatic-expansion-valves/td-1---tde-1/p/068N5603','Danfoss-Produktseite mit Abbildung');
    add('Danfoss',['018F6701','47-32018F6701'],
        'https://designcenter.danfoss.com/de-at/products/sensing-solutions/valves/coils-for-solenoid-valves/ba-bd-bb-be-bf-bg-bn-bo-bj-bx-by-bq-am-az-as-ap/p/018F6701','Danfoss-Produktseite mit Abbildung');
    add('Castel',['47-3230-9300-RA6','9300/RA6'],
        'https://www.schiessl-kaelte.com/en_AT/Shop/Refrigeration-components/Refrigeration-components/System-components/Valves-flanges/Solenoid-valves/Solenoid-valve-coils/Castel-solenoid-valve-coil-without-plug-HF-2-9300-RA6-8W-220-230V-AC-50-60Hz~p126409','Castel-Artikelseite bei Schiessl');
    add('Honeywell',['47-3230-124','MS-124'],
        'https://www.schiessl-kaelte.com/en_AT/Shop/Refrigeration-components/Refrigeration-components/System-components/Valves-flanges/Solenoid-valves/2-way/Honeywell-solenoid-valve-with-coil-MS-124-3-4-UNF~p126506','Honeywell-Artikelseite bei Schiessl');
    add('Honeywell',['47-32MC-00001','MC-062'],
        'https://www.schiessl-kaelte.com/en_DE/Shop/Refrigeration-components/Refrigeration-components/System-components/Valves-flanges/Solenoid-valves/Solenoid-valve-coils/Honeywell-solenoid-valve-coil-MC-062-230V-f.MA.MD062~p47062','Honeywell-Artikelseite bei Schiessl');
    function lookup(m){
        if(!m)return null;
        const brand=clean(m.manufacturer)||((m.supplier==='Schiessl'&&clean(m.articleNumber)==='723.6168')?'Schiessl':'');
        let id=clean(m.articleNumber);
        if(!id&&brand){
            // Exact whole legacy name, only when it contains a brand and public-looking model code.
            const name=clean(m.name);
            if(name.toUpperCase().startsWith(brand.toUpperCase()+' ')){
                const tail=name.slice(brand.length+1);
                if(/^[A-Z0-9][A-Z0-9.\/+\-]{2,100}$/i.test(tail))id=tail;
            }
        }
        if(!id||!brand)return null;
        if(brand.toLowerCase()==='samsung')id=id.replace(/ \(Multi\)$/i,'');
        return map.get(key(brand,id))||null;
    }
    root.ktmPhotoSources={lookup};
    if(typeof module!=='undefined')module.exports={lookup,size:map.size};
})(globalThis);
