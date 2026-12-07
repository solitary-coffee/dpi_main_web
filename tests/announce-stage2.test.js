import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRecipients,planOf,OFFICIAL_CHANNEL_ID} from '../worker/announce-recipients.js';
import {announceConfig,audienceReport,previewReport,handleAnnounceAdminRequest} from '../worker/announce-admin.js';
import {ADMIN_NOTICE_SLOT} from '../worker/announce-warnings.js';

const CH1='111111111111111111',CH2='222222222222222222',CH3='333333333333333333',G='999999999999999999';
const rule=(type,channelIds,extra={})=>({type,channelIds,guildId:G,...extra});
const paidRows=[
 {discord_user_id:'u1',billing_email:'A@example.com',customer_id:'c1',settings_json:JSON.stringify({rules:[rule('earthquake',[CH1]),rule('eew-map',[CH1,CH2])]})},
 {discord_user_id:'u2',billing_email:'',customer_id:'c2',settings_json:JSON.stringify({rules:[rule('eew',[CH3])]})},
 {discord_user_id:'u3',billing_email:'c@example.com',customer_id:'c3',settings_json:'壊れた'},
];
const planByCustomer=new Map([
 ['c1',[{planId:'pro',status:'active',recognizedPlan:true}]],
 ['c2',[{planId:'supporter',status:'active'},{planId:'ultra',status:'trialing'}]],
 ['c3',[{planId:'pro',status:'canceled'}]],
]);
const reuseRows=[{id:'r1',guild_id:G,guild_name:'S',channel_id:'444444444444444444',delivery_types:JSON.stringify(['地震情報',ADMIN_NOTICE_SLOT]),contact_email:'R@example.com'}];
const awsItems=[{serverId:G,channelId:'555555555555555555',deliveryTypes:['津波情報'],hasWebhook:true},{serverId:G,channelId:'666666666666666666',deliveryTypes:['x'],hasWebhook:false}];
const subscribers=[{email:'a@example.com'},{email:'s@example.com'}];
const built=()=>buildRecipients({paidRows,planByCustomer,reuseRows,awsItems,subscribers});

test('プランの決め方: 最上位を取り、解約済みは無し、カスタムは custom',()=>{
 assert.equal(planOf([{planId:'supporter',status:'active'},{planId:'ultra',status:'trialing'}]),'ultra');
 assert.equal(planOf([{planId:'pro',status:'canceled'}]),'');
 assert.equal(planOf([{planId:'',customId:'x',status:'active'}]),'custom');
 assert.equal(planOf(undefined),'');
});

test('受け手の組み立て: メール・チャンネル・無料枠・購読者・公式チャンネル',()=>{
 const r=built();
 const by=(id)=>r.find(x=>x.id===id);
 assert.deepEqual([by('mail:u1').plan,by('mail:u1').hasEmail,by('mail:u1').mailSubscribed],['pro',true,true]);
 assert.deepEqual(by('ch:u1:'+CH1).deliveryTypes,['earthquake']);
 assert.deepEqual(by('ch:u1:'+CH2).imageKinds,['eew-map']);
 assert.equal(by('ch:u1:'+CH1).imageKinds.includes('eew-map'),true);
 assert.equal(by('ch:u2:'+CH3).plan,'ultra');
 assert.equal(by('mail:u3').plan,'');
 assert.equal(r.filter(x=>x.id.startsWith('ch:u3')).length,0);
 const free=r.filter(x=>x.kind==='free_channel');
 assert.deepEqual(free.map(x=>x.channelId).sort(),['444444444444444444','555555555555555555']);
 assert.ok(by('free:444444444444444444').slots.includes(ADMIN_NOTICE_SLOT));
 assert.equal(by('reuse:r@example.com').kind,'reuse_user');
 assert.equal(r.filter(x=>x.kind==='subscriber').length,2);
 assert.equal(by('official').channelId,OFFICIAL_CHANNEL_ID);
});

const run=(filter,send)=>audienceReport({},{filter,send},{loadRecipients:async()=>({recipients:built(),notes:['ノート']})});
const f=(conds,op='and')=>({op:'and',groups:[{op,conditions:conds}]});

