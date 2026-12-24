/* Offline fixtures for the actual transport and SiliconFlow adapter. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=name=>fs.readFileSync(path.resolve(__dirname,'../src/'+name+'.js'),'utf8');
const env=vm.createContext({URL,URLSearchParams,TextDecoder,setTimeout,clearTimeout});
for(const name of ['core','services','bootstrap'])vm.runInContext(src(name),env);
const C=env.MedCore,prefs=C.blank().prefs,make=id=>({id,title:'Title',abstract:[{text:'Study of 25 subjects.'}]});
const data=payload=>'data: '+JSON.stringify(payload)+'\r\n\r\n';
const part=content=>data({choices:[{delta:{content}}]});
const finish=reason=>data({choices:[{delta:{},finish_reason:reason}]})+'data: [DONE]\r\n\r\n';
const stop=finish('stop');
const full=JSON.stringify({translations:['标题','共 25 人。']});
const mock=request=>env.MedServices(C,{request,secret:async()=>'demo'});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  // Capture request without mounting a Zotero window or opening a profile.
  const makeAPI=env.MedServices;
  const stopStartup=new Error('test harness');
  let transport;
  Object.assign(env,{
    Services:{scriptloader:{loadSubScriptWithOptions(){}}},
    Zotero:{File:{getResourceAsync:async()=>''},Profile:{dir:'test'},getMainWindow:()=>({AbortController})},
    PathUtils:{join:()=>''},IOUtils:{exists:async()=>false},
    MedServices:(C,io)=>{transport=io.request;throw stopStartup}
  });
  await assert.rejects(env.startup({rootURI:'test/'}),stopStartup);
  env.MedServices=makeAPI;
  let controller,requests=0;
  env.fetch=async(url,opts)=>{
    assert.equal(url,'https://api.siliconflow.cn/v1/chat/completions');
    assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert(!('onChunk' in opts));
    assert.equal(JSON.parse(opts.body).stream,true);
    requests++;
    return new Response(new ReadableStream({start(c){controller=c}}));
  };
  const api=mock(transport),p=make('1'),drafts=[];
  let done=false;
  const work=api.translate(p,prefs,false,'',parts=>drafts.push(Array.from(parts))).then(t=>{done=true;return t});
  const duplicate=api.translate(p,prefs);
  await tick();assert.equal(requests,1);
  // UTF-8, SSE framing and escapes are split inside the network byte stream.
  const prefix=': heartbeat\r\n\r\n'+data({choices:[{delta:{reasoning_content:'ignore'}}]})+
    part('{"translations":{"s0":"标题","s1":"包含 \\"')+part('引号\\" 和 \\u4e2');
  for(const byte of Buffer.from(prefix))controller.enqueue(Uint8Array.of(byte));
  await tick();
  assert(!done);assert(!p.translation);assert.equal(drafts[0][0],'标题');
  assert.equal(drafts[0][1],'包含 "');assert(!JSON.stringify(drafts).includes('ignore'));
  controller.enqueue(Buffer.from(part('d文，共 25 人。"}}')+data({choices:[],usage:{}})+stop));controller.close();
  p.translation=await work;assert.equal(await duplicate,p.translation);
  assert.deepEqual(Array.from(p.translation.parts),['标题','包含 "引号" 和 中文，共 25 人。']);
  assert(!p.translation.changed);assert(C.sameTranslation(p));
  await api.translate(p,prefs);assert.equal(requests,1);
  assert(!C.sameTranslation({...p,translation:{source:p.translation.source,parts:['标题',' ']}}));
  assert(!C.sameTranslation({...p,title:'Updated'}));
  // A proxy may return buffered SSE, or fall back to normal JSON.
  for(const body of [part(full)+stop,JSON.stringify({choices:[{message:{content:full}}]})]){
    const wrapped=mock(async(_,opts)=>{opts.onChunk(body.slice(0,1));opts.onChunk(body.slice(1));return {text:''}});
    assert.equal((await wrapped.translate(make('2'),prefs)).parts[1],'共 25 人。');
  }
  for(const bad of [part(full),part('{"translations":["半句')+stop,part(full)+finish('length'),
      part(full)+finish('content_filter'),part(full)+data({error:{message:'private'}})+stop,
      part(full)+'data: not-json\n\n'+stop,part('["标题"]')+stop]){
    const broken=mock(async()=>({text:bad}));
    await assert.rejects(broken.translate(make('2'),prefs),e=>!e.message.includes('private'));
  }
  const retry=mock(async()=>({text:part(full)+stop}));
  assert.equal((await retry.translate(make('2'),prefs)).parts[0],'标题');
  const held=[],started=[];
  const gated=mock(async(_,opts)=>{
    started.push(JSON.parse(JSON.parse(opts.body).messages[1].content).segments.s0);
    await new Promise(resolve=>held.push(resolve));
    return {text:part(full)+stop};
  });
  const jobs=['A','B','C'].map(title=>gated.translate({...make(title),title},prefs));
  await tick();assert.deepEqual(started,['A','B']);
  held.shift()();await tick();assert.deepEqual(started,['A','B','C']);
  held.forEach(resolve=>resolve());await Promise.all(jobs);
  const long={...make('3'),abstract:['A','B','C','D'].map(s=>({text:s.repeat(360)}))};
  const fast={...prefs,parallel:true};
  const reply=segments=>({text:part(JSON.stringify({translations:Object.fromEntries(Object.entries(segments).map(([id,s])=>[id,'译'+s[0]]))}))+stop});
  let batches=[],release,reports=[];
  const halves=mock(async(_,opts)=>{
    const payload=JSON.parse(JSON.parse(opts.body).messages[1].content);
    batches.push(payload);
    if(!payload.context_title)await new Promise(resolve=>{release=resolve});
    return reply(payload.segments);
  });
  const complete=halves.translate(long,fast,false,'',parts=>reports.push(Array.from(parts)));
  await tick();
  assert.equal(batches.length,2);assert.equal(batches[1].context_title,long.title);
  assert.deepEqual(batches.map(x=>Object.keys(x.segments).length),[3,2]);
  assert.deepEqual(reports.at(-1),['','','','译C','译D']);assert(!long.translation);
  release();const ordered=await complete;
  assert.deepEqual(Array.from(ordered.parts),['译T','译A','译B','译C','译D']);
  assert(C.sameTranslation({...long,translation:ordered}));
  let single=0;
  const ordinary=mock(async(_,opts)=>{
    single++;return reply(JSON.parse(JSON.parse(opts.body).messages[1].content).segments);
  });
  await ordinary.translate(long,prefs);assert.equal(single,1);
  await ordinary.translate({...long,abstract:[{text:'X'.repeat(1600)}]},fast);assert.equal(single,2);
  await ordinary.translate({...long,abstract:[{text:'X'.repeat(1200)},{text:'NCT'}]},fast);assert.equal(single,3);
  await ordinary.translate({...long,abstract:long.abstract.slice(0,2)},fast);assert.equal(single,4);
  const unpack=opts=>JSON.parse(JSON.parse(opts.body).messages[1].content);
  const response=value=>({text:part(typeof value==='string'?value:JSON.stringify(value))+stop});
  const example={...make('repair'),abstract:[{text:'First section'},{text:'Second section'}]};
  const valid=['题名','第一段','第二段'];
  const runFixture=async(results,article=example)=>{
    const calls=[],progress=[];
    const model=mock(async(_,opts)=>{
      calls.push(unpack(opts));
      assert(calls.length<=results.length,'unplanned translation call');
      return response(results[calls.length-1]);
    });
    const run=model.translate(article,prefs,false,'',(parts,repair)=>progress.push({parts:Array.from(parts),repair}));
    return {calls,progress,run};
  };
  // The model can reorder keys. Embedded JSON examples in the text are not keys.
  const orderedKeys=await runFixture([{translations:{s2:'第二段',s0:'题名',s1:'第一段 "s0": 原文'}}]);
  assert.deepEqual(Array.from((await orderedKeys.run).parts),['题名','第一段 "s0": 原文','第二段']);
  assert.equal(orderedKeys.calls.length,1);
  assert.deepEqual(orderedKeys.progress[0].parts,['题名','第一段 "s0": 原文','第二段']);
  for(const blank of [undefined,' ',null,{},[]]){
    const r=await runFixture([{translations:{s0:'题名',s1:blank,s2:'第二段'}},{s1:'第一段'}]);
    assert.deepEqual(Array.from((await r.run).parts),valid);
    assert.deepEqual(r.calls[1],{segments:{s1:'First section'}});
    assert(r.progress.some(x=>x.repair&&x.parts.join('|')==='题名||第二段'));
    assert(!r.progress.at(-1).repair);
  }
  // No trustworthy mapping: do not shift, truncate or concatenate the output.
  for(const bad of [{translations:['标题','合并后的段落']},['标题','被拆开','另一半','末段'],
      ['标题',' ','末段'],'{"translations":{"s0":"题名","s1":"错误","s1":"重复","s2":"末段"}}',
      '{"translations":["题名","第一段","第二段"],"translations":["错","误","段"]}',
      {s0:'题名',s1:'错误',s2:'拆段',s3:'额外段'},'{"translations":']){
    const r=await runFixture([bad,{s1:'第一段',s0:'题名',s2:'第二段'}]);
    assert.deepEqual(Array.from((await r.run).parts),valid);
    assert.deepEqual(r.calls[0],r.calls[1]);
    assert(r.progress.some(x=>x.repair&&x.parts.every(s=>!s)));
  }
  const persistent=await runFixture([{s0:'题名',s2:'末段'},{s0:'不属于本组'}]);
  await assert.rejects(persistent.run,/1 段.*保留原文/);
  assert.equal(persistent.calls.length,2);assert(!example.translation);
  const trial=await runFixture([{s1:'意外段'}],{id:'test',title:'A test',abstract:[]});
  await assert.rejects(trial.run);assert.equal(trial.calls.length,1);
  const halfCalls=[];
  const halfRepair=mock(async(_,opts)=>{
    const {segments}=unpack(opts);halfCalls.push(Object.keys(segments));
    if(segments.s3&&Object.keys(segments).length===2)return response({translations:{s3:'译C'}});
    return reply(segments);
  });
  const repaired=await halfRepair.translate(long,fast);
  assert.deepEqual(Array.from(repaired.parts),['译T','译A','译B','译C','译D']);
  assert.deepEqual(halfCalls,[['s0','s1','s2'],['s3','s4'],['s4']]);
  const many={...long,abstract:Array.from({length:25},(_,i)=>({text:String(i)}))};
  const big=await halfRepair.translate(many,fast);
  assert.equal(big.parts.length,26);assert.deepEqual(halfCalls.at(-1),['s24','s25']);
  for(const failure of [Error('HTTP 429'),Error('HTTP 401'),Error('Offline'),stop,part(full),part(full)+finish('length'),part(full)+finish('content_filter')]){
    let sent=0;
    const denied=mock(async()=>{sent++;if(failure instanceof Error)throw failure;return {text:failure}});
    await assert.rejects(denied.translate(example,prefs));
    assert.equal(sent,1);
  }
  console.log('PASS  stable section IDs / targeted repair / ambiguous arrays / duplicate IDs / >24 sections / no replay on service errors');
  const failOne=mock(async(_,opts)=>{
    const {segments,context_title}=JSON.parse(JSON.parse(opts.body).messages[1].content);
    if(context_title)throw Error('HTTP 429');
    return reply(segments);
  });
  await assert.rejects(failOne.translate(long,fast),/频繁/);assert(!long.translation);
  console.log('PASS  optional parallel sections / ordered merge / no per-sentence split / rate limit');
  console.log('PASS  UTF-8 streaming / live single paragraph / no duplicate request / cache / buffered JSON / truncation / two concurrent translations');
})().catch(e=>{console.error(e);process.exitCode=1});
