/* Bootstrap for Zotero 10 and 11. The reader is a reversible view in the library pane.
   Library writes require an explicit article save or opt-in to reading-state sync. */
var MedHost=null;
function install(){}
function uninstall(){}
async function startup({rootURI}){
  for (const name of ['core','services','sync','reader','preferences']) {
    Services.scriptloader.loadSubScriptWithOptions(rootURI+name+'.js',{target:globalThis,charset:'UTF-8',ignoreCache:true,allowUnsafeURL:true});
  }
  const css=await Zotero.File.getResourceAsync(rootURI+'reader.css');
  const C=MedCore, windows=new Map(),pending=new Set();
  const file=PathUtils.join(Zotero.Profile.dir,'medreader-v1.json');
  let db=C.blank(),tail=Promise.resolve(),closed=false,timer=0,loadError='';
  try{
    if(await IOUtils.exists(file)){
      const d=JSON.parse(await IOUtils.readUTF8(file));
      if(d?.format!==1||!Array.isArray(d.sources)||!d.papers)throw Error();
      db={...db,...d,prefs:{...db.prefs,...d.prefs}};
    }
  }catch{loadError='本地订阅文件读取失败。已暂停写入以保留原数据，请检查配置目录中的 medreader-v1.json 和备份。'}
  async function saveLocal(){
    if(loadError)throw Error(loadError);
    const text=JSON.stringify(db);
    tail=tail.catch(()=>{}).then(()=>IOUtils.writeUTF8(file,text,{tmpPath:file+'.tmp',backupFile:file+'.bak'}));
    try{await tail}catch{throw Error('保存订阅失败。请检查配置目录的权限和可用空间。')}
  }
  const origin='chrome://qk-medreader', realm='MedReader user API credentials';
  // Zotero 11 removed synchronous login APIs. Keep the existing origin/realm
  // so an upgrade can still read both keys from the same profile.
  async function secret(id,value){
    try{
      const logins=Services.logins;
      const matches=typeof logins.searchLoginsAsync==='function'
        ?await logins.searchLoginsAsync({origin,httpRealm:realm})
        :logins.findLogins(origin,null,realm);
      const old=matches.find(x=>x.username===id&&x.origin===origin&&x.httpRealm===realm);
      if(value===undefined)return old?.password||'';
      if(!value){
        if(old){
          if(typeof logins.removeLoginAsync==='function')await logins.removeLoginAsync(old);
          else logins.removeLogin(old);
        }
        return '';
      }
      const login=Components.classes['@mozilla.org/login-manager/loginInfo;1'].createInstance(Components.interfaces.nsILoginInfo);
      login.init(origin,null,realm,id,value,'','');
      if(!old)await logins.addLoginAsync(login);
      else if(typeof logins.modifyLoginAsync==='function')await logins.modifyLoginAsync(old,login);
      else logins.modifyLogin(old,login);
      return value;
    }catch{throw Error('未能访问 Zotero 的密码管理器。请解锁后再试。')}
  }
  async function request(url,{timeout=26000,sensitive=false,redirect='error',onChunk,...opts}={}){
    if(closed)throw Error('插件已关闭。');
    let timerID,controller;
    try{
      const W=Zotero.getMainWindow();
      if(W?.AbortController){controller=new W.AbortController();pending.add(controller)}
      const task=(async()=>{
        const r=await fetch(url,{...opts,cache:'no-store',credentials:'omit',redirect:sensitive?'error':redirect,
          referrerPolicy:'no-referrer',...(controller?{signal:controller.signal}:{})});
        if(!r.ok)return {status:r.status};
        const Decoder=globalThis.TextDecoder||W?.TextDecoder;
        if(onChunk&&r.body?.getReader&&Decoder){
          const decoder=new Decoder('utf-8',{fatal:true}),reader=r.body.getReader();
          try{
            while(true){
              const {done,value}=await reader.read();
              if(done)break;
              if(controller?.signal.aborted||closed)throw Error('aborted');
              onChunk(decoder.decode(value,{stream:true}));
            }
            onChunk(decoder.decode());
            return {url:r.url,text:''};
          }finally{reader.releaseLock()}
        }
        return {url:r.url,text:await r.text()};
      })();
      const limit=new Promise(resolve=>{timerID=setTimeout(()=>{resolve({status:'timeout'});controller?.abort()},timeout)});
      const result=await Promise.race([task,limit]);
      if(result.status==='timeout')throw Error('timeout');
      if(result.status)throw Error('HTTP '+result.status);
      return result;
    }catch(e){
      throw Error(/^HTTP \d+$/.test(e.message)?e.message+'，请检查密钥、访问权限或服务额度。':
        e.message==='timeout'?'请求超时，请稍后重试。':'连接失败，请检查网络、代理或服务地址。');
    }finally{clearTimeout(timerID);pending.delete(controller)}
  }
  const api=MedServices(C,{request,secret,parser:()=>new DOMParser()});
  function eachReader(fn,except){
    for(const state of windows.values())for(const panel of state.panels.values()){
      if(panel!==except&&panel.view)fn(panel.view);
    }
  }
  const notify=()=>eachReader(view=>view.reload());
  const tasks=new Map();
  function refresh(src,force=false){
    if(tasks.has(src.id)){
      const previous=tasks.get(src.id);
      if(previous.limit===(src.schedule?.limit??null))return previous;
      return previous.catch(()=>{}).then(()=>closed||!db.sources.includes(src)?0:refresh(src,force));
    }
    const rev=src.changed;
    const limit=src.schedule?.limit??null;
    const action=(async()=>{
      try{
        const r=await api.collect(C.pick(src),db,{force,limit});
        if(closed||!db.sources.includes(src)||rev!==src.changed)return 0;
        const count=C.merge(db,src,r);
        C.prune(db);await persist();return count;
      }catch(e){
        if(!closed&&db.sources.includes(src)&&rev===src.changed){src.error=e.message;src.tried=Date.now();await persist()}
        throw e;
      }finally{tasks.delete(src.id)}
    })();
    action.limit=limit;tasks.set(src.id,action);return action;
  }
  const imports=new Set();
  let queue=Promise.resolve();
  async function importSources(selected){
    const added=C.importFeeds(db,selected);
    if(!added.length)return 0;
    for(const src of added)imports.add(src.id);
    try{await persist()}catch(e){
      db.sources=db.sources.filter(s=>!added.includes(s));
      for(const src of added)imports.delete(src.id);
      sync.capture();throw e;
    }
    queue=queue.catch(()=>{}).then(async()=>{
      for(const src of added){
        if(closed)break;
        try{if(db.sources.includes(src)&&!src.paused)await refresh(src)}catch{}
        finally{imports.delete(src.id)}
        if(!closed)notify();
      }
    });
    return added.length;
  }
  let checking=false;
  async function check(start=false){
    if(closed||loadError||checking)return;
    checking=true;
    try{
      for(const s of [...db.sources]){
        if(closed)break;
        if(!db.sources.includes(s)||imports.has(s.id)||tasks.has(s.id)||!C.due(s,db.prefs,start))continue;
        try{await refresh(s)}catch{}
        if(!closed)notify();
      }
    }finally{checking=false}
  }
  async function findExisting(p){
    const lid=Zotero.Libraries.userLibraryID;
    const search=new Zotero.Search();
    search.libraryID=lid;search.addCondition('joinMode','any');
    search.addCondition('extra','contains','PMID: '+p.id);
    search.addCondition('url','contains','pubmed.ncbi.nlm.nih.gov/'+p.id);
    if(p.doi)search.addCondition('DOI','is',p.doi);
    const ids=await search.search();
    for(const item of await Zotero.Items.getAsync(ids)){
      if(item.deleted||!item.isRegularItem())continue;
      if((p.doi&&item.getField('DOI')?.toLowerCase()===p.doi.toLowerCase())||
        new RegExp('(?:^|\\n)PMID:\\s*'+p.id+'(?:\\s|$)','i').test(item.getField('extra'))||
        new RegExp('pubmed\\.ncbi\\.nlm\\.nih\\.gov/'+p.id+'(?:/|\\?|$)','i').test(item.getField('url')))return item;
    }
  }
  function folders(){
    const lid=Zotero.Libraries.userLibraryID;
    return C.collectionPaths(Zotero.Collections.getByLibrary(lid,true).filter(c=>c.libraryID===lid&&!c.deleted));
  }
  async function destinations(p){
    const existing=await findExisting(p);
    if(existing)await Zotero.Items.loadDataTypes([existing],['collections']);
    const rows=folders().map(c=>({...c,member:!!existing?.inCollection(c.id)}));
    return {rows,existing:!!existing};
  }
  const saving=new Map();
  async function addPaper(p,folderKey){
    if(typeof folderKey!=='string')throw Error('请先选择保存位置。');
    if(saving.has(p.id))throw Error('这篇文献正在保存，请稍后再试。');
    const run=(async()=>{
      const old=await findExisting(p);
      if(old)await Zotero.Items.loadDataTypes([old],['collections']);
      const folder=folderKey?folders().find(c=>c.key===folderKey):null;
      if(folderKey&&!folder)throw Error('所选分类已经移除，请重新打开保存窗口选择其他位置。');
      async function finish(it,msg){
        db.saved[p.id]=it.key;db.lastCollectionKey=folderKey;
        await persist();return msg;
      }
      if(old){
        if(!folder)return finish(old,'文献已在我的文库中，原有分类已保留。');
        if(old.inCollection(folder.id))return finish(old,'文献已在「'+folder.path+'」中。');
        old.addToCollection(folder.id);
        await old.saveTx({skipDateModifiedUpdate:true});
        return finish(old,'已将现有文献加入「'+folder.path+'」，保留原有分类。');
      }
      const it=new Zotero.Item('journalArticle');
      it.libraryID=Zotero.Libraries.userLibraryID;
      const values={title:p.title,publicationTitle:p.journal,journalAbbreviation:p.abbr,DOI:p.doi,ISSN:p.issn,
        date:p.print||p.online,url:C.PUB+p.id+'/',language:p.lang,volume:p.volume,issue:p.issue,pages:p.pages,
        abstractNote:p.abstract.map(x=>(x.label?x.label+'\n':'')+x.text).join('\n\n'),extra:'PMID: '+p.id};
      for(const [key,v] of Object.entries(values))if(v)it.setField(key,v);
      it.setCreators(p.creators.map(a=>a.name?{creatorType:'author',fieldMode:1,lastName:a.name,firstName:''}:
        {creatorType:'author',firstName:a.first||'',lastName:a.last}));
      if(folder)it.addToCollection(folder.id);
      await it.saveTx();return finish(it,folder?'已存入「'+folder.path+'」。':'已存入我的文库。');
    })();
    saving.set(p.id,run);
    try{return await run}finally{saving.delete(p.id)}
  }

  let hydrating=false,hydrateAgain=false;
  async function hydrate(){
    if(hydrating){hydrateAgain=true;return}
    hydrating=true;
    try{
      let updated=false;
      for(const src of [...db.sources]){
        if(closed||!sync.allowed())return;
        if(imports.has(src.id)||src.paused||src.last||Date.now()-(src.tried||0)<600000)continue;
        try{await refresh(src)}catch{}
        updated=true;
      }
      const missing=Object.keys(db.stars).filter(id=>C.validID(id)&&!db.papers[id]);
      for(let n=0;n<missing.length;n+=40){
        if(closed||!sync.allowed())return;
        const chunk=missing.slice(n,n+40);
        try{
          for(const paper of await api.details(chunk)){
            if(!closed&&sync.allowed()&&db.stars[paper.id]&&chunk.includes(paper.id)&&!db.papers[paper.id]){
              db.papers[paper.id]=paper;updated=true;
            }
          }
        }catch{break}
      }
      if(updated&&!closed){await saveLocal();notify()}
    }finally{
      hydrating=false;
      if(hydrateAgain&&!closed){hydrateAgain=false;hydrate().catch(()=>{})}
    }
  }
  function account(){
    try{
      const uid=Zotero.Users.getCurrentUserID();
      const enabled=!!(uid&&Zotero.Sync.Runner.enabled);
      return {id:enabled?String(uid):'',username:enabled?Zotero.Users.getCurrentUsername()||'已登录':'',auto:!!Zotero.Prefs.get('sync.autoSync')};
    }catch{return {id:'',auto:false,username:''}}
  }
  const sync=MedSync(C,db,{account,random:()=>Zotero.Utilities.randomString(12),
    store:MedNoteStore(Zotero,MedSyncData(C)),save:saveLocal,changed:notify,
    busy:()=>!!Zotero.Sync.Runner.syncInProgress,hydrate:()=>hydrate().catch(()=>{})});
  const observer=Zotero.Notifier.registerObserver({
    notify(event,type){
      if(closed)return;
      if(type==='sync'&&event==='finish')sync.schedule(1300);
      if(type==='tab'&&event==='select')for(const state of windows.values())state.update();
    }
  },['sync','tab'],'medreader');
  async function persist(owner){
    sync.capture();await saveLocal();
    if(owner&&!closed)eachReader(view=>view.reload(),owner);
  }
  const preferencesChanged=()=>eachReader(view=>view.preferences());
  const ports={db,api,persist,secret,refresh,addPaper,destinations,sync,preferencesChanged,imports,importSources,
    translations:{jobs:new Map(),listeners:new Set()},
    openORCID:value=>{const id=C.orcid(value);if(id)Zotero.launchURL('https://orcid.org/'+id)},
    copy:t=>Zotero.Utilities.Internal.copyTextToClipboard(t),paste:()=>Zotero.Utilities.Internal.getClipboard('text/plain')||'',
    feeds:()=>Zotero.Feeds.getAll().filter(s=>{try{return C.input(s.url).kind==='rss'}catch{return false}}).map(s=>({url:s.url,name:s.name})),
    visit:url=>{
      const good=C.pubURL(url)||['https://www.easyscholar.cc/console/query','https://www.ncbi.nlm.nih.gov/home/about/policies/','https://cloud.siliconflow.cn/account/ak'].includes(url);
      if(good)Zotero.launchURL(url);
    }};
  const ns='http://www.w3.org/1999/xhtml';
  function attach(win){
    if(!win||win.closed||windows.has(win)||closed)return;
    const doc=win.document,toolbar=doc.getElementById('zotero-tabs-toolbar')||doc.getElementById('zotero-collections-toolbar');
    if(!toolbar)return;
    const panels=new Map(),state={panels};
    let disposed=false;
    windows.set(win,state);
    const button=doc.createElementNS(ns,'button');
    button.id='medreader-toggle';
    const logo=doc.createElementNS(ns,'img');
    logo.src=rootURI+'icon64.png';
    logo.alt='';logo.width=20;logo.height=20;logo.draggable=false;
    logo.style.cssText='margin:0;display:block;width:20px;height:20px;flex:none;pointer-events:none;';
    const toggleText=doc.createElementNS(ns,'span');
    toggleText.textContent='PubMed 订阅';button.append(logo,toggleText);
    button.setAttribute('aria-expanded','false');button.title='打开或关闭 PubMed 阅读器';
    button.style.cssText='background:#226abb;color:#fff;border:0;border-radius:5px;font:600 12px "Microsoft YaHei UI",sans-serif;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:2px 9px 2px 5px;margin:0 6px;min-height:24px;line-height:17px;-moz-window-dragging:no-drag;cursor:pointer;white-space:nowrap;';
    toolbar.prepend(button);
    const menu=doc.createXULElement('menuitem');
    menu.id='medreader-tools';menu.setAttribute('label','MedReader · PubMed 订阅');
    doc.getElementById('menu_ToolsPopup')?.appendChild(menu);
    // One toolbar per window, one independent reader per library tab. A new
    // Zotero 11 window can initially contain only a PDF or a note.
    function selectedPane(){
      const tabs=win.Zotero_Tabs,zp=win.ZoteroPane;
      if(typeof zp?.getLibraryView==='function'){
        if(!tabs?.selectedIsLibrary)return null;
        const pane=zp.getLibraryView(tabs.selectedID);
        return pane?.loaded?pane:null;
      }
      return (!tabs||tabs.selectedID==='zotero-pane')?doc.getElementById('zotero-pane'):null;
    }
    function update(){
      if(disposed)return;
      const open=panels.has(selectedPane());
      toggleText.textContent=open?'返回文库':'PubMed 订阅';
      button.setAttribute('aria-expanded',String(open));
    }
    function hide(pane){
      const panel=panels.get(pane);
      if(!panel)return;
      panels.delete(pane);
      panel.view?.destroy();panel.host.remove();
      if(panel.adjusted&&pane.style.position==='relative')pane.style.position=panel.previous;
      update();
    }
    async function show(){
      if(loadError){win.alert(loadError);return}
      const tabs=win.Zotero_Tabs,zp=win.ZoteroPane;
      let pane;
      try{
        if(typeof zp?.getLibraryView==='function'){
          if(!tabs.selectedIsLibrary)tabs.selectLibraryTab();
          const id=tabs.selectedID;
          // A library tab may have been unloaded or just created. Never mount
          // it on a different tab if the user moves away during restoration.
          pane=selectedPane()||await zp.waitForLibraryView(id);
          if(disposed||closed||win.closed||tabs.selectedID!==id||pane!==selectedPane())return;
        }else{
          if(tabs&&tabs.selectedID!=='zotero-pane')tabs.select('zotero-pane');
          pane=selectedPane();
        }
        if(!pane||panels.has(pane)){update();return}
        const host=doc.createElementNS(ns,'div');
        const id=pane.tabID;
        host.id=id&&id!=='zotero-pane'?'medreader-view-'+id:'medreader-view';
        host.className='medreader-view';
        const panel={host,previous:pane.style.position,adjusted:win.getComputedStyle(pane).position==='static'};
        panels.set(pane,panel);
        if(panel.adjusted)pane.style.position='relative';
        host.style.cssText='position:absolute;inset:0;z-index:9999;display:block;overflow:hidden;min-width:0;min-height:0;';
        pane.appendChild(host);
        const root=host.attachShadow({mode:'open'});
        panel.view=MedReader(win,root,MedCore,{...ports,hide:()=>hide(pane),persist:()=>persist(panel)},css);
        sync.schedule(600);update();
      }catch(e){
        if(disposed||closed||win.closed)return;
        hide(pane);Zotero.logError(e);win.alert('无法打开 MedReader，请检查 Zotero 版本或重新启用插件。');
      }
    }
    const toggle=()=>{
      const pane=selectedPane();
      if(panels.has(pane))hide(pane);else show();
    };
    button.addEventListener('click',toggle);menu.addEventListener('command',show);
    Object.assign(state,{show,hide,update,dispose(){
      disposed=true;
      for(const pane of [...panels.keys()])hide(pane);
      button.removeEventListener('click',toggle);menu.removeEventListener('command',show);
      button.remove();menu.remove();windows.delete(win);
    }});
    update();
  }
  const pane=MedPreferences(ports);
  try{await pane.install()}catch(e){Zotero.logError(e)}
  MedHost={attach,windows,ports,async stop(){
    pane.stop();
    closed=true;sync.stop();Zotero.Notifier.unregisterObserver(observer);clearInterval(timer);for(const c of pending)c.abort();
    for(const s of Array.from(windows.values()))try{s.dispose()}catch{}
    await tail.catch(()=>{});
  }};
  for(const win of Zotero.getMainWindows())attach(win);
  Zotero.uiReadyPromise?.then(()=>{if(!closed)for(const w of Zotero.getMainWindows())attach(w)});
  let checks=0;
  timer=setInterval(()=>{if(++checks%15===0)sync.schedule();check().catch(()=>{})},60000);
  sync.schedule(5000);
  setTimeout(()=>check(true).catch(()=>{}),9000);
}
function onMainWindowLoad({window}){MedHost?.attach(window)}
function onLibraryViewLoad({window}){
  MedHost?.attach(window);MedHost?.windows.get(window)?.update();
}
function onLibraryViewUnload({window,libraryView}){
  MedHost?.windows.get(window)?.hide(libraryView);
}
function onMainWindowUnload({window}){MedHost?.windows.get(window)?.dispose()}
async function shutdown(){await MedHost?.stop();MedHost=null}
