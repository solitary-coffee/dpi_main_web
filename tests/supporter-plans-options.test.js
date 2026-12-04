import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {IMAGE_OPTIONS, optionNeeded} from '../site/supporter/image-options.js';
import {PLAN_FEATURES} from '../site/supporter/plan-features.js';
import {imageOptionRows} from '../site/supporter/plans-comparison.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Ultraは比較表の全区分に準備中として表示し、購入導線を出さない', async () => {
 const [html, css] = await Promise.all([
  read('site/supporter/plans.html'),
  read('site/supporter/plans.css'),
 ]);
 const groupedTables = [...html.matchAll(/<table class="comparison-table comparison-table-grouped">([\s\S]*?)<\/table>/g)].map(match => match[1]);
 assert.equal(groupedTables.length, 2);
 for (const table of groupedTables) {
  assert.match(table, /<th scope="col">Ultra<\/th><th scope="col">カスタム<\/th>/);
  const rows = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(match => match[1]);
  for (const row of rows.filter(value => value.includes('<td>'))) {
   assert.equal((row.match(/<td>/g) || []).length, 5, row.slice(0, 80));
   assert.match(row, /<td>○<\/td><td>(?:○|契約による)<\/td>$/);
  }
 }
 assert.equal((html.match(/class="plan-soon"/g) || []).length, 1);
 assert.match(html, /Ultra <span class="plan-soon">（準備中）<\/span>/);
 assert.match(html, /現在は購入できません/);
 assert.doesNotMatch(html, /\?plan=ultra#billing/);
 assert.doesNotMatch(css, /plan-limits-table tr>:nth-child\(5\)\{display:none\}/);
 assert.ok(Object.entries(PLAN_FEATURES.pro).every(([name, enabled]) => !enabled || PLAN_FEATURES.ultra[name] === true));
});

test('追加オプションは容量定義と画像14種の定義から表示する', async () => {
 const [html, app, billing] = await Promise.all([
  read('site/supporter/plans.html'),
  read('site/supporter/app.js'),
  read('worker/supporter-billing.js'),
 ]);
 assert.match(html, /<h2 id="additional-options-title">追加オプション<\/h2>/);
 for (const text of ['チャンネル＋3', 'サーバー＋2', 'ルール＋3']) assert.ok(html.includes(text), text);
 assert.equal((html.match(/月額＋200円/g) || []).length, 3);
 assert.match(html, /Ultraはチャンネルとルールが無制限のため、サーバーのみ追加できます/);
 assert.match(app, /CHANNEL_PACK_OPTIONS=\[\[0,[^\]]+\],\[1,'＋3チャンネル \/ 月額＋200円'/);
 assert.match(app, /SERVER_PACK_OPTIONS=\[\[0,[^\]]+\],\[1,'＋2サーバー \/ 月額＋200円'/);
 assert.match(app, /RULE_PACK_OPTIONS=\[\[0,[^\]]+\],\[1,'＋3ルール \/ 月額＋200円'/);
 assert.match(billing, /monthly:definition\.yen\+200\*\(channelPacks\+serverPacks\+rulePacks\)/);
 assert.match(billing, /channels:definition\.channels\+3\*channelPacks,servers:definition\.servers\+2\*serverPacks,rules:definition\.rules\+3\*rulePacks/);

 const rows = imageOptionRows();
 assert.equal(rows.length, 14);
 assert.deepEqual(rows.map(({id, label, yen}) => ({id, label, yen})), IMAGE_OPTIONS.map(({id, label, yen}) => ({id, label, yen})));
 for (const row of rows) {
  assert.equal(row.yen % 100, 0, row.id);
  const option = IMAGE_OPTIONS.find(item => item.id === row.id);
  const needed = [
   ['Basic', PLAN_FEATURES.supporter],
   ['Plus', PLAN_FEATURES.plus],
   ['Pro', PLAN_FEATURES.pro],
  ].filter(([, features]) => optionNeeded(features, option)).map(([name]) => name);
  const expected = needed.length === 0 ? '追加不要' : needed.length === 3 ? 'Basic〜Pro' : needed.join('・');
  assert.equal(row.plans, expected, row.id);
 }
 assert.match(html, /<tbody id="image-options-body"><\/tbody>/);
 assert.doesNotMatch(html, /追加購入|追加画像配信/);
});
