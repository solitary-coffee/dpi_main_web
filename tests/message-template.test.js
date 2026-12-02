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
