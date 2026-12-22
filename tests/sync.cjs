'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const box=vm.createContext({TextEncoder,TextDecoder,URL,URLSearchParams,btoa,atob,setTimeout,clearTimeout});
for(const file of ['core','sync'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/'+file+'.js'),'utf8'),box);
const {MedCore:C,MedSyncData,MedSync}=box,D=MedSyncData(C);
const aID='deviceA01',bID='deviceB02',cID='deviceC03';
const item=(term)=>({spec:{kind:'query',term},ids:[],records:[]});
const original='("GLP-1"[tiab] OR semaglutide[tiab])\nAND kidney[tiab]',next=original+' AND humans[mh]';
function device(id,initial=C.blank()){
  const u={id,db:initial,notes:new Map(),owner:'421',busy:false,errors:false,writes:0,changed:0,hydrate:0};
  u.client=MedSync(C,u.db,{
    account:()=>({id:u.owner,auto:true,username:'Test'}),random:()=>u.id,
    busy:()=>u.busy,save:async()=>{u.saved=JSON.stringify(u.db)},
    changed:()=>u.changed++,hydrate:()=>u.hydrate++,
    store:{
      async read(){return [...u.notes.values()].flat().map(D.parse)},
      async write(state,docs,old,verify){
        if(u.errors)throw Error('simulated local write failure');
        assert.ok(verify());assert.equal(state.device,id);u.notes.set(id,docs);u.writes++;
        if(u.onWrite)u.onWrite();
      }
    }
  });
  return u;
}
function send(a,b){if(a.notes.has(a.id))b.notes.set(a.id,a.notes.get(a.id).slice())}
const links=[];
const add=(...p)=>{const d=device(...p);links.push(d.client);return d};
async function check(){
  const a=add(aID),b=add(bID),c=add(cID);
  const src=C.saveSource(a.db,null,item(original),'肾脏 · GLP-1 🧪');
  const rss={kind:'rss',url:C.PUB+'rss/search/abcDE_f-0/?limit=100',web:C.PUB+'?term=obesity&filter=hum_ani.humans',filters:[['filter','hum_ani.humans']],term:'obesity'};
  C.saveSource(a.db,null,{spec:rss,records:[],ids:[]},'RSS');a.db.sources[1].paused=true;
  a.db.papers[42]={abstract:[{text:'local-abstract'}],translation:{parts:['local-translation']}};
  a.db.metrics.private='local-rank';a.db.prefs.credential='local-key';
  a.db.stars[42]=true;a.db.read[101]=true;
  a.client.capture();await a.client.run();assert.equal(a.writes,0);
  await a.client.configure(true);assert.equal(a.writes,1);
  const body=JSON.stringify(D.snapshot(a.db.sync));
  for(const str of ['local-abstract','local-translation','local-rank','local-key','credential','prefs','papers'])assert.ok(!body.includes(str));
  assert.ok(!a.notes.get(aID)[0].includes('GLP-1'));
  send(a,b);await b.client.configure(true);
  assert.ok(b.db.stars[42]&&b.db.read[101]);assert.equal(b.db.sources[0].term,original);
  assert.equal(b.db.sources[0].name,src.name);assert.equal(b.db.sources[1].url,rss.url);
  assert.equal(b.db.sources[1].filters[0][1],'hum_ani.humans');assert.ok(b.db.sources[1].paused);
  assert.equal(b.writes,0);assert.equal(b.changed,1);
  const first=a.notes.get(aID);
  a.db.stars[101]=true;b.db.read[42]=true;
  C.saveSource(b.db,b.db.sources[0],item(next),'肾脏结局');
  a.client.capture();b.client.capture();await Promise.all([a.client.run(),b.client.run()]);
  send(a,b);send(b,a);
  await Promise.all([a.client.run(),b.client.run()]);
  for(const d of [a,b]){
    assert.ok(d.db.stars[101]&&d.db.read[42]);assert.equal(d.db.sources[0].history[0].term,original);assert.equal(d.db.sources[0].term,next);
  }
  const oldA=a.notes.get(aID);delete a.db.read[42];delete b.db.stars[101];a.db.sources.splice(1,1);
  a.client.capture();b.client.capture();await a.client.run();await b.client.run();
  send(a,b);send(b,a);send(a,c);send(b,c);await c.client.configure(true);
  await a.client.run();await b.client.run();
  for(const d of [a,b,c]){
    assert.ok(!d.db.stars[101]&&!d.db.read[42]);assert.ok(d.db.stars[42]&&d.db.read[101]);
    assert.equal(d.db.sources.length,1);assert.equal(d.db.sources[0].term,next);
  }
  c.notes.set(aID,first);await c.client.run();c.notes.set(aID,oldA);await c.client.run();
  assert.ok(!c.db.stars[101]&&c.db.sources.length===1);
  const d=add(cID,JSON.parse(c.saved));
  d.owner='';assert.equal(d.client.allowed(),false);await assert.rejects(d.client.configure(true),/登录/);
  d.owner='422';assert.equal(d.client.status().mismatch,true);
  await assert.rejects(d.client.configure(true),/另一个/);d.db.stars[511]=true;d.client.capture();
  await d.client.run();assert.equal(d.writes,0);
  d.owner='421';d.busy=true;await d.client.run();assert.equal(d.writes,0);
  d.busy=false;d.errors=true;await assert.rejects(d.client.run(),/write failure/);assert.ok(d.client.status().dirty);
  d.errors=false;await d.client.run();assert.ok(!d.client.status().dirty&&!d.client.status().error);assert.equal(d.writes,1);
  await d.client.configure(false);d.db.stars[333]=true;d.client.capture();await d.client.run();assert.equal(d.writes,1);
  await d.client.configure(true);assert.equal(d.writes,2);
  d.onWrite=()=>{d.onWrite=null;d.db.read[852]=true;d.client.capture()};
  d.db.read[851]=true;d.client.capture();await d.client.run();assert.ok(d.client.status().dirty);
  await d.client.run();assert.ok(!d.client.status().dirty);
  assert.ok(D.combine(d.notes.get(cID).map(D.parse),'421').bodies[0].r.find(x=>x[0]==='852'));

  const large=C.blank();large.sync=D.make('421',aID);
  for(let i=100000;i<113000;i++)large.read[i]=true;
  D.capture(large);
  const pages=D.pages(large.sync);
  assert.ok(pages.length>1);assert.ok(pages.every(html=>html.length<160000));
  const records=pages.map(D.parse);
  const partial=D.combine(records.slice(1),'421');assert.ok(partial.partial&&partial.bodies.length===0);
  const roundTrip=D.combine(records.slice().reverse(),'421');assert.equal(roundTrip.bodies[0].r.length,13000);
  assert.equal(D.combine(records,'422').bodies.length,0);
  assert.throws(()=>D.combine([...records,{...records[0],str:'invalid'}],'421'),/冲突/);
  assert.equal(D.parse('<p>Regular note</p>'),null);

  const t=C.blank();t.sync=D.make('421',bID);
  const body0={owner:'421',version:1,device:aID,s:[],r:[['211',100,1]],f:[]};
  const body1={...body0,device:cID,r:[['211',100,0]]};
  D.merge(t,[body1,body0]);assert.ok(!t.read[211]);
  assert.throws(()=>D.merge(t,[{...body0,owner:'422'}]),/不匹配/);
  assert.throws(()=>D.merge(t,[{...body0,r:[['__proto__',123,1]]}]),/异常/);
  assert.throws(()=>D.merge(t,[{...body0,s:[['sabcdef',123,{kind:'rss',url:'https://example.org/'}]]}]));
  assert.throws(()=>D.merge(t,[{...body0,f:[['3',Date.now()+86400001*2,1]]}]),/时间/);
  const twins=add('deviceD04');C.saveSource(twins.db,null,item(next),'重复');send(a,twins);send(b,twins);
  await twins.client.configure(true);assert.equal(twins.db.sources.length,1);
  assert.equal(twins.db.sources[0].history[0].term,original);
  const left=add('deviceE05'),right=add('deviceF06'),reader=add('deviceG07');
  const addRss=(target,term)=>C.saveSource(target.db,null,{spec:{...rss,web:'',filters:[],term},ids:[],records:[]},'手动补录');
  addRss(left,original);addRss(right,next);addRss(reader,'');
  await left.client.configure(true);await right.client.configure(true);
  send(left,right);await right.client.run();send(right,left);await left.client.run();
  send(left,reader);send(right,reader);await reader.client.configure(true);
  for(const target of [left,right,reader]){
    assert.equal(target.db.sources.length,1);
    const feed=target.db.sources[0];
    assert.equal(feed.id,left.db.sources[0].id);
    assert.deepEqual([feed.term,...feed.history.map(h=>h.term)].sort(),[original,next].sort());
  }
  console.log('PASS  opt-in / separate devices / exact query / RSS / history / offline changes / deletes / stale replay / account binding / interrupted writes / split pages / invalid records / duplicate subscriptions');
}
check().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>links.forEach(c=>c.stop()));
