import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {IMAGE_OPTIONS, optionNeeded} from '../site/supporter/image-options.js';
import {PLAN_FEATURES} from '../site/supporter/plan-features.js';
import {imageOptionRows} from '../site/supporter/plans-comparison.js';
import {handleSupporterRequest} from '../worker/supporter.js';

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
   if(row.includes('（準備中）')){assert.match(row, /(?:<td>—<\/td>){5}$/);continue;}
   assert.match(row, /<td>○<\/td><td>(?:○|契約による)<\/td>$/);
  }
 }
 assert.equal((html.match(/class="plan-soon"/g) || []).length, 1);
 assert.match(html, /data-release="before" class="plan-unavailable">現在は購入できません/);
 assert.match(html, /data-release="after" href="\/site\/supporter\/\?plan=ultra#billing"/);
 assert.match(html, /\?plan=ultra#billing/);
 assert.doesNotMatch(css, /plan-limits-table tr>:nth-child\(5\)\{display:none\}/);
 assert.ok(Object.entries(PLAN_FEATURES.pro).every(([name, enabled]) => !enabled || PLAN_FEATURES.ultra[name] === true));
});

test('追加オプションは容量定義とBasicに含まれない画像の定義から表示する', async () => {
 const [html, app, billing, worker] = await Promise.all([
  read('site/supporter/plans.html'),
  read('site/supporter/app.js'),
  read('worker/supporter-billing.js'),
  read('worker/supporter.js'),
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
 const basicOptions = IMAGE_OPTIONS.filter(option => optionNeeded(PLAN_FEATURES.supporter, option));
 assert.deepEqual(rows, basicOptions.map(({id, label, yen}) => ({id, label, yen})));
 assert.equal(rows.some(row => ['eew-map', 'tsunami-map'].includes(row.id)), false);
 for (const row of rows) {
  assert.equal(row.yen % 100, 0, row.id);
 }
 assert.match(html, /<tbody id="image-options-body"><\/tbody>/);
 assert.doesNotMatch(html, /追加が必要なプラン/);
 assert.match(html, /<thead><tr><th scope="col">画像名<\/th><th scope="col">月額（税込）<\/th><\/tr><\/thead>/);
 assert.match(app, /basicImageOptions=IMAGE_OPTIONS\.filter\(option=>optionNeeded\(PLAN_FEATURES\.supporter,option\)\)/);
 assert.match(worker, /IMAGE_OPTIONS\.filter\(option=>optionNeeded\(PLAN_FEATURES\.supporter,option\)\)/);
 assert.doesNotMatch(html, /追加購入|追加画像配信/);
});

test('上位プランに含まれる選択済み画像は画面で警告し、申込みと変更を止める', async () => {
 const app = await read('site/supporter/app.js');
 assert.match(app, /このプランに含まれているため、オプションから外してください。/);
 assert.match(app, /hasIncludedImageOption \|\|=/);
 assert.match(app, /checkoutButton\.disabled=hasIncludedImageOption/);
 assert.match(app, /updateButton\.disabled=hasIncludedImageOption/);
 assert.doesNotMatch(app, /if\(included\)input\.checked=false/);
});

test('公開プランAPIの画像オプション一覧にもBasicで有効な画像を載せない', async () => {
 const response = await handleSupporterRequest(new Request('https://dpi-bot.com/api/supporter/plans'), {SUPPORTER_PREVIEW_OPEN:'true'});
 assert.equal(response.status, 200);
 const ids = (await response.json()).imageOptions.items.map(item => item.id);
 assert.equal(ids.includes('eew-map'), false);
 assert.equal(ids.includes('tsunami-map'), false);
});
