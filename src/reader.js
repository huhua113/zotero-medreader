/* Subscriptions, complete article titles and a single active abstract. */
var MedReader=function(win,root,C,io,css){
  'use strict';
  const {db,api,persist}=io,E=C.safeText;
  const $=sel=>root.querySelector(sel),$$=sel=>Array.from(root.querySelectorAll(sel));
  const doc=win.document;
  let scope='all',f={},shown=24,active='',visible=[],gone=false,metricTimer,toastTimer,modalID=0;
  let opened='',transTimer,filtersOpen=false;
  let draft=null,rankTicket=0,refreshing=false,seed=0;
  const modes=new Map(),errors=new Map(),failedRanks=new Map();
  // Keep drafts in memory across reader windows. Never store them in db.
  const {jobs,listeners}=io.translations||{jobs:new Map(),listeners:new Set()};
  function translationJob(p){
    const job=jobs.get(p.id);
    return job&&job.source===C.translationSource(p)?job:null;
  }
  const icons={
    rss:'M4 5a15 15 0 0 1 15 15M4 11a9 9 0 0 1 9 9M6 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
    plus:'M5 12h14M12 5v14',close:'M5 5l14 14M5 19 19 5',check:'M4 12l5 5L20 6',
    star:'M12 3l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z',
    folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
    inbox:'M3 13l3-8h12l3 8v6H3zM3 13h5l2 3h4l2-3h5',
    grid:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z',
    back:'M10 5l-7 7 7 7M3 12h17',next:'M9 5l7 7-7 7',
    send:'M13 4h7v7M20 4l-10 10m0-9H4v15h15v-7',
    edit:'M14 6l4 4M4 20l5-1L21 7l-4-4L5 15Z',copy:'M9 8h11v13H9zM5 16H3V3h11v2',
    reload:'M20 5v6h-6M20 11a8 8 0 1 0-2 6',
    tune:'M4 7h4m4 0h8M4 17h9m4 0h3M8 4h4v6H8zM13 14h4v6h-4z',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
    book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
    save:'M4 5h6l2 3h9v12H3V5zM12 11v6m-3-3h6',
    language:'M2 5h12M8 3v2m3 0q-1 9-9 12M5 9q1 4 6 6m1 5 4-11 5 11m-7-4h5',
    pause:'M8 4v16M16 4v16',play:'M6 4l13 8L6 20Z',order:'M3 6h13M3 12h10M3 18h7M18 10v10l-3-3m3 3 3-3',
    trash:'M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7M14 10v7',
    previous:'M15 5l-7 7 7 7',down:'M5 9l7 7 7-7'
  };
  const icon=(n,filled=false)=>`<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="${filled?'currentColor':'none'}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[n]}"></path></svg>`;
  function put(node,html){
    if(!node||gone)return;
    const dom=new win.DOMParser().parseFromString('<!doctype html><html><body>'+html+'</body></html>','text/html');
    const fragment=doc.createDocumentFragment();
    for(const child of Array.from(dom.body.childNodes))fragment.appendChild(doc.importNode(child,true));
    node.replaceChildren(fragment);
  }
  const action=(key,text,ic='',style='',id='',title='')=>`<button type="button" data-act="${key}" data-id="${E(id)}" class="${style}" title="${E(title||text)}" aria-label="${E(title||text)}">${ic?icon(ic,ic==='star'&&!!db.stars[id]):''}${E(text)}</button>`;
  const option=(key,label,selected)=>`<option value="${E(key)}"${String(key)===String(selected)?' selected':''}>${E(label)}</option>`;
  const field=(name,label,value='',type='text',placeholder='')=>`<label class="field"><span>${E(label)}</span><input id="${name}" type="${type}" autocomplete="off" spellcheck="false" placeholder="${E(placeholder)}" value="${E(value)}"></label>`;
  const time=t=>t?new Date(t).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
  const source=()=>db.sources.find(s=>s.id===scope);
  const label=()=>source()?.name||({all:'全部文献',unread:'全部未读',stars:'星标文章'})[scope]||'全部文献';

  let authorID='',destination=null;
  const loadingAuthors=new Set(),authorErrors=new Map();
  function authorPanel(p){
    const id=p.id,open=authorID===id,people=p.creators,orgs=p.affiliations||[];
    const short=people.slice(0,3).map(C.authorName).join(', ')+(people.length>3?' et al.':'');
    const label=open?'收起作者':people.length?(p.authorsIncomplete?'已收录作者':'全部作者')+' ('+people.length+')':'查看作者';
    const top=`<button class="byline-toggle" data-act="authors" data-id="${id}" aria-controls="author-panel" aria-expanded="${open}" type="button">
      <span>${E(short||'作者信息')}</span><b>${label} ${icon('down')}</b></button>`;
    if(!open)return top+'<div id="author-panel" hidden></div>';
    const rows=people.map((c,i)=>{
      const refs=(c.refs||[]).filter(n=>orgs[n-1]).map(n=>`<button class="org-ref" data-act="org-ref" data-ref="${n}" title="${E(orgs[n-1])}" aria-label="查看单位 ${n}">${n}</button>`).join('');
      const orcid=C.orcid(c.orcid);
      return `<li class="person"><span class="author-no">${i+1}</span>
        <span class="author-id"><strong>${E(C.authorName(c))}</strong>${refs}
        ${c.name&&c.refs?'<small>团体署名</small>':''}${c.equal?'<small>同等贡献</small>':''}</span>
        ${orcid?`<button class="orcid" data-act="orcid" data-id="${id}" data-index="${i}" title="在 ORCID 查看作者">ORCID ${orcid} ${icon('send')}</button>`:''}
      </li>`;
    }).join('');
    const problem=authorErrors.get(id);
    return top+`<div id="author-panel">
      <div class="spread author-head"><b>作者与单位</b>
      ${people.length?`<div class="bar">${action('author-names','复制姓名','','link',id)}${action('author-all','复制详情','copy','link',id)}</div>`:''}</div>
      <div class="author-scroll" tabindex="0">
      ${loadingAuthors.has(id)?'<p class="help">正在从 PubMed 补全作者信息…</p>':problem?`<div class="notice warn">${E(problem)} ${action('author-retry','重试','reload','link',id)}</div>`:''}
      ${p.authorsIncomplete?'<p class="help">PubMed 标注该文献的作者名单不完整。</p>':''}
      ${rows?`<ol class="author-list">${rows}</ol>`:!problem&&!loadingAuthors.has(id)?'<p class="help">PubMed 暂未提供作者署名。</p>':''}
      ${orgs.length?`<div class="org-title spread"><b>作者单位</b>${action('author-top','回到作者','','link')}</div>
      <ol class="org-list">${orgs.map((v,i)=>`<li data-org="${i+1}" tabindex="-1"><b>${i+1}</b><span>${E(v)}</span></li>`).join('')}</ol>`:
      rows&&!problem&&!loadingAuthors.has(id)?'<p class="help">PubMed 暂未提供单位信息。</p>':''}
      </div></div>`;
  }
  function paintAuthors(id,focus=false){
    const box=$('.authors');
    if(gone||!box||id!==active||!db.papers[id])return;
    put(box,authorPanel(db.papers[id]));
    if(focus)box.querySelector('.byline-toggle')?.focus({preventScroll:true});
  }
  async function toggleAuthors(p,retry=false){
    if(!p)return;
    const id=p.id;
    authorID=!retry&&authorID===id?'':id;
    if(authorID!==id||Array.isArray(p.affiliations)||loadingAuthors.has(id)){paintAuthors(id,true);return}
    // A cached article from an older version or an RSS-only record has no affiliation data.
    loadingAuthors.add(id);authorErrors.delete(id);paintAuthors(id,true);
    try{
      const fresh=(await api.details([id])).find(v=>v.id===id);
      if(!fresh)throw Error('PubMed 暂未返回该文献。');
      if(gone||!db.papers[id]||Array.isArray(db.papers[id].affiliations))return;
      const stored=db.papers[id];
      if(fresh.creators.length||!stored.creators.length){
        stored.creators=fresh.creators;stored.affiliations=fresh.affiliations;stored.authorsIncomplete=fresh.authorsIncomplete;
      }else throw Error('PubMed 暂无更详细的署名，已保留原有作者。');
      await persist();
    }catch(e){authorErrors.set(id,e.message)}
    finally{loadingAuthors.delete(id);if(authorID===id)paintAuthors(id)}
  }
  const names={'Randomized Controlled Trial':'随机对照试验','Clinical Trial':'临床试验','Clinical Trial, Phase III':'Ⅲ 期临床试验','Controlled Clinical Trial':'对照临床试验','Meta-Analysis':'Meta 分析','Systematic Review':'系统综述','Review':'综述','Journal Article':'期刊文献','Multicenter Study':'多中心研究','Observational Study':'观察性研究','Case Reports':'病例报告','Practice Guideline':'实践指南','Guideline':'指南','Editorial':'社论','Letter':'来信','Comparative Study':'比较研究','Published Erratum':'勘误'};
  const tn=k=>names[k]||k;
  const sections={background:'背景',introduction:'引言',aim:'目的',aims:'目的',objective:'目的',objectives:'目的',purpose:'目的',methods:'方法','materials and methods':'材料与方法','research design and methods':'研究设计与方法',design:'设计',results:'结果',findings:'结果',conclusion:'结论',conclusions:'结论','conclusions and relevance':'结论与意义',interpretation:'解读',discussion:'讨论',importance:'研究意义',funding:'资助',context:'背景',setting:'研究场景',participants:'参与者',interventions:'干预措施','trial registration':'试验注册','main outcomes and measures':'主要结局与测量'};
  Object.assign(sections,{'background and aims':'背景与目的','background and objectives':'背景与目的','methods and results':'方法与结果','design, setting, and participants':'研究设计、场景与参与者','patients and methods':'患者与方法','trial registration number':'试验注册号','results and conclusions':'结果与结论','main results':'主要结果'});
  const modeNames={en:'英文',zh:'中文',stack:'上下双语',pair:'左右双语'};
  function toast(msg){
    if(gone)return;
    const t=$('#toast');t.textContent=msg;t.hidden=false;win.clearTimeout(toastTimer);toastTimer=win.setTimeout(()=>t.hidden=true,4400);
  }
  function error(e){
    if(gone)return;
    const el=$('#feedback');
    if(el){el.textContent=e.message||'操作失败，请重试。';el.className='notice warn'}
    else toast(e.message||'操作失败，请重试。');
  }
  function dialog(title,html,wide=false){
    modalID++;
    put($('#overlay'),`<div class="dialog ${wide?'wide':''}" role="dialog" aria-modal="true" aria-label="${E(title)}">
      <div class="bar spread"><h2>${E(title)}</h2>${action('dismiss','','close','quiet','','关闭')}</div>
      ${html}</div>`);
    $('#overlay').hidden=false;
    $('#overlay input:not([type=checkbox]),#overlay textarea,#overlay button.primary')?.focus();
    return modalID;
  }
  function close(){if(destination?.saving||bulk?.busy)return;bulk=null;scheduleDraft=null;modalID++;destination=null;draft=null;$('#overlay').hidden=true;$('#overlay').replaceChildren()}

  function selectedFolder(){
    const d=destination;
    if(!d)return;
    const choice=d.rows.find(c=>c.key===d.key);
    const confirm=$('[data-act="confirm-save"]');
    if(!confirm)return;
    const shown=$$('#dest-list input').some(input=>input.value===d.key);
    confirm.disabled=d.saving||!choice||!shown;
    $('#dest-path').textContent=shown?'保存位置 · '+choice.path:'请选择一个匹配的分类';
  }
  function drawFolders(){
    const d=destination;if(!d)return;
    const terms=$('#dest-filter').value.toLocaleLowerCase().trim().split(/\s+/);
    const rows=d.rows.filter(c=>terms.every(t=>c.path.toLocaleLowerCase().includes(t)));
    put($('#dest-list'),rows.map(c=>`<label class="dest-row" title="${E(c.path)}" style="--indent:${Math.min(c.depth,6)}">
      <input name="medreader-destination" type="radio" value="${E(c.key)}" ${d.key===c.key?'checked':''}>
      ${icon(c.key?'folder':'book')}<span class="dest-name">${E(c.key?c.name:'我的文库')}${c.depth||!c.key?`<small>${c.key?E(c.path):'不指定分类'}</small>`:''}</span>
      ${c.member?'<span class="member">已加入</span>':c.key&&c.key===db.lastCollectionKey?'<span class="last-used">上次选择</span>':''}</label>`).join('')||'<div class="dest-none">没有找到匹配的分类</div>');
    selectedFolder();
    const node=$('#dest-list input:checked');
    if(node)node.closest('label').scrollIntoView({block:'nearest'});else $('#dest-list').scrollTop=0;
  }
  async function chooseDestination(p){
    if(!p)return;
    const m=dialog('存入文库',`<p class="dest-title">${E(p.title)}</p>
      <label class="find dest-filter">${icon('search')}<input type="search" id="dest-filter" aria-label="搜索分类" placeholder="搜索分类名称或上级文件夹" autocomplete="off" disabled></label>
      <div id="dest-list" role="radiogroup" aria-label="我的文库下的分类"><div class="dest-none">正在读取我的文库…</div></div>
      <div id="dest-note" class="help"></div><div id="dest-path"></div>
      <div id="feedback" role="status"></div>
      <div class="foot spread">${action('dismiss','取消','','quiet')}<button type="button" class="primary" data-act="confirm-save" disabled>确认保存</button></div>`);
    try{
      const {rows,existing}=await io.destinations(p);
      if(gone||m!==modalID)return;
      const key=rows.some(c=>c.key===db.lastCollectionKey)?db.lastCollectionKey:'';
      destination={p,key,rows:[{key:'',depth:0,path:'我的文库',member:existing},...rows],saving:false};
      $('#dest-filter').disabled=false;
      $('#dest-note').textContent=existing?'文库已有此文献。选择其他分类会保留原归类，不会重复创建条目。':
        rows.length?'可选择个人文库中的任意一级分类，系统会记住上次选择。':'个人文库暂无分类，可直接保存，或先在 Zotero 中新建分类。';
      drawFolders();$('#dest-filter').focus();
    }catch(e){if(!gone&&m===modalID)error(e)}
  }
  async function saveToFolder(){
    const d=destination,m=modalID;
    if(!d||d.saving)return;
    const checked=$('#dest-list input:checked');
    if(!checked||checked.value!==d.key)throw Error('请选择要保存的分类。');
    d.saving=true;$('#feedback').textContent='正在保存…';
    for(const n of $$('#overlay button,#overlay input'))n.disabled=true;
    try{
      const msg=await io.addPaper(d.p,d.key);
      if(gone||modalID!==m)return;
      d.saving=false;close();content();toast(msg);
    }catch(e){
      d.saving=false;
      if(gone||m!==modalID)return;
      for(const n of $$('#overlay button,#overlay input'))n.disabled=false;
      selectedFolder();error(e);
    }
  }

  // Small, local vector icons. All SVG paths are fixed in code.
  const cheeks='<g stroke="none" fill="#334264"><circle cx="11" cy="14" r="1.15"/><circle cx="17" cy="14" r="1.15"/></g><path d="M12.6 16q1.4 1.9 2.8 0" stroke="#334264" fill="none" stroke-width="1.25"/>';
  const pictures={
    book:'<rect x="4" y="3" width="20" height="22" rx="4" stroke="#3773bb" fill="#92cbff"/><path d="M7 20h17v5H8a2.5 2.5 0 0 1-1-5" fill="#fff" stroke="#3773bb"/><path d="M10 7h8M10 10h5" stroke="#fff" stroke-width="2"/><path d="M19 20v6l2-2 2 2v-6" fill="#ffac57" stroke="#ca743c"/>'+cheeks,
    pill:'<g transform="rotate(42 14 14)"><rect x="7" y="1.7" width="14" height="24.6" rx="7" fill="#ff98a2" stroke="#b54863"/><path d="M7 14h14v5.3a7 7 0 0 1-14 0Z" fill="#fff" stroke="#526887"/><path d="M10 9v-1q0-3 3-3" fill="none" stroke="#fff" stroke-width="2"/><g transform="translate(0 3)">'+cheeks+'</g></g>',
    doctor:'<path d="M3 26q0-10 11-10t11 10" fill="#fff" stroke="#5a85b8"/><path d="M10 18l4 8 4-8" fill="#70bcfe" stroke="#437fbc"/><circle cx="14" cy="11" r="8.8" fill="#ffdcad" stroke="#926247"/><path d="M5 11Q3 1 14 1.6q11 0 9 10l-6-6q-4 5-12 6Z" fill="#475676" stroke="#36425d"/><g transform="translate(0 -2.5)">'+cheeks+'</g><path d="M21 21v4m-2-2h4" stroke="#d34556" stroke-width="2"/>',
    syringe:'<g transform="rotate(42 14 14)" stroke="#366f99"><path d="M14 1v6M11 1h6M14 21v6M7 6h14"/><rect x="9" y="6" width="10" height="15" rx="2" fill="#fff"/><path d="M9 13h10v6q0 2-2 2h-6q-2 0-2-2Z" fill="#68d9cb"/><path d="M9 9h4m-4 2h2"/></g>',
    heart:'<path d="M14 25C-10 10 7-3 14 8c7-11 24 2 0 17Z" fill="#ff95a3" stroke="#cf496d"/>'+cheeks,
    kidney:'<g fill="#ff9b92" stroke="#bd5350"><path d="M11 14C3 13 15 6 10 4 3 1 0 16 5 21c5 4 10-4 6-7Z"/><path d="M17 14c8-1-4-8 1-10 7-3 10 12 5 17-5 4-10-4-6-7Z"/><path fill="none" d="M9 12q5 0 4 13M19 12q-5 0-4 13"/></g>',
    drop:'<path d="M14 2C12 6 4 12 5 18a9 9 0 0 0 18-1c0-6-7-12-9-15Z" fill="#8edbff" stroke="#2482b5"/><path d="M10 10l-2 4" stroke="white" stroke-width="2"/><g transform="translate(0 2)">'+cheeks+'</g>',
    scale:'<rect x="3" y="4" width="22" height="21" rx="5" fill="#97e2cf" stroke="#378875"/><path d="m10 13-2-5q6-3 12 0l-2 5Z" fill="#fff" stroke="#378875"/><path d="m14 12 2-3" stroke="#dd6075"/><g transform="translate(0 4)">'+cheeks+'</g>',
    lab:'<path d="M10 2h8m-7 0v8L4 21q-2 4 3 4h14q5 0 3-4l-7-11V2" fill="#fff" stroke="#7661b0"/><path d="M8 15q3-2 6 0t6 0l4 6q2 4-3 4H7q-5 0-3-4Z" fill="#baadff" stroke="#7661b0"/><g transform="translate(0 5)">'+cheeks+'</g>',
    star:'<path d="M14 2l4 8 9 1-6.6 6 1.6 9-8-4.4L6 26l1.6-9L1 11l9-1Z" fill="#ffdb72" stroke="#cc8c22"/>'+cheeks
  };
  function symbol(s,key){
    const kind=key==='auto'?C.sourceIcon({},s):key;
    return Object.hasOwn(pictures,kind)?`<svg class="badge-icon" viewBox="0 0 28 28" width="23" height="23" aria-hidden="true" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">${pictures[kind]}</svg>`:icon(s.kind==='rss'?'rss':'folder');
  }
  let sorting='',dragID='';
  function sourceGroup(k){
    const sources=C.orderedSources(db,k),editing=sorting===k;
    const header=`<div class="kicker spread"><span>${k==='query'?'检索式订阅':'PubMed RSS'}</span>${sources.length?action('arrange',editing?'完成':'整理','','link',k,'调整图标和顺序'):''}</div>`;
    if(!sources.length)return header+action(k,'新建'+(k==='rss'?' RSS':'检索式'),'plus','quiet muted small');
    return header+(editing?'<div class="sort-note">拖动排序，点图标可更换</div>':'')+sources.map((s,i)=>{
      const kind=C.sourceIcon(db,s),paused=!C.scheduleOf(s,db.prefs).minutes;
      const value=io.imports?.has(s.id)||updating.has(s.id)?'…':s.error?'!':paused?'Ⅱ':s.ids.filter(id=>!db.read[id]).length;
      const badgeClass=value==='!'?'bad':typeof value==='number'&&value>0?'has-unread':'';
      const step=(dir,label,limit)=>`<button type="button" class="quiet move-btn ${dir}" data-act="move-${dir}" data-id="${s.id}" aria-label="${label}" title="${label}" ${limit?'disabled':''}>${icon('down')}</button>`;
      return `<div class="sub-row ${s.id===scope?'current':''}" data-source="${s.id}" data-group="${k}" draggable="true">
      <button type="button" data-act="choose-icon" class="symbol" data-id="${s.id}" title="更换图标 · ${E(s.name)}" aria-label="更换图标 · ${E(s.name)}">${symbol(s,kind)}</button>
      <button type="button" class="sub-link" title="${E(s.name+(paused?' · 已暂停':'')+' · 右键设置或取消订阅，拖动排序')}" data-act="scope" data-id="${s.id}"><span>${E(s.name)}</span>
      ${editing?'':`<b class="${badgeClass}" ${typeof value==='number'?`title="${value} 篇未读"`:''}>${value}</b>`}</button>
      ${editing?step('up','上移',!i)+step('down','下移',i===sources.length-1):''}</div>`;
    }).join('');
  }
  function sideRefresh(){
    if(gone)return;
    const y=$('.navs').scrollTop;sidebar();$('.navs').scrollTop=y;
  }
  function chooseIcon(id){
    const src=db.sources.find(s=>s.id===id);if(!src)return;
    const key=db.sidebar?.icons?.[id]||'auto';
    dialog('订阅图标',`<p class="dest-title">${E(src.name)}</p><div class="badge-grid">
      ${Object.entries(C.badgeNames).map(([k,label])=>`<button type="button" data-act="set-icon" data-id="${id}" data-icon="${k}" aria-pressed="${key===k}">${symbol(src,k)}<span>${label}</span></button>`).join('')}</div>
      <div class="help">点选图标即可保存。自动匹配只根据订阅名称选择图标。拖动订阅可以调整同组内的顺序。</div>
      <div id="feedback"></div><div class="foot spread">${action('schedule','更新设置','reload','link',src.id)}${action('dismiss','取消','','quiet')}${action('arrange','整理顺序','tune','plain',src.kind)}</div>`);
  }
  async function reorder(id,target,after){
    if(!C.moveSource(db,id,target,after))return;
    sideRefresh();
    $('.sub-row[data-source="'+id+'"]')?.scrollIntoView({block:'nearest'});
    await persist();
  }

  let menuSource='',scheduleDraft=null;
  const updating=new Set();
  function intervalLabel(min){
    if(!min)return '仅手动';
    if(min%1440===0)return '每 '+min/1440+' 天';
    return min%60===0?'每 '+min/60+' 小时':'每 '+min+' 分钟';
  }
  function hideMenu(focus=false){
    const box=$('#sub-menu');if(!box||box.hidden)return;
    const id=menuSource;menuSource='';box.hidden=true;box.replaceChildren();
    if(focus)$('.sub-link[data-id="'+id+'"]')?.focus({preventScroll:true});
  }
  function outsideMenu(e){
    if(menuSource&&!e.composedPath().includes($('#sub-menu')))hideMenu();
  }
  function showMenu(e){
    const r=e.target.closest?.('.sub-row');
    if(!r||removal||!$('#overlay').hidden)return;
    const src=db.sources.find(s=>s.id===r.dataset.source);if(!src)return;
    e.preventDefault();e.stopPropagation();
    const id=src.id,box=$('#sub-menu'),plan=C.scheduleOf(src,db.prefs),rect=$('#reader').getBoundingClientRect();
    const anchor=r.getBoundingClientRect();
    const x=(e.clientX||anchor.left+28)-rect.left,y=(e.clientY||anchor.top+16)-rect.top;
    const count=src.kind==='rss'&&!src.schedule?.limit?'沿用 RSS 上限':plan.limit+' 篇 / 次';
    const item=(act,text,ic)=>`<button role="menuitem" type="button" data-act="${act}" data-id="${id}">${icon(ic)}${text}</button>`;
    menuSource=id;
    put(box,`<div class="menu-title"><b>${E(src.name)}</b><div>${intervalLabel(plan.minutes)} · ${count}</div></div>
      ${item('update-now',updating.has(id)?'正在更新…':'立即更新','reload')}
      ${item('schedule','更新与同步设置','tune')}
      ${item('switch-source',plan.minutes?'暂停自动更新':'恢复自动更新',plan.minutes?'pause':'play')}
      <hr>${item('edit-specific','查看或编辑检索式','edit')}
      ${item('choose-icon','更换订阅图标','star')}
      ${item('order-specific','整理顺序','order')}
      <hr>${item('remove','取消订阅…','trash')}`);
    box.hidden=false;box.scrollTop=0;
    box.style.left=Math.max(6,Math.min(x,rect.width-box.offsetWidth-7))+'px';
    box.style.top=Math.max(6,Math.min(y,rect.height-box.offsetHeight-7))+'px';
    box.querySelector('button')?.focus({preventScroll:true});
  }
  // Both entry points confirm the source itself, independent of the selected feed.
  let removal=null;
  function askRemove(src){
    if(removal)return;
    if(!src||!db.sources.includes(src))throw Error('订阅已变化，请重新选择。');
    if(draft?.busy)throw Error('正在保存订阅，请稍后重试。');
    const pane=$('#unsubscribe'),sync=!!io.sync.status().on;
    removal={src,sync,saving:false};
    put(pane,`<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="remove-title" aria-describedby="remove-info">
      <h2 id="remove-title">取消订阅？</h2>
      <div id="remove-info">
        <div class="plan-source">${symbol(src,C.sourceIcon(db,src))}<b>${E(src.name)}</b></div>
        <p>将从 MedReader 移除这条订阅及其检索记录，并停止更新。</p>
        <p>星标文章、其他订阅中的文献和已存入文库的条目都会保留。${src.kind==='rss'?'Zotero 原生订阅不受影响。':''}</p>
        ${sync?'<div class="notice warn">已开启同步，其他已连接的电脑也会取消这条订阅。</div>':''}
      </div>
      <div id="remove-error" role="alert"></div>
      <div class="foot bar">${action('keep-source','保留订阅','','plain')}${action('confirm-remove','确认取消订阅','trash','destructive',src.id)}</div>
    </div>`);
    pane.hidden=false;
    $('#unsubscribe [data-act=keep-source]').focus({preventScroll:true});
  }
  function dismissRemove(restore=true){
    if(!removal||removal.saving)return;
    const id=removal.src.id,pane=$('#unsubscribe');removal=null;
    pane.hidden=true;pane.replaceChildren();
    if(restore)(draft?$('#overlay [data-act=remove]'):$('.sub-link[data-id="'+id+'"]'))?.focus({preventScroll:true});
  }
  async function confirmRemove(id){
    const pending=removal;
    if(!pending||pending.saving||pending.src.id!==id)return;
    const src=pending.src,index=db.sources.indexOf(src);
    if(index<0||pending.sync!==!!io.sync.status().on){
      dismissRemove();throw Error('订阅或同步设置已变化，请重新选择。');
    }
    pending.saving=true;
    const buttons=$$('#unsubscribe button');buttons.forEach(b=>b.disabled=true);
    const before=db.sidebar,oldPapers=db.papers;
    db.sources.splice(index,1);
    if(before){
      const icons={...before.icons},order={...before.order};
      delete icons[id];
      for(const k of ['query','rss'])if(order[k])order[k]=order[k].filter(v=>v!==id);
      db.sidebar={...before,icons,order};
    }
    db.papers={...oldPapers};C.prune(db);
    try{await persist()}
    catch(e){
      if(!db.sources.some(s=>s.id===id))db.sources.splice(index,0,src);
      db.sidebar=before;
      for(const key of src.ids)if(oldPapers[key]&&!db.papers[key])db.papers[key]=oldPapers[key];
      io.sync.capture?.();
      pending.saving=false;buttons.forEach(b=>b.disabled=false);
      if(!gone){
        const warning=$('#remove-error');warning.className='notice warn';
        warning.textContent='取消订阅未保存。'+(e.message||'请重试。');
        buttons[0].focus();
      }
      return;
    }
    if(gone)return;
    pending.saving=false;dismissRemove(false);close();
    if(sorting===src.kind&&!db.sources.some(s=>s.kind===sorting))sorting='';
    content();toast('已取消订阅「'+src.name+'」。');
  }
  function latestInfo(s){
    if(!s.last)return '尚未成功更新';
    return time(s.last)+(s.lastFetched!=null?' · 取回 '+s.lastFetched+' 篇 · 新增 '+s.lastAdded+' 篇':'');
  }
  function settingsForSource(src){
    const schedule=src.schedule||{},minutes=schedule.minutes;
    const choices=[15,30,60,120,240,360,720,1440,2880,4320,10080];
    const preset=src.paused?'manual':minutes==null?'inherit':choices.includes(minutes)?String(minutes):'custom';
    const global=intervalLabel(db.prefs.interval*60);
    const next=C.scheduleOf(src,db.prefs).next;
    const expected=next?(next<=Date.now()?'下次自动检查时':time(next)):'已暂停';
    const rss=src.kind==='rss';
    dialog('更新与同步设置',`<div class="plan-source">${symbol(src,C.sourceIcon(db,src))}<b>${E(src.name)}</b></div>
      <div class="plan-stats">
        <div><span>上次更新</span><b>${E(latestInfo(src))}</b></div><div><span>预计下次</span><b id="plan-next">${E(expected)}</b></div>
        ${src.error?`<div class="notice warn">${E(src.error)}</div>`:''}
      </div>
      <label class="field"><span>自动更新频率</span>
      <select id="source-interval">${option('inherit','跟随全局（'+global+'）',preset)}${option('manual','仅手动更新',preset)}
        ${choices.map(v=>option(v,intervalLabel(v),preset)).join('')}${option('custom','自定义间隔…',preset)}</select></label>
      <label class="field" id="minute-field" ${preset==='custom'?'':'hidden'}><span>间隔分钟数（15 至 10080）</span>
      <input id="source-minutes" type="number" min="15" max="10080" step="1" value="${minutes||60}"></label>
      <label class="bar plan-start"><input type="checkbox" id="source-startup" ${schedule.startup?'checked':''}>启动 Zotero 时也更新这条订阅</label>
      <label class="field"><span>每次更新最多读取多少篇</span>
      <input id="source-limit" type="number" min="1" max="200" step="1" placeholder="${rss?'留空沿用原 RSS 链接':'留空跟随全局（'+db.prefs.limit+' 篇）'}" value="${schedule.limit??''}"></label>
      <div class="bar wrap limit-options">${[10,20,50,100,200].map(n=>action('set-limit',String(n),'','plain small',n)).join('')}${action('set-limit','恢复默认','','link','')}</div>
      <p class="help">输入 1 到 200 之间的整数。此上限只影响新一轮读取，历史文献会保留。${rss?'按原地址向 PubMed 请求，实际条数以返回结果为准。':'检索结果不足时按实际数量读取。'}仅在 Zotero 运行期间更新。</p>
      <div class="plan-sync">${io.sync.status().on?'已启用跨设备同步。该订阅的更新设置将随同一账号同步，各台电脑分别从 PubMed 获取文献。':'跨设备同步未启用。如需同步更新设置，请在阅读器的“设置”中开启。'}</div>
      <div id="feedback" role="status"></div>
      <div class="foot spread"><button class="quiet" data-act="dismiss">取消</button><div class="bar wrap">${action('plan-save','保存','','plain',src.id)}${action('plan-update','保存并立即更新','reload','primary',src.id)}</div></div>`);
    scheduleDraft={src,modal:modalID};
    intervalFields();
  }
  function intervalFields(){
    const value=$('#source-interval').value;
    $('#minute-field').hidden=value!=='custom';
    $('#source-startup').disabled=value==='manual'||(value==='inherit'&&!db.prefs.interval);
    const min=value==='custom'?Number($('#source-minutes').value):value==='inherit'?null:value==='manual'?0:Number(value);
    const next=C.scheduleOf({...scheduleDraft.src,paused:value==='manual',schedule:{minutes:min}},db.prefs).next;
    $('#plan-next').textContent=value==='custom'&&(!Number.isInteger(min)||min<15||min>10080)?'请检查间隔':
      !next?'仅手动更新':next<=Date.now()?'下次自动检查时':time(next);
    $('#feedback').textContent='';$('#feedback').className='';
  }
  async function updateOne(s){
    if(!s||updating.has(s.id))return;
    updating.add(s.id);sideRefresh();toast('正在更新「'+s.name+'」…');
    try{
      const n=await io.refresh(s,true);
      if(gone||!db.sources.includes(s))return;
      let extra='';
      if(io.sync.allowed())try{await io.sync.run()}catch{extra=' 同步暂未完成，请查看设置。'}
      toast('「'+s.name+'」取回 '+(s.lastFetched??0)+' 篇，新增 '+n+' 篇。'+extra);
    }catch(e){toast('「'+s.name+'」更新失败。'+e.message)}
    finally{updating.delete(s.id);if(!gone)content()}
  }
  async function savePlan(now){
    const d=scheduleDraft;
    if(!d||d.modal!==modalID||!db.sources.includes(d.src))throw Error('订阅已变化，请重新打开更新设置。');
    const s=d.src,v=$('#source-interval').value,raw=$('#source-limit').value;
    if($('#source-limit').validity.badInput||raw!==''&&(!Number.isInteger(Number(raw))||Number(raw)<1||Number(raw)>200))throw Error('每次读取数量应为 1 到 200 之间的整数。');
    if(v==='custom'&&!$('#source-minutes').checkValidity()||v==='custom'&&!$('#source-minutes').value)throw Error('间隔应为 15 到 10080 之间的整数分钟。');
    const mins=v==='inherit'?null:v==='manual'?s.schedule?.minutes??null:v==='custom'?Number($('#source-minutes').value):Number(v);
    const plan=C.validSchedule({minutes:mins,limit:raw===''?null:Number(raw),startup:$('#source-startup').checked});
    const prev=s.schedule,paused=s.paused;
    s.schedule=plan;s.paused=v==='manual';
    const buttons=$$('.foot button');buttons.forEach(b=>b.disabled=true);
    try{await persist()}catch(e){s.schedule=prev;s.paused=paused;buttons.forEach(b=>b.disabled=false);throw e}
    if(gone||d.modal!==modalID)return;
    close();content();
    if(now)return updateOne(s);
    toast('已保存「'+s.name+'」的更新设置。');
  }
  async function toggleSource(s){
    const enabled=!!C.scheduleOf(s,db.prefs).minutes;
    if(!enabled&&!s.schedule?.minutes&&!db.prefs.interval)s.schedule={minutes:360,limit:s.schedule?.limit??null,startup:!!s.schedule?.startup};
    s.paused=enabled;await persist();content();
    toast(enabled?'已暂停「'+s.name+'」的自动更新。':'已恢复自动更新 · '+intervalLabel(C.scheduleOf(s,db.prefs).minutes));
  }

  function dragEnd(){
    dragID='';
    for(const r of $$('.sub-row'))r.classList.remove('drag-start','before-drop','after-drop');
  }
  function dragSource(e){
    const row=e.target.closest?.('.sub-row');if(!row)return;
    dragID=row.dataset.source;e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('application/x-medreader-source',dragID);
    row.classList.add('drag-start');e.stopPropagation();
  }
  function dragTarget(e){
    if(!dragID)return;
    e.preventDefault();e.stopPropagation();
    const row=e.target.closest?.('.sub-row');
    const previous=$('.sub-row.drag-start');
    for(const r of $$('.before-drop,.after-drop'))r.classList.remove('before-drop','after-drop');
    const ok=row&&previous&&row!==previous&&row.dataset.group===previous.dataset.group;
    if(e.type==='dragover')e.dataTransfer.dropEffect=ok?'move':'none';
    if(!ok){if(e.type==='drop')dragEnd();return}
    const rect=row.getBoundingClientRect(),offset=e.clientY-rect.top-rect.height/2;
    const after=Math.abs(offset)<3?previous.getBoundingClientRect().top<rect.top:offset>0;
    if(e.type==='drop'){
      const from=dragID;dragEnd();reorder(from,row.dataset.source,after).catch(error);
    }else row.classList.add(after?'after-drop':'before-drop');
  }

  function sidebar(){
    const all=[...new Set(db.sources.flatMap(s=>s.ids))];
    const nav=(id,name,ic,count,bad=false)=>`<button data-act="scope" data-id="${id}" class="nav ${scope===id?'current':''}" title="${E(name)}">${icon(ic)}<span>${E(name)}</span><b class="${bad?'bad':''}">${bad?'!':count}</b></button>`;
    put($('#side'),`<div class="side-top"><div class="brand">${icon('rss')}订阅源</div>${action('new','添加订阅','plus','primary')}</div>
      <div class="navs">${nav('all','全部文献','grid',all.length)}${nav('unread','全部未读','inbox',all.filter(id=>!db.read[id]).length)}
      ${nav('stars','星标收藏','star',Object.keys(db.stars).length)}
      ${['query','rss'].map(sourceGroup).join('')}</div>
      ${progress()}<div class="side-foot">${action('settings','设置','tune','quiet')}${action('exit','返回文库','back','quiet')}</div>`);
  }

  function progress(){
    const pool=C.list(db,scope==='unread'?'all':scope,f),total=pool.length;
    const count=pool.filter(p=>db.read[p.id]).length,percent=total?Math.min(count===total?100:99,Math.round(count*100/total)):0;
    return `<div class="progress ${total&&count===total?'completed':''}">
      <div class="spread"><span>${total&&count===total?'全部读完':Object.values(f).some(Boolean)?'筛选结果已读':'阅读进度'}</span><b>${count} / ${total}</b></div>
      <div class="progress-bar" role="progressbar" aria-label="阅读进度" aria-valuemin="0" aria-valuemax="${total||1}" aria-valuenow="${count}"><i style="width:${percent}%"></i></div>
      <div class="spread"><span>${total?percent+'% · 还剩 '+(total-count)+' 篇':'等待添加文献'}</span>${total>count?action('readpage','全部已读','check','link small','','将筛选结果全部标为已读'):total?icon('check'):''}</div></div>`;
  }
  function toolbar(){
    const s=source(),base=C.list(db,scope==='unread'?'all':scope);
    const journals=[...new Set(base.map(p=>p.journal).filter(Boolean))].sort(),types=[...new Set(base.flatMap(p=>p.types))].sort();
    const sel=(key,name,values)=>`<select aria-label="${name}" data-filter="${key}" class="${f[key]?'chosen':''}">${option('',name,f[key])}${values.map(v=>option(v,key==='type'?tn(v):v,f[key])).join('')}</select>`;
    const n=[f.range,f.type,f.journal].filter(Boolean).length;
    put($('#toolbar'),`<div class="headrow spread">
      ${action('mobile-nav','','folder','quiet narrow','','订阅源')}
      <div class="scope-title"><h2 title="${E(label())}">${E(label())}</h2><span class="num">${visible.length} 篇</span></div>
      ${s?action('edit','检索式','edit','link small','','查看完整检索式与修改记录'):''}
      ${action('refresh','','reload','quiet small '+(refreshing?'refreshing':''),'',refreshing?'更新中':'刷新订阅')}</div>
      <div class="bar search-row"><label class="find">${icon('search')}<input id="find" type="search" placeholder="搜索标题、作者、PMID" value="${E(f.text||'')}" aria-label="检索已订阅文献"></label>
      ${action('filters','筛选'+(n?' '+n:''),'tune','quiet small '+(filtersOpen||n?'chosen':''))}</div>
      <div id="filter-box" ${filtersOpen?'':'hidden'}><div class="filters">${sel('journal','期刊',journals)}${sel('type','研究类型',types)}
      <select data-filter="range" aria-label="发表时间" class="${f.range?'chosen':''}">${[['','发表时间'],['7','近 7 天'],['30','近 30 天'],['90','近 90 天'],['365','近一年'],['custom','自定日期']].map(a=>option(...a,f.range)).join('')}</select>
      </div>
      ${f.range==='custom'?`<div class="bar dates"><input type="date" aria-label="开始日期" data-filter="since" value="${E(f.since||'')}"> 至 <input type="date" aria-label="结束日期" data-filter="until" value="${E(f.until||'')}"></div>`:''}
      <div class="spread filter-bottom"><span>筛选结果 · ${visible.length} 篇</span>${action('reset','清除条件','','link small')}</div></div>
      ${s?.error?`<div class="notice warn">${E(s.error)}</div>`:''}`);
  }

  function abstract(p,mode,t){
    if(!p.abstract.length)return `<div class="notice">PubMed 记录中暂无摘要。${action('pub','在 PubMed 查看','send','link',p.id)}</div>`;
    return p.abstract.map((seg,i)=>{
      const raw=seg.label,zh=sections[raw.toLowerCase()]||raw;
      const head=raw?(mode==='en'?raw:mode==='zh'?zh:raw.toLowerCase()===zh.toLowerCase()?raw:raw+' / '+zh):'摘要';
      const part=t?.parts[i+1];
      const en=`<p lang="en">${E(seg.text)}</p>`,cn=`<p lang="zh-CN" data-part="${i+1}" ${part?'':'hidden'}>${E(part)}</p>`;
      return `<section class="segment"><div class="spread"><h3>${E(head)}</h3>
        ${mode==='zh'?action('align','','language','quiet tiny',p.id,'对照这一段的原文'):''}</div>
        <div class="${mode}">${mode==='en'?en:mode==='zh'?cn+`<div class="original" ${part?'hidden':''}>${en}</div>`:en+cn}</div></section>`;
    }).join('');
  }

  const journalKey=p=>'j:'+(p.journal||'').trim().toLowerCase();
  const impactText=r=>'IF '+(r?.impact||'—');
  function translationError(p){
    const error=errors.get(p.id);
    return error&&error.source===C.translationSource(p)?error.message:'';
  }
  function translationBadge(p){
    if(translationJob(p))return ['pending','翻译中'];
    if(C.sameTranslation(p))return ['ready',!p.abstract.length?'标题已译':p.partial?'节选已译':'已翻译'];
    if(translationError(p))return ['failed','翻译失败'];
    return ['',''];
  }
  const entryLabel=(p,label)=>(db.read[p.id]?'已读，':'未读，')+(label?label+'，':'')+p.title;
  function itemHTML(p){
    const id=p.id,read=!!db.read[id],selected=active===id,r=db.metrics[journalKey(p)];
    const [status,label]=translationBadge(p);
    return `<button type="button" data-act="open" data-id="${id}" class="entry ${selected?'selected':''} ${read?'seen':''}" aria-current="${selected}" aria-label="${E(entryLabel(p,label))}">
      <span class="entry-top"><span class="marker" title="${read?'已读':'未读'}">${read?icon('check'):''}</span>
        <span class="pub-name" title="${E(p.journal)}">${E(p.abbr||p.journal||'PubMed')}</span>
        <span class="entry-if" title="${r?.impact?'EasyScholar '+E(r.year||''):'请在设置中配置 EasyScholar，缺失指标以横线表示'}">${E(impactText(r))}</span>
        <time>${E(p.date||'')}</time></span>
      <span class="entry-title">${E(p.title||'PMID '+id)}</span>
      <span class="entry-bottom">
        <span class="reading">${read?'已读':'未读'}</span>
        <span class="translation-badge" data-status="${status}">${label}</span>
        ${db.stars[id]?`<span class="fav">${icon('star',true)} 已收藏</span>`:''}
        ${db.saved[id]?'<span>已入库</span>':''}
        <span class="kind">${E(tn(p.types.find(k=>!['Journal Article','Multicenter Study'].includes(k)&&!k.startsWith('Research Support'))||''))}</span>
      </span></button>`;
  }
  const row=(k,v)=>`<div class="kv"><dt>${E(k)}</dt><dd>${E(v||'—')}</dd></div>`;
  function rankHTML(p){
    const k=journalKey(p),r=db.metrics[k],msg=failedRanks.get(k);
    const hint=msg||(!r?'正在读取期刊指标…':'');
    return `<div class="bar wrap badges"><span class="if-badge" title="EasyScholar ${E(r?.year||'')}">${E(impactText(r))}</span>
      <span>JCR ${E(r?.jcr||'—')}</span><span>中科院 ${E(r?.cas||(r?.base?'基础版 '+r.base:'—'))}</span>
      ${r?.small?`<span>小类 ${E(r.small)}</span>`:''}
      ${r?.year?`<span>${E(r.year)} 年</span>`:''}
      ${action('rank','','reload','quiet tiny',p.id,'更新期刊指标')}
      ${hint?`<span class="metric-message">${E(hint)}</span>${msg?action('settings','设置 API','','link'):''}`:''}</div>`;
  }
  function translationStatus(job){
    if(Number.isInteger(job.done))return '正在逐段翻译 · 已完成 '+job.done+' / '+job.parts.length;
    return job.repairing?'正在补译未对齐的段落':'正在翻译';
  }
  function paper(p){
    const id=p.id,job=translationJob(p),t=job||(C.sameTranslation(p)?p.translation:null);
    const mode=t?(modes.get(id)||db.prefs.mode||'stack'):'en';
    const vol=(p.volume||'')+(p.issue?'('+p.issue+')':'')+(p.pages?' · '+p.pages:'');
    const types=p.types.filter(k=>!['Journal Article','Multicenter Study'].includes(k)&&!k.startsWith('Research Support'));
    const modesBar=Object.entries(modeNames).map(([k,v])=>action('mode-'+k,v,'',mode===k?'on':'',id)).join('');
    const zhTitle=mode==='zh'&&t.parts[0];
    return `<h1 lang="${zhTitle?'zh-CN':'en'}" ${mode==='zh'?'data-part="0"':''}>${E(zhTitle||p.title)}</h1>
      ${t&&['stack','pair'].includes(mode)?`<div class="subtitle" lang="zh-CN" data-part="0" ${t.parts[0]?'':'hidden'}>${E(t.parts[0])}</div>`:''}
      <div class="authors">${authorPanel(p)}</div>
      <div class="publication"><strong>${E(p.journal||p.abbr||'PubMed')}</strong>
        ${p.journal&&p.abbr&&p.journal!==p.abbr?`<em>(${E(p.abbr)})</em>`:''}
        <span>${E(p.date||'发表日期待补')}</span>${vol?`<span>${E(vol)}</span>`:''}</div>
      <div class="meta"><span>PMID ${id}</span>${types.slice(0,3).map(k=>`<span class="tag">${E(tn(k))}</span>`).join('')}
      <details class="cite"><summary>文献详情</summary><dl>${row('出版国家',p.country)}${row('ISSN',p.issn)}${row('发表日期',p.date)}
        ${p.online&&p.print&&p.online!==p.print?row('卷期日期',p.print):''}${row('卷期页码',vol)}${row('DOI',p.doi)}${row('研究类型',p.types.map(tn).join('、'))}</dl></details></div>
      <div id="ranks">${rankHTML(p)}</div>
      <div class="paper-tools spread"><div class="bar"><h2>摘要</h2>
        <button role="switch" title="点击文献自动翻译" aria-label="自动翻译摘要" aria-checked="${!!db.prefs.auto}" class="switch" data-act="auto"></button><span class="auto-label">自动翻译</span></div>
        <div class="tabs modes">${modesBar}</div></div>
      ${p.partial?`<div class="notice warn">RSS 摘要可能不全。${action('reload-paper','补全摘要','reload','link',id)}</div>`:''}
      ${job?`<div class="notice" role="status"><span data-translation-progress>${translationStatus(job)}</span> · 请对照原文</div>`:''}
      ${translationError(p)?`<div class="notice warn">${E(translationError(p))} ${api.canResume?.(p,db.prefs)?action('redo','逐段重试','','link',id):!t?action('redo','重试翻译','','link',id):''} ${action('settings','翻译设置','','link')}</div>`:''}
      ${t&&!job&&mode!=='en'?`<div class="translation-note">机器翻译 · ${E(t.provider)}${t.changed?' · 数字格式或数值有变化，请对照原文核实':''} ${api.canResume?.(p,db.prefs)?'':action('redo','重新翻译','','link',id)}</div>`:''}
      ${abstract(p,mode,t)}
      <div class="credit spread">${action('policies','NCBI 使用条款与版权声明','','link')}${action('pub','PubMed 原文','send','link',id)}</div>`;
  }
  function actions(p){
    const id=p.id,i=visible.findIndex(v=>v.id===id);
    return `<div class="bar controls">
      ${action('list-back','','back','quiet list-back','','返回文献列表')}
      ${action('star',db.stars[id]?'已收藏':'收藏','star',db.stars[id]?'quiet heart':'quiet',id)}
      ${action('pub','在 PubMed 打开','send','quiet',id)}
      ${action('save',db.saved[id]?'已入库 · 分类':'存入文库',db.saved[id]?'folder':'save','quiet',id,'选择我的文库中的分类')}
      ${action('read',db.read[id]?'已读':'标为已读',db.read[id]?'check':'book','quiet readbtn '+(db.read[id]?'done':''),id,db.read[id]?'改回未读':'标为已读')}
      </div><div class="bar pager"><span>${i+1} / ${visible.length}</span>
       <button class="quiet" data-act="previous" aria-label="上一篇" title="上一篇" ${i<=0?'disabled':''}>${icon('previous')}</button>
       <button class="quiet" data-act="next" aria-label="下一篇" title="下一篇" ${i>=visible.length-1?'disabled':''}>${icon('next')}</button></div>`;
  }
  function updateMetrics(k){
    if(gone)return;
    for(const node of $$('.entry')){
      const p=db.papers[node.dataset.id];if(!p||journalKey(p)!==k)continue;
      const el=node.querySelector('.entry-if'),r=db.metrics[k];
      el.textContent=impactText(r);el.title=failedRanks.get(k)||(r?.impact?'EasyScholar '+(r.year||''):'未返回影响因子');
    }
    const p=db.papers[active];
    if(p&&journalKey(p)===k)put($('#ranks'),rankHTML(p));
  }
  const requests=new Map();
  async function readMetric(p,force=false){
    const k=journalKey(p),old=db.metrics[k];
    if(requests.has(k))return requests.get(k);
    if(!force&&((old&&Date.now()-old.at<7*86400000)||failedRanks.has(k)))return;
    const task=(async()=>{
      try{
        const fresh=await api.lookup(db,p.journal,force);
        if(fresh){failedRanks.delete(k);if(fresh!==old)await persist()}
        else failedRanks.set(k,p.journal?'请配置 EasyScholar':'期刊名称缺失');
      }catch(e){failedRanks.set(k,e.message)}
      finally{requests.delete(k);updateMetrics(k)}
    })();
    requests.set(k,task);return task;
  }
  function visibleMetrics(){
    const ticket=++rankTicket;
    win.clearTimeout(metricTimer);
    metricTimer=win.setTimeout(async()=>{
      if(gone||ticket!==rankTicket)return;
      const box=$('#stream').getBoundingClientRect(),journalSet=new Map();
      if(!box.width||!box.height)return;
      for(const el of $$('.entry')){
        const r=el.getBoundingClientRect();if(r.bottom<box.top||r.top>box.bottom)continue;
        const p=db.papers[el.dataset.id];if(p?.journal)journalSet.set(journalKey(p),p);
      }
      for(const p of journalSet.values()){
        if(gone||ticket!==rankTicket)break;
        await readMetric(p);
      }
    },220);
  }
  function info(reset=false){
    if(gone)return;
    if(authorID!==active||reset)authorID='';
    const authorTop=authorID?$('.author-scroll')?.scrollTop:0;
    const p=db.papers[active],scroller=$('#article-scroll'),top=reset?0:scroller.scrollTop;
    $('#article-tools').hidden=!p;
    put($('#article-tools'),p?actions(p):'');
    if(p){
      put(scroller,`<article data-pmid="${p.id}">${paper(p)}</article>`);
      if(authorTop&&$('.author-scroll'))$('.author-scroll').scrollTop=authorTop;
      scroller.scrollTop=top;readMetric(p);return;
    }
    $('#reader').classList.remove('detail-open');
    const s=source(),fresh=!db.sources.length&&scope!=='stars';
    put(scroller,`<div class="empty"><div class="emptyicon">${icon(fresh?'rss':'book')}</div>
      <h2>${fresh?'把 PubMed 检索变成每日订阅':scope==='stars'?'还没有星标文章':scope==='unread'?'未读文献已清空':'没有符合条件的文献'}</h2>
      <p>${fresh?'输入完整检索式或粘贴官方 RSS 链接，点击标题阅读中英文摘要。':'可以切换订阅或清除筛选条件。'}</p>
      <div class="bar wrap">${fresh?action('query','输入检索式','plus','primary')+action('rss','粘贴 RSS','rss','plain'):action('reset','清除筛选','','plain')+action('scope','全部文献','','primary','all')}</div>
      ${fresh?`<div class="examples">尝试一个主题<div class="bar">${['GLP-1 与肾脏','肥胖临床试验','每周胰岛素'].map((v,i)=>action('example',v,'','plain small',i)).join('')}</div></div>`:''}
      ${s?`<div class="query-inline">${E(s.term||'尚未取得检索式')}</div>${action('edit','编辑检索式','edit','link')}`:''}
      ${action('policies','NCBI 使用条款与版权声明','','link')}</div>`);
  }
  function repaint(id){
    if(gone||active!==id)return;
    const node=$('article'),p=db.papers[id];
    if(node&&p){
      const expanded=node.querySelector('.cite')?.open;
      const authorTop=node.querySelector('.author-scroll')?.scrollTop;
      put(node,paper(p));if(expanded)node.querySelector('.cite').open=true;
      if(authorTop&&node.querySelector('.author-scroll'))node.querySelector('.author-scroll').scrollTop=authorTop;
    }
  }
  function loadMore(){
    const end=$('#more');if(!end)return;
    const from=shown;shown+=24;
    const holder=doc.createElementNS('http://www.w3.org/1999/xhtml','div');
    put(holder,visible.slice(from,shown).map(itemHTML).join(''));
    while(holder.firstChild)$('#stream').insertBefore(holder.firstChild,end);
    if(shown>=visible.length)end.remove();
    visibleMetrics();
  }
  function content(reset=false){
    if(gone)return;
    if(!['stars','all','unread'].includes(scope)&&!source()){scope='all';f={};reset=true}
    const list=$('#stream'),y=reset?0:list.scrollTop,old=active,navY=$('.navs')?.scrollTop||0;
    if(reset){shown=24;active='';opened='';$('#reader').classList.remove('detail-open','nav-open')}
    visible=scope==='unread'?C.list(db,'all',f).filter(p=>!db.read[p.id]||p.id===opened):C.list(db,scope,f);
    const index=visible.findIndex(p=>p.id===active);
    if(index<0){active=visible[0]?.id||'';opened=''}else shown=Math.max(shown,index+1);
    sidebar();$('.navs').scrollTop=navY;toolbar();
    let html=visible.slice(0,shown).map(itemHTML).join('');
    if(visible.length>shown)html+='<div id="more">'+action('more','更多文献','down','plain')+'</div>';
    if(!visible.length)html=`<div class="empty compact"><h3>${!db.sources.length?'添加第一条订阅':scope==='unread'?'已全部读完':'暂无文献'}</h3>
      ${!db.sources.length?action('new','添加订阅','plus','primary'):action('scope','全部文献','grid','link','all')}
      ${Object.values(f).some(Boolean)?action('reset','清除筛选','','plain'):''}</div>`;
    put(list,html);list.scrollTop=y;info(reset||old!==active);visibleMetrics();
  }
  function autoTranslate(id){
    win.clearTimeout(transTimer);
    if(!id||!db.prefs.auto||!db.papers[id]||translationJob(db.papers[id])||C.sameTranslation(db.papers[id]))return;
    if(modes.get(id)==='en')return;
    transTimer=win.setTimeout(()=>{
      if(!gone&&opened===id&&active===id&&db.prefs.auto&&modes.get(id)!=='en')showMode(id,db.prefs.mode||'stack').catch(error);
    },200);
  }
  async function openPaper(id,keys=false){
    if(!id||!db.papers[id])return;
    const changed=active!==id,wasRead=!!db.read[id];
    active=opened=id;db.read[id]=true;
    content();
    if(changed)$('#article-scroll').scrollTop=0;
    $('#reader').classList.add('detail-open');
    const current=$('.entry.selected');
    if(current){
      current.scrollIntoView({block:'nearest',inline:'nearest'});
      if(keys)current.focus({preventScroll:true});
    }
    autoTranslate(id);
    if(!wasRead)await persist();
  }
  function step(n,keys=true){
    const i=visible.findIndex(p=>p.id===active);
    if(i>=0&&visible[i+n])return openPaper(visible[i+n].id,keys);
  }
  function preferences(){
    if(gone)return;
    failedRanks.clear();errors.clear();modes.clear();
    $('#reader').style.setProperty('--size',db.prefs.fontsize+'px');content();
    if(opened)autoTranslate(opened);
  }

  function translationUpdate(id,progress,message){
    const p=db.papers[id];
    if(gone||!p)return;
    if(progress){
      if(active!==id||modes.get(id)==='en')return;
      const job=translationJob(p);
      if(!job)return;
      const status=$('article [data-translation-progress]');
      if(status&&status.textContent!==translationStatus(job))status.textContent=translationStatus(job);
      // Keep the scroll position, selection, and expanded author panel intact.
      for(const node of $$('article [data-part]')){
        const part=job.parts[Number(node.dataset.part)];
        if(!part||(node.textContent===part&&!node.hidden))continue;
        if(node.hidden&&node.nextElementSibling?.classList.contains('original'))node.nextElementSibling.hidden=true;
        node.hidden=false;node.lang='zh-CN';node.textContent=part;
      }
      return;
    }
    if(message)errors.set(id,{message,source:C.translationSource(p)});else errors.delete(id);
    const el=$('.entry[data-id="'+id+'"]');
    if(el){
      const badge=el.querySelector('.translation-badge'),[status,label]=translationBadge(p);
      badge.dataset.status=status;badge.textContent=label;
      el.setAttribute('aria-label',entryLabel(p,label));
    }
    repaint(id);
  }
  function notifyTranslation(id,progress=false,message=''){
    for(const render of listeners)render(id,progress,message);
  }
  async function showMode(id,mode,force=false){
    const p=db.papers[id];if(!p)return;
    win.clearTimeout(transTimer);modes.set(id,mode);
    if(mode==='en'){translationUpdate(id,false,'');return}
    if(translationJob(p)||(!force&&C.sameTranslation(p))){repaint(id);return}
    const job={source:C.translationSource(p),parts:[]};
    jobs.set(id,job);notifyTranslation(id);
    let message='',complete=false;
    try{
      const translation=await api.translate(p,db.prefs,force,'',(parts,repairing=false,done)=>{
        if(jobs.get(id)!==job)return;
        // Drop any draft that the final segment check could not confirm.
        const reset=!!job.repairing!==repairing||job.parts.some((part,i)=>part&&!parts[i]);
        job.parts=parts;job.repairing=repairing;job.done=done;notifyTranslation(id,!reset);
      });
      const current=db.papers[id];
      if(!current||translationJob(current)!==job)return;
      if(!C.sameTranslation({...current,translation}))throw Error('未收到完整译文，请重试。');
      current.translation=translation;complete=true;
    }catch(e){message=e.message}
    finally{
      if(jobs.get(id)===job){
        jobs.delete(id);
        notifyTranslation(id,false,db.papers[id]&&C.translationSource(db.papers[id])===job.source?message:'');
      }
    }
    if(complete)await persist().catch(e=>notifyTranslation(id,false,e.message));
  }

  const examples=['(semaglutide[tiab] OR "GLP-1"[tiab]) AND ("chronic kidney disease"[tiab] OR kidney[tiab])','obesity[tiab] AND randomized controlled trial[pt]','(icodec[tiab] OR efsitora[tiab]) AND diabetes[tiab]'];

  let bulk=null;
  function batchDialog(){
    const previous=draft?{kind:draft.kind,form:fromEdit()}:null;
    const feeds=io.feeds();
    draft=null;
    bulk={previous,feeds,checked:new Set(),rows:[],busy:false};
    dialog('批量导入订阅',`<p class="help">从 Zotero 现有的 PubMed RSS 中勾选订阅。原订阅保留，已添加的地址将自动跳过。</p>
      <div class="bar spread batch-top"><label class="bar"><input type="checkbox" id="batch-all">全选可导入项</label>
      <span id="batch-count" class="muted"></span></div>
      <div id="batch-list"></div>
      <details class="batch-extra" ${feeds.length?'':'open'}><summary>粘贴多个 PubMed RSS 链接</summary>
      <textarea rows="3" id="batch-links" spellcheck="false" placeholder="每行一条 RSS 链接，可在链接前填写名称并用空格隔开"></textarea>
      <p id="batch-check" class="help"></p></details>
      <p class="help">确认后先保存订阅，再逐个获取文献和原检索式。读取失败的订阅会保留，可稍后刷新。</p>
      <div id="feedback" role="status"></div>
      <div class="foot spread">${action('batch-back','返回','back','quiet')}${action('batch-commit','导入所选','plus','primary')}</div>`,true);
    batchRows();
    if(feeds.length)($('#batch-all:not(:disabled)')||$('#overlay [data-act=dismiss]')).focus({preventScroll:true});
  }
  function batchCount(){
    if(!bulk)return;
    const eligible=bulk.rows.filter(r=>!r.exists),n=bulk.checked.size;
    const all=$('#batch-all');
    all.indeterminate=n>0&&n<eligible.length;all.disabled=!eligible.length;all.checked=!!n&&n===eligible.length;
    $('#batch-count').textContent='已选 '+n+' / '+eligible.length+' · 已添加 '+(bulk.rows.length-eligible.length);
    const go=$('[data-act="batch-commit"]');go.disabled=!n||bulk.busy;
    go.textContent=bulk.busy?'正在导入…':'导入所选 ('+n+')';
  }
  function batchRows(){
    const pasted=$('#batch-links').value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean).map(v=>{
      const pos=v.search(/https:\/\//i);return pos>0?{name:v.slice(0,pos).replace(/[\s|]+$/,''),url:v.slice(pos)}:{url:v};
    });
    const {rows,invalid,repeated}=C.feedChoices(db,[...bulk.feeds,...pasted]);
    const old=new Set(bulk.rows.map(r=>r.key));
    const manual=new Set(C.feedChoices(db,bulk.feeds).rows.map(r=>r.key));
    bulk.checked=new Set(rows.filter(r=>!r.exists&&(bulk.checked.has(r.key)||(!old.has(r.key)&&!manual.has(r.key)))).map(r=>r.key));
    bulk.rows=rows;
    $('#batch-check').textContent=[invalid?invalid+' 条不是有效的 PubMed RSS，已跳过':'',repeated?repeated+' 条重复地址已合并':''].filter(Boolean).join(' · ');
    put($('#batch-list'),rows.map((r,i)=>`<label class="batch-row ${r.exists?'imported':''}"><input type="checkbox" data-feed="${i}" ${r.exists?'disabled':''} ${bulk.checked.has(r.key)?'checked':''}>
      ${symbol({name:r.name,kind:'rss'},C.sourceIcon({},{name:r.name}))}<span>${E(r.name)}<small title="${E(r.url)}">${E(r.url)}</small></span>${r.exists?'<b>已添加</b>':''}</label>`).join('')||'<div class="dest-none">未找到已有的 PubMed RSS，可以在下方粘贴多个链接。</div>');
    batchCount();
  }
  async function batchCommit(){
    const d=bulk;if(!d||d.busy||!d.checked.size)return;
    d.busy=true;batchCount();
    for(const n of $$('#overlay button,#overlay input,#overlay textarea'))n.disabled=true;
    try{
      const count=await io.importSources(d.rows.filter(r=>d.checked.has(r.key)));
      if(gone||bulk!==d)return;
      d.busy=false;close();content();toast(count?'已添加 '+count+' 条订阅，正在依次读取文献。':'所选订阅均已添加。');
    }catch(e){
      d.busy=false;
      if(!gone&&bulk===d){for(const n of $$('#overlay button,#overlay input,#overlay textarea'))n.disabled=false;batchRows();error(e)}
    }
  }

  function editor(src,kind='query',preset=null){
    const v=preset||src||{},rss=kind==='rss';
    const feeds=rss?io.feeds():[];
    const selectExisting=feeds.length?`<label class="field"><span>复用 Zotero 中已有的 PubMed 地址</span><select id="existing">${option('','选择已有订阅','')}${feeds.map((s,i)=>option(i,s.name,'')).join('')}</select></label>`:'';
    const history=src?.history||[];
    dialog(src?'订阅与检索式':'添加订阅',`<div class="tabs editor-tabs">${action('to-query','输入检索式','edit',rss?'':'on')}${action('to-rss','粘贴 RSS','rss',rss?'on':'')}${!src?action('batch','批量导入','plus',''):''}</div>
      ${src?`<details class="history"><summary>最初的检索式与修改记录（${history.length}）</summary>
        ${[C.pick(src),...history].map((h,i,arr)=>`<div class="version"><div class="spread"><b>${i===0?'当前版本':i===arr.length-1?'初始版本':'历史版本'} · ${time(h.at)}</b>${i?action('restore','载入此版本','','link',i-1):''}</div>
        <div class="mono">${E(h.term||'未记录原始检索式')}</div>${h.url?`<div class="muted">${E(h.url)}</div>`:''}
        ${h.filters?.length?`<div class="muted">筛选条件：${E(h.filters.map(x=>x.join('=')).join(' · '))}</div>`:''}</div>`).join('')}</details>`:''}
      ${field('subname','订阅名称（可选）',v.name||'','text','例如，GLP-1 与肾脏')}
      ${rss?`${selectExisting}<label class="field"><span>PubMed RSS 链接</span><div class="bar"><input id="rssurl" type="url" spellcheck="false" value="${E(v.url||'')}" placeholder="https://pubmed.ncbi.nlm.nih.gov/rss/search/…">${action('paste','粘贴并预览','copy','plain')}</div></label>`:''}
      <label class="field"><span>${rss?'原始检索式（自动读取，也可手动补录）':'完整 PubMed 检索式'}</span>
        <textarea id="term" rows="${rss?4:6}" spellcheck="false" placeholder='${rss?'若无法自动读取，可从 PubMed 搜索框粘贴原文':'例如 (semaglutide[tiab] OR tirzepatide[tiab]) AND obesity[tiab]'}'>${E(v.term||'')}</textarea>
      </label>
      <div class="bar wrap">${action('web','在 PubMed 打开','send','link')}${action('copy-draft','复制检索式','copy','link')}
      ${rss&&src?action('to-query','切换为检索式订阅','edit','link'):''}</div>
      <div class="help">${rss?'PubMed 搜索页点击 Create RSS，再复制生成的链接。检索式是此 RSS 的记录，单独修改文字不会改变远端订阅。要调整结果，请改用检索式订阅或更换 RSS 链接。':'按原文保存，每次读取最近收录的 '+(src?.schedule?.limit||db.prefs.limit)+' 条。可直接修改后预览。网页筛选条件请写入检索式，或用官方 RSS 保留。'}</div>
      <div id="filter-note" class="notice" hidden></div>
      <div id="feedback" aria-live="polite"></div><div id="preview"></div>
      <div class="foot spread"><div class="bar">${src?action('remove','取消订阅','','link')+action('pause',!C.scheduleOf(src,db.prefs).minutes?'恢复刷新':'暂停刷新','','quiet small'):action('dismiss','取消','','quiet')}</div>
      <div class="bar">${action('preview','预览','search','plain')}${action('commit',src?'保存修改':'确认订阅','check','primary')}</div></div>`,true);
    draft={src,kind,base:v,res:null,serial:0,busy:false,origin:v.origin||'',filters:v.filters||[],web:v.web||''};
    filterNote();
  }
  function filterNote(){
    const n=$('#filter-note');if(!n)return;
    n.hidden=!draft.filters.length;
    n.textContent=n.hidden?'':'原网页筛选：'+draft.filters.map(([k,v])=>k+' = '+v).join(' · ')+(draft.kind==='query'?'。转成检索式后，请将这些条件一并写入。':'。');
  }
  function invalidate(){
    if(!draft)return;
    draft.res=null;draft.serial++;$('#preview').replaceChildren();$('#feedback').textContent='';
  }
  function fromEdit(){return {name:$('#subname').value.trim(),web:draft.web,term:$('#term').value.trim(),url:$('#rssurl')?.value.trim()||draft.base.url||'',filters:draft.filters,origin:draft.origin}}
  function feedback(msg,warn=false){
    const n=$('#feedback');if(n){n.className=msg?'notice'+(warn?' warn':''):'';n.textContent=msg}
  }
  async function preview(){
    const d=draft;if(!d)return;
    const v=fromEdit(),serial=++d.serial,raw=d.kind==='rss'?v.url:v.term;
    const parsed=C.input(raw);
    if(parsed.kind==='rss'&&d.kind==='query'){editor(d.src,'rss',{name:v.name,url:parsed.url});return preview()}
    if(parsed.kind==='query'&&d.kind==='rss'){
      if(!parsed.web)throw Error('请将检索词填写在“输入检索式”中。');
      $('#term').value=parsed.term;d.web=parsed.web;d.filters=parsed.params||[];d.origin='PubMed 检索页';filterNote();
      throw Error('这是检索结果页。请用 Create RSS 生成链接，或切换为检索式订阅。');
    }
    const spec=d.kind==='rss'?{kind:'rss',url:parsed.url,term:v.term,web:d.web,filters:d.filters,origin:d.origin||'手动补录'}:
      {kind:'query',term:parsed.term,origin:'手动输入',params:parsed.params};
    if(spec.kind==='query'&&d.filters.length&&!$('#confirmedFilters')?.checked){
      put($('#preview'),'<label class="bar notice"><input id="confirmedFilters" type="checkbox">已将网页筛选写入检索式，或明确不再沿用旧筛选。</label>');throw Error('请先确认网页筛选条件。');
    }
    if(parsed.web&&parsed.params?.length){
      d.web=parsed.web;d.filters=parsed.params;$('#term').value=parsed.term;filterNote();
      throw Error('网址包含网页筛选，请把条件写入检索式，或改用 RSS。');
    }
    feedback('正在连接 PubMed，核对检索式并补全文献…');
    let r;
    try{r=await api.collect(spec,db,{limit:d.src?.schedule?.limit})}
    catch(e){
      if(d!==draft||serial!==d.serial)return;
      if(e.term&&!v.term){$('#term').value=e.term;d.origin='PubMed 检索页';d.filters=e.recovered?.filters||[];d.web=e.recovered?.web||'';filterNote()}
      if(!d.src&&!d.filters.length&&(/连接失败|请求超时|HTTP 5\d\d|没有返回 RSS|有效 XML|HTTP 429/.test(e.message))){
        put($('#preview'),action('later','先保存，稍后刷新','save','plain small'));
      }
      throw e;
    }
    if(d!==draft||serial!==d.serial)return;
    d.res=r;d.origin=r.spec.origin;d.filters=r.spec.filters||[];d.web=r.spec.web||'';filterNote();
    $('#term').value=r.spec.term||'';
    if(!$('#subname').value.trim())$('#subname').value=(r.name||'').slice(0,85);
    const note=r.spec.kind==='rss'&&!r.spec.term?'未能恢复检索式，可手动补录。':r.warning;
    feedback((d.kind==='rss'?'RSS 返回 ':'PubMed 命中 ')+Number(r.count).toLocaleString()+' 篇，本次读取 '+r.records.length+' 篇。'+(note||''),!!note);
    put($('#preview'),r.records.slice(0,3).map(p=>`<div class="preview-item"><b>${E(p.abbr||p.journal)}</b>  ${E(p.date||'')} · PMID ${p.id}<div>${E(p.title)}</div></div>`).join(''));
    return r;
  }
  async function commit(){
    const d=draft;
    if(!d||d.busy)return;
    d.busy=true;
    try{
      const prior=d.res,r=prior||await preview();if(!r||d!==draft)return;
      if(!prior&&(r.warning||r.count===0||(r.spec.kind==='rss'&&!r.spec.term)||d.src)){feedback($('#feedback').textContent+' 请核对后再次点击确认。',true);return}
      if(d.src&&!db.sources.includes(d.src))throw Error('订阅已变化，请重新打开。');
      const src=C.saveSource(db,d.src,r,$('#subname').value);C.prune(db);await persist();
      scope=src.id;f={};close();content(true);toast('已保存订阅 · '+src.name);
    }finally{d.busy=false}
  }

  function syncSection(){
    const state=io.sync.status();
    const user=state.mismatch?'已更换账号，同步已暂停。请为新账号使用独立的 Zotero 配置。':
      !state.ready?'请先在 Zotero 设置中登录，在个人文库完成一次同步后重新打开本页。':
      state.username+' · '+(state.auto?'Zotero 自动同步已开启':'Zotero 自动同步已关闭，请在客户端开启或手动同步');
    return `<div class="config-title spread">跨设备同步
      ${state.on&&state.ready?action('sync-now','重新合并','reload','link'):''}</div>
      <label class="bar sync-check"><input type="checkbox" id="link-sync" ${state.on?'checked':''} ${!state.ready&&!state.on?'disabled':''}>随 Zotero 账号同步</label>
      <div class="help">${E(user)}</div>
      <div class="help">各台电脑需单独开启。保存后在个人文库创建带有 MedReader-Sync-v1 标签的同步笔记，包含订阅及图标和顺序、检索式及历史版本、星标和已读状态。请勿修改或分享这些笔记。密钥、译文和期刊指标留在本机。</div>
      ${state.on?`<div class="sync-state ${state.error?'notice warn':''}">${E(state.error||(state.dirty?'本机有待写入的变更':state.last?'上次本机合并 · '+time(state.last):'正在等待首次合并'))} · 设备 ${E(state.device)}</div>`:''}
      <div id="sync-message" role="status"></div>`;
  }

  async function settings(){
    const p=db.prefs;
    const id=dialog('MedReader 设置',`<div class="config">
      <div class="help">也可在 Zotero 的“设置 → MedReader”中管理 API 和翻译偏好。</div>
      <div class="config-title">期刊分区</div>
      ${field('easkey','EasyScholar Secret Key','','password','从 EasyScholar 控制台取得')}
      <div class="spread bar">${action('get-key','打开 EasyScholar 控制台','send','link')}<label class="bar small"><input type="checkbox" id="clear-eas">清除密钥</label></div>
      <div class="help">查询列表可见期刊与所选文章的期刊名，按期刊去重，缓存 7 天。影响因子、JCR 和中科院分区按接口返回显示，缺项留空，未注明年份时不推断年度。</div>
      <div class="config-title spread">硅基流动 · 摘要翻译${action('sf-key','获取 API Key','send','link')}</div>
      ${field('apikey','硅基流动 API Key（中国站）','','password','仅保存在 Zotero 本机密码管理器')}
      <div class="spread wrap"><div class="bar">${action('models','连接并获取模型','reload','plain small')}${action('trial','试译一句','language','quiet small')}</div>
      <label class="bar small"><input type="checkbox" id="clear-api">清除密钥</label></div>
      <div id="choices"></div>
      ${field('model','模型 ID',p.model,'text','可直接粘贴硅基流动模型 ID')}
      <div id="sf-result" role="status"></div>
      <p class="help">获取模型只验证连接。试译会发送一条固定英文例句。正式翻译时发送标题和摘要，按所选模型计费。启用后点开文献即发送标题和摘要，快速切换时仅提交停留的文献。</p>
      <label class="bar"><input type="checkbox" id="auto" ${p.auto?'checked':''}>点开文献自动翻译（可能计费）</label>
      <label class="bar"><input type="checkbox" id="parallel" ${p.parallel?'checked':''}>长摘要并行翻译</label>
      <p class="help">混元 Hunyuan-MT-7B 将标题和每个摘要段落分别提交，开启并行后最多同时翻译两段。其他模型仅对适合的长摘要并行分组，每组最多自动补译一次。多次请求可能增加费用。</p>
      <label class="field"><span>默认译文显示</span><select id="translation-mode">${[['stack','上下双语'],['pair','左右双语'],['zh','中文']].map(a=>option(...a,p.mode||'stack')).join('')}</select></label>
      ${syncSection()}
      <div class="config-title spread">阅读偏好${action('copy-all','复制全部检索式','copy','link')}</div><div class="columns">
      ${[['interval','刷新间隔',[[0,'仅手动'],[2,'2 小时'],[6,'6 小时'],[12,'12 小时'],[24,'24 小时']]],['limit','检索式每次读取',[25,50,100,200].map(n=>[n,n+' 篇'])],['fontsize','摘要字号',[15,16,17,18,19,20,22].map(n=>[n,n+' px'])]].map(([key,l,opts])=>`<label class="field"><span>${l}</span><select id="${key}">${opts.map(a=>option(...a,p[key])).join('')}</select></label>`).join('')}</div>
      <p class="help">仅在 Zotero 运行期间刷新。本插件独立于 Zotero 原生订阅。译文与期刊指标仅存于本机。每个订阅保留最近 500 条，星标文章额外保留。入库时保存原文。</p>
      <div id="feedback"></div><div class="foot spread">${action('dismiss','取消','','quiet')}${action('config','保存设置','check','primary')}</div></div>`);
    try{
      const has=!!await io.secret('scholar');
      if(id===modalID&&has)$('#easkey').placeholder='已配置，留空保持不变';
      await keyStatus();
    }catch(e){if(id===modalID)error(e)}
  }
  function configValues(){
    const val=k=>$('#'+k).value.trim();
    return {...db.prefs,model:val('model'),mode:val('translation-mode'),auto:$('#auto').checked,parallel:$('#parallel').checked,interval:+val('interval'),limit:+val('limit'),fontsize:+val('fontsize')};
  }
  async function keyStatus(){
    const m=modalID,token=++seed,el=$('#apikey');if(!el)return;
    el.placeholder='未配置，填写密钥后启用翻译';
    try{if(await io.secret(api.providerID(configValues()))&&m===modalID&&token===seed){el.dataset.configured='yes';el.placeholder='已配置，留空保持不变'}}catch{}
  }
  async function saveConfig(){
    const p=configValues(),id=api.providerID(p),x=$('#easkey').value.trim(),y=$('#apikey').value.trim(),cx=$('#clear-eas').checked,cy=$('#clear-api').checked;
    if(!p.model)throw Error('请填写模型名。');
    if(cy)p.auto=false;
    if(p.auto&&(!y&&!await io.secret(id)))throw Error('请先配置翻译密钥，再开启自动翻译。');
    const enableSync=$('#link-sync').checked;
    const wasOn=io.sync.status().on;
    if(enableSync&&!wasOn&&!win.confirm('为这个 Zotero 账号开启同步？订阅、检索式及历史、星标和已读记录会随个人文库笔记上传，其他已开启的电脑会自动合并。API 密钥和译文不会写入同步笔记。'))return;
    if(cx||x)await io.secret('scholar',cx?'':x);
    if(cy||y)await io.secret(id,cy?'':y);
    if(enableSync!==wasOn)await io.sync.configure(enableSync);
    db.prefs=p;await persist();close();io.preferencesChanged();toast('设置已保存。');
  }
  async function refreshAll(){
    if(refreshing)return;
    const a=source()?[source()]:db.sources.filter(s=>!s.paused);
    if(!a.length){toast('没有需要更新的订阅。');return}
    refreshing=true;toolbar();let number=0,failed=0,reason='';
    try{for(const s of a)try{number+=await io.refresh(s,true)}catch(e){failed++;reason=e.message}}
    finally{refreshing=false;if(!gone){content();toast('新增 '+number+' 篇。'+(failed?'有 '+failed+' 个订阅未更新。'+reason:''))}}
  }
  async function run(b){
    const act=b.dataset.act,id=b.dataset.id,p=db.papers[id];
    if(menuSource)hideMenu();
    if(['schedule','switch-source','update-now','edit-specific','order-specific'].includes(act)){
      const src=db.sources.find(v=>v.id===id);
      if(!src)throw Error('该订阅已变动，请重新选择。');
      if(act==='schedule'){if(!$('#overlay').hidden)close();return settingsForSource(src)}
      if(act==='switch-source')return toggleSource(src);
      if(act==='update-now')return updateOne(src);
      if(act==='edit-specific')return editor(src,src.kind);
      sorting=src.kind;sideRefresh();return;
    }
    if(act==='set-limit'){$('#source-limit').value=id;intervalFields();return}
    if(act==='plan-save'||act==='plan-update')return savePlan(act==='plan-update');
    if(act==='batch')return batchDialog();
    if(act==='batch-back'){
      const previous=bulk?.previous;close();return editor(null,previous?.kind||'query',previous?.form||null);
    }
    if(act==='batch-commit')return batchCommit();
    if(act==='arrange'){
      const show=!$('#overlay').hidden;
      if(show)close();sorting=sorting===id&&!show?'':id;sideRefresh();return;
    }
    if(act==='choose-icon')return chooseIcon(id);
    if(act==='set-icon'){
      const name=b.dataset.icon;
      if(!Object.hasOwn(C.badgeNames,name)||!db.sources.some(s=>s.id===id))return;
      db.sidebar??={icons:{},order:{}};db.sidebar.icons[id]=name;
      await persist();close();sideRefresh();return;
    }
    if(act==='move-up'||act==='move-down'){
      const s=db.sources.find(v=>v.id===id);if(!s)return;
      const group=C.orderedSources(db,s.kind),i=group.indexOf(s),down=act==='move-down';
      const other=group[i+(down?1:-1)];if(other)return reorder(id,other.id,down);return;
    }
    if(act==='authors'||act==='author-retry')return toggleAuthors(p,act==='author-retry');
    if(act==='author-names'||act==='author-all'){
      if(!p?.creators.length)return;
      io.copy(C.authorText(p,act==='author-all'));toast(act==='author-all'?'已复制署名与作者详情。':'已复制全部作者姓名。');return;
    }
    if(act==='orcid')return io.openORCID(p?.creators[+b.dataset.index]?.orcid);
    if(act==='org-ref'){
      const el=$('[data-org="'+Number(b.dataset.ref)+'"]');
      if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'})}return;
    }
    if(act==='author-top'){$('.author-scroll').scrollTop=0;return}
    if(act==='open')return openPaper(id);
    if(act==='next'||act==='previous')return step(act==='next'?1:-1,false);
    if(act==='list-back'){$('#reader').classList.remove('detail-open');visibleMetrics();return}
    if(act==='filters'){filtersOpen=!filtersOpen;toolbar();visibleMetrics();return}
    if(act.startsWith('mode-'))return showMode(id,act.slice(5));
    if(act==='scope'){scope=id;f={};content(true);return}
    if(act==='new'||act==='query'||act==='rss')return editor(null,act==='rss'?'rss':'query');
    if(act==='example')return editor(null,'query',{term:examples[+id],name:b.textContent});
    if(act==='edit')return editor(source(),source().kind);
    if(act==='dismiss')return close();
    if(act==='exit')return io.hide();
    if(act==='sync-now'){
      const m=modalID,el=$('#sync-message');
      el.className='notice';el.textContent='正在检查个人文库的同步笔记…';
      try{
        await io.sync.run();
        if(m!==modalID)return;
        const state=io.sync.status();
        el.textContent=state.error||'已检查本机记录。云端传输由 Zotero 完成，进度请查看工具栏同步图标。';
      }catch(e){el.className='notice warn';el.textContent=e.message}
      return;
    }
    if(act==='settings')return settings();
    if(act==='config')return saveConfig();
    if(act==='mobile-nav')return $('#reader').classList.toggle('nav-open');
    if(act==='more')return loadMore();
    if(act==='get-key')return io.visit('https://www.easyscholar.cc/console/query');
    if(act==='policies')return io.visit('https://www.ncbi.nlm.nih.gov/home/about/policies/');
    if(act==='sf-key')return io.visit('https://cloud.siliconflow.cn/account/ak');
    if(act==='models'||act==='trial'){
      const key=$('#apikey').value.trim(),model=$('#model').value.trim(),m=modalID,el=$('#sf-result');
      if($('#clear-api').checked)throw Error('请取消勾选“清除密钥”后再测试。');
      el.className='notice';el.textContent=act==='models'?'正在连接硅基流动…':'正在翻译固定例句…';
      try{
        if(act==='models'){
          const choices=await api.models(key);
          if(m!==modalID)return;
          put($('#choices'),`<label class="field"><span>可用模型</span><select id="model-select">${option('','请选择模型',model)}${choices.map(v=>option(v,v,model)).join('')}</select></label>`);
          el.textContent='连接成功，读取 '+choices.length+' 个模型。'+(choices.includes(model)?'当前模型在列表中。':'请从列表选择一个可用模型。');
        }else{
          const sample='Median follow-up was 3.4 years.';
          const result=await api.translate({id:'test',title:sample,abstract:[]},{model},true,key);
          if(m!==modalID)return;
          el.textContent=sample+' → '+result.parts[0]+(result.changed?'（请核对数字）':'');
        }
      }catch(e){if(m===modalID){el.textContent=e.message;el.className='notice warn'}}
      return;
    }
    if(act==='auto'){
      if(!db.prefs.auto&&!await io.secret(api.providerID())){opened=active;await settings();if($('#auto')){$('#auto').checked=true;$('#apikey').focus()}return}
      db.prefs.auto=!db.prefs.auto;await persist();if(db.prefs.auto)opened=active;io.preferencesChanged();return;
    }
    if(act==='copy-term'||act==='copy-draft'){
      const t=act==='copy-term'?source().term:$('#term').value;
      if(!t)throw Error('当前没有可复制的检索式。');io.copy(t);toast('已复制完整检索式。');return;
    }
    if(act==='to-query'||act==='to-rss')return editor(draft.src,act.slice(3),fromEdit());
    if(act==='web'){
      const v=fromEdit();
      if(v.term&&C.pubURL(v.term)){io.visit(v.term);return}
      io.visit(v.term?C.searchURL(v.term,v.web):C.PUB);return;
    }
    if(act==='restore'){const h=draft.src.history[+id];return editor(draft.src,h.kind,h)}
    if(act==='paste'){
      const t=io.paste().trim();
      if(!C.pubURL(t))throw Error('剪贴板中没有有效的 PubMed 地址。');
      changeRSS(t);return preview();
    }
    if(act==='preview')return preview();
    if(act==='later'&&draft&&!draft.src){
      const v=fromEdit(),raw=C.input(draft.kind==='rss'?v.url:v.term);
      if(raw.kind!==draft.kind||raw.params?.length||draft.filters.length)throw Error('请检查订阅来源及筛选条件。');
      const spec=raw.kind==='rss'?{...v,kind:'rss',url:raw.url}:{kind:'query',term:raw.term,origin:'手动输入',web:C.searchURL(raw.term)};
      const s=C.saveSource(db,null,{spec,records:[],ids:[],warning:'已在本机保存，联网后请点击刷新。'},v.name);
      s.last=0;s.tried=0;await persist();scope=s.id;f={};close();content(true);return;
    }
    if(act==='copy-all'){
      if(!db.sources.length)throw Error('暂无订阅。');
      const text=db.sources.map(s=>[s.name,s.term||'（未记录原始检索式）',s.web,s.url].filter(Boolean).join('\n')).join('\n\n');
      io.copy(text);toast('已复制 '+db.sources.length+' 条订阅的名称、检索式和已记录的链接。');return;
    }
    if(act==='commit')return commit();
    if(act==='pause'){const src=draft.src;if(!db.sources.includes(src))throw Error('此订阅刚刚同步，请关闭后重新打开。');close();return toggleSource(src)}
    if(act==='remove')return askRemove(id?db.sources.find(s=>s.id===id):draft?.src);
    if(act==='keep-source')return dismissRemove();
    if(act==='confirm-remove')return confirmRemove(id);
    if(act==='reset'){f={};content(true);return}
    if(act==='refresh')return refreshAll();
    if(act==='readpage'){
      const a=visible.filter(x=>!db.read[x.id]);
      if(!a.length||!win.confirm('将当前筛选出的 '+a.length+' 篇文章全部标为已读？'))return;
      for(const item of a)db.read[item.id]=true;await persist();content();return;
    }
    if(act==='rank'&&p){failedRanks.delete(journalKey(p));toast('正在查询期刊指标…');return readMetric(p,true)}
    if(act==='redo')return showMode(id,modes.get(id)==='en'?db.prefs.mode||'stack':modes.get(id)||'zh',true);
    if(act==='align'){const el=b.closest('section').querySelector('.original');el.hidden=!el.hidden;return}
    if(act==='star'||act==='read'){
      const store=act==='star'?db.stars:db.read;
      if(store[id])delete store[id];else store[id]=true;
      await persist();
      content();return;
    }
    if(act==='pub')return io.visit(C.PUB+id+'/');
    if(act==='save')return chooseDestination(p);
    if(act==='confirm-save')return saveToFolder();
    if(act==='reload-paper'){
      const rec=(await api.details([id])).find(r=>r.id===id);if(!rec)throw Error('PubMed 暂未返回这篇文献。');
      if(!db.papers[id])return;
      rec.translation=db.papers[id].translation;
      if(!C.sameTranslation(rec))delete rec.translation;
      db.papers[id]=rec;await persist();content();if(id===opened)autoTranslate(id);return;
    }
  }
  function changeRSS(value){
    invalidate();$('#rssurl').value=value;
    if(value!==draft.base.url){$('#term').value='';draft.web='';draft.filters=[];draft.origin='';filterNote()}
  }
  function onClick(ev){
    const btn=ev.target.closest('[data-act]');
    if(!btn)return;
    if(btn.disabled||(removal&&!btn.closest('#unsubscribe')))return;
    ev.preventDefault();ev.stopPropagation();
    btn.disabled=true;
    run(btn).catch(error).finally(()=>btn.disabled=false);
  }
  function onChange(ev){
    const el=ev.target,k=el.dataset.filter;
    if(el.id==='source-interval'){intervalFields();return}
    if(bulk&&el.id==='batch-all'){
      for(const check of $$('#batch-list input:not(:disabled)')){
        check.checked=el.checked;
        const r=bulk.rows[Number(check.dataset.feed)];
        if(el.checked)bulk.checked.add(r.key);else bulk.checked.delete(r.key);
      }
      batchCount();return;
    }
    if(bulk&&el.dataset.feed!==undefined){
      const r=bulk.rows[Number(el.dataset.feed)];
      if(r&&!r.exists){if(el.checked)bulk.checked.add(r.key);else bulk.checked.delete(r.key)}
      batchCount();return;
    }
    if(el.name==='medreader-destination'&&destination&&el.checked){destination.key=el.value;selectedFolder();return}
    if(k){
      f[k]=el.value;
      if(k==='range'){
        f.since='';f.until='';
        if(+el.value){const d=new Date();d.setDate(d.getDate()-Number(el.value)+1);f.since=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}
      }
      content(true);
    }
    if(el.id==='clear-api'&&el.checked)$('#auto').checked=false;
    if(el.id==='model-select'&&el.value)$('#model').value=el.value;
    if(el.id==='existing'&&el.value!==''){const feed=io.feeds()[+el.value];if(feed){changeRSS(feed.url);$('#subname').value=feed.name;preview().catch(error)}}
  }
  function onInput(ev){
    const el=ev.target;
    if(scheduleDraft&&['source-minutes','source-limit'].includes(el.id)){intervalFields();return}
    if(bulk&&el.id==='batch-links'){batchRows();return}
    if(el.id==='dest-filter'){drawFolders();return}
    if(el.id==='term'&&draft){draft.origin='手动输入';invalidate()}
    if(el.id==='rssurl'&&draft)changeRSS(el.value);
    if(el.id==='auto')el.dataset.explicit='true';
    if(el.id==='apikey'){
      $('#choices').replaceChildren();$('#sf-result').textContent='';
      if(!el.dataset.configured&&!$('#auto').dataset.explicit)$('#auto').checked=!!el.value.trim();
    }
    if(el.id==='find'&&!ev.isComposing){
      const v=el.value,pos=el.selectionStart;win.clearTimeout(seedTimer);
      seedTimer=win.setTimeout(()=>{if(gone)return;f.text=v;content(true);$('#find').focus();$('#find').setSelectionRange(pos,pos)},210);
    }
  }
  function onKey(e){
    if(removal){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismissRemove()}
      if(e.key==='Tab'){
        e.preventDefault();
        const [keep,confirm]=$$('#unsubscribe button');
        (root.activeElement===keep?confirm:keep)?.focus();
      }
      return;
    }
    if(menuSource){
      if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();hideMenu(true);return}
      if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        const options=$$('#sub-menu button'),i=options.indexOf(root.activeElement);
        const next=e.key==='Home'?0:e.key==='End'?options.length-1:(i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
        e.preventDefault();e.stopPropagation();options[next]?.focus();return;
      }
      if(e.key!=='Enter'&&e.key!==' ')return;
    }
    if(e.shiftKey&&e.key==='F10'&&e.target.closest('.sub-row')){showMenu(e);return}
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      const box=$('#reader');
      if(!$('#overlay').hidden)close();
      else if(box.classList.contains('nav-open'))box.classList.remove('nav-open');
      else if(box.classList.contains('detail-open')&&box.clientWidth<=730)box.classList.remove('detail-open');
      else io.hide();
    }
    if($('#overlay').hidden&&!e.target.closest('input,textarea,select')&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
      if((['ArrowDown','ArrowUp'].includes(e.key)&&e.target.closest('#stream'))||['j','k'].includes(e.key)){
        e.preventDefault();e.stopPropagation();Promise.resolve(step(['ArrowDown','j'].includes(e.key)?1:-1)).catch(error);
      }
    }
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&draft){e.preventDefault();preview().catch(error)}
    if(e.key==='Tab'&&!$('#overlay').hidden){
      const nodes=$$('#overlay input,#overlay textarea,#overlay button,#overlay select,#overlay summary').filter(n=>n.getClientRects().length&&!n.disabled);
      const first=nodes[0],last=nodes[nodes.length-1];if(!first)return;
      if(e.shiftKey&&root.activeElement===first){last.focus();e.preventDefault()}else if(!e.shiftKey&&root.activeElement===last){first.focus();e.preventDefault()}
    }
  }
  function onScroll(){
    const box=$('#stream');
    if(box.scrollHeight-box.scrollTop-box.clientHeight<380)loadMore();
    visibleMetrics();
  }
  let seedTimer;
  const sheet=doc.createElementNS('http://www.w3.org/1999/xhtml','style');sheet.textContent=css;
  put(root,`<div id="reader" lang="zh-CN">
    <aside id="side"></aside><main><div id="toolbar"></div><div id="stream" tabindex="0"></div></main>
    <section id="right" aria-label="文献摘要"><div class="spread" id="article-tools"></div><div id="article-scroll" tabindex="0"></div></section><div id="sub-menu" role="menu" aria-label="订阅菜单" hidden></div><div id="overlay" hidden></div><div id="unsubscribe" hidden></div><div role="status" id="toast" hidden></div>
  </div>`);
  root.prepend(sheet);$('#reader').style.setProperty('--size',db.prefs.fontsize+'px');
  root.addEventListener('click',onClick);root.addEventListener('change',onChange);
  root.addEventListener('input',onInput);root.addEventListener('keydown',onKey);
  root.addEventListener('paste',e=>{
    if(e.target.id!=='rssurl')return;
    const d=draft;
    win.setTimeout(()=>{if(!gone&&d===draft&&$('#rssurl')?.value.trim())preview().catch(error)},60);
  });
  $('#stream').addEventListener('scroll',onScroll,{passive:true});
  const rail=$('#side');
  rail.addEventListener('contextmenu',showMenu,true);
  win.addEventListener('pointerdown',outsideMenu,true);
  rail.addEventListener('scroll',()=>hideMenu(),true);
  rail.addEventListener('dragstart',dragSource);
  rail.addEventListener('dragover',dragTarget);
  rail.addEventListener('drop',dragTarget);
  rail.addEventListener('dragend',dragEnd);
  content(true);
  listeners.add(translationUpdate);
  win.addEventListener('resize',visibleMetrics);
  return {reload:()=>{if(!gone)content()},preferences,destroy(){gone=true;listeners.delete(translationUpdate);win.removeEventListener('pointerdown',outsideMenu,true);win.removeEventListener('resize',visibleMetrics);[metricTimer,transTimer,toastTimer,seedTimer].forEach(n=>win.clearTimeout(n))}};
};
