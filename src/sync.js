/*
 * Per-device documents. Zotero synchronizes regular notes in the personal library.
 * No direct requests to Zotero servers and no Zotero API key in this module.
 * Each subscription, read flag and star has its own modification stamp and author.
 */
var MedSyncData=function(C){
  'use strict';
  const TAG='MedReader-Sync-v1',unit=145000,keys=['s','r','f','i','o'];
  const validDevice=d=>typeof d==='string'&&/^[a-zA-Z0-9]{8,32}$/.test(d);
  const validSource=d=>typeof d==='string'&&/^s[a-z0-9]{6,42}$/.test(d);
  const str=(v,n=30000)=>{if(typeof v!=='string'||v.length>n)throw Error('同步内容格式异常。');return v};
  function sourceValue(src,hist=true){
    const p=C.pick(src);
    if(!['rss','query'].includes(p.kind)||!Array.isArray(p.filters))throw Error('订阅格式异常。');
    if(p.kind==='rss'&&C.input(p.url).kind!=='rss')throw Error('RSS 来源异常。');
    if(p.kind==='query'&&(!p.term.trim()||C.input(p.term).kind!=='query'||C.pubURL(p.term)))throw Error('检索式格式异常。');
    if(p.web&&!C.pubURL(p.web))throw Error('检索网址格式异常。');
    const safe={kind:p.kind,url:str(p.url),term:str(p.term),web:str(p.web,96000),name:str(p.name,6000),
      filters:p.filters.map(pair=>[str(pair[0],150),str(pair[1])]),origin:str(p.origin,100)};
    if(!hist)return {...safe,at:Number(src.at)||0};
    return {...safe,paused:!!src.paused,changed:Number(src.changed)||0,history:(src.history||[]).map(h=>sourceValue(h,false)),
      ...(src.schedule?{schedule:C.validSchedule(src.schedule)}:{})};
  }
  function make(owner,device){
    if(!validDevice(device)||!/^[1-9]\d*$/.test(String(owner)))throw Error('请先登录 Zotero 并完成一次数据同步。');
    return {owner:String(owner),device,on:true,clock:0,log:{s:{},r:{},f:{},i:{},o:{}},keys:[],dirty:false,last:0,error:''};
  }
  function tick(st){
    st.clock=Math.max(Date.now(),st.clock+1);
    return st.clock;
  }
  function record(st,k,id,value,initial=false){
    const prev=st.log[k][id];
    if(prev&&JSON.stringify(prev[2])===JSON.stringify(value))return;
    const time=initial?(k==='s'?value.changed||1:1):tick(st);
    st.clock=Math.max(st.clock,time);
    st.log[k][id]=[time,st.device,value];st.dirty=true;
  }
  function capture(db,initial=false){
    const st=db.sync;
    if(!st?.on)return;
    st.log.i??={};st.log.o??={};
    for(const [id,icon] of Object.entries(db.sidebar?.icons||{})){
      if(validSource(id)&&Object.hasOwn(C.badgeNames,icon))record(st,'i',id,icon,initial);
    }
    for(const kind of ['rss','query']){
      const ids=db.sidebar?.order?.[kind];
      if(Array.isArray(ids)&&ids.every(validSource))record(st,'o',kind,[...ids],initial);
    }
    const live=new Set();
    for(const src of db.sources){
      if(!validSource(src.id))throw Error('本机订阅编号无效。');
      live.add(src.id);record(st,'s',src.id,sourceValue(src),initial);
    }
    for(const [id,r] of Object.entries(st.log.s))if(r[2]&&!live.has(id))record(st,'s',id,null);
    for(const [k,data] of [['r',db.read],['f',db.stars]]){
      for(const id of Object.keys(data))if(C.validID(id)&&data[id])record(st,k,id,1,initial);
      for(const [id,r] of Object.entries(st.log[k]))if(r[2]&&!data[id])record(st,k,id,0);
    }
  }
  const wins=(a,b)=>!b||a[0]>b[0]||(a[0]===b[0]&&a[1]>b[1]);
  function snapshot(st){
    const body={version:1,owner:st.owner,device:st.device,s:[],r:[],f:[],i:[],o:[]};
    for(const k of keys)for(const [id,[t,d,v]] of Object.entries(st.log[k]||{})){
      if(d===st.device)body[k].push([id,t,v]);
    }
    return body;
  }
  function validate(body,owner){
    if(body?.version!==1||body.owner!==String(owner)||!validDevice(body.device))throw Error('同步笔记与当前账号不匹配。');
    const obj={s:{},r:{},f:{},i:{},o:{}};
    for(const k of keys){
      if((k==='i'||k==='o')&&body[k]===undefined)continue;
      if(!Array.isArray(body[k]))throw Error('同步笔记缺少记录。');
      for(const [id,t,v] of body[k]){
        const good=k==='o'?['query','rss'].includes(id):k==='s'||k==='i'?validSource(id):C.validID(id);
        if(typeof id!=='string'||!good||!Number.isSafeInteger(t)||t<1||t>Date.now()+86400000)throw Error('同步记录编号或时间异常，请核对两台电脑的系统时间。');
        if(k==='o'||k==='i'){
          if(k==='o'?(!Array.isArray(v)||!v.every(validSource)||new Set(v).size!==v.length):(typeof v!=='string'||!Object.hasOwn(C.badgeNames,v)))throw Error('侧栏设置格式异常。');
          obj[k][id]=[t,body.device,v];continue;
        }
        if(k!=='s'&&v!==1&&v!==0)throw Error('阅读记录格式异常。');
        obj[k][id]=[t,body.device,k==='s'&&v!==null?sourceValue(v):v];
      }
    }
    return obj;
  }
  function merge(db,bodies){
    const st=db.sync,updates=bodies.map(x=>validate(x,st.owner));
    st.log.i??={};st.log.o??={};
    let changed=false;
    const changes=new Set();
    for(const obj of updates)for(const k of keys)for(const [id,row] of Object.entries(obj[k])){
      if(!wins(row,st.log[k][id]))continue;
      st.log[k][id]=row;st.clock=Math.max(st.clock,row[0]);changed=true;
      if(k==='s'){changes.add(id);continue}
      if(k==='i'||k==='o'){
        db.sidebar??={icons:{},order:{}};
        if(k==='i')db.sidebar.icons[id]=row[2];else db.sidebar.order[id]=[...row[2]];
        continue;
      }
      const map=k==='r'?db.read:db.stars;
      if(row[2])map[id]=true;else delete map[id];
    }
    for(const id of changes){
      const old=db.sources.find(s=>s.id===id),v=st.log.s[id][2];
      if(!v){db.sources=db.sources.filter(s=>s.id!==id);continue}
      const same=old&&old.kind===v.kind&&(v.kind==='query'?v.term===old.term:v.url===old.url);
      const next={...(same?old:{ids:[],last:0,tried:0,error:'',count:null}),id,...v,history:v.history.map(h=>({...h}))};
      if(old)db.sources[db.sources.indexOf(old)]=next;else db.sources.push(next);
    }
    // Prefer a documented query when the same feed was entered independently.
    // Keep distinct older search strings, including manual annotations from other PCs.
    const unique=new Map(),discard=new Set();
    const rank=(a,b)=>Number(!!b.term)-Number(!!a.term)||
      (b.history?.length||0)-(a.history?.length||0)||(b.changed||0)-(a.changed||0)||
      (a.id<b.id?-1:a.id>b.id?1:0);
    const signature=v=>JSON.stringify([v.kind,v.url||'',v.term||'',v.filters||[]]);
    for(const s of [...db.sources].sort(rank)){
      const k=s.kind==='query'?'q:'+s.term.trim():'r:'+new URL(s.url).pathname.replace(/\/$/,'');
      if(!unique.has(k)){unique.set(k,s);continue}
      const keep=unique.get(k);
      const seen=new Set([keep,...keep.history].map(signature)),extra=[];
      for(const h of [{...C.pick(s),at:s.changed||0},...s.history]){
        const sig=signature(h);
        if(!h.term||seen.has(sig))continue;
        seen.add(sig);extra.push(sourceValue(h,false));
      }
      if(extra.length){
        keep.history=[...keep.history,...extra].sort((a,b)=>(b.at||0)-(a.at||0));
        record(st,'s',keep.id,sourceValue(keep));
      }
      keep.ids=[...new Set([...keep.ids,...s.ids])].slice(0,500);
      discard.add(s.id);record(st,'s',s.id,null);changed=true;
    }
    if(discard.size)db.sources=db.sources.filter(s=>!discard.has(s.id));
    if(changed)C.prune(db);
    return changed;
  }
  function encode(payload){
    const bytes=new TextEncoder().encode(JSON.stringify(payload));let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
  }
  function pages(st){
    const str=encode(snapshot(st)),out=[],n=Math.ceil(str.length/unit);
    for(let i=0;i<n;i++){
      const chunk=str.slice(i*unit,(i+1)*unit).match(/.{1,160}/g).join('\n');
      const header='MR1|'+st.owner+'|'+st.device+'|'+st.clock+'|'+(i+1)+'|'+n+'|';
      const title='MedReader · 同步记录 · '+st.device+(n>1?' · '+(i+1)+'/'+n:'');
      out.push('<h2>'+title+'</h2><p>此笔记由 MedReader 管理。请勿编辑或移动到群组。停用同步后可在个人文库手动移除。</p><pre>'+header+chunk+'|END</pre>');
    }
    return out;
  }
  function parse(html){
    const m=html.match(/<pre(?:\s[^>]*)?>\s*MR1\|(\d+)\|([A-Za-z0-9]+)\|(\d+)\|(\d+)\|(\d+)\|([A-Za-z0-9+/=\s]+)\|END\s*<\/pre>/i);
    if(!m||!validDevice(m[2])||!Number.isSafeInteger(+m[3])||+m[4]<1||+m[4]>+m[5]||+m[5]>10000)return null;
    return {owner:m[1],device:m[2],clock:+m[3],index:+m[4],n:+m[5],str:m[6].replace(/\s/g,'')};
  }
  function combine(records,owner){
    const groups=new Map();
    for(const obj of records){
      if(!obj||obj.owner!==owner)continue;
      const prev=groups.get(obj.device);
      if(!prev||prev.clock<obj.clock)groups.set(obj.device,{clock:obj.clock,n:obj.n,parts:new Map()});
      const g=groups.get(obj.device);
      if(g.clock!==obj.clock)continue;
      if(g.parts.has(obj.index)&&g.parts.get(obj.index)!==obj.str)throw Error('同一设备存在冲突的同步记录。请先在 Zotero 解决冲突。');
      g.parts.set(obj.index,obj.str);
    }
    const bodies=[];let partial=false;
    for(const [d,g] of groups){
      if(g.parts.size!==g.n){partial=true;continue}
      let binary='';
      for(let i=1;i<=g.n;i++){if(!g.parts.has(i))throw Error('同步笔记分段缺失。');binary+=g.parts.get(i)}
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(binary),c=>c.charCodeAt(0)));
      const b=JSON.parse(raw);
      if(b.device!==d||b.owner!==owner)throw Error('同步笔记与设备标识不符。');
      bodies.push(b);
    }
    return {bodies,partial};
  }
  return {TAG,make,capture,merge,snapshot,pages,parse,combine};
};

