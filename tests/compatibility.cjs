/* Offline compatibility checks: no Zotero install, account, disk profile or network needed. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=name=>fs.readFileSync(path.resolve(__dirname,'../src',name),'utf8');
const manifest=JSON.parse(src('manifest.json')),id=manifest.applications.zotero.id;
const update=require('../updates.json').addons[id].updates[0];
assert.equal(update.version,manifest.version);
for(const compatibility of [manifest.applications.zotero,update.applications.zotero]){
  assert.equal(compatibility.strict_min_version,'10.0');
  assert.equal(compatibility.strict_max_version,'11.*');
}
assert(update.update_link.endsWith('/v'+manifest.version+'/MedReader-'+manifest.version+'.xpi'));
assert(!src('preferences.xhtml').includes('onload='));
assert(src('preferences.js').includes('preferences-pane.js'));
function node(){
  return {style:{position:''},attributes:{},children:[],events:{},
    append(...items){this.children.push(...items);for(const item of items)item.parent=this},
    appendChild(item){this.append(item)},prepend(item){this.append(item)},
    remove(){this.parent.children=this.parent.children.filter(el=>el!==this)},
    setAttribute(key,v){this.attributes[key]=v},
    addEventListener(key,fn){this.events[key]=fn},
    removeEventListener(key){delete this.events[key]},
    attachShadow(){return {}}
  };
}
function windowFixture(modern){
  const toolbar=node(),menu=node(),first=node(),second=node(),views=new Map();
  const ids={'zotero-tabs-toolbar':toolbar,'menu_ToolsPopup':menu,'zotero-pane':first};
  const document={getElementById:id=>ids[id],createElementNS:node,createXULElement:node};
  const tabs={selectedID:'zotero-pane',select(id){tabs.selectedID=id}};
  const zp={};
  if(modern){
    first.tabID='library-A';second.tabID='library-B';first.loaded=second.loaded=true;
    views.set(first.tabID,first);views.set(second.tabID,second);tabs.selectedID=first.tabID;
    Object.defineProperty(tabs,'selectedIsLibrary',{get(){return views.has(tabs.selectedID)}});
    tabs.selectLibraryTab=()=>tabs.select(first.tabID);
    zp.getLibraryView=id=>views.get(id);
    zp.waitForLibraryView=async id=>views.get(id);
  }
  const win={document,Zotero_Tabs:tabs,ZoteroPane:zp,getComputedStyle:()=>({position:'static'}),alert:assert.fail};
  return {win,menu,toolbar,first,second,tabs,zp};
}
async function check(modern){
  const logins=[],calls=[],root='jar:file:///test/demo.xpi!/';
  const loginStore={addLoginAsync:async x=>logins.push(x)};
  const search=()=>logins.slice();
  const remove=x=>logins.splice(logins.indexOf(x),1);
  const modify=(old,x)=>logins.splice(logins.indexOf(old),1,x);
  if(modern)Object.assign(loginStore,{
    findLogins(){throw Error('sync API removed')},
    searchLoginsAsync:async ({origin,httpRealm})=>{
      assert.equal(origin,'chrome://qk-medreader');assert.equal(httpRealm,'MedReader user API credentials');return search();
    },removeLoginAsync:async x=>remove(x),modifyLoginAsync:async (old,x)=>modify(old,x)
  });
  else Object.assign(loginStore,{findLogins:search,removeLogin:remove,modifyLogin:modify});
  const {win,toolbar,menu,first,second,tabs,zp}=windowFixture(modern);
  let listener,removed=0;
  const env=vm.createContext({
    Services:{logins:loginStore,scriptloader:{loadSubScriptWithOptions(url,options){
      assert(url.startsWith(root)&&options.allowUnsafeURL);
    }}},
    Components:{classes:{'@mozilla.org/login-manager/loginInfo;1':{createInstance:()=>({
      init(origin,_,httpRealm,username,password){Object.assign(this,{origin,httpRealm,username,password})}
    })}},interfaces:{}},
    Zotero:{File:{getResourceAsync:async()=>''},Profile:{dir:'fixture'},getMainWindows:()=>[win],
      Notifier:{registerObserver(fn){listener=fn;return 1},unregisterObserver(){removed++}},logError:assert.fail},
    PathUtils:{join:()=>''},IOUtils:{exists:async()=>false,writeUTF8:async()=>{}},
    MedCore:{blank:()=>({sources:[]})},MedServices:()=>({}),MedSyncData:()=>({}),MedNoteStore:()=>({}),
    MedSync:()=>({schedule(){},stop(){},capture(){}}),MedPreferences:()=>({install(){},stop(){}}),
    MedReader:(w,r,c,io)=>{
      const view={io,reloads:0,reload(){this.reloads++},destroy(){this.closed=true}};
      calls.push(view);return view;
    },
    setInterval:()=>1,clearInterval(){},setTimeout:()=>1
  });
  vm.runInContext(src('bootstrap.js'),env);
  await env.startup({rootURI:root});env.onMainWindowLoad({window:win});
  assert.equal(toolbar.children.length,1);assert.equal(menu.children.length,1);
  const secret=env.MedHost.ports.secret;
  await secret('scholar','first');await secret('siliconflow-cn','other');await secret('scholar','changed');
  assert.equal(await secret('scholar'),'changed');
  await secret('scholar','');assert.equal(await secret('scholar'),'');assert.equal(await secret('siliconflow-cn'),'other');
  const state=env.MedHost.windows.get(win),btn=toolbar.children[0];
  tabs.select('note');await state.show();await state.show();
  assert.equal(first.children.length,1);assert.equal(btn.attributes['aria-expanded'],'true');
  if(modern){
    const select=id=>{tabs.select(id);listener.notify('select','tab')};
    select(second.tabID);assert.equal(btn.attributes['aria-expanded'],'false');
    second.loaded=false;let finish;
    zp.waitForLibraryView=()=>new Promise(resolve=>{finish=resolve});
    const waiting=state.show();select(first.tabID);second.loaded=true;finish(second);await waiting;
    assert.equal(second.children.length,0);assert.equal(first.children.length,1);
    select(second.tabID);await state.show();
    assert.equal(second.children.length,1);assert.notEqual(second.children[0].id,first.children[0].id);
    await calls[1].io.persist();assert.equal(calls[0].reloads,1);assert.equal(calls[1].reloads,0);
    env.onLibraryViewUnload({window:win,libraryView:second});
    assert(calls[1].closed&&!calls[0].closed);assert.equal(second.style.position,'');
    select(first.tabID);assert.equal(btn.attributes['aria-expanded'],'true');
  }
  btn.events.click();assert(calls[0].closed);assert.equal(first.style.position,'');
  await state.show();env.onMainWindowUnload({window:win});
  assert(calls.at(-1).closed);assert(!toolbar.children.length&&!menu.children.length);
  await env.shutdown();assert.equal(removed,1);
}
(async()=>{await check(false);await check(true);console.log('PASS  Zotero 10 / 11: credentials, toolbar, delayed tab, multi-view state, cleanup and update manifest')})().catch(e=>{console.error(e);process.exitCode=1});
