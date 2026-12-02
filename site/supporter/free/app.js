let session=null;
let currentChannel=null;
let loading=false;
let lockTimer=null;
let responseLockedUntil=0;
let canEdit=false;   // 編集できるのは Basic 以上の有料プラン（サーバーが一覧と一緒に返す目安。保存のたびにサーバーが契約を確認する）

const $=id=>document.getElementById(id);

function showStatus(message,type='info'){
 const element=$('status');
 element.textContent=message;
 element.className=`form-status ${type}`;
}

async function api(path,method='GET',body){
 const response=await fetch(path,{
  method,
  headers:{Accept:'application/json','Content-Type':'application/json','x-reuse-csrf':session?.csrfToken || ''},
  credentials:'same-origin',
  cache:'no-store',
  body:body?JSON.stringify(body):undefined,
 });
 const data=await response.json().catch(()=>({message:'サーバーの応答を読み込めませんでした。'}));
 if(!response.ok){const error=new Error(data.message || '操作に失敗しました。');error.status=response.status;error.lockedUntil=data.lockedUntil;throw error;}
 return data;
}

function replaceOptions(select,items,placeholder){
 select.replaceChildren();
 const first=document.createElement('option');first.value='';first.textContent=placeholder;select.append(first);
 for(const item of items){const option=document.createElement('option');option.value=String(item.id);option.textContent=String(item.name || item.id);select.append(option);}
}

function selectedItems(){return [...$('free-items').querySelectorAll('input:checked')].map(input=>input.value);}

function updateLock(){
 const lockedUntil=Math.max(Number(currentChannel?.freeRule?.lockedUntil || 0),responseLockedUntil);
 const seconds=Math.max(0,Math.ceil(lockedUntil-Date.now()/1000));
 $('lock-status').textContent=seconds?`ロック中です。解除まで残り${seconds}秒です。`:'';
 const selected=Boolean($('guild').value&&$('channel').value);
 $('view-only').hidden=canEdit||!currentChannel;
 $('free-items').disabled=!canEdit||loading||!selected||seconds>0;
 $('save').disabled=!canEdit||loading||!selected||seconds>0||!selectedItems().length;
 $('remove').disabled=!canEdit||loading||!currentChannel?.freeRule||seconds>0;
 if(!seconds&&lockTimer){clearInterval(lockTimer);lockTimer=null;}
}

function startLockClock(){
 if(lockTimer)clearInterval(lockTimer);
 updateLock();
 if(Math.max(Number(currentChannel?.freeRule?.lockedUntil || 0),responseLockedUntil)>Date.now()/1000)lockTimer=setInterval(updateLock,1000);
}

function renderItems(options,freeRule){
 const fieldset=$('free-items');fieldset.replaceChildren();
 const legend=document.createElement('legend');legend.textContent='配信項目';fieldset.append(legend);
 const selected=new Set(Array.isArray(freeRule?.items)?freeRule.items:[]);
 if(!options.length){const empty=document.createElement('p');empty.textContent='選択できる配信項目がありません。';fieldset.append(empty);}
 for(const item of options){
  const label=document.createElement('label');
  const input=document.createElement('input');input.type='checkbox';input.value=String(item);input.checked=selected.has(item);input.addEventListener('change',updateLock);
  const text=document.createElement('span');text.textContent=String(item);
  label.append(input,text);fieldset.append(label);
 }
 $('save').textContent=freeRule?'編集を保存':'新規登録';
}

function renderPaidRules(paidRules){
 const container=$('paid-rules');container.replaceChildren();
 const groups=Array.isArray(paidRules)?paidRules:[];
 if(!groups.length){const empty=document.createElement('p');empty.textContent='有料プランの登録はありません。';container.append(empty);return;}
 for(const rule of groups){
  const items=Array.isArray(rule?.items)?rule.items:typeof rule==='string'?[rule]:[];
  for(const item of items){const row=document.createElement('p');row.textContent=String(item);container.append(row);}
 }
 if(!container.childElementCount){const empty=document.createElement('p');empty.textContent='有料プランの登録はありません。';container.append(empty);}
}

async function loadChannel(){
 const guildId=$('guild').value,channelId=$('channel').value;
 if(!guildId||!channelId)return;
 loading=true;updateLock();showStatus('登録内容を読み込んでいます。');
 try{
  const data=await api('/api/supporter/free/list','POST',{guildId,channelId});
  currentChannel=data.channel || {channelId,freeRule:null,paidRules:[]};
  canEdit=data.canEdit===true;
  responseLockedUntil=0;
  renderItems(Array.isArray(data.options)?data.options:[],currentChannel.freeRule);
  renderPaidRules(currentChannel.paidRules);
  showStatus('登録内容を読み込みました。','success');
 }catch(error){currentChannel=null;showStatus(error.message,'error');}
 finally{loading=false;startLockClock();}
}

async function loadChannels(){
 const guildId=$('guild').value;
 currentChannel=null;responseLockedUntil=0;replaceOptions($('channel'),[],'チャンネルを選択');$('channel').disabled=true;$('reload').disabled=true;
 renderItems([],null);renderPaidRules([]);updateLock();
 if(!guildId)return;
 showStatus('チャンネルを読み込んでいます。');
 try{
  const data=await api(`/api/reuse/channels?guild_id=${encodeURIComponent(guildId)}`);
  replaceOptions($('channel'),data.channels || [],'チャンネルを選択');$('channel').disabled=false;
  showStatus('チャンネルを選択してください。','success');
 }catch(error){showStatus(error.message,'error');}
}

function operationError(error){
 if(error.status===403)return error.message;   // 閲覧のみ（Basic 未満）などのサーバーの説明
 if(error.status===409)return '他で更新されました。再読み込みしてください';
 if(error.status===423&&error.lockedUntil){
  responseLockedUntil=Number(error.lockedUntil) || 0;startLockClock();
 }
 return error.message;
}

async function save(){
 loading=true;updateLock();
 try{
  await api('/api/supporter/free/save','POST',{guildId:$('guild').value,channelId:$('channel').value,items:selectedItems(),expectedTime:currentChannel?.freeRule?.time ?? null,mode:currentChannel?.freeRule?'update':'register'});
  await loadChannel();showStatus('無料版の登録内容を保存しました。','success');
 }catch(error){showStatus(operationError(error),'error');}
 finally{loading=false;updateLock();}
}

async function remove(){
 loading=true;updateLock();
 try{
  await api('/api/supporter/free/remove','POST',{guildId:$('guild').value,channelId:$('channel').value,expectedTime:currentChannel?.freeRule?.time ?? null});
  await loadChannel();showStatus('無料版の登録を削除しました。','success');
 }catch(error){showStatus(operationError(error),'error');}
 finally{loading=false;updateLock();}
}

async function load(){
 try{
  session=await api('/api/reuse/session');
  if(!session.authenticated){showStatus('Discordログインが必要です。','error');return;}
  replaceOptions($('guild'),session.guilds || [],'サーバーを選択');
  showStatus('サーバーを選択してください。');
 }catch(error){showStatus(error.message,'error');}
}

$('guild').addEventListener('change',loadChannels);
$('channel').addEventListener('change',()=>{$('reload').disabled=!$('channel').value;loadChannel();});
$('reload').addEventListener('click',loadChannel);
$('save').addEventListener('click',save);
$('remove').addEventListener('click',remove);
load();
