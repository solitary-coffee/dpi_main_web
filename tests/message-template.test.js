import test from 'node:test';
import assert from 'node:assert';
import { validateTemplate, allowedVariables } from '../site/supporter/message-template.js';
import { normalizeSupporterRules } from '../worker/supporter.js';

test('Message Template validation', async t => {
 await t.test('Valid text template', () => {
  const tpl = { format: 'text', content: 'test {magnitude}' };
  const res = validateTemplate(tpl, 'earthquake', { allowed: allowedVariables('earthquake', 'hypocenter') });
  assert.strictEqual(res.format, 'text');
 });
 await t.test('Invalid variable', () => {
  const tpl = { format: 'text', content: 'test {invalid_var}' };
  assert.throws(() => validateTemplate(tpl, 'earthquake', { allowed: allowedVariables('earthquake') }));
 });
 await t.test('Invalid role ID', () => {
  const tpl = { format: 'text', content: 'x', roleMentions: ['123'] };
  assert.throws(() => validateTemplate(tpl, 'earthquake', { allowed: [] }));
 });
 await t.test('normalizeSupporterRules check permissions', () => {
  const rules = [{name:'1', guildId:'11111111111111111', channelId:'22222222222222222', type:'earthquake', template:{format:'text', content:'a'}}];
  const guilds = [{id:'11111111111111111'}];
  assert.throws(() => normalizeSupporterRules(rules, guilds, {messageTemplate: false}), /Ultra/);
  const normalized = normalizeSupporterRules(rules, guilds, {messageTemplate: true});
  assert.strictEqual(normalized[0].template.format, 'text');
 });
});

test('契約の種別・詳細ごとに変数を制限する', () => {
 const warning='{epicenter} {depth} {magnitude}';
 for(const name of ['epicenter','depth','magnitude'])assert.equal(allowedVariables('eew','warning').includes(name),false);
 assert.throws(()=>validateTemplate({format:'text',content:warning},'eew',{allowed:allowedVariables('eew','warning')}),/\{epicenter\}.*\{depth\}.*\{magnitude\}/u);
 assert.equal(validateTemplate({format:'text',content:warning},'eew',{allowed:allowedVariables('eew','forecast')}).format,'text');

 assert.ok(allowedVariables('tsunami','warning-advisory-forecast').includes('tsunami_grade'));
 assert.equal(allowedVariables('tsunami','tide-arrival').includes('tsunami_grade'),false);
 assert.ok(allowedVariables('tsunami','tide-arrival').includes('tsunami_high_tide'));
 assert.ok(allowedVariables('tsunami','offshore-observation').includes('tsunami_observation_height'));
 assert.equal(allowedVariables('tsunami','observation').includes('tsunami_areas'),false);
});

test('未知・詳細で使用不可の変数を全欄から列挙し、サーバー側も400で拒否する', () => {
 const template={format:'embed',content:'{unknown_body}',embed:{title:'{epicenter}',description:'{depth}',footer:'{magnitude}'}};
 let error;
 try{validateTemplate(template,'eew',{allowed:allowedVariables('eew','warning')});}catch(caught){error=caught;}
 assert.ok(error);
 for(const name of ['unknown_body','epicenter','depth','magnitude'])assert.match(error.message,new RegExp(`\\{${name}\\}`));
 const rule={name:'警報',guildId:'11111111111111111',channelId:'22222222222222222',type:'eew',detail:'warning',template};
 let serverError;
 try{normalizeSupporterRules([rule],[{id:rule.guildId}],{messageTemplate:true});}catch(caught){serverError=caught;}
 assert.ok(serverError);
 assert.equal(serverError.status,400);
 assert.match(serverError.message,/\{unknown_body\}/u);
 const forecast={...rule,detail:'forecast',template:{format:'text',content:'{epicenter} {depth} {magnitude}'}};
 assert.equal(normalizeSupporterRules([forecast],[{id:rule.guildId}],{messageTemplate:true})[0].template.format,'text');
 const tsunami={...rule,type:'tsunami',detail:'tide-arrival',template:{format:'text',content:'{tsunami_high_tide}'}};
 assert.equal(normalizeSupporterRules([tsunami],[{id:rule.guildId}],{messageTemplate:true})[0].detail,'tide-arrival');
});

test('管理画面のカスタム契約の機能一覧は、Ultra の機能に「undefined以上」と出さない', async () => {
 const fs = await import('node:fs/promises');
 const app = await fs.readFile(new URL('../site/supporter-admin/app.js', import.meta.url), 'utf8');
 assert.match(app, /PLAN_TAG=\{[^}]*ultra:'Ultra'/);
});

test('文面カスタム：ルール名の行に再取得と並べ、別タブで開き、反映後はそのまま保存する', async () => {
 const fs = await import('node:fs/promises');
 const [app, editor, page, css] = await Promise.all(['supporter/app.js', 'supporter/message-template-app.js', 'supporter/message-template.html', 'supporter/message-template.css']
  .map(name => fs.readFile(new URL('../site/' + name, import.meta.url), 'utf8')));
 // ルール名・チャンネル再取得・文面カスタムを同じ先頭行に置く
 assert.match(app, /field\(primaryRow, rule, 'name'[\s\S]*primaryRow\.append\(channelRefreshButton\(rule\)\);\s*const custom=templateButton\(rule\);if\(custom\)primaryRow\.append\(custom\)/u);
 assert.match(app, /\(!rule\.type \|\| TEMPLATE_TYPES\.includes\(rule\.type\)\) && !isImageType\(rule\.type\)/u);   // 種別が未選択でも出す
 assert.doesNotMatch(app, /actions\.append\(customBtn\)/u);
 // 別タブ（ウィンドウの大きさの指定なし）
 assert.match(app, /window\.open\('\/site\/supporter\/message-template\.html', '_blank'\)/u);
 // 反映してそのまま保存。ルール画面は要約だけ（入力欄なし）
 assert.match(app, /rule\.template = next\.template \|\| null;[\s\S]*\$\('save'\)\.click\(\)/u);
 assert.match(app, /function templateSummary\(template\)[\s\S]*ここでは編集できません/u);
 assert.doesNotMatch(app.slice(app.indexOf('function templateSummary'), app.indexOf('function openTemplateEditor')), /createElement\('(input|textarea|select)'\)/u);
 // 種類が変わると文面は解除（使える変数が変わる）
 assert.match(app, /function onRuleTypeChanged\(rule\)[\s\S]*rule\.template = null;/u);
 // 文面カスタムの画面：配信する情報をプルダウンで選ぶ、Discord風のプレビュー、保存は種類・詳細も返す
 assert.match(page, /id="info-type"/u);
 assert.match(page, /id="info-detail"/u);
 assert.match(page, /id="pv-embed"/u);
 assert.match(editor, /type: 'SAVE', template, ruleType: type, detail:/u);
 assert.match(app, /TEMPLATE_TYPES = \['earthquake', 'eew', 'tsunami', 'weather'\]/u);
 assert.match(editor, /allowedVariables\(type, detail\)/u);
 assert.match(editor, /event\.origin !== window\.location\.origin \|\| event\.source !== window\.opener/u);
 assert.match(css, /\.discord \.embed\{[^}]*border-left:4px solid/u);
});