test('件数確認: 緊急地震速報（警報）の図を選んでいる利用者（メールと Discord それぞれ）',async()=>{
 const rep=await run(f([{field:'imageKind',values:['eew-map']},{field:'kind',values:['paid_user']}]));
 assert.equal(rep.summary.mail,1);
 assert.equal(rep.summary.discord,2);
 assert.equal(rep.summary.total,3);
 assert.equal(rep.warnings.requiresConfirm,true);
 assert.equal(rep.warnings.warnings[0].kind,'paid_user');
 assert.deepEqual(rep.notes,['ノート']);
 assert.equal(JSON.stringify(rep).includes('example.com'),false);
 assert.equal(JSON.stringify(rep).includes(CH1),false);
});
test('送らない選択: メールだけ・Discord だけ・両方なし',async()=>{
 const cond=f([{field:'kind',values:['paid_user']}]);
 const noMail=await run(cond,{mail:false,discord:true});
 assert.deepEqual([noMail.summary.mail,noMail.summary.discord],[0,3]);
 const noDiscord=await run(cond,{mail:true,discord:false});
 assert.deepEqual([noDiscord.summary.mail,noDiscord.summary.discord,noDiscord.warnings.requiresConfirm],[2,0,false]);
 assert.equal((await run(cond,{mail:false,discord:false})).summary.total,0);
});
test('警告: 無料配信枠は警告、管理者お知らせ枠を指定すれば警告しない、公式チャンネルは警告しない',async()=>{
 assert.equal((await run(f([{field:'kind',values:['free_channel']}]))).warnings.total,2);
 const via=await run(f([{field:'slot',values:[ADMIN_NOTICE_SLOT]}]));
 assert.equal(via.viaAdminSlot,true);
 assert.equal(via.summary.discord,1);
 assert.equal(via.warnings.requiresConfirm,false);
 assert.equal((await run(f([{field:'kind',values:['official_channel']}]))).warnings.requiresConfirm,false);
});
test('プランなし（該当なし）と「含まない」',async()=>{
 const none=await run(f([{field:'plan',values:['none']},{field:'kind',values:['paid_user']}]));
 assert.equal(none.count,1);   // u3 のメール（契約なし）
 const notFree=await run(f([{field:'kind',values:['free_channel','official_channel','subscriber','reuse_user'],negate:true}]));
 assert.equal(notFree.byKind.free_channel,undefined);
});
test('不正な条件は 400',async()=>{
 await assert.rejects(()=>run({op:'and',groups:[]}),e=>e.status===400);
});

test('プレビュー: 同じ文面でメールと Discord、ロール複数、未入力は missing',()=>{
 const p=previewReport({template:'maintenance',values:{実施日時:'12/6'},roles:['1538768646430793768','1538768792648163368']});
 assert.equal(p.missing.length,3);
 assert.equal(p.discord.view.mention.split(' ').length,2);
 assert.ok(p.mail.html.includes('<ul>'));
 assert.equal(previewReport({template:'notice',values:{内容:'a'},send:{mail:false}}).mail,undefined);
 assert.throws(()=>previewReport({template:'x'}),e=>e.status===400);
});
test('設定: テンプレート 8 種・ロール・配信枠',()=>{
 const c=announceConfig();
 assert.equal(c.templates.length,8);
 assert.equal(c.roles.length,3);
 assert.ok(c.slotOptions.some(s=>s.id===ADMIN_NOTICE_SLOT));
});

test('API: 認証が無ければ止まり、送信（fetch）は一切しない',async()=>{
 let fetched=0;const original=globalThis.fetch;globalThis.fetch=async()=>{fetched++;return new Response('{}')};
 try{
  const req=(path,method='GET',body)=>new Request('https://dpi-bot.com'+path,{method,headers:{origin:'https://dpi-bot.com','content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  const denied=await handleAnnounceAdminRequest(req('/site/mail-admin/api/announce/config'),{});
  assert.ok([403,503].includes(denied.status));
  const ok={authenticate:async()=>({email:'a@example.com'}),loadRecipients:async()=>({recipients:built(),notes:[]})};
  assert.equal((await handleAnnounceAdminRequest(req('/site/mail-admin/api/announce/config'),{},ok)).status,200);
  const r=await handleAnnounceAdminRequest(req('/site/mail-admin/api/announce/audience','POST',{filter:f([{field:'kind',values:['paid_user']}])}),{},ok);
  assert.equal((await r.json()).summary.total,5);
  const cross=new Request('https://dpi-bot.com/site/mail-admin/api/announce/preview',{method:'POST',headers:{origin:'https://evil.example'},body:'{}'});
  assert.equal((await handleAnnounceAdminRequest(cross,{},ok)).status,403);
  assert.equal((await handleAnnounceAdminRequest(req('/site/mail-admin/api/announce/nope'),{},ok)).status,404);
  assert.equal(await handleAnnounceAdminRequest(req('/api/other'),{},ok),null);
 } finally {globalThis.fetch=original}
 assert.equal(fetched,0);
});

import {readFile} from 'node:fs/promises';
test('画面: HTML 文字列を差し込まず、インラインのスクリプト・スタイルを使わず、送信ボタンは無効',async()=>{
 const html=await readFile(new URL('../site/mail-admin/announce/index.html',import.meta.url),'utf8');
 const script=await readFile(new URL('../site/mail-admin/announce/script.js',import.meta.url),'utf8');
 assert.doesNotMatch(script,/innerHTML|insertAdjacentHTML|document\.write|eval\(/u);
 assert.doesNotMatch(html,/<script(?![^>]*\bsrc=)[^>]*>|\sstyle=|\son[a-z]+=/u);
 assert.match(html,/id="send-button"[^>]* disabled/u);
 assert.match(html,/sandbox=""/u);
 assert.doesNotMatch(script,/method:\s*'(PUT|DELETE)'/u);
});
test('経路: index.js は統合お知らせの API を newsletter より先に処理する',async()=>{
 const index=await readFile(new URL('../worker/index.js',import.meta.url),'utf8');
 assert.ok(index.indexOf('handleAnnounceAdminRequest(request, env)')>0);
 assert.ok(index.indexOf('handleAnnounceAdminRequest(request, env)')<index.indexOf('handleNewsletterRequest(request, env, ctx)'));
});
