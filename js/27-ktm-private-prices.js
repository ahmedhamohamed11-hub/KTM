/* Schiessl DATANORM 5: files stay in a private, account-scoped browser store. */
(function(root){
    'use strict';
    const cap=32*1024*1024;
    const high='ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';
    const decode=bytes=>{
        let out='';
        for(let i=0;i<bytes.length;i+=16384) {
            const b=bytes.subarray(i,i+16384);
            out+=String.fromCharCode(...b).replace(/[\x80-\xff]/g,c=>high[c.charCodeAt(0)-128]);
        }
        return out;
    };
    const crcTab=Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i;});
    const crc=b=>{let c=0xffffffff;for(const x of b)c=(c>>>8)^crcTab[(c^x)&255];return (c^0xffffffff)>>>0;};
    async function member(buf,request,optional=false){
        const d=new DataView(buf), n=buf.byteLength;
        if(n<22||n>cap)throw Error('ZIP-Dateigröße ungültig.');
        let tail=-1;
        for(let x=n-22;x>=Math.max(0,n-22-65535);x--) {
            if(d.getUint32(x,true)===0x06054b50&&x+22+d.getUint16(x+20,true)===n){tail=x;break;}
        }
        if(tail<0||d.getUint16(tail+4,true)||d.getUint16(tail+6,true))throw Error('Diese ZIP-Datei kann nicht gelesen werden.');
        const count=d.getUint16(tail+10,true);let offset=d.getUint32(tail+16,true);
        if(count>200||offset>tail)throw Error('ZIP-Verzeichnis ungültig.');
        for(let i=0;i<count;i++){
            if(offset+46>tail||d.getUint32(offset,true)!==0x02014b50)throw Error('ZIP-Verzeichnis beschädigt.');
            const len=d.getUint16(offset+28,true),end=offset+46+len;
            const next=end+d.getUint16(offset+30,true)+d.getUint16(offset+32,true);
            if(next>tail)throw Error('ZIP-Verzeichnis beschädigt.');
            const name=decode(new Uint8Array(buf,offset+46,len)).split(/[/\\]/).pop().toUpperCase();
            if(name===request){
                const method=d.getUint16(offset+10,true),flags=d.getUint16(offset+8,true);
                const comp=d.getUint32(offset+20,true),raw=d.getUint32(offset+24,true),start=d.getUint32(offset+42,true);
                if((flags&1)||raw>cap||start+30>tail||d.getUint32(start,true)!==0x04034b50)throw Error('ZIP-Eintrag nicht lesbar.');
                const p=start+30+d.getUint16(start+26,true)+d.getUint16(start+28,true);
                if(p+comp>tail)throw Error('ZIP-Eintrag abgeschnitten.');
                let bytes=new Uint8Array(buf,p,comp);
                if(method===8){
                    if(typeof DecompressionStream!=='function')throw Error('Bitte ZIP entpacken und DATANORM.001 auswählen.');
                    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
                    bytes=new Uint8Array(raw);let total=0;
                    while(true){
                        const {done,value}=await reader.read();if(done)break;
                        if(total+value.length>raw){await reader.cancel();throw Error('ZIP-Länge ungültig.');}
                        bytes.set(value,total);total+=value.length;
                    }
                    if(total!==raw)throw Error('ZIP-Länge ungültig.');
                }else if(method!==0)throw Error('Dieses ZIP-Format wird nicht unterstützt.');
                if(bytes.length!==raw||crc(bytes)!==d.getUint32(offset+16,true))throw Error('ZIP-Prüfsumme ungültig.');
                return bytes;
            }
            offset=next;
        }
        if(optional)return new Uint8Array();
        throw Error(request==='DATANORM.001'?'Keine DATANORM.001 im ZIP. Bitte DNEU5.zip verwenden.':'Das ZIP enthält kein KTM-Katalogpaket.');
    }
    function parse(bytes,groupsBytes=new Uint8Array()){
        if(bytes.length>cap)throw Error('DATANORM-Datei ist zu groß.');
        const [header,...data]=decode(bytes).split(/\r?\n/), h=header.split(';');
        if(h[0]!=='V'||h[1]!=='050'||h[4]!=='EUR'||!/^20\d{6}$/.test(h[3])||!h.some(x=>/^schiessl\b/i.test(x.trim())))throw Error('Bitte eine Schiessl DATANORM-5-Neuanlage in EUR wählen.');
        const groups=new Map();
        for(const row of decode(groupsBytes).split(/\r?\n/)){
            const p=row.split(';');if(p[0]==='S'&&p[3])groups.set(p[1],p[3].trim());
        }
        const by=new Map();let excluded=0;
        for(const line of data){
            if(!line.startsWith('A;N;'))continue;
            const p=line.split(';');
            const [sku,a,b,unit,kind,base,amount,rebate,group]=p.slice(2,11);
            if(!sku||sku.length>40||kind!=='1'||!['1','100'].includes(base)||!/^\d{1,12}$/.test(amount)||!unit||by.has(sku))throw Error('Nicht unterstützte, fehlerhafte oder doppelte Preiszeile: '+(sku||'ohne Nummer'));
            const cents=Number(amount);by.set(sku,null);
            if(!cents){excluded++;continue;}
            by.set(sku,[sku,[a,b].join(' ').replace(/\s+/g,' ').trim(),groups.get(group)||('Warengruppe '+group),cents,Number(base),unit,rebate,p[16]?.trim()||'']);
        }
        const rows=[...by.values()].filter(Boolean);
        if(!rows.length||rows.length>150000)throw Error('Keine gültige Schiessl-Artikelliste mit Preis.');
        const date=h[3].slice(0,4)+'-'+h[3].slice(4,6)+'-'+h[3].slice(6,8);
        if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Ungültiger Preisstand.');
        return {date,excluded,rows};
    }
    async function importFile(file){
        if(!file?.size||file.size>cap)throw Error('Datei fehlt oder ist zu groß.');
        const buf=await file.arrayBuffer();
        return /\.zip$/i.test(file.name)
            ? parse(await member(buf,'DATANORM.001'),await member(buf,'DATANORM.WRG',true))
            : parse(new Uint8Array(buf));
    }
    const scope=()=>root.__ktmAuth?.userId||'offline';
    let connected;
    const open=()=>connected||=(new Promise((yes,no)=>{
        const req=indexedDB.open('KTM_PrivateSupplier',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('private');
        req.onsuccess=()=>yes(req.result);
        req.onerror=()=>no(req.error);
    }).catch(e=>{connected=null;throw e;}));
    async function access(key,write,value){
        const account=scope(),database=await open();
        return new Promise((yes,no)=>{
            const tx=database.transaction('private',write?'readwrite':'readonly');
            const st=tx.objectStore('private'),id=account+':'+key;
            const req=write?(value==null?st.delete(id):st.put(value,id)):st.get(id);
            tx.oncomplete=()=>yes(req.result);tx.onabort=()=>no(tx.error||Error('Lokaler Speicher nicht verfügbar.'));
        });
    }
    root.ktmPrivatePrices={importFile,readZipMember:member,get:key=>access(key,false),set:(key,val)=>access(key,true,val)};
    if(typeof module!=='undefined')module.exports={parse,member,importFile};
})(globalThis);
