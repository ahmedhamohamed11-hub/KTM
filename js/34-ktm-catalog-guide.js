/* Guided HVAC catalogue navigation. Classification is not a compatibility check. */
(function(root){
    'use strict';
    const clean=x=>String(x??'').trim();
    const norm=x=>clean(x).toLowerCase();
    const known=['LG','Daikin','Bosch','Samsung','Hisense','Panasonic','Toshiba','Mitsubishi Electric','Mitsubishi Heavy Industries','Fujitsu','Gree','Midea','Haier','Tecno','Tekno Point'];
    function brand(m){
        const x=clean(m?.manufacturer);
        if(x&&(!root.ktmIsManufacturerLabel||root.ktmIsManufacturerLabel(x)))
            return known.find(k=>norm(k)===norm(x))||x;
        return known.find(k=>norm(m?.name).startsWith(norm(k)+' '))||'';
    }
    const kindNames={single:'Single-Split',multi:'Multi-Split',unknown:'Zuordnung offen'};
    function type(m){
        const text=[m?.bauart,m?.systemType,m?.splitType,m?.name,m?.category].map(norm).join(' ');
        const exact=(m?.articleNumber||'')+' '+(m?.model||'')+' '+(m?.name||'');
        const s=/\bsingle\b|\bmono[ -]?split\b/.test(text);
        const a=/\bmulti\b|\bfreematch\b|\bfree joint multi\b|\bquattro\b/.test(text);
        if(s&&a)return 'unknown';
        if(s)return 'single';
        if(a)return 'multi';
        if(/\b(?:CL5000M|MU[2-5]R\d{2}|FM\d{2}AH|[2-5]MXM\d|AJ0?\d{2}TXJ[2-5]|[2-5]AMW\d{2,3}|PM(?:05|07|15)SK)/i.test(exact))return 'multi';
        if(/\b(?:CL(?:2000|3000|5000|7000)i\b|[FR]XF\d{2}[A-Z]|[FR]XP\d{2}[A-Z])/i.test(exact))return 'single';
        if(/\bCLIMATE\s+(?:2000|3000|5000|7000)I\b/i.test(exact))return 'single';
        if(/\b(?:EZ(?:09CYU\.CA31|12CYU\.CA31|18CYU\.CL21|24CYU\.C241)|PZ(?:09EYU\.CA31|12EYU\.CA31|18EYU\.CL21|24EYU\.C241)|AA(?:09|12|18)SP\.U18|AR(?:60F(?:09|12|18|24)C1AWX|50F(?:09|12|18|24)C1BHX)\/EU)\b/i.test(exact))return 'single';
        if(/\bAR(?:60F07C1AWN|50F07C1BHN)\/EU\b/i.test(exact))return 'multi';
        // Some indoor SKUs are sold both separately and as part of a set.
        if(/\b(?:komplettset|set|klimaset)\b/.test(text)&&/\+(?!\+)/.test(exact))return 'single';
        return 'unknown';
    }
    function isDevice(m){
        if(!m)return false;
        const x=norm(m.category);
        if(m._clima)return /^(?:single|multi)-split /.test(x);
        return x.startsWith('klimageräte')||/^(?:single|multi)[ -]?split\b/.test(x);
    }
    function imageType(m,t){
        const s=norm([m?.bauart,m?.name,m?.category].join(' '));
        if(t==='set'||/\bset\b|komplettset/.test(s))return 'set';
        if(/außeneinheit|außengerät|aussengerät|ausseneinheit/.test(s)||t==='multi'&&/\b(?:MU[2-5]R|AJ\d|[2-5]MXM|CL5000M)/i.test([m?.name,m?.articleNumber].join(' ')))return 'outdoor';
        if(isDevice(m))return 'indoor';
        if(/kanal|duct/.test(s))return 'duct';
        if(/rohr|schlauch|leitung/.test(s))return 'pipe';
        return 'part';
    }
    const images={
        indoor:'<rect x="14" y="12" width="72" height="27" rx="6"/><path d="M22 30h56m-51 8c0 5-6 7-6 10m28-10c0 5-5 7-5 10m28-10c0 5-5 7-5 10"/>',
        outdoor:'<rect x="19" y="6" width="62" height="45" rx="4"/><circle cx="45" cy="28" r="15"/><path d="M34 28h22M45 17v22m19-23h10m-10 8h10m-10 8h10M26 51v5m48-5v5"/>',
        set:'<rect x="6" y="8" width="55" height="20" rx="4"/><path d="M12 22h42"/><rect x="42" y="26" width="52" height="27" rx="3"/><circle cx="60" cy="39" r="9"/><path d="M52 39h16m-8-8v16m14-12h14m-14 8h14"/>',
        duct:'<path d="m18 39 48-25 16 9-48 25zM18 39v9l16 9 48-25v-9M34 48v9m-6-22 16 9"/>',
        pipe:'<path d="M75 41c13 0 15-24 0-24H32C11 17 10 46 32 46h13c13 0 15-18 2-18H32c-6 0-6 7 0 7h15m28 6h-8"/>',
        part:'<path d="M23 18l27-11 27 11v26L50 55 23 44zM23 18l27 11 27-11M50 29v26M37 12l28 12"/>'
    };
    function symbol(m,t){
        const k=imageType(m,t);
        return '<svg viewBox="0 0 100 62" width="100" height="62" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">'+images[k]+'</svg><span>Symbolbild</span>';
    }
    root.ktmCatalogGuide={brand,type,isDevice,kindNames,symbol};
    if(typeof module!=='undefined')module.exports={brand,type,isDevice,imageType};
})(globalThis);
