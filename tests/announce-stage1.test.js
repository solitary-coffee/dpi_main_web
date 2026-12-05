import test from 'node:test';
import assert from 'node:assert/strict';
import {validateFilter,matchesFilter,selectRecipients} from '../worker/announce-audience.js';
import {channelWarnings,warningKind,ADMIN_NOTICE_SLOT} from '../worker/announce-warnings.js';
import {TEMPLATES,fillTemplate,normalizeRoles,toDiscordPayload,toMail,markdownToHtml,OFFICIAL_ROLES} from '../worker/announce-content.js';

const R=[
 {id:'a',kind:'paid_user',plan:'pro',deliveryTypes:['eew','quake'],imageKinds:['eew_warning','quake_map'],guildId:'1'},
 {id:'b',kind:'paid_user',plan:'supporter',deliveryTypes:['quake'],imageKinds:['quake_map'],guildId:'2'},
 {id:'c',kind:'paid_user',plan:'ultra',deliveryTypes:['eew'],imageKinds:['eew_warning'],guildId:'3'},
 {id:'d',kind:'custom_user',plan:'custom',deliveryTypes:['eew'],imageKinds:[],guildId:'4'},
 {id:'e',kind:'free_channel',slots:['地震情報'],deliveryTypes:['quake'],guildId:'5'},
 {id:'f',kind:'free_channel',slots:[ADMIN_NOTICE_SLOT],guildId:'6'},
 {id:'g',kind:'official_channel',guildId:'7'},
];
const ids=(filter)=>selectRecipients(filter,R).recipients.map(r=>r.id);
const cond=(field,values,match)=>({field,values,match});

test('緊急地震速報（警報）の図を選んでいる利用者（単一条件）',()=>{
 assert.deepEqual(ids({op:'and',groups:[{op:'and',conditions:[cond('imageKind',['eew_warning'])]}]}),['a','c']);
});
test('AND: 図の種類 かつ Pro か Ultra',()=>{
 assert.deepEqual(ids({op:'and',groups:[{op:'and',conditions:[cond('imageKind',['eew_warning']),cond('plan',['ultra'])]}]}),['c']);
});
test('OR: Basic または Ultra',()=>{
 assert.deepEqual(ids({op:'and',groups:[{op:'or',conditions:[cond('plan',['supporter']),cond('plan',['ultra'])]}]}),['b','c']);
});
test('配列の項目は any（どれか）と all（すべて）を選べる',()=>{
 assert.deepEqual(ids({op:'and',groups:[{op:'and',conditions:[cond('deliveryType',['eew','quake'],'any'),cond('kind',['paid_user'])]}]}),['a','b','c']);
 assert.deepEqual(ids({op:'and',groups:[{op:'and',conditions:[cond('deliveryType',['eew','quake'],'all')]}]}),['a']);
});
test('グループ同士の OR（有料の Pro か 無料枠）',()=>{
 const filter={op:'or',groups:[{op:'and',conditions:[cond('kind',['paid_user']),cond('plan',['pro'])]},{op:'and',conditions:[cond('kind',['free_channel'])]}]};
 assert.deepEqual(ids(filter),['a','e','f']);
});
test('値の無い受け手は条件に合わない（空の画像種別など）',()=>{
 assert.deepEqual(ids({op:'and',groups:[{op:'and',conditions:[cond('imageKind',['eew_warning'])]}]}).includes('d'),false);
});
test('不正な条件は検証で止める',()=>{
 for(const bad of [null,{},{op:'x',groups:[]},{op:'and',groups:[{op:'and',conditions:[]}]},
  {op:'and',groups:[{op:'and',conditions:[cond('nope',['a'])]}]},
  {op:'and',groups:[{op:'and',conditions:[cond('plan',['gold'])]}]},
  {op:'and',groups:[{op:'and',conditions:[cond('plan',[])]}]}]){
  assert.equal(validateFilter(bad).ok,false);
 }
 const many={op:'and',groups:Array.from({length:3},()=>({op:'and',conditions:Array.from({length:5},()=>cond('plan',['pro']))}))};
 assert.equal(validateFilter(many).ok,false);
});
test('見本は個人を特定する値（メール・チャンネル ID）を含まない',()=>{
 const result=selectRecipients({op:'and',groups:[{op:'and',conditions:[cond('kind',['paid_user'])]}]},R);
 assert.equal(result.count,3);
 for(const s of result.sample)assert.deepEqual(Object.keys(s).sort(),['guildId','kind','plan','slot']);
});

