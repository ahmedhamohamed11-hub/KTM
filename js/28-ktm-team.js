/* Team beta. Uses the user's normal session; no privileged key or private data in the bundle. */
(function(root){
  'use strict';
  const tables={teams:'ktm_teams',members:'ktm_team_members',catalog:'ktm_team_catalog_versions',projects:'ktm_team_project_versions'};
  const uuid=x=>/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(String(x??''));
  const rounded=x=>Math.round((x+Number.EPSILON)*100)/100;
  const sku=x=>String(x??'').trim().toUpperCase();
  const iso=x=>/^20\d\d-\d\d-\d\d$/.test(String(x??''));
  function catalogDiff(before,next){
    const map=d=>new Map((d?.rows||[]).map(r=>[sku(r[0]),r]));
    const a=map(before),b=map(next);
    if(b.size!==next?.rows.length||b.has(''))throw Error('Doppelte oder fehlende Artikelnummer.');
    const buckets={added:[],removed:[],changed:[],basis:[],same:0};
    for(const [id,n] of b){
      const o=a.get(id);
      if(!o)buckets.added.push([null,n]);
      else if(n[4]!==o[4]||n[5]!==o[5])buckets.basis.push([o,n]);
      else if(n[3]!==o[3])buckets.changed.push([o,n]);
      else buckets.same++;
    }
    for(const [id,o] of a)if(!b.has(id))buckets.removed.push([o,null]);
    return buckets;
  }
  function projectPositions(items,materials){
    const by=new Map(materials.map(m=>[String(m.id),m]));
    if(!items.length||items.length>400)throw Error('Für die Übergabe werden 1 bis 400 Materialpositionen benötigt.');
    return items.map(x=>{
      const m=by.get(String(x.materialId));
      const article=String(m?.articleNumber||'').trim(),name=String(m?.name||'').trim(),unit=String(x.unit||m?.unit||'').trim();
      const qty=Number(x.quantity),gross=rounded(Number(x.price));
      if(!article||article.length>60||!name||name.length>250||!unit||unit.length>24||!Number.isFinite(qty)||qty<0.000001||qty>1e9||!Number.isFinite(gross)||gross<=0||gross>1e9||x.priceIncludesVat!==true)
        throw Error('Artikelnummer, Menge oder bestätigter Brutto-Verkaufspreis fehlt. Nur geprüfte Katalogpositionen freigeben.');
      return {article,name,qty,unit,gross};
    });
  }
  function makeApi(client){
    const from=t=>client.from(tables[t]);
    const go=async q=>{
      const {data,error}=await q;
      if(error) throw Object.assign(Error(error.message||'Team-Speicher nicht erreichbar.'),{code:error.code});
      return data;
    };
    return {
      teams:()=>go(from('teams').select('id,name,owner_id,ek_basis_points').order('name')),
      create:name=>go(from('teams').insert({name}).select('id,name,owner_id,ek_basis_points').single()),
      members:id=>go(from('members').select('member_id').eq('team_id',id)),
      addMember:(id,member)=>go(from('members').insert({team_id:id,member_id:member})),
      removeMember:(id,member)=>go(from('members').delete().eq('team_id',id).eq('member_id',member).select('member_id').single()),
      updateEk:(id,bp)=>go(from('teams').update({ek_basis_points:bp}).eq('id',id).select('id').single()),
      stamp:id=>go(from('catalog').select('id').eq('team_id',id).order('ordinal',{ascending:false}).limit(1).maybeSingle()),
      head:id=>go(from('catalog').select('id,price_date,created_at,payload').eq('team_id',id).order('ordinal',{ascending:false}).limit(1).maybeSingle()),
      publish:(id,d,head)=>go(from('catalog').insert({team_id:id,previous_id:head,price_date:d.date,payload:d}).select('id').single()),
      projectList:id=>go(from('projects').select('id,project_key,label,created_at').eq('team_id',id).order('ordinal',{ascending:false}).limit(100)),
      project:id=>go(from('projects').select('id,project_key,label,created_at,positions').eq('id',id).maybeSingle()),
      projectHead:(id,pid)=>go(from('projects').select('id').eq('team_id',id).eq('project_key',pid).order('ordinal',{ascending:false}).limit(1).maybeSingle()),
      share:(id,pid,label,rows,head)=>go(from('projects').insert({team_id:id,project_key:pid,previous_id:head,label,positions:rows}).select('id').single())
    };
  }
  const session=()=>root.__ktmAuth;
  // The beta must be enabled deliberately for a verified staging origin and project.
  // Do not embed or persist access tokens here.
  const allowedStaging=()=>{
    const conf=root.KTM_TEAM_STAGING;
    if(!conf||conf.origin!==location.origin||!conf.supabaseUrl||typeof SUPABASE_URL==='undefined')return false;
    return conf.supabaseUrl===SUPABASE_URL && SUPABASE_URL!=='https://byajcepqydkyoegztcgj.supabase.co';
  };
  const api=()=>{
    if(!allowedStaging())throw Error('Team-Beta: Die getrennte Test-Datenbank ist in dieser App-Umgebung noch nicht aktiviert.');
    if(!session()?.userId||!session()?.client)throw Error('Bitte mit einem eigenen KTM-Konto anmelden.');
    return makeApi(session().client);
  };
  const key=()=> 'ktm-team-selection:'+session()?.userId;
  const get=()=>session()?.userId?localStorage.getItem(key()):null;
  const choose=id=>id?localStorage.setItem(key(),id):localStorage.removeItem(key());
  async function active(){
    if(!allowedStaging())return null;
    const id=get();
    if(!uuid(id))return null;
    const client=api(),team=(await client.teams()).find(t=>t.id===id);
    if(!team){choose(null);throw Error('Kein Zugriff mehr auf den gewählten Teamkatalog. Bitte die Quelle erneut auswählen.');}
    const current=await client.head(team.id);
    return {teamId:team.id,revision:current?.id||null,name:team.name,data:current?.payload||null,ek:team.ek_basis_points==null?null:team.ek_basis_points/100};
  }
  const formatDateOnly=v=>iso(v)?v.split('-').reverse().join('.'):String(v||'–');
  const errText=e=>['42P01','PGRST205','PGRST204','42501'].includes(e?.code)
    ?'Der Teamzugriff ist in dieser Umgebung nicht freigeschaltet.' : e?.message||'Aktion nicht möglich.';
  const euro=x=>formatCurrency(x);
  async function render(preferredProject=null,preferredTeam=null){
    const host=document.createElement('section');host.className='ktm-market ktm-team';
    contentArea.replaceChildren(host);
    const E=escapeHtml;
    host.innerHTML='<div class="km-head"><div><div class="km-eyebrow">Nur für berechtigte KTM-Konten</div><h2>Team · Katalog und Projektübergabe</h2><p>Ein Preisstand fürs Team. Bestehende Projekte und Belege bleiben privat.</p></div></div><p data-team="message" aria-live="polite">Team wird geladen …</p><div data-team="body"></div>';
    const msg=host.querySelector('[data-team=message]'),body=host.querySelector('[data-team=body]');
    const note=(s)=>{msg.textContent=s;};
    const redraw=(id=null)=>{if(host.isConnected)void render(preferredProject,id);};
    let client,teams;
    try{client=api();teams=await client.teams();}catch(e){note(errText(e));return;}
    if(!host.isConnected)return;
    const selected=teams.find(t=>t.id===(preferredTeam||get()))||teams[0];
    const isOwner=selected?.owner_id===session().userId;
    body.innerHTML='<div class="panel"><div class="form-group"><label>Deine KTM-Konto-ID</label><input readonly data-team="account"></div><p>Nur mit einer Person teilen, die du kennst. Die ID ist kein Passwort und gibt alleine keinen Zugriff.</p><div class="form-row"><div class="form-group"><label>Team ansehen</label><select data-team="picker"></select></div><div class="form-group"><label>Neues Team</label><input maxlength="80" placeholder="z. B. Kältetechnik Werkstatt" data-team="newName"><button class="btn btn-outline" type="button" data-team="create">Team anlegen</button></div></div></div><div data-team="detail"></div>';
    const el=k=>body.querySelector('[data-team='+k+']');
    el('account').value=session().userId;
    const sel=el('picker');
    for(const t of teams)sel.add(new Option(t.name+(t.id===get()?' · aktive Quelle':''),t.id));
    if(selected)sel.value=selected.id;
    else sel.add(new Option('Noch kein Team',''));
    function handle(button,work){
      button.addEventListener('click',async ()=>{
        button.disabled=true;
        try{await work();}catch(e){note(errText(e));}
        finally{button.disabled=false;}
      });
    }
    sel.addEventListener('change',()=>redraw(sel.value));
    handle(el('create'),async ()=>{
      const name=el('newName').value.trim();if(!name)throw Error('Bitte einen Teamnamen eingeben.');
      const t=await client.create(name);redraw(t.id);
    });
    if(!selected){note('Lege ein Team an oder lass deine Konto-ID vom Team-Inhaber hinzufügen.');return;}
    try{
      const [head,members,projects,ownProjects]=await Promise.all([
        client.head(selected.id),client.members(selected.id),client.projectList(selected.id),isOwner?db.getAll('projects'):[]
      ]);
      if(!host.isConnected)return;
      note('');
      const owner=isOwner?'<div class="panel"><h3>Mitglieder und Einkauf</h3><div class="form-group"><label>Konto-ID des Kollegen</label><input data-team="newMember" maxlength="36" placeholder="Konto-ID vom Kollegen kopieren"></div><button class="btn btn-outline" type="button" data-team="add">Zugriff geben</button><ul data-team="members"></ul><div class="form-group"><label>Gemeinsamer Schiessl-EK-Rabatt (%)</label><input type="number" step="0.01" min="0" max="100" data-team="ek"><button class="btn btn-outline" type="button" data-team="saveEk">Rabatt speichern</button></div></div>':'';
      el('detail').innerHTML=owner+'<div class="panel"><h3>Gemeinsamer Schiessl-Katalog</h3>'+
          '<p>Aktiver Preisstand: <strong>'+E(formatDateOnly(head?.price_date))+'</strong> · '+Number(head?.payload?.rows.length||0).toLocaleString('de-AT')+' Artikel</p>'+
          '<p>Gemeinsamer EK-Rabatt: '+(selected.ek_basis_points==null?'nicht hinterlegt':E(String(selected.ek_basis_points/100))+' %')+'</p>'+
          '<button class="btn btn-outline" type="button" data-team="use">'+(get()===selected.id?'Wieder meinen lokalen Katalog verwenden':'Diesen Teamkatalog in der App verwenden')+'</button>'+
          (isOwner?'<div class="form-group"><label>Neue Datei DNEU5.zip für die Vorschau</label><input type="file" accept=".zip,.001" data-team="upload"></div><div data-team="preview"></div>':'')+'</div>'+
          '<div class="panel"><h3>Freigegebene Materialstände</h3><p>Nur Artikel, Mengen, Einheiten und VK brutto. Keine Kontakte, Einkaufsrabatte, Notizen oder Belege des Projekts. Das Originalprojekt bleibt unverändert.</p><div data-team="versions"></div><div data-team="read"></div>'+
          (isOwner?'<div class="form-group"><label>Projekt für die Übergabe</label><select data-team="project"></select></div><div class="form-group"><label>Neutrale Bezeichnung fürs Team</label><input maxlength="80" value="Materialübergabe" data-team="label"></div><button class="btn btn-outline" type="button" data-team="previewProject">Materialstand prüfen</button><div data-team="projectPreview"></div>':'')+'</div>';
      handle(el('use'),async ()=>{
        if(get()===selected.id)choose(null);else choose(selected.id);
        redraw(selected.id);
      });
      const versions=new Map();
      for(const row of projects)if(!versions.has(row.project_key))versions.set(row.project_key,row);
      function table(positions){
        return '<div class="table-container"><table><thead><tr><th>Artikel</th><th>Menge</th><th>VK brutto je Einheit</th></tr></thead><tbody>'+positions.map(p=>'<tr><td>'+E(p.name)+' · '+E(p.article)+'</td><td>'+E(String(p.qty))+' '+E(p.unit)+'</td><td>'+E(euro(p.gross))+'</td></tr>').join('')+'</tbody></table></div>';
      }
      for(const row of versions.values()){
        const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline';b.textContent=row.label;
        el('versions').append(b);
        handle(b,async ()=>{
          const r=await client.project(row.id);if(!r)throw Error('Freigabe nicht mehr erreichbar.');
          el('read').innerHTML='<p>'+E(r.label)+' · '+E(toLocalDateString(new Date(r.created_at)))+'</p>'+table(r.positions);
        });
      }
      if(!versions.size)el('versions').textContent='Noch kein Materialstand freigegeben.';
      if(!isOwner)return;
      el('ek').value=selected.ek_basis_points==null?'':selected.ek_basis_points/100;
      handle(el('saveEk'),async ()=>{
        const x=el('ek');if(!x.checkValidity())throw Error('Rabatt muss zwischen 0 und 100 % liegen.');
        await client.updateEk(selected.id,x.value===''?null:Math.round(Number(x.value)*100));redraw(selected.id);
      });
      for(const member of members){
        const li=document.createElement('li');li.textContent=member.member_id+' ';
        const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline';b.textContent='Zugriff entziehen';
        li.append(b);el('members').append(li);
        handle(b,async ()=>{
          if(!await showConfirm('Zugriff auf den Teamkatalog und freigegebene Materialstände für dieses Konto entziehen?'))return;
          await client.removeMember(selected.id,member.member_id);redraw(selected.id);
        });
      }
      handle(el('add'),async ()=>{
        const id=el('newMember').value.trim();
        if(!uuid(id)||id===session().userId)throw Error('Bitte die KTM-Konto-ID des Kollegen prüfen.');
        if(!await showConfirm('Dieses Konto erhält Leserechte für den Teamkatalog und die freigegebenen Materialstände: '+E(id),{danger:false}))return;
        await client.addMember(selected.id,id);redraw(selected.id);
      });
      el('upload').addEventListener('change',async e=>{
        const file=e.target.files[0];if(!file)return;
        const box=el('preview');box.textContent='Datei wird gelesen …';
        const chosenFile=file;
        try {
          const d=await ktmPrivatePrices.importFile(file);
          if(!host.isConnected||e.target.files[0]!==chosenFile)return;
          if(head?.price_date&&d.date<head.price_date)throw Error('Dieser Preisstand ist älter als der aktive Katalog.');
          const x=catalogDiff(head?.payload,d);
          if(!x.added.length&&!x.removed.length&&!x.changed.length&&!x.basis.length&&head?.price_date===d.date)throw Error('Diese Liste ist inhaltlich bereits aktiv.');
          const group=(title,list)=>'<details><summary>'+E(title)+' ('+list.length+')</summary><ul>'+list.slice(0,100).map(([a,b])=>{
            const val=r=>r?euro(r[3]/100)+' je '+r[4]+' '+r[5]:'–';
            return '<li>'+E((b||a)[0]+' '+(b||a)[1]+' · '+val(a)+' → '+val(b))+'</li>';
          }).join('')+'</ul>'+(list.length>100?'<p>Erste 100 Einträge angezeigt.</p>':'')+'</details>';
          box.innerHTML='<p>Preisstand '+E(formatDateOnly(d.date))+' · '+d.excluded+' Nullpreise ausgeschlossen · '+x.same+' unverändert.</p>'+
            group('Neu',x.added)+group('Preis geändert (netto)',x.changed)+group('Preisbasis/Einheit geändert',x.basis)+group('Nicht mehr in der aktiven Liste',x.removed)+
            '<p>Das ändert den aktiven Teamkatalog, nicht gespeicherte Materialien oder Angebote.</p><button class="btn btn-primary" type="button">Preisstand veröffentlichen</button>';
          handle(box.querySelector('button'),async ()=>{
            if(!await showConfirm('Diesen Schiessl-Auszug intern allen berechtigten Mitgliedern dieses Teams anzeigen? Vorhandene Angebote bleiben unverändert.',{danger:false}))return;
            await client.publish(selected.id,d,head?.id||null);redraw(selected.id);
          });
        }catch(e){box.textContent=errText(e);}
      });
      const project=el('project');project.add(new Option('Projekt wählen',''));
      for(const p of ownProjects)if(uuid(p.id))project.add(new Option(p.title||'Projekt',p.id));
      if(preferredProject&&ownProjects.some(p=>String(p.id)===String(preferredProject)))project.value=preferredProject;
      handle(el('previewProject'),async ()=>{
        const id=project.value,label=el('label').value.trim();
        if(!uuid(id)||!label)throw Error('Projekt und eine neutrale Bezeichnung wählen.');
        const [pm,mats,prev]=await Promise.all([db.getByIndex('projectMaterials','projectId',id),db.getAll('materials'),client.projectHead(selected.id,id)]);
        const lines=projectPositions(pm||[],mats);
        const box=el('projectPreview');
        box.innerHTML=table(lines)+'<button class="btn btn-primary" type="button">Diesen Materialstand freigeben</button>';
        handle(box.querySelector('button'),async ()=>{
          if(!await showConfirm('Diesen Materialstand einschließlich Verkaufspreisen für die Mitglieder dieses Teams freigeben?',{danger:false}))return;
          await client.share(selected.id,id,label,lines,prev?.id||null);redraw(selected.id);
        });
      });
      for(const el0 of [project,el('label')])el0.addEventListener('input',()=>el('projectPreview').replaceChildren());
    }catch(e){note(errText(e));}
  }
  async function checkActiveVersion(teamId,revision){
    if(get()!==teamId||(await api().stamp(teamId))?.id!==revision)throw Error('Team-Preisstand geändert oder nicht mehr zugänglich. Bitte Katalog erneut öffnen.');
  }
  root.ktmTeam={render,active,checkActiveVersion,catalogDiff};
  if(typeof module!=='undefined')module.exports={catalogDiff,projectPositions,makeApi};
})(globalThis);
