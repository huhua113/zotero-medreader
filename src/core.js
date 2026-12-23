/* MedReader. Shared parsers and status transitions. No browser or Zotero dependencies other than a supplied XML parser. */
var MedCore = (function () {
  'use strict';
  const PUB='https://pubmed.ncbi.nlm.nih.gov/', EU='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
  const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
  const safeText=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const validID=x=>/^[1-9]\d{0,9}$/.test(String(x));
  const items=(e,s)=>Array.from(e?.querySelectorAll(s)||[]);
  const val=(e,s)=>clean(e?.querySelector(s)?.textContent);
  function pubURL(v) {
    try {
      let u=new URL(v);
      return u.origin===PUB.slice(0,-1)&&!u.username&&!u.password?u:null;
    }catch{return null}
  }
  function input(text){
    const raw=String(text||'').trim(),v=/^https:\/\//i.test(raw)?raw.replace(/&amp;/g,'&'):raw, u=pubURL(v);
    if(!v)throw Error('请输入 PubMed 检索式或 RSS 地址。');
    if(!u){
      if(/^[a-z][a-z\d+.-]*:\/\//i.test(v)||/^https?:/i.test(v))throw Error('仅接受 pubmed.ncbi.nlm.nih.gov 的 HTTPS 链接。');
      if(/(^|\s|\()#\d+\b/.test(v))throw Error('请把 PubMed 历史编号换成完整检索式，例如用检索词代替 #1。');
      return {kind:'query',term:v};
    }
    u.hash='';
    const match=u.pathname.match(/^\/rss\/(search|journals)\/([A-Za-z0-9_.~-]+)\/?$/);
    if(match)return {kind:'rss',url:u.href,token:match[2],journal:match[1]==='journals'};
    if(u.pathname==='/'&&u.searchParams.get('term')?.trim()){
      const term=input(u.searchParams.get('term')).term;
      if(!term)throw Error('请检查链接中的检索词。');
      const params=Array.from(u.searchParams.entries()).filter(([k])=>!/^utm_|^(term|sort|sort_order|format|size|page)$/i.test(k));
      return {kind:'query',term,web:u.href,params};
    }
    throw Error('请复制 PubMed 的 Create RSS 链接或含 term 的检索页网址，单篇论文链接无法订阅。');
  }
  function searchURL(term,base){
    const u=pubURL(base)||new URL(PUB);
    if(u.pathname!=='/')return searchURL(term);
    u.searchParams.set('term',term);u.searchParams.delete('page');return u.href;
  }
  function parseXML(xml,parser) {
    if(!xml||xml.length>32*1024*1024||/<!ENTITY\s/i.test(xml))throw Error('返回内容过大或格式不受支持。');
    const doc=parser.parseFromString(xml.replace(/<!DOCTYPE[^>]*>/ig,''),'application/xml');
    if(!doc.documentElement||doc.querySelector('parsererror'))throw Error('未取得有效 XML。请检查网络或在浏览器打开链接。');
    return doc;
  }
  function rss(xml,parser) {
    const doc=parseXML(xml,parser), ch=doc.querySelector('rss > channel');
    if(!ch)throw Error('未收到 PubMed RSS。可以改用完整检索式订阅。');
    const direct=(e,n)=>Array.from(e.children).filter(x=>x.nodeName===n);
    const first=(e,n)=>clean(direct(e,n)[0]?.textContent);
    let records=[];
    for(const el of direct(ch,'item')){
      const id=first(el,'guid').match(/^pubmed:(\d+)$/i)?.[1]||
        pubURL(first(el,'link'))?.pathname.match(/^\/(\d+)\/?$/)?.[1]||
        direct(el,'dc:identifier').map(x=>x.textContent.match(/^pmid:(\d+)/i)?.[1]).find(Boolean);
      if(!validID(id))continue;
      const doi=direct(el,'dc:identifier').map(x=>x.textContent.match(/^doi:(.+)$/i)?.[1]).find(Boolean)||'';
      const creators=direct(el,'dc:creator').map(n=>({name:clean(n.textContent)}));
      const desc=first(el,'description').replace(/<[^>]+>/g,' ').trim();
      records.push({id,title:first(el,'title'),journal:first(el,'dc:source'),doi,creators,abstract:desc?[{label:'',text:desc}]:[],types:[],added:first(el,'dc:date'),partial:true});
    }
    if(!records.length&&direct(ch,'item').length)throw Error('这个订阅没有可识别的 PubMed 编号。');
    return {name:first(ch,'title'),link:first(ch,'link'),records,ids:[...new Set(records.map(x=>x.id))]};
  }
  const monthNames='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  function date(node){
    if(!node)return '';
    const raw=val(node,'MedlineDate'),year=val(node,'Year')||raw.match(/\b\d{4}\b/)?.[0]||'';
    if(!/^\d{4}$/.test(year))return '';
    const mo=val(node,'Month')||raw.match(/[a-z]{3}/i)?.[0]||'';
    const m=Number(mo)||monthNames.indexOf(mo.slice(0,3).toLowerCase())+1,day=+val(node,'Day');
    return year+(m>=1&&m<=12?'-'+String(m).padStart(2,'0')+(day>0&&day<=31?'-'+String(day).padStart(2,'0'):''):'');
  }
  const authorName=c=>c.name||[c.first,c.last].filter(Boolean).join(' ');
  function orcid(value){
    const id=clean(value).replace(/^https?:\/\/(?:www\.)?orcid\.org\//i,'').replace(/\/$/,'').toUpperCase();
    const m=id.match(/^(\d{4})-?(\d{4})-?(\d{4})-?(\d{3}[\dX])$/);
    return m?m.slice(1).join('-'):'';
  }
  function authorData(a){
    const creators=[],affiliations=[],seen=new Map();
    const lists=Array.from(a?.children||[]).filter(x=>x.localName==='AuthorList'&&!/^editors?$/i.test(x.getAttribute('Type')||''));
    for(const list of lists)for(const x of items(list,'Author')){
      const first=val(x,'ForeName')||val(x,'Initials'),last=[val(x,'LastName'),val(x,'Suffix')].filter(Boolean).join(' '),name=val(x,'CollectiveName');
      if(!last&&!name)continue;
      const refs=[];
      for(const el of items(x,'AffiliationInfo > Affiliation')){
        const value=clean(el.textContent);if(!value)continue;
        if(!seen.has(value)){affiliations.push(value);seen.set(value,affiliations.length)}
        if(!refs.includes(seen.get(value)))refs.push(seen.get(value));
      }
      const ids=Array.from(x.children).filter(n=>n.localName==='Identifier'&&/^orcid$/i.test(n.getAttribute('Source')||''));
      creators.push({first,last,name,refs,orcid:ids.map(n=>orcid(n.textContent)).find(Boolean)||'',equal:x.getAttribute('EqualContrib')==='Y'});
    }
    return {creators,affiliations,authorsIncomplete:lists.some(l=>l.getAttribute('CompleteYN')==='N')};
  }
  function authorText(p,details=false){
    if(!details)return p.creators.map(authorName).join(', ');
    const rows=p.creators.map((c,i)=>[
      (i+1)+'. '+authorName(c),c.refs?.length?'['+c.refs.join(', ')+']':'',c.equal?'同等贡献':'',
      orcid(c.orcid)?'https://orcid.org/'+orcid(c.orcid):''
    ].filter(Boolean).join(' '));
    if(p.affiliations?.length)rows.push('','作者单位',...p.affiliations.map((v,i)=>'['+(i+1)+'] '+v));
    if(p.authorsIncomplete)rows.push('PubMed 标注本条作者名单不完整。');
    return rows.join('\n');
  }
  function collectionPaths(rows){
    const map=new Map(rows.map(r=>[r.key,r])),out=[];
    for(const row of rows){
      let cur=row;const path=[],seen=new Set();
      while(cur&&!cur.deleted&&!seen.has(cur.key)){
        path.unshift(cur.name);seen.add(cur.key);
        if(!cur.parentKey){out.push({key:row.key,id:row.id,name:row.name,depth:path.length-1,path:path.join(' / ')});break}
        cur=map.get(cur.parentKey);
      }
    }
    return out;
  }
  function papers(xml,parser){
    const doc=parseXML(xml,parser);
    if(doc.documentElement.localName!=='PubmedArticleSet')throw Error('PubMed 没有返回文献数据。');
    return items(doc,'PubmedArticle, PubmedBookArticle').map(node=>{
      const a=node.querySelector('MedlineCitation > Article, BookDocument');
      const j=a?.querySelector('Journal'), id=val(node,'MedlineCitation > PMID, BookDocument > PMID');
      const abstract=items(a,'Abstract > AbstractText').map(x=>({label:clean(x.getAttribute('Label')||x.getAttribute('NlmCategory')||'').replace(/^UNASSIGNED$/i,''),text:clean(x.textContent)})).filter(s=>s.text);
      const byline=authorData(a);
      const online=date(a?.querySelector('ArticleDate[DateType="Electronic"]'))||date(node.querySelector('PubMedPubDate[PubStatus="epublish"]'));
      const print=date(j?.querySelector('PubDate'))||date(a?.querySelector('Book > PubDate'));
      return {id,title:val(a,'ArticleTitle')||val(a,'VernacularTitle')||val(a,'BookTitle'),abstract,...byline,
        journal:val(j,'Title')||val(a,'BookTitle'),abbr:val(j,'ISOAbbreviation')||val(node,'MedlineTA'),
        issn:val(node,'ISSNLinking')||val(j,'ISSN'),country:val(node,'MedlineJournalInfo > Country'),
        doi:val(node,'ArticleId[IdType="doi"]')||val(a,'ELocationID[EIdType="doi"]'),types:items(a,'PublicationTypeList > PublicationType').map(p=>clean(p.textContent)),
        volume:val(j,'Volume'),issue:val(j,'Issue'),pages:val(a,'Pagination > MedlinePgn')||val(a,'ELocationID[EIdType="pii"]'),
        lang:val(a,'Language'),print,online,date:online||print,stamp:Date.now(),partial:false};
    }).filter(p=>validID(p.id)&&p.title);
  }
  function ranks(json) {
    if(+json.code!==200)throw Error('EasyScholar 查询失败（'+String(json.code||'未知').replace(/[^\d]/g,'').slice(0,8)+'）。请核对密钥和额度。');
    const r=json.data?.officialRank||{},a={...r,...r.select,...r.all};
    const get=(...keys)=>keys.map(k=>a[k]).filter(v=>typeof v==='string'||typeof v==='number').map(clean).find(Boolean)||'';
    const jcr=get('sci','ssci','jcr','sciJcr','jcrQuartile');
    return {impact:get('sciif','sciIF','impactFactor','if'),jcr:/\bQ[1-4]\b/i.test(jcr)?jcr:'',
      cas:get('sciUp','sciUpBig','sciUpLarge','cas'),small:get('sciUpSmall','sciUpSub'),base:get('sciBase'),
      year:get('sciifYear','sciIFYear'),at:Date.now()};
  }
  function feedChoices(db,candidates){
    const path=url=>new URL(url).pathname.replace(/\/$/,'');
    const existing=new Set(db.sources.filter(s=>s.kind==='rss').map(s=>path(s.url)));
    const seen=new Set(),rows=[];let invalid=0,repeated=0;
    for(const entry of candidates){
      let spec;
      try{spec=input(entry.url);if(spec.kind!=='rss')throw Error()}catch{invalid++;continue}
      const key=path(spec.url);
      if(seen.has(key)){repeated++;continue}
      seen.add(key);
      rows.push({key,url:spec.url,name:clean(entry.name)||'PubMed RSS · '+spec.token.slice(0,12),exists:existing.has(key)});
    }
    return {rows,invalid,repeated};
  }
  function importFeeds(db,candidates){
    const result=[];
    for(const entry of feedChoices(db,candidates).rows){
      if(entry.exists)continue;
      const spec={kind:'rss',url:entry.url,term:'',origin:'批量导入'};
      const s=saveSource(db,null,{spec,ids:[],records:[]},entry.name);
      s.last=0;result.push(s);
    }
    return result;
  }
  const badgeNames={auto:'自动匹配',book:'指南共识',pill:'药物',doctor:'专家',syringe:'注射',heart:'心血管',kidney:'肾脏',drop:'血糖',scale:'体重',lab:'研究',star:'重点',plain:'原始图标'};
  function sourceIcon(db,src){
    const selected=db.sidebar?.icons?.[src.id];
    if(selected&&selected!=='auto'&&Object.hasOwn(badgeNames,selected))return selected;
    const s=src.name||'';
    if(/指南|共识|共識|guideline|consensus/i.test(s))return 'book';
    if(/专家|医生|教授|KOL|physician|expert/i.test(s))return 'doctor';
    if(/胰岛素|注射|insulin|icodec/i.test(s))return 'syringe';
    if(/药物|用药|格鲁肽|泊肽|列净|列汀|GLP[- ]?1|glutide|patide|drug/i.test(s))return 'pill';
    if(/肾|kidney|renal|CKD/i.test(s))return 'kidney';
    if(/心血管|心脏|心衰|心代谢|cardio|heart/i.test(s))return 'heart';
    if(/血糖|糖尿病|diabetes|glucose/i.test(s))return 'drop';
    if(/体重|肥胖|减重|obesity|weight/i.test(s))return 'scale';
    if(/研究|临床试验|trial|research/i.test(s))return 'lab';
    return 'plain';
  }
  function orderedSources(db,kind){
    const order=db.sidebar?.order?.[kind]||[],index=new Map(order.map((v,n)=>[v,n]));
    return db.sources.filter(s=>s.kind===kind).sort((a,b)=>(index.get(a.id)??order.length)-(index.get(b.id)??order.length));
  }
  function moveSource(db,id,other,after){
    const current=db.sources.find(v=>v.id===id);if(!current||id===other)return false;
    const ids=orderedSources(db,current.kind).map(v=>v.id);
    if(!ids.includes(other))return false;
    const from=ids.indexOf(id);ids.splice(from,1);
    const to=ids.indexOf(other)+(after?1:0);if(from===to)return false;
    ids.splice(to,0,id);db.sidebar??={icons:{},order:{}};db.sidebar.order[current.kind]=ids;return true;
  }
  function validSchedule(a){
    if(!a||typeof a!=='object'||(a.minutes!==null&&(!Number.isInteger(a.minutes)||a.minutes<15||a.minutes>10080))||
        (a.limit!==null&&(!Number.isInteger(a.limit)||a.limit<1||a.limit>200))||typeof a.startup!=='boolean')
      throw Error('请填写 15 到 10080 分钟的整数间隔，每次读取 1 到 200 篇。');
    return {minutes:a.minutes,limit:a.limit,startup:a.startup};
  }
  function scheduleOf(s,prefs){
    const opt=s.schedule||{};
    const minutes=s.paused?0:opt.minutes??Math.round((prefs.interval||0)*60);
    const limit=opt.limit??(s.kind==='rss'?200:prefs.limit||100);
    const last=Math.max(s.last||0,s.tried||0);
    return {minutes,limit,startup:!!opt.startup&&minutes>0,next:!minutes?0:last?last+minutes*60000:1};
  }
  function due(s,prefs,start=false,now=Date.now()){
    const plan=scheduleOf(s,prefs);
    return !!(plan.next&&(now>=plan.next||start&&plan.startup));
  }
  function blank(){
    return {format:1,sources:[],papers:{},read:{},stars:{},saved:{},metrics:{},prefs:{model:'deepseek-ai/DeepSeek-V4-Flash',auto:false,parallel:false,mode:'stack',interval:6,fontsize:17,limit:100}};
  }
  const pick=s=>({kind:s.kind,url:s.url||'',term:s.term||'',web:s.web||'',name:s.name||'',origin:s.origin||'',filters:s.filters||[],at:s.changed||Date.now()});
  function saveSource(db,prev,res,name){
    const spec=res.spec;
    let dup=db.sources.find(s=>s!==prev&&s.kind===spec.kind&&(s.kind==='rss'?new URL(s.url).pathname.replace(/\/$/,'')===new URL(spec.url).pathname.replace(/\/$/,''):s.term.trim()===spec.term.trim()));
    if(dup)throw Error('已订阅「'+dup.name+'」，请打开原订阅查看或编辑。');
    const old=prev?pick(prev):null, now=Date.now();
    const src=prev||{id:'s'+now.toString(36)+Math.random().toString(36).slice(2,7),history:[],ids:[]};
    if(prev)src.history.unshift(old);
    const same=old&&old.kind===spec.kind&&(spec.kind==='rss'?old.url===spec.url:old.term===spec.term);
    Object.assign(src,pick(spec),{name:clean(name)||res.name||spec.term.slice(0,48)||'PubMed 订阅',changed:now,ids:same?src.ids:[],error:'',tried:0});
    if(!prev)db.sources.push(src);
    merge(db,src,res);return src;
  }
  function merge(db,s,res){
    if(res.spec?.kind==='rss'&&!s.term&&res.spec.term)Object.assign(s,{term:res.spec.term,web:res.spec.web,origin:res.spec.origin,filters:res.spec.filters||[]});
    const fresh=new Set(res.ids.filter(validID)),old=new Set(s.ids);
    for(const r of res.records){
      if(!validID(r.id))continue;
      const p=db.papers[r.id];
      if(!p||(!r.partial||p.partial))db.papers[r.id]={...p,...r,added:p?.added||r.added,translation:p?.translation};
    }
    const added=[...fresh].filter(id=>!old.has(id)&&db.papers[id]).length;
    s.ids=[...new Set([...fresh,...s.ids])].filter(id=>db.papers[id]).slice(0,500);
    s.last=Date.now();s.tried=0;s.lastFetched=new Set(res.records.filter(p=>validID(p.id)).map(p=>p.id)).size;
    s.lastAdded=added;s.error=res.warning||'';s.count=res.count??null;return added;
  }
  function prune(db){
    const live=new Set([...db.sources.flatMap(s=>s.ids),...Object.keys(db.stars)]);
    for(const k of Object.keys(db.papers))if(!live.has(k))delete db.papers[k];
  }
  function list(db,scope,filters={}){
    let ids=scope==='stars'?Object.keys(db.stars):db.sources.filter(s=>['all','unread'].includes(scope)||s.id===scope).flatMap(s=>s.ids);
    const out=[...new Set(ids)].map(id=>db.papers[id]).filter(p=>p&&(scope!=='unread'||!db.read[p.id])&&(!filters.onlyUnread||!db.read[p.id])&&
      (!filters.journal||p.journal===filters.journal)&&(!filters.type||p.types.includes(filters.type))&&
      (!filters.since||(p.date&&(p.date+'-01-01').slice(0,10)>=filters.since))&&
      (!filters.until||(p.date&&(p.date+'-01-01').slice(0,10)<=filters.until))&&
      (!filters.text||[p.id,p.title,p.journal,p.doi,p.abbr,sameTranslation(p)?p.translation.parts[0]:'',...p.creators.map(c=>c.name||c.first+' '+c.last)].join(' ').toLowerCase().includes(filters.text.toLowerCase())));
    return out.sort((a,b)=>(b.date||b.added||'').localeCompare(a.date||a.added||'')||Number(b.id)-Number(a.id));
  }
  const translationSource=p=>JSON.stringify([p.title,...p.abstract.map(s=>s.text)]);
  function sameTranslation(p){
    const t=p.translation;
    return !!t&&Array.isArray(t.parts)&&t.parts.length===p.abstract.length+1&&
      t.parts.every(s=>typeof s==='string'&&s.trim())&&t.source===translationSource(p);
  }
  return {PUB,EU,clean,safeText,validID,pubURL,input,searchURL,rss,papers,ranks,blank,pick,saveSource,merge,prune,list,sameTranslation,translationSource,authorName,authorText,orcid,collectionPaths,badgeNames,sourceIcon,orderedSources,moveSource,feedChoices,importFeeds,validSchedule,scheduleOf,due};
})();
