import test from 'node:test';
import assert from 'node:assert';
import { validateTemplate, allowedVariables } from '../site/supporter/message-template.js';
import { normalizeSupporterRules } from '../worker/supporter.js';

test('Message Template validation', async t => {
 await t.test('Valid text template', () => {
  const tpl = { format: 'text', content: 'test {magnitude}' };
  const res = validateTemplate(tpl, 'earthquake', { allowed: allowedVariables('earthquake') });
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

test('津波の変数は気象ルールと津波の一覧で使え、地震・EEW では使えない', async () => {
 const {validateTemplate, allowedVariables} = await import('../site/supporter/message-template.js');
 const tpl = {format: 'text', content: '{tsunami_grade} {tsunami_areas} {tsunami_max_height} {tsunami_arrival}'};
 assert.equal(validateTemplate(tpl, 'weather', {allowed: allowedVariables('weather')}).format, 'text');
 assert.throws(() => validateTemplate(tpl, 'eew', {allowed: allowedVariables('eew')}));
 assert.ok(allowedVariables('tsunami').includes('tsunami_arrival'));
 assert.equal(allowedVariables('weather').includes('tsunami'), false);
});

test('管理画面のカスタム契約の機能一覧は、Ultra の機能に「undefined以上」と出さない', async () => {
 const fs = await import('node:fs/promises');
 const app = await fs.readFile(new URL('../site/supporter-admin/app.js', import.meta.url), 'utf8');
 assert.match(app, /PLAN_TAG=\{[^}]*ultra:'Ultra'/);
});
