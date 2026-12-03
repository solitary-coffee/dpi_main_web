import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedVariables,availableCollections,renderTemplatePreview,splitTemplatePreview,validateTemplate} from '../site/supporter/message-template.js';
import {normalizeSupporterRules} from '../worker/supporter.js';

const GUILD='11111111111111111',CHANNEL='22222222222222222';
const baseRule=(extra={})=>({name:'通知',guildId:GUILD,channelId:CHANNEL,type:'earthquake',detail:'hypocenter-intensity',details:['hypocenter-intensity'],...extra});

test('v2テンプレートは具体的な詳細と契約変数だけを受け付ける',()=>{
 const template={format:'text',content:'{epicenter} 最大震度{max_int}'};
 assert.equal(validateTemplate(template,'earthquake',{detail:'hypocenter-intensity'}).format,'text');
 assert.throws(()=>validateTemplate(template,'earthquake',{detail:'all'}),/すべての情報/u);
 assert.throws(()=>validateTemplate({format:'text',content:'{unknown}'},'earthquake',{detail:'hypocenter'}),/使用できない変数/u);
 assert.ok(allowedVariables('earthquake','hypocenter').includes('epicenter'));
 assert.equal(allowedVariables('eew','warning').includes('epicenter'),false);
 assert.deepEqual(availableCollections('earthquake','hypocenter-intensity'),['prefectures','areas','cities']);
 assert.deepEqual(availableCollections('earthquake','hypocenter'),[]);
});

test('ループ、日時書式、正規表現をv2制限で検証する',()=>{
 const valid={format:'text',content:'{origin_time|jp}\n{#each areas sep=、 max=20}{item.name}:{item.int}{/each}\n{epicenter|re(湾=>沖)}'};
 assert.equal(validateTemplate(valid,'earthquake',{detail:'hypocenter-intensity'}).content,valid.content);
 assert.throws(()=>validateTemplate({format:'text',content:'{#each areas max=20}{#each cities max=20}{#each areas max=1}{item.name}{/each}{/each}{/each}'},'earthquake',{detail:'hypocenter-intensity'}),/最大2階層/u);
 assert.throws(()=>validateTemplate({format:'text',content:'{#each areas max=501}{item.name}{/each}'},'earthquake',{detail:'hypocenter-intensity'}),/1〜500/u);
 assert.throws(()=>validateTemplate({format:'text',content:'{#each areas}{item.unknown}{/each}'},'earthquake',{detail:'hypocenter-intensity'}),/使用できない項目/u);
 for(const pattern of ['(?=湾)','(湾+)++','(湾)\\1'])assert.throws(()=>validateTemplate({format:'text',content:`{epicenter|re(${pattern}=>沖)}`},'earthquake',{detail:'hypocenter-intensity'}),/正規表現/u);
 const six=Array.from({length:6},()=>'{epicenter|re(湾=>沖)}').join('');
 assert.throws(()=>validateTemplate({format:'text',content:six},'earthquake',{detail:'hypocenter-intensity'}),/5個/u);
 assert.throws(()=>validateTemplate({format:'text',content:'a'.repeat(4001)},'earthquake',{detail:'hypocenter'}),/4000/u);
});

test('ピッカー用データとループ展開・分割プレビューは純関数で得られる',()=>{
 const preview=renderTemplatePreview('{origin_time|jp} {#each areas sep=、 max=20}{item.name}:{item.int}{/each}','earthquake','hypocenter-intensity');
 assert.match(preview,/12月2日 12時30分00秒/u);
 assert.match(preview,/静岡県伊豆:5弱、神奈川県西部:4/u);
 const split=splitTemplatePreview({format:'text',content:'あ'.repeat(2500)},'earthquake','hypocenter');
 assert.equal(split.count,2);assert.equal(split.parts[0].content.length,2000);assert.equal(split.parts[1].content.length,500);
});

test('Workerはdetail別templatesを検証して保持する',()=>{
 const templates={'hypocenter-intensity':{format:'text',content:'{epicenter}'}};
 assert.throws(()=>normalizeSupporterRules([baseRule({templates})],[{id:GUILD}],{messageTemplate:false}),/Ultra/u);
 const normalized=normalizeSupporterRules([baseRule({templates})],[{id:GUILD}],{messageTemplate:true});
 assert.equal(normalized[0].templates['hypocenter-intensity'].content,'{epicenter}');
 assert.throws(()=>normalizeSupporterRules([baseRule({templates:{all:{format:'text',content:'x'}}})],[{id:GUILD}],{messageTemplate:true}),/すべての情報/u);
 assert.throws(()=>normalizeSupporterRules([baseRule({templates:{hypocenter:{format:'text',content:'{epicenter}'}}})],[{id:GUILD}],{messageTemplate:true}),/選択していない詳細/u);
});

test('管理画面のカスタム契約の機能一覧は、Ultra の機能に「undefined以上」と出さない',async()=>{
 const fs=await import('node:fs/promises');const app=await fs.readFile(new URL('../site/supporter-admin/app.js',import.meta.url),'utf8');assert.match(app,/PLAN_TAG=\{[^}]*ultra:'Ultra'/u);
});

test('別タブ編集UIはv2ピッカー・Markdown・分割プレビューを備え、保存後にルールを保存する',async()=>{
 const fs=await import('node:fs/promises');const[app,editor,page,css]=await Promise.all(['supporter/app.js','supporter/message-template-app.js','supporter/message-template.html','supporter/message-template.css'].map(name=>fs.readFile(new URL('../site/'+name,import.meta.url),'utf8')));
 assert.match(app,/window\.open\('\/site\/supporter\/message-template\.html', '_blank'\)/u);
 assert.match(app,/rule\.templates = next\.templates[\s\S]*\$\('save'\)\.click\(\)/u);
 assert.match(app,/function onRuleTypeChanged\(rule\)[\s\S]*rule\.templates = \{\}/u);
 for(const id of ['info-type','info-detail','variable-buttons','loop-buttons','date-format','regex-insert','split-preview'])assert.match(page,new RegExp(`id="${id}"`,'u'));
 for(const markdown of ['bold','italic','underline','strike','code','spoiler','quote'])assert.match(page,new RegExp(`data-markdown="${markdown}"`,'u'));
 assert.match(page,/@everyone \/ @here \/ ユーザーメンション/u);
 assert.match(editor,/validateTemplate\(template,type,\{detail\}\)/u);
 assert.match(editor,/event\.origin!==window\.location\.origin\|\|event\.source!==window\.opener/u);
 assert.match(css,/\.discord \.embed\{[^}]*border-left:4px solid/u);
});