/* All writes go to a note created by this installation in My Library.
   Additional notes are needed only when the payload outgrows a single page. */
var MedNoteStore=function(Z,D){
  const scope=()=>Z.Libraries.userLibraryID;
  async function read(){
    const q=new Z.Search();q.libraryID=scope();
    q.addCondition('tag','is',D.TAG);q.addCondition('itemType','is','note');
    const ids=await q.search();
    if(!ids.length)return [];
    const items=await Z.Items.getAsync(ids);
    await Z.Items.loadDataTypes(items,['note','tags']);
    const list=[];
    for(const it of items){
      if(!it.isNote()||it.deleted||it.libraryID!==scope()||it.parentID||!it.hasTag(D.TAG))continue;
      const rec=D.parse(it.getNote());
      if(rec)list.push({...rec,key:it.key});
      else if(it.getNoteTitle().includes('MedReader'))throw Error('一条同步笔记格式已变更。请先恢复原笔记，或移除该笔记的同步标签。');
    }
    return list;
  }
  async function write(st,docs,found,verify){
    const saved=[...st.keys];
    // Write the first page last. A stopped transfer is never applied as a complete state.
    for(let i=docs.length-1;i>=0;i--){
      const previous=found.find(x=>x.owner===st.owner&&x.device===st.device&&x.index===i+1&&(!saved[i]||x.key===saved[i]));
      if(!previous&&saved[i])throw Error('本机同步笔记已被删除或移出个人文库。请恢复该笔记后重新合并。');
      let note;
      if(previous){
        note=await Z.Items.getByLibraryAndKeyAsync(scope(),previous.key);
        if(!note||note.deleted||!note.isNote()||note.parentID||note.libraryID!==scope()||!note.hasTag(D.TAG))throw Error('个人文库中的同步笔记不可用。');
        const chk=D.parse(note.getNote());
        if(!chk||chk.owner!==st.owner||chk.device!==st.device||chk.index!==i+1||chk.clock!==previous.clock)throw Error('同步笔记已变化，将在下次同步后重试。');
      }else{
        note=new Z.Item('note');note.libraryID=scope();note.addTag(D.TAG);
      }
      if(!verify())throw Error('账号状态已改变，已停止写入。');
      note.setNote(docs[i]);await note.saveTx();saved[i]=note.key;
    }
    st.keys=saved;
  }
  return {read,write};
};

