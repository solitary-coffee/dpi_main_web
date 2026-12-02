import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

import {handleSupporterFreeApi} from '../worker/supporter-free.js';

const UID='12345678901234567';
const GUILD_ID='22345678901234567';
const CHANNEL_ID='32345678901234567';
const OTHER_CHANNEL_ID='42345678901234567';
const LAMBDA_URL='https://lambda.example.test/free';
const session={discord_user_id:UID,guilds_json:JSON.stringify([{id:GUILD_ID,name:'管理サーバー'}])};
const env={AWS_FREE_RULES_URL:LAMBDA_URL,AWS_FREE_RULES_TOKEN:'test-token',DISCORD_BOT_TOKEN:'test-bot-token'};
const WRITER={developer:false,canEdit:async()=>true,hint:async()=>true};
const request=(path,body)=>new Request(`https://dpi-bot.com${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});

test('Lambda本文のactorIdは常にセッションのuidを使用する',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
 let lambdaBody=null,lambdaUrl='',authorization='';
 globalThis.fetch=async (url,init)=>{
  if(String(url).includes('discord.com'))return Response.json([{id:CHANNEL_ID,name:'通知',type:0,position:0}]);
  lambdaUrl=String(url);authorization=init.headers.Authorization;lambdaBody=JSON.parse(init.body);return Response.json({saved:true});
 };
 const response=await handleSupporterFreeApi(request('/api/supporter/free/save',{guildId:GUILD_ID,channelId:CHANNEL_ID,items:['地震情報'],expectedTime:null,mode:'register',actorId:'99999999999999999'}),env,session,UID,WRITER);
 assert.equal(response.status,200);
 assert.equal(lambdaBody.actorId,UID);
 assert.equal(lambdaBody.action,'register');
 assert.equal(Object.hasOwn(lambdaBody,'mode'),false);
 assert.equal(lambdaUrl,LAMBDA_URL);
 assert.equal(authorization,'Bearer test-token');
});

test('管理権限のないサーバーとチャンネルを拒否する',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
 let fetchCalls=0;
 globalThis.fetch=async url=>{fetchCalls+=1;if(String(url).includes('discord.com'))return Response.json([{id:CHANNEL_ID,name:'通知',type:0}]);throw new Error('Lambdaは呼ばない');};
 const guildResponse=await handleSupporterFreeApi(request('/api/supporter/free/list',{guildId:'52345678901234567',channelId:CHANNEL_ID}),env,session,UID);
 assert.equal(guildResponse.status,403);
 assert.equal(fetchCalls,0);
 const channelResponse=await handleSupporterFreeApi(request('/api/supporter/free/list',{guildId:GUILD_ID,channelId:OTHER_CHANNEL_ID}),env,session,UID);
 assert.equal(channelResponse.status,403);
 assert.equal(fetchCalls,1);
});

test('Lambdaの423応答はlockedUntilを保持する',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
 const lockedUntil=1_900_000_000;
 globalThis.fetch=async url=>String(url).includes('discord.com')?Response.json([{id:CHANNEL_ID,name:'通知',type:0}]):Response.json({message:'ロック中です。',lockedUntil},{status:423});
 const response=await handleSupporterFreeApi(request('/api/supporter/free/remove',{guildId:GUILD_ID,channelId:CHANNEL_ID,expectedTime:100}),env,session,UID,WRITER);
 assert.equal(response.status,423);
 assert.deepEqual(await response.json(),{message:'ロック中です。',lockedUntil});
});

test('Lambda設定がない場合は503を返す',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
 globalThis.fetch=async()=>assert.fail('外部通信は行わない');
 const response=await handleSupporterFreeApi(request('/api/supporter/free/list',{guildId:GUILD_ID,channelId:CHANNEL_ID}),{DISCORD_BOT_TOKEN:'test'},session,UID);
 assert.equal(response.status,503);
 assert.equal((await response.json()).message,'無料版連携が未設定です。');
});

test('無料版ページに注意文と有料画面リンクがある',async()=>{
 const html=await readFile(new URL('../site/supporter/free/index.html',import.meta.url),'utf8');
 assert.match(html,/同じ配信先をサイトとコマンドで短時間に続けて編集しないでください。競合した場合はコマンドの内容が優先され、サイトの編集は破棄されます。/u);
 assert.match(html,/編集・登録・削除の直後は最大5分間ロックされます（コマンドで編集した直後も同様）。反映には最大約1分かかります。/u);
 assert.match(html,/href="\/site\/supporter\/">有料プランのダッシュボードはこちら/u);
});

test('有料画面の無料版リンクは既定で非表示、ログインした人に出る',async()=>{
 const [html,script]=await Promise.all([readFile(new URL('../site/supporter/index.html',import.meta.url),'utf8'),readFile(new URL('../site/supporter/app.js',import.meta.url),'utf8')]);
 assert.match(html,/id="free-dashboard-link" hidden><a href="\/site\/supporter\/free\/">無料版ダッシュボードはこちら/u);
 assert.match(script,/\$\('user'\)\.textContent = session\.user\.username;\s*\$\('free-dashboard-link'\)\.hidden=false;/u);   // ログインした人は誰でも開ける（閲覧のみ）
});


test('閲覧のみの人は一覧を見られるが、保存・削除は403で、Lambdaを呼ばない',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
 const calls=[];
 globalThis.fetch=async (url,init)=>{
  if(String(url).includes('discord.com'))return Response.json([{id:CHANNEL_ID,name:'通知',type:0,position:0}]);
  calls.push(JSON.parse(init.body));return Response.json({options:['地震情報'],channels:[{channelId:CHANNEL_ID,freeRule:null,paidRules:[]}]});
 };
 const viewer={developer:false,hint:async()=>false,canEdit:async()=>false};
 const listed=await handleSupporterFreeApi(request('/api/supporter/free/list',{guildId:GUILD_ID,channelId:CHANNEL_ID}),env,session,UID,viewer);
 assert.equal(listed.status,200);
 assert.equal((await listed.json()).canEdit,false);
 const saved=await handleSupporterFreeApi(request('/api/supporter/free/save',{guildId:GUILD_ID,channelId:CHANNEL_ID,items:['地震情報'],expectedTime:null,mode:'register'}),env,session,UID,viewer);
 assert.equal(saved.status,403);
 assert.match((await saved.json()).message,/Basic 以上/u);
 const removed=await handleSupporterFreeApi(request('/api/supporter/free/remove',{guildId:GUILD_ID,channelId:CHANNEL_ID,expectedTime:1}),env,session,UID,viewer);
 assert.equal(removed.status,403);
 assert.deepEqual(calls.map(call=>call.action),['list']);   // 書き込みは Lambda まで届かない
});

test('編集できる人の保存には、Workerが canWrite を付けてLambdaへ渡す（クライアントの指定は無視）',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
 let body=null;
 globalThis.fetch=async (url,init)=>{
  if(String(url).includes('discord.com'))return Response.json([{id:CHANNEL_ID,name:'通知',type:0,position:0}]);
  body=JSON.parse(init.body);return Response.json({success:true});
 };
 const response=await handleSupporterFreeApi(request('/api/supporter/free/save',{guildId:GUILD_ID,channelId:CHANNEL_ID,items:['地震情報'],expectedTime:null,mode:'register',canWrite:false,developer:true}),env,session,UID,{developer:false,hint:async()=>true,canEdit:async()=>true});
 assert.equal(response.status,200);
 assert.equal(body.canWrite,true);
 assert.equal(body.developer,false);   // クライアントの developer は無視
});

test('無料版ページに、閲覧のみの案内がある',async()=>{
 const [html,script]=await Promise.all([readFile(new URL('../site/supporter/free/index.html',import.meta.url),'utf8'),readFile(new URL('../site/supporter/free/app.js',import.meta.url),'utf8')]);
 assert.match(html,/id="view-only"[^>]*hidden>いまは<strong>閲覧のみ<\/strong>です。無料版の登録の編集は、Basic 以上の有料プランで利用できます/u);
 assert.match(script,/\$\('save'\)\.disabled=!canEdit/u);
});
