import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ADDON_PRICES, ensureAddonPrices } from '../scripts/stripe-live-addons.mjs';
import { liveSettingName, OPTIONAL_STRIPE_SETTINGS } from '../worker/supporter-billing.js';

test('Ultra と画像オプションの料金は 1,980 円・100 円（月次・税込）で、Worker の本番用設定名と一致する', async () => {
 assert.deepEqual(ADDON_PRICES.map(([name, , , yen]) => [name, yen]), [
  ['STRIPE_LIVE_PRICE_ULTRA', 1980], ['STRIPE_LIVE_PRICE_IMAGE_OPTION', 100]]);
 assert.deepEqual(OPTIONAL_STRIPE_SETTINGS.map(liveSettingName), ADDON_PRICES.map(([name]) => name));
 const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
 for (const [name] of ADDON_PRICES) assert.match(config, new RegExp(`"${name}"\\s*:\\s*"(?:price_[A-Za-z0-9]+)?"`), name);
});

test('料金の作成: 無ければ作り、同じ内容なら再利用し、違う内容なら止まる', async () => {
 const created = [];
 const stripe = async (method, path, params) => {
  if (method === 'GET') return {data: []};
  created.push(params);
  return {id: `price_${created.length}`};
 };
 const ids = await ensureAddonPrices(stripe, () => {});
 assert.deepEqual(Object.keys(ids), ADDON_PRICES.map(([name]) => name));
 assert.equal(created.length, 2);
 assert.equal(created[0].unit_amount, '1980');
 assert.equal(created[1].unit_amount, '100');
 assert.ok(created.every(p => p.currency === 'jpy' && p['recurring[interval]'] === 'month' && p.tax_behavior === 'inclusive'));
 const same = async method => method === 'GET' ? {data: ADDON_PRICES.map(([, lookup, , yen], i) => ({
  id: `old_${i}`, lookup_key: lookup, active: true, unit_amount: yen, currency: 'jpy',
  recurring: {interval: 'month', interval_count: 1, usage_type: 'licensed'}, tax_behavior: 'inclusive'}))} : assert.fail('作成してはいけません');
 assert.deepEqual(await ensureAddonPrices(same, () => {}), {STRIPE_LIVE_PRICE_ULTRA: 'old_0', STRIPE_LIVE_PRICE_IMAGE_OPTION: 'old_1'});
 const different = async method => method === 'GET' ? {data: [{id: 'x', lookup_key: ADDON_PRICES[0][1], active: true, unit_amount: 999,
  currency: 'jpy', recurring: {interval: 'month', usage_type: 'licensed'}, tax_behavior: 'inclusive'}]} : assert.fail('作成してはいけません');
 await assert.rejects(ensureAddonPrices(different, () => {}), /想定と違います/u);
});
