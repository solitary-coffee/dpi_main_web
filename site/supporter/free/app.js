let session=null;
let currentChannel=null;
let loading=false;
let lockTimer=null;
let responseLockedUntil=0;
let canEdit=false;   // 編集できるのは Basic 以上の有料プラン（サーバーが一覧と一緒に返す目安。保存のたびにサーバーが契約を確認する）
let optionList=[];
let registeredIds=new Set();   // 選んだサーバーで、無料版に登録済みのチャンネル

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
 if(!response.ok){
  const error=new Error(response.status===404?'このページは、現在は開発者だけが利用できます。':(data.message || '操作に失敗しました。'));
  error.status=response.status;error.lockedUntil=data.lockedUntil;throw error;
 }
 return data;
}

function replaceOptions(select,items,placeholder,mark){
 select.replaceChildren();
 const first=document.createElement('option');first.value='';first.textContent=placeholder;select.append(first);
 for(const item of items){
  const option=document.createElement('option');option.value=String(item.id);
  option.textContent=String(item.name || item.id)+(mark&&mark.has(String(item.id))?'（無料版 登録済み）':'');
  select.append(option);
 }
}

// --- 配信項目（プルダウンで複数選択） ---
function selectedItems(){return [...$('free-items-list').querySelectorAll('input:checked')].map(input=>input.value);}

function updateToggleLabel(){
 const chosen=selectedItems();
 const button=$('free-items-toggle');
 if(!optionList.length){button.textContent='配信項目を選択（複数選択できます）';return;}
 button.textContent=chosen.length?`${chosen.length}件選択中：${chosen.join('、')}`:'配信項目を選択（複数選択できます）';
}

function setOpen(open){
 $('free-items-list').hidden=!open;
 $('free-items-toggle').setAttribute('aria-expanded',String(open));
}

function updateLock(){
 const lockedUntil=Math.max(Number(currentChannel?.freeRule?.lockedUntil || 0),responseLockedUntil);
 const seconds=Math.max(0,Math.ceil(lockedUntil-Date.now()/1000));
 $('lock-status').textContent=seconds?`ロック中です。解除まで残り${seconds}秒です。`:'';
 const selected=Boolean($('guild').value&&$('channel').value);
 $('view-only').hidden=canEdit||!currentChannel;
 $('free-items-toggle').disabled=!selected||!optionList.length;
 for(const input of $('free-items-list').querySelectorAll('input'))input.disabled=!canEdit||loading||seconds>0;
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
 optionList=Array.isArray(options)?options:[];
 const list=$('free-items-list');list.replaceChildren();
 const selected=new Set(Array.isArray(freeRule?.items)?freeRule.items:[]);   // 登録済みの項目は、最初から選ばれた状態にする
 for(const item of optionList){
  const label=document.createElement('label');
  const input=document.createElement('input');input.type='checkbox';input.value=String(item);input.checked=selected.has(item);
  input.addEventListener('change',()=>{updateToggleLabel();updateLock();});
  const text=document.createElement('span');text.textContent=String(item);
  label.append(input,text);list.append(label);
 }
 setOpen(false);
 updateToggleLabel();
 $('save').textContent=freeRule?'編集を保存':'新規登録';
}

// --- 有料プランの登録（閲覧のみ） ---
function paidRow(rule){
 const row=document.createElement('div');row.className='paid-rule';
 const name=document.createElement('strong');name.textContent=String(rule?.name || '（名前なし）');
 const detail=document.createElement('span');
 const parts=[rule?.type?`種類：${rule.type}`:'',rule?.conditionSummary?`条件：${rule.conditionSummary}`:'',rule?.deliveryFormat?`形式：${rule.deliveryFormat}`:'',rule?.deliveryTitle?`タイトル：${rule.deliveryTitle}`:''].filter(Boolean);
 detail.textContent=parts.join('　／　');
 row.append(name,detail);
 return row;
}

function renderPaidRules(paidRules){
 const container=$('paid-rules');container.replaceChildren();
 const rules=Array.isArray(paidRules)?paidRules:[];
 if(!rules.length){const empty=document.createElement('p');empty.textContent='有料プランの登録はありません。';container.append(empty);return;}
 for(const rule of rules)container.append(paidRow(rule));
}

