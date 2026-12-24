/* Deterministic fixtures, Node 20 or later, no network. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const context={URL,URLSearchParams,setTimeout,clearTimeout};
vm.createContext(context);
for(const file of ['core','services']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),context);
}
const C=context.MedCore;
const fmt=(v)=>JSON.parse(JSON.stringify(v));
async function check(){
  const term='(GLP-1[Title/Abstract] OR icodec[tiab]) AND "diabetes mellitus"[MeSH Terms]';
  const url=C.searchURL(term,'https://pubmed.ncbi.nlm.nih.gov/?term=test&filter=years.2022-2026&filter=pubt.randomizedcontrolledtrial');
  const typed=C.input(url);
  assert.equal(typed.term,term);assert.equal(typed.params.length,2);
  assert.equal(C.input('A+B AND x &amp; y').term,'A+B AND x &amp; y');
  for(const bad of ['#1 OR #2','http://pubmed.ncbi.nlm.nih.gov/rss/search/123/','https://pubmed.ncbi.nlm.nih.gov.example.org/rss/search/123/','https://x@pubmed.ncbi.nlm.nih.gov/?term=test','https://pubmed.ncbi.nlm.nih.gov/38785209/'])assert.throws(()=>C.input(bad));
  const target=C.input('https://pubmed.ncbi.nlm.nih.gov/rss/search/alpha_B-7/?limit=50');assert.equal(target.kind,'rss');
  assert.equal(C.input('https://pubmed.ncbi.nlm.nih.gov/rss/journals/0255562/').journal,true);
  assert.equal(C.safeText('<x "y">&'), '&lt;x &quot;y&quot;&gt;&amp;');
  const p={id:'1001',title:'Sample study',journal:'Example',abstract:[{label:'METHODS',text:'A total of 246 visits.'}],types:['Observational Study'],date:'2026-10-17',creators:[]};
  const p2={...p,id:'1002',journal:'Journal B',types:['Review'],date:'2024-10'};
  const d=C.blank(),result={spec:{kind:'query',term},records:[p,p2],ids:['1001','1002']};
  let s=C.saveSource(d,null,result,'Original');
  assert.throws(()=>C.saveSource(d,null,result,'Duplicate'));
  assert.equal(C.list(d,s.id,{journal:'Example',type:'Observational Study',since:'2026-10-17'}).length,1);
  assert.equal(C.list(d,s.id,{since:'2026-11-01'}).length,0);
  assert.equal(C.list(d,s.id,{since:'2024-10-01',until:'2024-10-31'}).length,1);
  d.read['1001']=true;d.stars['1002']=true;
  C.saveSource(d,s,{...result,ids:['1001']},'Rename');assert.equal(s.ids.length,2);
  C.saveSource(d,s,{...result,spec:{kind:'query',term:'obesity[tiab]'},ids:['1001']},'Edit');
  assert.equal(s.history.at(-1).term,term);assert.equal(s.ids.length,1);
  C.prune(d);assert.equal(C.list(d,'stars').length,1);assert.equal(C.list(d,'unread').length,0);
  const rr={code:200,data:{officialRank:{all:{sciif:'4.7',sci:'Q2',sciUp:'测试学科2区',sciUpSmall:'测试小类3区'}}}};
  const rank=C.ranks(rr);assert.equal(rank.impact,'4.7');assert.equal(rank.jcr,'Q2');assert.equal(rank.cas,'测试学科2区');assert.equal(rank.small,'测试小类3区');
  assert.equal(C.ranks({code:200,data:{}}).impact,'');assert.throws(()=>C.ranks({code:40005,msg:'do not reuse request'}));
  let calls=0;
  const api=context.MedServices(C,{secret:async()=> 'dummy-for-testing-only',request:async (address,o)=>{
    calls++;
    if(address.includes('rss-feed'))return {url};
    if(address.includes('easyscholar')){assert.ok(o.sensitive);return {text:JSON.stringify(rr)}}
    assert.equal(o.headers.Authorization,'Bearer dummy-for-testing-only');assert.equal(o.sensitive,true);
    if(address==='https://api.siliconflow.cn/v1/models?sub_type=chat')return {text:JSON.stringify({data:[{id:d.prefs.model},{id:d.prefs.model},{id:'another/model'}]})};
    assert.equal(address,'https://api.siliconflow.cn/v1/chat/completions');
    const b=JSON.parse(o.body);
    assert.equal(b.enable_thinking,false);assert.equal(b.stream,true);assert.equal(b.response_format.type,'json_object');assert.equal(b.model,d.prefs.model);
    assert.deepEqual(JSON.parse(b.messages[1].content).segments,{s0:p.title,s1:p.abstract[0].text});
    return {text:JSON.stringify({choices:[{message:{content:JSON.stringify({translations:['示例研究',p.translation?'共 245 次访视。':'共 246 次访视。']})}}]})};
  }});
  const redirect=await api.resolveRSS(target,'');assert.equal(redirect.term,term);assert.equal(redirect.filters.length,2);
  const count=calls;
  await Promise.all([api.lookup(d,'Example'),api.lookup(d,'Example')]);await api.lookup(d,'Example');assert.equal(calls,count+1);
  assert.equal((await api.models()).length,2);
  const fail=context.MedServices(C,{secret:async()=>'test',request:async()=>{throw Error('HTTP 401')}});
  await assert.rejects(()=>fail.models(),/硅基流动/);
  p.translation=await api.translate(p,d.prefs);
  assert.deepEqual(fmt(p.translation.parts),['示例研究','共 246 次访视。']);assert.equal(p.translation.changed,false);
  assert.ok(C.sameTranslation(p));p.abstract[0].text+=' updated';assert.ok(!C.sameTranslation(p));
  const chat=await api.translate(p,d.prefs);assert.equal(chat.changed,true);
  const bad=context.MedServices(C,{secret:async()=>'test',request:async()=>({text:'{"translations":[]}'})});
  await assert.rejects(()=>bad.translate(p,d.prefs));
  const noKey=context.MedServices(C,{secret:async()=>''});
  assert.equal(await noKey.lookup(d,'Other Journal'),null);
  await assert.rejects(()=>noKey.translate(p,d.prefs));
  assert.ok(!JSON.stringify(d).includes('dummy-for-testing-only'));
  console.log('PASS  query / RSS / filters / history / HTML escaping / metrics / cache / SiliconFlow models and translation / numeric drift / credentials');
}
check().catch(e=>{console.error(e);process.exitCode=1});
