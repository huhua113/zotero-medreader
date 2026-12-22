'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const env=vm.createContext({URL,URLSearchParams,TextEncoder,TextDecoder,btoa,atob,setTimeout,clearTimeout});
for(const name of ['core','sync','services'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/'+name+'.js'),'utf8'),env);
const C=env.MedCore,D=env.MedSyncData(C),a=C.blank(),b=C.blank(),zero=1000000;
const news=C.saveSource(a,null,{spec:{kind:'query',term:'drug'},ids:[],records:[]},'news');
const guide=C.saveSource(a,null,{spec:{kind:'rss',url:C.PUB+'rss/search/sample/?limit=5&utm_source=abc',term:'guideline'},ids:[],records:[]},'guide');
guide.last=news.last=zero;
assert.equal(C.due(guide,a.prefs,false,zero+6*3600000-1),false);
assert(C.due(guide,a.prefs,false,zero+6*3600000));
news.schedule=C.validSchedule({minutes:45,limit:7,startup:true});guide.schedule=C.validSchedule({minutes:1440,limit:14,startup:false});
a.prefs.interval=0;
assert.equal(C.due(guide,a.prefs,false,zero+45*60000),false);
assert(C.due(news,a.prefs,true,zero+100));assert(C.due(news,a.prefs,false,zero+45*60000));
assert(!C.due(news,a.prefs,false,zero+45*60000-1));
news.paused=true;assert(!C.due(news,a.prefs,true,zero+9*24*3600000));news.paused=false;
news.tried=zero+45*60000;assert(!C.due(news,a.prefs,false,zero+46*60000));
assert.throws(()=>C.validSchedule({minutes:0,limit:5,startup:true}));
assert.throws(()=>C.validSchedule({minutes:14,limit:5,startup:true}));
assert.throws(()=>C.validSchedule({minutes:10081,limit:null,startup:false}));
assert.throws(()=>C.validSchedule({minutes:60,limit:201,startup:false}));
assert.throws(()=>C.validSchedule({minutes:60,limit:-1,startup:false}));
assert.throws(()=>C.validSchedule({minutes:60,limit:1.5,startup:false}));
a.sync=D.make('8','device1A');b.sync=D.make('8','device2B');D.capture(a,true);
D.merge(b,D.combine(D.pages(a.sync).map(D.parse),'8').bodies);
assert.equal(b.sources.find(s=>s.name==='guide').schedule.limit,14);
assert.equal(b.sources.find(s=>s.name==='news').schedule.minutes,45);
assert.equal(b.sources.find(s=>s.name==='news').schedule.startup,true);
assert(!b.sources.some(s=>s.last));
const requests=[],ids=Array.from({length:65},(_,i)=>String(i+1)),papers=ids.map(id=>({id,title:id,stamp:Date.now()}));
a.papers=Object.fromEntries(papers.map(p=>[p.id,p]));
const api=env.MedServices({...C,rss:()=>({ids,records:papers,name:'demo'})},{
  request:async url=>{
    const u=new URL(url);requests.push(u);
    return {url,text:JSON.stringify({esearchresult:{count:'65',idlist:ids}})};
  },parser:()=>null
});
(async()=>{
 const query=await api.collect(C.pick(news),a,{limit:news.schedule.limit});
 assert.equal(requests.at(-1).searchParams.get('retmax'),'7');assert.equal(query.ids.length,7);
 const rss=await api.collect(C.pick(guide),a,{limit:guide.schedule.limit});
 assert.equal(requests.at(-1).searchParams.get('limit'),'14');assert.equal(requests.at(-1).searchParams.get('utm_source'),'abc');
 assert.equal(rss.spec.url,guide.url);assert.equal(rss.ids.length,14);
 C.merge(a,guide,rss);const few=await api.collect(C.pick(guide),a,{limit:2});C.merge(a,guide,few);
 assert.equal(guide.lastFetched,2);assert.equal(guide.lastAdded,0);assert.equal(guide.ids.length,14);
 await api.collect(C.pick(guide),a,{});assert.equal(requests.at(-1).searchParams.get('limit'),'5');
 await api.collect(C.pick(news),a,{limit:null});assert.equal(requests.at(-1).searchParams.get('retmax'),'100');
 await assert.rejects(api.collect(C.pick(news),a,{limit:202}));
 console.log('PASS  independent intervals / due time / startup / pause / retries / validation / sync / RSS limit and query retmax / preserving original link and cached papers');
})().catch(e=>{console.error(e);process.exitCode=1})