// --- サーバー内の登録済みチャンネルの一覧（チャンネルを選ぶ前に出す） ---
function renderGuildOverview(channels){
 const section=$('guild-overview'),list=$('guild-list');list.replaceChildren();
 const rows=Array.isArray(channels)?channels:[];
 section.hidden=false;
 if(!rows.length){const empty=document.createElement('p');empty.textContent='このサーバーに、登録済みのチャンネルはありません。';list.append(empty);return;}
 for(const channel of rows){
  const card=document.createElement('div');card.className='guild-card';
  const title=document.createElement('h3');title.textContent=channel.name?`#${channel.name}`:`チャンネル ${channel.channelId}`;
  card.append(title);
  const tags=document.createElement('div');tags.className='tags';
  const items=Array.isArray(channel.freeRule?.items)?channel.freeRule.items:[];
  if(items.length){for(const item of items){const tag=document.createElement('span');tag.className='tag';tag.textContent=String(item);tags.append(tag);}}
  else{const none=document.createElement('span');none.textContent='無料版の登録はありません';tags.append(none);}
  card.append(tags);
  if(Array.isArray(channel.paidRules)&&channel.paidRules.length){
   const paid=document.createElement('p');paid.className='paid';
   paid.textContent='有料プラン：'+channel.paidRules.map(rule=>rule?.deliveryTitle?`${rule?.name || ''}（${rule.deliveryTitle}）`:String(rule?.name || '')).join('、');
   card.append(paid);
  }
  const open=document.createElement('button');open.type='button';open.className='secondary-btn';open.textContent='このチャンネルを開く';
  open.addEventListener('click',()=>{
   const select=$('channel');
   if([...select.options].some(option=>option.value===String(channel.channelId))){select.value=String(channel.channelId);$('reload').disabled=false;loadChannel();window.scrollTo({top:0,behavior:'smooth'});}
   else showStatus('このチャンネルは、あなたが管理できるチャンネルの一覧にありません。','error');
  });
  card.append(open);
  list.append(card);
 }
}

async function loadGuildOverview(){
 const guildId=$('guild').value;
 $('guild-overview').hidden=true;registeredIds=new Set();
 if(!guildId)return;
 try{
  const data=await api('/api/supporter/free/guild','POST',{guildId});
  canEdit=data.canEdit===true;
  const rows=Array.isArray(data.channels)?data.channels:[];
  registeredIds=new Set(rows.filter(row=>row.freeRule).map(row=>String(row.channelId)));
  renderGuildOverview(rows);
  return rows;
 }catch(error){showStatus(error.message,'error');}
}

async function loadChannel(){
 const guildId=$('guild').value,channelId=$('channel').value;
 if(!guildId||!channelId)return;
 loading=true;updateLock();showStatus('登録内容を読み込んでいます。');
 try{
  const data=await api('/api/supporter/free/list','POST',{guildId,channelId});
  currentChannel=data.channel || {channelId,freeRule:null,paidRules:[]};
  responseLockedUntil=0;
  canEdit=data.canEdit===true;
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
 $('guild-overview').hidden=true;
 if(!guildId)return;
 showStatus('チャンネルを読み込んでいます。');
 try{
  const [data]=await Promise.all([api(`/api/reuse/channels?guild_id=${encodeURIComponent(guildId)}`),loadGuildOverview()]);
  replaceOptions($('channel'),data.channels || [],'チャンネルを選択',registeredIds);$('channel').disabled=false;
  showStatus('チャンネルを選択してください。登録済みのチャンネルは、下の一覧にも表示しています。','success');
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
  loadGuildOverview();
 }catch(error){showStatus(operationError(error),'error');}
 finally{loading=false;updateLock();}
}

async function remove(){
 loading=true;updateLock();
 try{
  await api('/api/supporter/free/remove','POST',{guildId:$('guild').value,channelId:$('channel').value,expectedTime:currentChannel?.freeRule?.time ?? null});
  await loadChannel();showStatus('無料版の登録を削除しました。','success');
  loadGuildOverview();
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
$('reload').addEventListener('click',()=>{loadChannel();loadGuildOverview();});
$('save').addEventListener('click',save);
$('remove').addEventListener('click',remove);
$('free-items-toggle').addEventListener('click',()=>setOpen($('free-items-list').hidden));
document.addEventListener('click',event=>{if(!$('free-items-wrap').contains(event.target))setOpen(false);});
load();
