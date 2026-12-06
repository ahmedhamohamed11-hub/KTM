/* Local catalogue management. Price lists are never uploaded or written to project data. */
(function(root){
    'use strict';
    function html(){
        return `<section class="panel settings-form" id="stgCatalogLists" aria-labelledby="stgCatalogListsTitle" style="margin-bottom:18px;">
          <div class="panel-title" id="stgCatalogListsTitle">Material und Lieferantenlisten</div>
          <p>Hier findest du Lieferantenlisten, Herstellerunterlagen und den Import in deinen Materialstamm.</p>
          <div class="toolbar">
            <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="materials">Materialstamm pflegen</button>
            <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="review">Preisprüfung / Materialbedarf</button>
            <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="catalog">Produktkatalog öffnen</button>
          </div>
          <div class="form-group">
            <label for="stgCatalogSchiessl">Schiessl · DNEU5.zip oder DATANORM.001</label>
            <input id="stgCatalogSchiessl" type="file" accept=".zip,.001" aria-describedby="stgCatalogSchiesslStatus">
            <p id="stgCatalogSchiesslStatus" role="status">Preisstand wird gelesen …</p>
            <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="schiessl-catalog">Schiessl-Liste ansehen</button>
          </div>
          <div class="form-group">
            <label for="stgCatalogClimastore">Climastore · KTM-Climastore-CSV</label>
            <input id="stgCatalogClimastore" type="file" accept=".csv,text/csv,text/plain,.txt" aria-describedby="stgCatalogClimastoreStatus">
            <p id="stgCatalogClimastoreStatus" role="status">Preisstand wird gelesen …</p>
            <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="clima-catalog">Climastore-Liste ansehen</button>
          </div>
          ${root.ktmTechnocold?`<div class="form-group">
            <label for="stgCatalogTechnocold">Technocold · KTM-Katalogdatei</label>
            <input id="stgCatalogTechnocold" type="file" accept=".json,application/json" aria-describedby="stgCatalogTechnocoldStatus">
            <p id="stgCatalogTechnocoldStatus" role="status">Die Datei ergänzt den Materialstamm um Artikel, Bilder und Listenpreise.</p>
            <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="technocold-catalog">Technocold-Katalog ansehen</button>
          </div>`:''}
          <details>
            <summary>Katalogunterlagen und lokale Produktfotos</summary>
            <p>Herstellerunterlagen zeigen Modelle, nicht deine aktuellen Preise.</p>
            <div class="toolbar">
              <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="documents">LG, Samsung und weitere blättern</button>
              <button type="button" class="btn btn-sm btn-outline" data-catalog-settings="ownDocs">Eigene Katalogseiten (z. B. Tecno)</button>
              ${root.ktmLocalProductPhotos?'<button type="button" class="btn btn-sm btn-outline" data-catalog-settings="photos" data-kmp-import disabled>Foto-Paket laden</button>':''}
            </div>
            <div data-catalog-settings="docPages"></div>
          </details>
        </section>`;
    }
    function mount(host){
        if(!host||host.dataset.catalogMounted)return;
        host.dataset.catalogMounted='true';
        const scope=()=>root.__ktmAuth?.userId||'offline';
        const supplier=root.ktmPrivatePrices, clima=root.ktmClimastore;
        const schiesslLabel=data=>data?.date ? 'Gespeichert: '+String(data.date).replace(/^(\d{4})(\d{2})(\d{2})$/,'$3.$2.$1')+' · '+(data.rows?.length||0).toLocaleString('de-AT')+' Artikel.' : 'Keine Schiessl-Liste in diesem Browser.';
        const klimaLabel=data=>data?.length ? 'Gespeichert: '+data.length.toLocaleString('de-AT')+' Preiszeilen.' : 'Keine Climastore-Liste in diesem Browser.';
        function bindImport(inputId,statusId,load,label,apply){
            const input=host.querySelector('#'+inputId), status=host.querySelector('#'+statusId);
            input.disabled=true;
            Promise.resolve().then(load).then(value=>{status.textContent=label(value);})
            .catch(()=>{status.textContent='Lokaler Preisstand konnte nicht gelesen werden.';})
            .finally(()=>{input.disabled=false;});
            input.addEventListener('change',async()=>{
                const file=input.files[0];if(!file)return;
                const account=scope(), stillInScope=()=>{
                    if(scope()!==account)throw Error('Konto wurde gewechselt. Bitte Datei erneut wählen.');
                };
                input.disabled=true;status.textContent='Datei wird gelesen …';
                try { status.textContent=label(await apply(file,stillInScope)); }
                catch(e){status.textContent=e.message||'Die Liste konnte nicht geladen werden.';}
                finally{input.value='';input.disabled=false;}
            });
        }
        bindImport('stgCatalogSchiessl','stgCatalogSchiesslStatus',()=>supplier.get('feed'),schiesslLabel,
            async (file,check)=>{
                const data=await supplier.importFile(file);
                check();
                const current=await supplier.get('feed');
                if(current?.date&&data.date<current.date)throw Error('Diese Liste ist älter als der im Browser gespeicherte Preisstand.');
                check();await supplier.set('feed',data);return data;
            });
        bindImport('stgCatalogClimastore','stgCatalogClimastoreStatus',()=>clima.get(),klimaLabel,
            async (file,check)=>{
                if(file.size>2e6)throw Error('Die Climastore-Datei ist zu groß.');
                const imported=clima.parse(await file.text());
                check();
                const current=await clima.get();
                if(current?.length&&!await showConfirm(
                    'Die bisherige Climastore-Liste in diesem Browser ersetzen? Bestehende Projekte und Angebote bleiben unverändert.',
                    {title:'Climastore-Liste ersetzen',okText:'Liste ersetzen',cancelText:'Behalten',danger:false}))return current;
                check();await clima.set(imported);return imported;
            });
        const technocold=host.querySelector('#stgCatalogTechnocold');
        technocold?.addEventListener('change',async()=>{
            const file=technocold.files[0];if(!file)return;
            const status=host.querySelector('#stgCatalogTechnocoldStatus');
            technocold.disabled=true;
            status.textContent='Technocold-Katalog wird importiert …';
            try {
                const r=await root.ktmTechnocold.importFile(file);
                status.textContent=r.added+' neue Artikel · '+r.existing+' bereits vorhanden · '+
                    r.photoCount+' mit Bild · '+r.openPrices+' Preise auf Anfrage'+
                    (r.discount==null?'': ' · '+Number(r.discount).toLocaleString('de-AT')+' % Einkaufsrabatt');
            }catch(error){status.textContent=error.message||'Technocold-Import fehlgeschlagen.';}
            finally{technocold.value='';technocold.disabled=false;}
        });
        const el=id=>host.querySelector('[data-catalog-settings="'+id+'"]');
        el('materials').addEventListener('click',()=>app.navigate('materials'));
        el('catalog').addEventListener('click',()=>app.navigate('produktkatalog'));
        el('schiessl-catalog').addEventListener('click',()=>app.navigate('produktkatalog','schiessl'));
        el('clima-catalog').addEventListener('click',()=>app.navigate('produktkatalog','clima'));
        el('technocold-catalog')?.addEventListener('click',()=>app.navigate('produktkatalog','technocold'));
        el('review').addEventListener('click',()=>root.openKtmPriceReview());
        el('documents').addEventListener('click',()=>{
            el('docPages').innerHTML='<iframe src="katalog.html?v=44d" class="katalog-frame" title="Herstellerkatalog LG, Samsung und weitere" loading="lazy"></iframe>';
        });
        el('ownDocs').addEventListener('click',()=>app.renderKatalogUpload(null,el('docPages')).catch(e=>showToast(e.message,'error')));
        // Mount the existing photo-package preview/import when its panel is opened.
        // The helper requires the real material IDs but does not touch supplier lists.
        const details=el('photos')?.closest('details');
        let loadingPhotos=false;
        details?.addEventListener('toggle',async function loadPhotos(){
            if(!details.open||loadingPhotos)return;
            loadingPhotos=true;
            const button=el('photos');
            button.disabled=true;
            try{
                root.ktmLocalProductPhotos.mount(host,await db.getAll('materials'),()=>{});
                details.removeEventListener('toggle',loadPhotos);
                button.disabled=false;
            }catch(e){showToast(e.message||'Materialstamm konnte nicht geladen werden. Bitte Bereich erneut öffnen.','error');}
            finally{loadingPhotos=false;}
        });
    }
    root.ktmCatalogSettings={html,mount};
})(globalThis);

