import { releaseOpen } from './release.js';
import { fetchGuildChannels, readJson } from './reuse.js';

const response = (data, status = 200) => Response.json(data, {
 status,
 headers: {'Cache-Control':'no-store'},
});
const snowflake = value => /^\d{17,20}$/.test(String(value || ''));

function sessionGuilds(session) {
 try {
  const guilds=Array.isArray(session?.guilds_json)?session.guilds_json:JSON.parse(session?.guilds_json || '[]');
  return Array.isArray(guilds)?guilds:[];
 } catch { return []; }
}

async function allowedInput(input, env, session) {
 const guildId=String(input?.guildId || '').trim();
 const channelId=String(input?.channelId || '').trim();
 if(!snowflake(guildId)||!snowflake(channelId))return {error:response({message:'サーバーまたはチャンネルの指定が正しくありません。'},400)};
 if(!sessionGuilds(session).some(guild=>String(guild?.id || '')===guildId))return {error:response({message:'このサーバーを管理する権限を確認できません。'},403)};
 const channels=await fetchGuildChannels(guildId,env);
 if(!channels.some(channel=>String(channel?.id || '')===channelId))return {error:response({message:'このチャンネルを管理する権限を確認できません。'},403)};
 return {guildId,channelId};
}

async function callFreeRules(env, payload) {
 if(!String(env.AWS_FREE_RULES_URL || '').trim()||!String(env.AWS_FREE_RULES_TOKEN || '').trim())return response({message:'無料版連携が未設定です。'},503);
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),20_000);
 try {
  const upstream=await fetch(env.AWS_FREE_RULES_URL,{
   method:'POST',
   headers:{Accept:'application/json','Content-Type':'application/json',Authorization:`Bearer ${env.AWS_FREE_RULES_TOKEN}`},
   body:JSON.stringify(payload),
   signal:controller.signal,
  });
  let data={};
  try { data=await upstream.json(); } catch { data={message:'無料版連携から正しい応答を受け取れませんでした。'}; }
  const status=[400,403,409,423].includes(upstream.status)?upstream.status:upstream.ok?200:502;
  if(!upstream.ok&&status===502)data={message:'無料版連携を利用できません。',...(typeof data.code==='string'?{code:data.code}:{})};
  return response(data,status);
 } catch(error) {
  if(error?.name==='AbortError')return response({message:'無料版連携がタイムアウトしました。'},504);
  return response({message:'無料版連携を利用できません。'},502);
 } finally { clearTimeout(timeout); }
}

export async function handleSupporterFreeApi(request, env, session, uid, access = {}) {
 if(request.method!=='POST')return response({message:'Method not allowed'},405);
 const path=new URL(request.url).pathname;
 if(!['/api/supporter/free/list','/api/supporter/free/guild','/api/supporter/free/save','/api/supporter/free/remove'].includes(path))return response({message:'この操作は利用できません。'},404);
 if(!String(env.AWS_FREE_RULES_URL || '').trim()||!String(env.AWS_FREE_RULES_TOKEN || '').trim())return response({message:'無料版連携が未設定です。'},503);
 const input=await readJson(request);
 if(path.endsWith('/guild')){   // チャンネルを選ぶ前に、このサーバーの登録済みのチャンネルと配信項目の一覧を返す
  const guildId=String(input?.guildId || '').trim();
  if(!snowflake(guildId))return response({message:'サーバーの指定が正しくありません。'},400);
  if(!sessionGuilds(session).some(guild=>String(guild?.id || '')===guildId))return response({message:'このサーバーを管理する権限がありません。'},403);
  const result=await callFreeRules(env,{action:'list_guild',actorId:uid,guildId});
  if(!result.ok)return result;
  const data=await result.json();
  const canEdit=typeof access.hint==='function'?await access.hint().catch(()=>false):false;
  return response({options:Array.isArray(data.options)?data.options:[],canEdit,channels:Array.isArray(data.channels)?data.channels:[]});
 }
 const allowed=await allowedInput(input,env,session);
 if(allowed.error)return allowed.error;
 const {guildId,channelId}=allowed;
 if(path.endsWith('/list')){
  const result=await callFreeRules(env,{action:'list',actorId:uid,channelIds:[channelId]});
  if(!result.ok)return result;
  const data=await result.json();
  const channel=Array.isArray(data.channels)?data.channels.find(item=>String(item?.channelId || '')===channelId):null;
  const canEdit=typeof access.hint==='function'?await access.hint().catch(()=>false):false;   // 画面の表示用の目安。書き込みは保存のたびに契約を確認する
  return response({options:Array.isArray(data.options)?data.options:[],canEdit,channel:channel || {channelId,freeRule:null,paidRules:[]}});
 }
 // 編集（登録・変更・削除）は Basic 以上の有料プラン（開発者は常に可）。閲覧だけの人には出さない
 const writable=typeof access.canEdit==='function'?await access.canEdit():false;
 if(!writable)return response({message:'無料版の登録の編集は、Basic 以上の有料プランで利用できます（いまは閲覧のみです）。'},403);
 const expectedTime=input.expectedTime ?? null;
 if(path.endsWith('/remove'))return callFreeRules(env,{action:'delete',actorId:uid,guildId,channelId,expectedTime,canWrite:true,releaseOpen:releaseOpen(env),developer:access.developer===true});
 if(!['register','update'].includes(input.mode))return response({message:'保存方法の指定が正しくありません。'},400);
 if(!Array.isArray(input.items)||input.items.some(item=>typeof item!=='string'||!item.trim()))return response({message:'配信項目の指定が正しくありません。'},400);
 const items=[...new Set(input.items.map(item=>item.trim()))];
 if(!items.length)return response({message:'配信項目を1つ以上選択してください。'},400);
 return callFreeRules(env,{action:input.mode,actorId:uid,guildId,channelId,items,expectedTime,canWrite:true,releaseOpen:releaseOpen(env),developer:access.developer===true});
}