test('警告: 有料・カスタム・無料枠のチャンネルは警告、管理者お知らせ枠と公式チャンネルは対象外',()=>{
 assert.equal(warningKind(R[0]),'paid_user');
 assert.equal(warningKind(R[3]),'custom_user');
 assert.equal(warningKind(R[4]),'free_channel');
 assert.equal(warningKind(R[5]),null);
 assert.equal(warningKind(R[6]),null);
 const w=channelWarnings(R);
 assert.equal(w.requiresConfirm,true);
 assert.equal(w.total,5);
 assert.deepEqual(w.warnings.map(x=>x.kind),['paid_user','custom_user','free_channel']);
 assert.equal(channelWarnings([R[5],R[6]]).requiresConfirm,false);
 assert.equal(channelWarnings([]).requiresConfirm,false);
});

test('ロール: 複数指定・重複と不正な値の除外・上限',()=>{
 const ok=normalizeRoles(['1538768646430793768','1538768792648163368','1538768646430793768','abc']);
 assert.deepEqual(ok.roles,['1538768646430793768','1538768792648163368']);
 assert.equal(ok.ignored,2);
 assert.equal(ok.mention,'<@&1538768646430793768> <@&1538768792648163368>');
 assert.deepEqual(ok.allowedMentions,{parse:[],roles:ok.roles});
 assert.equal(normalizeRoles(Array.from({length:11},(_,i)=>'1000000000000000'+String(i).padStart(2,'0'))).ok,false);
 assert.equal(normalizeRoles(undefined).roles.length,0);
});

test('テンプレート: 8 種類、欄がすべて本文に入り、未入力は missing に出る',()=>{
 assert.deepEqual(Object.keys(TEMPLATES),['maintenance','update','incident','resolved','credit','plan','policy','notice']);
 for(const [id,t] of Object.entries(TEMPLATES)){
  for(const f of t.fields)assert.ok(t.body.includes(`{{${f}}}`),`${id}:${f}`);
  assert.equal([...t.body.matchAll(/\{\{([^}]+)\}\}/g)].every(m=>t.fields.includes(m[1])),true);
  if(t.suggestedRole)assert.ok(OFFICIAL_ROLES[t.suggestedRole]);
 }
 const empty=fillTemplate('maintenance',{});
 assert.equal(empty.missing.length,4);
 const full=fillTemplate('maintenance',{実施日時:'12/6 2:00',対象サービス:'配信',影響範囲:'なし',作業内容:'更新'});
 assert.deepEqual(full.missing,[]);
 assert.equal(fillTemplate('nope').ok,false);
});

test('同じ文面: Discord の embed とメールが同じ件名・同じ本文の元になる',()=>{
 const c=fillTemplate('incident',{発生日時:'1',対象サービス:'2',影響範囲:'3',現在の状況:'4',次回更新予定:'5'});
 const d=toDiscordPayload(c,{roles:['1538768646430793768']});
 const m=toMail(c);
 assert.equal(d.ok,true);
 assert.equal(d.payload.embeds[0].title,m.subject);
 assert.equal(d.payload.embeds[0].description,c.body);
 assert.equal(d.payload.content,'<@&1538768646430793768>');
 assert.deepEqual(d.payload.allowed_mentions.parse,[]);
 for(const word of ['発生日時','現在の状況'])assert.ok(m.text.includes(word)&&d.payload.embeds[0].description.includes(word));
 assert.ok(m.html.includes('<ul>')&&m.html.includes('<blockquote>'));
});

