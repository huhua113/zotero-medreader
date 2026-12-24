const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const read=p=>fs.readFileSync(path.resolve(__dirname,'../src',p),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.MEDREADER_BROWSER||undefined,args:['--disable-background-networking','--no-first-run','--disable-sync']});
 try{
 const page=await browser.newPage({viewport:{width:1510,height:978},deviceScaleFactor:1.3,colorScheme:'light'});
 page.on('pageerror',e=>console.log('page error',e.message));
 await page.route('**/*',route=>route.abort());
 await page.setContent('<!doctype html><html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fff;font:13px "Microsoft YaHei UI";color:#51657c}#top{height:38px;background:#eaf0f8;display:flex;align-items:center;border-bottom:1px solid #dbe4f1;padding:0 15px;gap:23px}#top b{border-radius:6px 6px 0 0;padding:6px 16px;background:white;align-self:flex-end;color:#164c87}#top i{margin-left:auto;font:12px "Microsoft YaHei UI"}</style><div id="top"><strong>MedReader</strong><b>PubMed 订阅</b><i>界面预览　·　文献、译文及期刊指标均为演示数据</i></div><div id="x" style="position:absolute;inset:38px 0 0"></div></html>');
 for(const f of ['core.js','reader.js'])await page.addScriptTag({content:read(f)});

 const xmlResult=await page.evaluate(()=>{
   const xml='<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>5184</PMID><Article><ArticleTitle>Example A</ArticleTitle>'+
     '<AuthorList CompleteYN="N"><Author EqualContrib="Y"><LastName>Lee</LastName><ForeName>Alex</ForeName><Suffix>Jr</Suffix><Identifier Source="ORCID">https://orcid.org/0000-0002-1825-0097</Identifier>'+
     '<AffiliationInfo><Affiliation>Institute A</Affiliation></AffiliationInfo><AffiliationInfo><Affiliation>Institute B</Affiliation></AffiliationInfo></Author>'+
     '<Author><CollectiveName>Study Group</CollectiveName><AffiliationInfo><Affiliation>Institute B</Affiliation></AffiliationInfo></Author></AuthorList></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>';
   const p=MedCore.papers(xml,new DOMParser())[0];return [p.authorsIncomplete,p.creators[0].equal,p.creators[0].orcid,p.affiliations,p.creators[1].refs,MedCore.authorText(p)];
 });
 assert.deepEqual(xmlResult,[true,true,'0000-0002-1825-0097',['Institute A','Institute B'],[2],'Alex Lee Jr, Study Group']);
 await page.evaluate(css=>{
   const C=MedCore,db=C.blank(),root=document.getElementById('x').attachShadow({mode:'open'});db.prefs.auto=true;
   const titles=[
    'GLP-1 Receptor Agonists and Kidney Outcomes in Adults With Type 2 Diabetes',
    'Cardiovascular Outcomes of Incretin-Based Therapies Across the Spectrum of Heart Failure',
    'Long-Term Weight Management After Discontinuation of GLP-1 Receptor Agonists',
    'Insulin Sensitivity and Body Composition After Sustained Weight Loss in Adults With Obesity',
    'Clinical Outcomes of Oral GLP-1 Receptor Agonists in Type 2 Diabetes: A Systematic Review and Meta-analysis',
    'Changes in Liver Fat and Cardiometabolic Risk During GLP-1–Based Treatment',
    'Individualized Incretin Therapy in People With Chronic Kidney Disease',
    'Prevention of Heart Failure in Patients With Diabetes and Obesity',
    'Physical Activity Patterns Following Pharmacotherapy for Obesity',
    'Insulin Therapy and Continuous Glucose Monitoring in Clinical Practice',
    'Cardiometabolic Risk Factors in Adults With Type 2 Diabetes',
    'An Integrated Approach to Obesity Management in Primary Care'];
   const journal=['Journal of Clinical Metabolism','Cardiometabolic Research','Metabolism and Health','Diabetes and Nutrition','Clinical Medicine Review','Journal of Liver Health','Kidney Medicine Today'];
   const abbr=['J Clin Metab','Cardiometab Res','Metab Health','Diabetes Nutr','Clin Med Rev','J Liver Health','Kidney Med Today'];
   const sections=[
    ['Background','Kidney outcomes are an important consideration when selecting glucose-lowering therapies for adults with type 2 diabetes. We examined how baseline kidney function and albuminuria were assessed in trials of GLP-1 receptor agonists.','在为 2 型糖尿病成人患者选择降糖治疗时，肾脏结局是重要的考量因素。本研究探讨了 GLP-1 受体激动剂临床试验中基线肾功能与白蛋白尿的评估方式。'],
    ['Methods','We performed a systematic review of randomized trials that reported kidney outcomes. Two reviewers independently extracted data on kidney function, outcome definitions, and the duration of follow-up.','我们对报告肾脏结局的随机试验进行了系统综述。两名研究者独立提取了肾功能、结局定义和随访时长等数据。'],
    ['Results','Definitions of kidney outcomes varied across studies. We grouped the reported measures by changes in estimated glomerular filtration rate, albuminuria, and the need for kidney replacement therapy.','各项研究对肾脏结局的定义存在差异。我们按估算肾小球滤过率变化、白蛋白尿及是否需要肾脏替代治疗对所报告的指标进行了分类。'],
    ['Conclusions','Consistent reporting of baseline kidney function and outcome definitions may facilitate comparisons across trials.','统一报告基线肾功能和结局定义，可能有助于不同试验间的比较。']
   ];
   const records=titles.map((title,i)=>{
     const j=i%journal.length;
     db.metrics['j:'+journal[j].toLowerCase()]={impact:['16.8','12.4','9.7','7.5','18.2','11.3','8.9'][j],jcr:'Q1',cas:'医学 1 区',year:'2025',at:Date.now()};
     const p={id:String(99008321-i),title,journal:journal[j],abbr:abbr[j],volume:'42',issue:'11',pages:'1321–1334',creators:['Chen Y','Miller R','Wang L','Cooper B'].map(name=>({name})),types:[['Systematic Review','Randomized Controlled Trial','Observational Study','Clinical Trial','Meta-Analysis','Review'][i%6]],date:'2026-12-'+String(21-i).padStart(2,'0'),abstract:sections.map(([label,text])=>({label,text}))};
     if(i===0){
       p.creators=[{first:'Alice',last:'Chen',refs:[1,2],equal:true,orcid:'0000-0002-1825-0097'},{first:'Robert',last:'Miller',refs:[2],equal:true},{first:'Lin',last:'Wang',refs:[1,3]},{name:'Metabolic Outcomes Research Group',refs:[]}];
       p.affiliations=['Division of Endocrinology, University Medical Center, Shanghai, China','Center for Clinical Epidemiology, Research Institute, London, UK','Kidney Research Center, Melbourne, Australia'];
     }
     if(i===0)p.translation={provider:'硅基流动',source:JSON.stringify([title,...p.abstract.map(s=>s.text)]),parts:['GLP-1 受体激动剂与 2 型糖尿病成人患者的肾脏结局',...sections.map(s=>s[2])]};
     if([0,2,5,8,9].includes(i))db.read[p.id]=true;
     if([2,6,10].includes(i))db.stars[p.id]=true;
     return p;
   });
   function add(name,kind,term,ids){const s=C.saveSource(db,null,{spec:{kind,term,url:kind==='rss'?C.PUB+'rss/search/'+term+'/':''},records,ids:ids.map(i=>records[i].id)},name);return s.id}
   const current=add('GLP-1','query','"GLP-1"[Title/Abstract] OR semaglutide[Title/Abstract]',records.map((p,i)=>i));
   add('肥胖与体重管理','query','obesity',[2,3,4,8,11]);add('心肾代谢综合征','query','CKM',[0,1,4,5,7,10]);add('胰岛素新进展','query','insulin',[3,9,11]);
   add('指南共识更新（肥胖）','rss','diabetes',[0,1,3,4,7,9,10]);add('KOL-内分泌SH','rss','kidney',[0,6]);add('指南共识更新（糖尿病）','rss','guideline',[1,3,4]);add('关键词：替尔泊肽','rss','tirz',[3,4,6,8]);add('关键词：司美格鲁肽','rss','liver',[2,3,5]);
   db.papers[records[0].id].translation=records[0].translation;
   const io={db,api:{lookup:async(d,j)=>d.metrics['j:'+j.toLowerCase()],providerID:()=>'siliconflow-cn',translate:async p=>{window.calls.push(p.id);return {source:JSON.stringify([p.title,...p.abstract.map(s=>s.text)]),parts:['双语摘要演示',...sections.map(s=>s[2])],provider:'演示'}}},secret:async()=>'',persist:async()=>{if(window.failWrite)throw Error('TEST_DISK_WRITE')},sync:{status:()=>({on:false,ready:false})},preferencesChanged:()=>view.preferences()};

   const testFolder={key:'TWO',name:'GLP-1',depth:1,path:'肥胖研究 / GLP-1'};
   io.destinations=async()=>({rows:[{key:'ONE',name:'肥胖研究',depth:0,path:'肥胖研究'},testFolder,{key:'THREE',name:'GLP-1',depth:1,path:'糖尿病 / GLP-1',member:true},{key:'FOUR',name:'心肾代谢',depth:0,path:'心肾代谢'}],existing:false});
   io.addPaper=async(p,key)=>{window.savedKey=key;db.saved[p.id]='Demo';return 'saved'};
   io.copy=s=>window.copyOut=s;io.openORCID=id=>window.clickedORCID=id;
   io.feeds=()=>[{name:'指南共识更新（肥胖）',url:C.PUB+'rss/search/ob-G/?limit=10'},{name:'指南共识更新（糖尿病）',url:C.PUB+'rss/search/dm-G/'},{name:'订阅过',url:C.PUB+'rss/search/diabetes/?limit=50'}];
   io.importSources=async list=>C.importFeeds(db,list).length;
   io.api.details=async ids=>ids.map(id=>({id,creators:[{first:'Jane',last:'Doctor',refs:[1]}],affiliations:['Example Clinic']}));
   window.updateLog=[];io.sync.allowed=()=>false;io.refresh=async s=>{window.updateLog.push({...s.schedule});s.last=Date.now();s.lastFetched=2;s.lastAdded=1;return 1};
   window.calls=[];const view=MedReader(window,root,C,io,css);
   root.querySelector('[data-act=scope][data-id="'+current+'"]').click();
   window.S={root,view,db,io};
 },read('reader.css'));
 await page.waitForTimeout(450);
 // Positive counts share one subtle style across query and RSS sources.
 const sidebarState=await page.evaluate(()=>{
   const {db,view}=S,snapshot={read:db.read,auto:db.prefs.auto};
   db.prefs.auto=false;db.read=Object.fromEntries(Object.keys(db.papers).map(id=>[id,true]));
   delete db.read['99008320'];view.reload();return snapshot;
 });
 const numberStyle=loc=>loc.evaluate(el=>{
   const s=getComputedStyle(el);
   return [el.textContent,s.color,Number(s.fontWeight),el.classList.contains('has-unread')];
 });
 const selectedCount=page.locator('.sub-row.current .sub-link b');
 const rssCount=page.locator('.sub-row[data-group="rss"] .sub-link b');
 for(const [colorScheme,tint,neutral] of [['light','rgb(62, 107, 146)','rgb(100, 116, 138)'],['dark','rgb(145, 185, 221)','rgb(172, 186, 206)']]){
   await page.emulateMedia({colorScheme});
   assert.deepEqual(await numberStyle(selectedCount),['1',tint,600,true]);
   assert.deepEqual(await numberStyle(rssCount.first()),['1',tint,600,true]);
   assert.deepEqual(await numberStyle(rssCount.nth(1)),['0',neutral,400,false]);
   await page.locator('.entry[data-id="99008320"]').click();
   assert.deepEqual(await numberStyle(selectedCount),['0',neutral,400,false]);
   assert.deepEqual(await numberStyle(rssCount.first()),['0',neutral,400,false]);
   await page.locator('[data-act=read]').first().click();
   assert.deepEqual(await numberStyle(rssCount.first()),['1',tint,600,true]);
 }
 await page.emulateMedia({colorScheme:'light'});
 await page.evaluate(()=>{
   const {db,view,io}=S,src=db.sources.filter(s=>s.kind==='rss');
   io.imports=new Set([src[0].id]);src[2].error='offline';view.reload();
 });
 assert.equal(await rssCount.first().textContent(),'…');
 assert.equal(await rssCount.nth(2).textContent(),'!');
 assert.equal(await page.locator('.sub-row[data-group="rss"] .has-unread').count(),0);
 await page.locator('.sub-row.current .sub-link').click();
 await page.evaluate(snapshot=>{
   const {db,io,view}=S;
   delete io.imports;delete db.sources.filter(s=>s.kind==='rss')[2].error;
   db.read=snapshot.read;db.prefs.auto=snapshot.auto;view.reload();
 },sidebarState);
 console.log('SIDEBAR: LIGHT AND DARK, SELECTED, UNREAD TO ZERO, MARK UNREAD, UPDATE AND ERROR PASSED');
 for(const [w,h] of [[1510,978],[1120,828],[860,755],[692,712]]){
  await page.setViewportSize({width:w,height:h});await page.waitForTimeout(130);
  const check=await page.evaluate(()=>{const {root}=window.S;const q=k=>root.querySelector(k);return {cols:getComputedStyle(q('#reader')).gridTemplateColumns,over:['#side','main','#stream','#right','#article-scroll','.entry','.entry-title','.side-top'].map(k=>{const e=q(k);return [k,e.scrollWidth-e.clientWidth]}).filter(([k,n])=>n>1),height:q('.side-top').clientHeight,title:q('article h1').textContent===q('.entry-title').textContent}});
  console.log(w,JSON.stringify(check));assert(check.title);
  if(w===1510){
    assert.equal(await page.locator('.stack p[lang=zh-CN]').count(),4);
    assert.equal(await page.locator('.entry.selected .translation-badge').textContent(),'已翻译');
  }
  if(w===1510||w===1120)await page.screenshot({path:path.join(__dirname,w===1510?'Preview.png':'PreviewSmall.png')});
  if(w===692){
    await page.locator('.entry').nth(1).click();await page.waitForTimeout(450);assert(await page.locator('article').isVisible());await page.locator('.list-back').click();assert(await page.locator('main').isVisible());
  }
 }
 await page.setViewportSize({width:1420,height:900});
 await page.locator('[data-act=filters]').click();
 await page.locator('[data-filter=type]').selectOption('Meta-Analysis');
 assert.equal(await page.locator('.entry').count(),2);
 await page.locator('[data-act=reset]').click();assert.equal(await page.locator('.entry').count(),12);
 await page.locator('.entry').nth(3).click();await page.locator('.entry').nth(4).click();await page.waitForTimeout(500);
 const count=await page.evaluate(()=>window.calls);console.log('Auto-translation calls',count);assert.equal(count.length,2);
 await page.locator('[data-act=mode-pair]').click();assert.equal(await page.locator('.pair').count(),4);

 await page.setViewportSize({width:1510,height:978});
 const click=async key=>page.locator('[data-act="'+key+'"]').first().click({timeout:3000});
 const home=async()=>page.locator('.entry').first().click();
 // Inject a controllable stream. Switching articles or modes must not commit a draft.
 const held=page.locator('.entry').nth(2),badge=held.locator('.translation-badge');
 const heldID=await held.getAttribute('data-id');
 await page.evaluate(()=>{
   const {db,io}=S;db.prefs.auto=false;
   window.originalTranslate=io.api.translate;window.attempts=0;
   io.api.translate=(p,prefs,force,key,progress)=>new Promise((resolve,reject)=>{
     attempts++;const source=MedCore.translationSource(p);
     window.draft=()=>progress(['试译标题','包含 <em>原文</em> 的第一句']);
     window.plain=()=>progress(['试译标题','结'],false,1);
     window.repair=()=>progress(['试译标题',''],true);
     window.finish=()=>resolve({source,provider:'演示',parts:['完整标题',...p.abstract.map((_,i)=>'译文 '+i)]});
     window.interrupt=()=>reject(Error('模拟中断'));
   });
 });
 await held.click();await click('mode-zh');await page.evaluate(()=>draft());
 assert.equal(await badge.textContent(),'翻译中');
 assert.equal(await page.locator('article h1').textContent(),'试译标题');
 assert.equal(await page.locator('.segment p[lang=zh-CN]').first().textContent(),'包含 <em>原文</em> 的第一句');
 assert.equal(await page.locator('.segment p em').count(),0);
 await page.evaluate(()=>plain());
 assert((await page.locator('article [data-translation-progress]').textContent()).includes('1 / 2'));
 await page.evaluate(()=>repair());
 assert.equal(await badge.textContent(),'翻译中');
 assert(await page.locator('article .notice[role=status]').textContent().then(t=>t.includes('正在补译')));
 assert.equal(await page.locator('.segment p[lang=zh-CN]:visible').count(),0);
 assert(await page.locator('.segment .original').first().isVisible());
 await page.evaluate(()=>draft());
 assert.equal(await page.evaluate(id=>!!S.db.papers[id].translation,heldID),false);
 await click('mode-en');await page.evaluate(()=>draft());
 assert.equal(await page.locator('article [data-part]').count(),0);
 await click('mode-pair');assert.equal(await page.locator('.pair p[lang=zh-CN]:visible').count(),1);
 await click('mode-stack');assert.equal(await page.evaluate(()=>attempts),1);
 await home();const otherTitle=await page.locator('h1').textContent();
 await page.evaluate(()=>finish());assert.equal(await badge.textContent(),'已翻译');
 assert.equal(await page.locator('h1').textContent(),otherTitle);
 await page.evaluate(()=>S.view.reload());assert.equal(await badge.textContent(),'已翻译');
 await held.click();await click('mode-en');await click('mode-zh');
 assert.equal(await page.evaluate(()=>attempts),1);assert.equal(await page.locator('h1').textContent(),'完整标题');
 await click('redo');await page.evaluate(()=>{draft();interrupt()});
 assert.equal(await badge.textContent(),'已翻译');assert.equal(await page.locator('h1').textContent(),'完整标题');
 await page.evaluate(id=>{S.db.papers[id].abstract[0].text+=' revised';S.view.reload()},heldID);
 assert.equal(await badge.textContent(),'');
 await page.evaluate(()=>{S.io.api.canResume=()=>true});
 await click('mode-pair');await page.evaluate(()=>{draft();interrupt()});
 assert.equal(await page.locator('article [data-act=redo]').textContent(),'逐段重试');
 assert.equal(await badge.textContent(),'翻译失败');assert.equal(await page.locator('article [data-part]').count(),0);
 await click('redo');assert.equal(await badge.textContent(),'翻译中');
 assert.equal(await page.locator('[data-act=redo]').count(),0);
 await page.evaluate(id=>{S.db.papers[id].title+=' new';S.view.reload();finish()},heldID);
 assert.equal(await badge.textContent(),'');assert.equal(await page.evaluate(id=>MedCore.sameTranslation(S.db.papers[id]),heldID),false);
 await page.evaluate(id=>{
   const {db,io,view}=S,p=db.papers[id];
   p.title=p.title.slice(0,-4);p.abstract[0].text=p.abstract[0].text.slice(0,-8);
   delete p.translation;delete io.api.canResume;io.api.translate=originalTranslate;db.prefs.auto=true;view.reload();
 },heldID);
 console.log('TRANSLATION: PARTIAL TEXT, BACKGROUND BADGE, CACHE, MODE CHANGES, RETRY AND STALE RESPONSE PASSED');
 await page.evaluate(()=>{S.db.prefs.auto=false});
 await click('settings');assert(!(await page.locator('#parallel').isChecked()));
 await page.locator('#parallel').check();await click('config');
 assert(await page.evaluate(()=>S.db.prefs.parallel));
 await click('settings');assert(await page.locator('#parallel').isChecked());
 await page.locator('#parallel').uncheck();await click('config');
 assert(!(await page.evaluate(()=>S.db.prefs.parallel)));
 await page.evaluate(()=>{S.db.prefs.auto=true});
 await home();await click('authors');
 assert.equal(await page.locator('.person').count(),4);assert.equal(await page.locator('.org-list li').count(),3);
 await page.screenshot({path:path.join(__dirname,'Authors.png')});
 await click('author-all');assert((await page.evaluate(()=>window.copyOut)).includes('Research Group'));
 await click('orcid');assert.equal(await page.evaluate(()=>window.clickedORCID),'0000-0002-1825-0097');
 await click('mode-pair');assert(await page.locator('.author-scroll').isVisible());await click('mode-stack');
 await click('authors');await click('save');await page.locator('#dest-filter').fill('肥胖 GLP');
 assert.equal(await page.locator('.dest-row').count(),1);await page.locator('.dest-row').click();await click('confirm-save');
 assert.equal(await page.evaluate(()=>window.savedKey),'TWO');
 await click('save');await page.screenshot({path:path.join(__dirname,'Collections.png')});await page.locator('.foot [data-act=dismiss]').click();
 await page.locator('.entry').nth(2).click();await click('authors');
 assert.equal(await page.locator('.person').count(),1);assert.equal(await page.locator('.org-list li span').textContent(),'Example Clinic');await home();
 assert(!(await page.locator('.author-scroll').isVisible()));
 const rss=page.locator('.sub-row[data-group="rss"]'),names=()=>rss.locator('.sub-link span').allTextContents();
 const old=await names();
 await rss.nth(0).dragTo(rss.nth(2),{targetPosition:{x:58,y:28},timeout:3500});
 const changed=await names();assert.equal(changed[2],old[0]);
 await page.locator('[data-act=arrange][data-id=rss]').click();await rss.nth(2).locator('.move-btn.up').click();
 assert.equal((await names())[1],old[0]);
 await rss.nth(1).locator('.symbol').click();assert.equal(await page.locator('.badge-grid button').count(),12);
 await page.screenshot({path:path.join(__dirname,'Icons.png')});
 await page.locator('[data-icon=star]').click();assert.equal(await page.evaluate(()=>Object.values(window.S.db.sidebar.icons)[0]),'star');
 await page.locator('[data-act=arrange][data-id=rss]').click();
 await click('new');await click('batch');await page.locator('#batch-all').check();
 assert.equal(await page.locator('#batch-list input:checked').count(),2);
 await page.locator('.batch-extra summary').click();
 await page.locator('#batch-links').fill('https://pubmed.ncbi.nlm.nih.gov/rss/search/ob-G/?limit=100\ninvalid\n新建 https://pubmed.ncbi.nlm.nih.gov/rss/search/another/');
 assert.equal(await page.locator('#batch-list input:checked').count(),3);assert.equal(await page.locator('#batch-list input:disabled').count(),1);
 assert((await page.locator('#batch-check').textContent()).includes('重复地址'));
 await page.screenshot({path:path.join(__dirname,'Batch.png')});
 await click('batch-commit');assert.equal(await rss.count(),old.length+3);
 await click('new');await click('batch');assert.equal(await page.locator('#batch-list input:disabled').count(),3);
 await click('batch-back');await page.locator('.foot [data-act=dismiss]').click();

 const target=rss.nth(1),openMenu=async()=>{await target.locator('.sub-link').click({button:'right'});assert(await page.locator('#sub-menu').isVisible())};
 await openMenu();await page.keyboard.press('Escape');assert(!(await page.locator('#sub-menu').isVisible()));
 await openMenu();await page.screenshot({path:path.join(__dirname,'ContextMenu.png')});await click('schedule');
 await page.locator('#source-interval').selectOption('custom');await page.locator('#source-minutes').fill('45');
 await page.locator('#source-limit').fill('201');await click('plan-save');assert(await page.locator('#feedback.warn').isVisible());
 await page.locator('#source-limit').fill('17');assert.equal(await page.locator('#feedback').textContent(),'');await page.locator('#source-startup').check();
 await page.screenshot({path:path.join(__dirname,'Settings.png')});
 await click('plan-update');await page.waitForTimeout(180);
 const currentPlan=await page.evaluate(()=>window.updateLog[0]);assert.deepEqual(currentPlan,{minutes:45,limit:17,startup:true});
 await openMenu();assert((await page.locator('.menu-title').textContent()).includes('45 分钟'));await click('switch-source');
 assert.equal(await target.locator('.sub-link b').textContent(),'Ⅱ');
 assert.equal(await target.locator('.sub-link b.has-unread').count(),0);
 await openMenu();assert((await page.locator('.menu-title').textContent()).includes('仅手动'));await click('update-now');
 await openMenu();await click('switch-source');await openMenu();await click('schedule');
 assert.equal(await page.locator('#source-limit').inputValue(),'17');await page.locator('#source-interval').selectOption('inherit');await page.locator('#source-limit').fill('');
 await click('plan-save');await openMenu();assert((await page.locator('.menu-title').textContent()).includes('6 小时'));
 await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.updateLog.length),2);
 console.log('CONTEXT MENU, CUSTOM TIMING, LIMIT VALIDATION, PAUSE, UPDATE AND RESTORE DEFAULTS PASSED');
 console.log('AUTHORS, LEGACY CACHE, FOLDERS, DRAG SORT, ICON SELECTOR, BULK IMPORT PASSED');
 // Context-menu actions must refer to the right-clicked source, even if another feed is selected.
 const query=page.locator('.sub-row[data-group="query"]'),activeID=()=>page.locator('.sub-row.current').getAttribute('data-source');
 const activeBefore=await activeID(), targetID=await target.getAttribute('data-source');
 const subCount=()=>page.evaluate(()=>window.S.db.sources.length), initialCount=await subCount();
 const subName=await target.locator('.sub-link span').textContent();
 const removeMenu=page.locator('#sub-menu [data-act=remove]'),question=page.locator('#unsubscribe [role=alertdialog]');
 const request=async row=>{await row.locator('.sub-link').click({button:'right'});await removeMenu.click();assert(await question.isVisible())};
 assert.notEqual(activeBefore,targetID);
 await openMenu();await page.keyboard.press('End');
 assert.equal(await page.evaluate(()=>window.S.root.activeElement.dataset.act),'remove');
 await page.keyboard.press('Enter');await question.waitFor({timeout:1700});
 assert((await question.textContent()).includes(subName));
 assert((await question.textContent()).includes('原生订阅不受影响'));
 assert.equal(await page.evaluate(()=>window.S.root.activeElement.dataset.act),'keep-source');
 await page.keyboard.press('Escape');assert.equal(await subCount(),initialCount);
 assert(!(await question.isVisible()));
 await request(target);await click('keep-source');assert.equal(await subCount(),initialCount);
 // Cancel while editing and keep unsaved changes.
 await openMenu();await click('edit-specific');await page.locator('#subname').fill('未保存的名称');
 await page.locator('#overlay [data-act=remove]').click();await click('keep-source');
 assert.equal(await page.locator('#subname').inputValue(),'未保存的名称');
 await page.keyboard.press('Escape');
 const before=await page.evaluate(()=>{let {db,io}=window.S;
   io.sync.status=()=>({on:true,ready:true});
   return {stars:db.stars,saved:db.saved,native:io.feeds(),read:db.read,groups:db.sidebar.order.rss};
 });
 await request(target);assert((await question.textContent()).includes('其他已连接的电脑'));
 await page.screenshot({path:path.join(__dirname,'Unsubscribe.png')});
 await click('confirm-remove');assert.equal(await subCount(),initialCount-1);
 assert.equal(await activeID(),activeBefore);
 const after=await page.evaluate(id=>{let {db,io}=window.S;
   return {stars:db.stars,saved:db.saved,native:io.feeds(),read:db.read,groups:db.sidebar.order.rss,icon:db.sidebar.icons[id]};
 },targetID);
 assert.deepEqual(after,{...before,groups:before.groups.filter(i=>i!==targetID),icon:undefined});
 assert(!(await page.locator('.sub-row[data-source="'+targetID+'"]').count()));
 await click('new');await click('batch');
 assert.equal(await page.locator('#batch-list input:disabled').count(),2);
 await page.keyboard.press('Escape');
 // A sync that replaces the target while a question is open must not delete its replacement.
 await request(rss.first());
 await page.evaluate(id=>{let {db}=window.S;db.sources=db.sources.map(s=>s.id===id?{...s,name:'更新后的订阅'}:s)},await rss.first().getAttribute('data-source'));
 await click('confirm-remove');assert.equal(await subCount(),initialCount-1);
 assert(!(await question.isVisible()));
 // Active query removal, disk write failure, and starred/shared/unique paper preservation.
 const fixture=await page.evaluate(id=>{
  const {db,io}=window.S,src=db.sources.find(x=>x.id===id);
  for(const k of ['99880011','99880012']){src.ids.push(k);db.papers[k]={...Object.values(db.papers)[0],id:k}}
  db.stars['99880011']=true;
  io.sync.status=()=>({on:false,ready:false});
  window.failWrite=true;
  return {common:src.ids.find(k=>db.sources.some(x=>x!==src&&x.ids.includes(k))),total:db.sources.length};
 },activeBefore);
 await request(query.first());await click('confirm-remove');assert(await page.locator('#remove-error').isVisible());
 assert.equal(await subCount(),fixture.total);assert(await page.evaluate(()=>!!window.S.db.papers['99880012']));
 await page.evaluate(()=>{window.failWrite=false});
 await click('confirm-remove');assert.equal(await subCount(),fixture.total-1);
 assert.equal(await page.locator('.sub-row.current').count(),0);
 assert(await page.evaluate(common=>{let d=window.S.db;return !!d.papers[common]&&!!d.papers['99880011']&&!d.papers['99880012']},fixture.common));
 assert(await page.locator('.entry').count()>0);
 console.log('RIGHT-CLICK UNSUBSCRIBE: CANCEL, FOCUS, SYNC WARNING, CORRECT TARGET, REIMPORT, DISK FAILURE, STALE SOURCE AND RETENTION PASSED');
 await page.locator('[data-act=settings]').click();assert(await page.locator('#apikey').isVisible());
 console.log('LAYOUT PASSED');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
