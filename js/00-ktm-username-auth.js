/* Password login by private KTM username; separate from offer email contacts. */
(function(root){
  'use strict';
  const suffix='@ktm-login.example.com'; // reserved non-delivery domain; no self-signup or email flow
  const generic='Anmeldung nicht möglich. Benutzername und Passwort prüfen oder den KTM-Administrator fragen.';
  function normalizeUsername(value){
    const x=String(value??'').trim().normalize('NFKC').toLowerCase();
    return /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(x)?x:null;
  }
  function aliasFor(value){const x=normalizeUsername(value);return x?x+suffix:null;}
  function validMembership(session, member){
    const user=session?.user;
    return !!(user&&member&&member.user_id===user.id&&['owner','technician'].includes(member.member_role)
      &&aliasFor(member.username) && user.email?.toLowerCase()===aliasFor(member.username));
  }
  function cacheName(uid){
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uid??''))throw Error('Konto für lokalen Datenspeicher fehlt.');
    return 'KTM_Login_v1_'+uid;
  }
  root.ktmUsernameAuth={aliasFor,normalizeUsername,validMembership,cacheName};
  if(typeof module!=='undefined')module.exports=root.ktmUsernameAuth;
  if(typeof document==='undefined')return;
  document.addEventListener('DOMContentLoaded',async ()=>{
    const by=id=>document.getElementById(id);
    const error=by('authError'),submit=by('authSubmit'),priv=by('ktmAuthPrivate');
    const login=by('authUsername'),pass=by('authPass'),popup=by('authScreen');
    const backend=root.KTM_TEAM_STAGING;
    let client=sb,booted=false,busy=false;
    supabaseAvailable=false;sb=null;
    const message=s=>{error.textContent=s;error.style.display=s?'block':'none';};
    const showGate=()=>{
      document.body.classList.add('ktm-auth-locked');
      popup.style.display='flex';
    };
    showGate();
    if(!backend||backend.origin!==location.origin||backend.supabaseUrl!==SUPABASE_URL||SUPABASE_URL==='https://byajcepqydkyoegztcgj.supabase.co'||!client){
      submit.disabled=true;
      message('Diese Testversion ist noch nicht mit einer getrennten KTM-Testdatenbank verbunden.');
      return;
    }
    const signOut=async ()=>{
      showGate(); supabaseAvailable=false;sb=null; root.__ktmAuth=null;
      try{await client.auth.signOut({scope:'local'});} finally{location.reload();}
    };
    async function activate(session){
      if(!session||booted)return false;
      const verified=await client.auth.getUser();
      if(verified.error||verified.data?.user?.id!==session.user?.id)return false;
      const {data:member,error}=await client.from('ktm_access_members').select('user_id,username,member_role')
        .eq('user_id',session.user.id).maybeSingle();
      if(error||!validMembership(session,member))return false;
      booted=true;
      root.__ktmAuth={client,userId:member.user_id,role:member.member_role,company:null,email:null,username:member.username,signOut};
      root.__ktmPrivateDbName=cacheName(member.user_id);
      by('ktmAuthLogout').addEventListener('click',signOut);
      priv.hidden=false;
      popup.style.display='none';
      document.body.classList.remove('ktm-auth-locked');
      if(member.member_role==='technician'){
        // Team-only mode: no legacy DB reads or sync initialization for the technician.
        document.body.classList.add('ktm-team-only');
        by('ktmTechTeam').hidden=false;by('ktmTechCatalog').hidden=false;
        if(by('splash'))by('splash').style.display='none';
        await db.init(); // fresh login-scoped IndexedDB; no syncing
        const safeApp=Object.freeze({
          currentPage:'team',
          navigate(page){
            if(page!=='team'&&page!=='produktkatalog')return;
            by('pageTitle').textContent=page==='team'?'Team':'Produktkatalog';
            if(page==='team')root.ktmTeam.render();else root.openKtmProjectCatalog();
          }
        });
        // Allow catalogue display and its normal read-only navigation routes without enabling legacy actions.
        app.navigate=safeApp.navigate;
        by('ktmTechTeam').addEventListener('click',()=>safeApp.navigate('team'));
        by('ktmTechCatalog').addEventListener('click',()=>safeApp.navigate('produktkatalog'));
        safeApp.navigate('team');
      }else{
        // Re-use the verified client. No fallback to a second, unauthenticated client.
        sb=client;supabaseAvailable=true;
        root.__ktmStartApp();
      }
      return true;
    }
    if(typeof client.auth.onAuthStateChange==='function'){
      client.auth.onAuthStateChange((event,session)=>{
        if(booted&&(!session||session.user?.id!==root.__ktmAuth?.userId)){
          showGate();supabaseAvailable=false;sb=null;
          setTimeout(()=>location.reload(),0);
        }
      });
    }
    async function submitLogin(){
      if(busy||booted)return;
      const alias=aliasFor(login.value),password=pass.value;
      if(!alias||!password){message(generic);return;}
      busy=true;submit.disabled=true;message('');
      try{
        const {data,error}=await client.auth.signInWithPassword({email:alias,password});
        pass.value='';
        if(error||!await activate(data?.session)){
          await client.auth.signOut({scope:'local'}).catch(()=>{});
          message(generic);
        }
      }catch{pass.value='';message(generic);}
      finally{busy=false;if(!booted)submit.disabled=false;}
    }
    submit.addEventListener('click',submitLogin);
    for(const input of [login,pass])input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submitLogin();}});
    submit.disabled=true;
    try{
      const {data,error}=await client.auth.getSession();
      if(!error&&data?.session&&!await activate(data.session))await client.auth.signOut({scope:'local'}).catch(()=>{});
    }catch{message(generic);}
    finally{if(!booted)submit.disabled=false;}
  });
})(globalThis);