test('メールの HTML は本文を無害化し、https 以外のリンクを出さない',()=>{
 const html=markdownToHtml('<script>alert(1)</script>\n[x](javascript:alert(1))\n[ok](https://dpi-bot.com/)');
 assert.ok(!html.includes('<script>'));
 assert.ok(!/href="javascript/.test(html));
 assert.ok(html.includes('<a href="https://dpi-bot.com/">ok</a>'));
});

import {sendSummary} from '../worker/announce-audience.js';
import {buildPreview} from '../worker/announce-content.js';

test('「含まない」条件: 無料配信枠は送らない、プランなし（該当なし）も選べる',()=>{
 const exceptFree={op:'and',groups:[{op:'and',conditions:[{field:'kind',values:['free_channel'],negate:true}]}]};
 assert.deepEqual(ids(exceptFree),['a','b','c','d','g']);
 const noPlan={op:'and',groups:[{op:'and',conditions:[{field:'plan',values:['none']}]}]};
 assert.deepEqual(ids(noPlan),['e','f','g']);
 const paidOnly={op:'and',groups:[{op:'and',conditions:[{field:'plan',values:['none'],negate:true}]}]};
 assert.deepEqual(ids(paidOnly),['a','b','c','d']);
});

test('送信前のまとめ: メール・Discord それぞれの件数と合計、送らない選択',()=>{
 const rs=[
  {id:'u1',kind:'paid_user',hasEmail:true,channelId:'111'},
  {id:'u2',kind:'paid_user',hasEmail:true,channelId:'111'},
  {id:'u3',kind:'custom_user',hasEmail:false,channelId:'222'},
  {id:'u4',kind:'free_channel',hasEmail:false,channelId:'333'},
 ];
 const both=sendSummary(rs);
 assert.deepEqual([both.mail,both.discord,both.total,both.recipients],[2,3,5,4]);
 assert.deepEqual(both.byKind.paid_user,{recipients:2,mail:2,discord:2});
 const mailOff=sendSummary(rs,{mail:false,discord:true});
 assert.deepEqual([mailOff.mail,mailOff.discord,mailOff.total,mailOff.send.mail],[0,3,3,false]);
 const discordOff=sendSummary(rs,{mail:true,discord:false});
 assert.deepEqual([discordOff.mail,discordOff.discord,discordOff.total],[2,0,2]);
 assert.equal(sendSummary(rs,{mail:false,discord:false}).total,0);
 assert.equal(sendSummary([]).total,0);
});

test('プレビュー: メールと Discord を別々に出し、送らない側は出さない',()=>{
 const c=fillTemplate('notice',{内容:'テスト'});
 const both=buildPreview(c,{roles:['1538768646430793768']});
 assert.ok(both.mail.htmlDocument.includes('<h2>お知らせ</h2>'));
 assert.equal(both.discord.view.mention,'<@&1538768646430793768>');
 assert.equal(both.discord.view.title,both.mail.subject);
 assert.equal(buildPreview(c,{send:{mail:false,discord:true}}).mail,undefined);
 assert.equal(buildPreview(c,{send:{mail:true,discord:false}}).discord,undefined);
 assert.equal(buildPreview(c,{roles:Array.from({length:11},(_,i)=>'1000000000000000'+String(i).padStart(2,'0'))}).ok,false);
});

import {filterTargetsAdminSlot} from '../worker/announce-audience.js';
test('管理者お知らせ枠を指定した送信では、その枠を持つ無料配信枠チャンネルを警告しない',()=>{
 const both={id:'x',kind:'free_channel',slots:['地震情報',ADMIN_NOTICE_SLOT]};
 assert.equal(warningKind(both),'free_channel');
 assert.equal(warningKind(both,{viaAdminSlot:true}),null);
 assert.equal(warningKind({id:'y',kind:'free_channel',slots:['地震情報']},{viaAdminSlot:true}),'free_channel');
 const via=validateFilter({op:'and',groups:[{op:'and',conditions:[{field:'slot',values:[ADMIN_NOTICE_SLOT]}]}]}).filter;
 assert.equal(filterTargetsAdminSlot(via,ADMIN_NOTICE_SLOT),true);
 const not=validateFilter({op:'and',groups:[{op:'and',conditions:[{field:'slot',values:[ADMIN_NOTICE_SLOT],negate:true}]}]}).filter;
 assert.equal(filterTargetsAdminSlot(not,ADMIN_NOTICE_SLOT),false);
 const orMixed=validateFilter({op:'or',groups:[{op:'and',conditions:[{field:'slot',values:[ADMIN_NOTICE_SLOT]}]},{op:'and',conditions:[{field:'kind',values:['free_channel']}]}]}).filter;
 assert.equal(filterTargetsAdminSlot(orMixed,ADMIN_NOTICE_SLOT),false);
});
