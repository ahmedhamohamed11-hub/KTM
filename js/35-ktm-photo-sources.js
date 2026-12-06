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
