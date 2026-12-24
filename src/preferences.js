/* A native Zotero preferences pane. Passwords are only written from these inputs.
   No credential is ever copied back into the DOM or stored in Zotero preferences. */
var MedPreferences=function(io){
  'use strict';
  const {db,api,secret}=io,provider=api.providerID();
  const paneID='medreader-qk-pane';
  let closed=false;
  function mount(root){
    if(closed||root.id!=='mr-qk-prefs'||root.dataset.ready)return;
    root.dataset.ready='1';
    const q=id=>root.querySelector('#mr-'+id);
    const msg=(s,err=false)=>{q('result').textContent=s;q('result').dataset.error=err?'yes':'no'};
    const sf=q('sf'),easy=q('easy'),model=q('model'),list=q('list'),auto=q('auto');
    model.value=db.prefs.model;q('mode').value=db.prefs.mode||'stack';auto.checked=!!db.prefs.auto;
    q('parallel').checked=!!db.prefs.parallel;
    let configured=false,manual=false;
    async function state(){
      const enabled=!!await secret(provider);configured=enabled;
      sf.placeholder=enabled?'已配置，留空保留现有密钥':'输入硅基流动 API Key';
      easy.placeholder=await secret('scholar')?'已配置，留空保留现有密钥':'输入 EasyScholar Secret Key';
    }
    function bind(id,ev,cb){
      const el=q(id);
      el.addEventListener(ev,async()=>{
        if(closed)return;
        const btn=el.localName==='button';
        if(btn)el.disabled=true;
        try{await cb()}catch(e){msg(e.message||'设置操作失败，请重试。',true)}
        finally{if(btn)el.disabled=false}
      });
    }
    bind('sf','input',()=>{
      if(!manual&&!configured)auto.checked=!!sf.value.trim();
      list.hidden=true;list.replaceChildren();msg('');
    });
    bind('auto','change',()=>{manual=true});
    bind('clear-sf','change',()=>{if(q('clear-sf').checked)auto.checked=false});
    bind('list','change',()=>{if(list.value)model.value=list.value});
    bind('check','click',async()=>{
      if(q('clear-sf').checked)throw Error('请先取消勾选“清除密钥”。');
      msg('正在连接硅基流动…');
      const key=sf.value.trim(),models=await api.models(key);
      if(closed||key!==sf.value.trim())return;
      list.replaceChildren();
      for(const value of ['',...models]){
        const o=root.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml','option');
        o.value=value;o.textContent=value||'选择可用模型';list.appendChild(o);
      }
      list.value=models.includes(model.value)?model.value:'';list.hidden=false;
      msg('连接成功，有 '+models.length+' 个可用模型。');
    });
    bind('save','click',async()=>{
      const id=model.value.trim(),a=sf.value.trim(),b=easy.value.trim(),
        ca=q('clear-sf').checked,cb=q('clear-easy').checked;
      if(!id)throw Error('请输入模型 ID。');
      if((a&&ca)||(b&&cb))throw Error('请勿在输入新密钥时勾选清除同一项密钥。');
      if(/\s/.test(a)||/\s/.test(b))throw Error('请仅粘贴密钥本身，不需要 Bearer 前缀。');
      if(auto.checked&&(ca||(!a&&!await secret(provider))))throw Error('开启自动翻译前请先填写硅基流动 API Key。');
      if(a||ca)await secret(provider,ca?'':a);
      if(b||cb)await secret('scholar',cb?'':b);
      sf.value=easy.value='';q('clear-sf').checked=q('clear-easy').checked=false;
      Object.assign(db.prefs,{model:id,mode:q('mode').value,auto:auto.checked,parallel:q('parallel').checked});
      await io.persist();io.preferencesChanged();await state();
      msg('已保存到本机，阅读器已更新。');
    });
    state().catch(e=>msg(e.message,true));
  }
  const bridge={mount};
  async function install(){
    Zotero.MedReaderQKPrefs=bridge;
    await Zotero.PreferencePanes.register({pluginID:'medreader@qk.local',id:paneID,
      label:'MedReader',src:'preferences.xhtml',scripts:['preferences-pane.js'],image:'icon64.png',stylesheets:['preferences.css']});
  }
  function stop(){
    closed=true;
    if(Zotero.MedReaderQKPrefs===bridge)delete Zotero.MedReaderQKPrefs;
  }
  return {install,stop};
};