var MedSync=function(C,db,port){
  'use strict';
  const D=MedSyncData(C);
  let stopped=false,timerID,active=null,again=false;
  function status(){
    const a=port.account(),st=db.sync;
    const mismatch=!!st?.owner&&!!a.id&&st.owner!==a.id;
    return {on:!!st?.on,ready:!!a.id&&!mismatch,auto:a.auto,mismatch,username:a.username||'',
      device:st?.device||'',error:st?.error||'',last:st?.last||0,dirty:!!st?.dirty};
  }
  function allowed(){
    return !!(!stopped&&db.sync?.on&&port.account().id===db.sync.owner);
  }
  function schedule(ms=1000){
    if(!allowed())return;
    clearTimeout(timerID);timerID=setTimeout(()=>run().catch(()=>{}),ms);
  }
  function capture(){
    if(!allowed())return;
    try{D.capture(db);if(db.sync.dirty)schedule()}
    catch(e){db.sync.error=e.message}
  }
  async function configure(enable){
    if(!enable){
      clearTimeout(timerID);if(db.sync){db.sync.on=false;await port.save()}return;
    }
    const a=port.account();
    if(!a.id)throw Error('请先在 Zotero 设置中登录个人账号并完成首次同步。');
    if(db.sync?.owner&&db.sync.owner!==a.id)throw Error('此配置已绑定另一个 Zotero 账号，请使用不同的 Zotero 配置目录。');
    const first=!db.sync;if(first)db.sync=D.make(a.id,port.random());
    db.sync.on=true;D.capture(db,first);await port.save();
    await run();
  }
  async function doRun(){
    if(!allowed())return;
    if(port.busy()){schedule(3000);return}
    const st=db.sync;
    try{
      const notes=await port.store.read();
      if(!allowed())return;
      if(port.busy()){schedule(3000);return}
      D.capture(db);
      const {bodies,partial}=D.combine(notes,st.owner);
      const applied=D.merge(db,bodies);
      if(st.dirty){
        const stamp=st.clock;
        await port.store.write(st,D.pages(st),notes,allowed);
        if(st.clock===stamp)st.dirty=false;else again=true;
      }
      if(!allowed())return;
      st.last=Date.now();st.error=partial?'部分同步记录仍在传输，等待下次 Zotero 同步。':'';
      await port.save();
      if(applied)port.changed();
      port.hydrate();
    }catch(e){
      if(allowed()){
        st.error='同步记录尚未完成合并。'+(e.message||'请稍后重试。').slice(0,220);
        await port.save();throw Error(st.error);
      }
    }
  }
  function run(){
    if(active){again=true;return active}
    clearTimeout(timerID);
    active=doRun().finally(()=>{active=null;if(again){again=false;schedule(1500)}});
    return active;
  }
  function stop(){stopped=true;clearTimeout(timerID)}
  return {status,schedule,capture,configure,run,stop,allowed};
};
