import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVENT_ARTICLES, adventArticle, handleAdventMeta, renderAdventHead } from '../worker/advent-meta.js';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../advent/index.html', import.meta.url), 'utf8');

test('積層灯の記事は、記事のタイトルと大きな画像のカードになる', () => {
  const out = renderAdventHead(html, '20261202_sub');
  assert.match(out, /<title>LAN対応の積層灯が高すぎたので/);
  assert.match(out, /<meta property="og:title" content="LAN対応の積層灯/);
  assert.match(out, /<meta property="og:image" content="https:\/\/dpi-bot\.com\/img\/advent2026_sub_og\.png">/);
  assert.match(out, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(out, /<meta property="twitter:image" content="https:\/\/dpi-bot\.com\/img\/advent2026_sub_og\.png">/);
  assert.match(out, /<meta property="og:url" content="https:\/\/dpi-bot\.com\/advent\/\?id=20261202_sub">/);
  assert.equal((out.match(/property="og:title"/g) || []).length, 1);
  assert.ok(out.indexOf('og:description') < out.indexOf('</head>'));
});
test('配信系統の記事（第1枠）は、記事のタイトルと構成図のカードになる', () => {
  const out = renderAdventHead(html, '20261201_main');
  assert.match(out, /<title>Discordへの高速配信と冗長性の両立化/);
  assert.match(out, /<meta property="og:image" content="https:\/\/dpi-bot\.com\/img\/advent2026_main_architecture\.png">/);
  assert.match(out, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(out, /<meta property="og:url" content="https:\/\/dpi-bot\.com\/advent\/\?id=20261201_main">/);
});
test('一覧にない ID・不正な ID は、そのまま（非公開の記事の情報も出さない）', () => {
  for (const id of ['20271201_main', 'x', '', null, '__proto__', 'constructor', '<script>']) {
    assert.equal(adventArticle(id), null, String(id));
    assert.equal(renderAdventHead(html, id), html);
  }
  assert.equal(Object.keys(ADVENT_ARTICLES).includes('20271201_main'), false);
});
test('値の中の引用符・山括弧はエスケープされる', () => {
  const out = renderAdventHead(html, 'x', {title: 'a"b<c>', description: 'd', image: 'https://e/f.png', card: 'summary'});
  assert.ok(out.includes('content="a&quot;b&lt;c&gt;"'));
  assert.ok(!out.includes('a"b<c>'));
});
test('Worker: 対象の URL だけ差し替え、ほかは素通り', async () => {
  const calls = [];
  const env = {ASSETS: {fetch: async request => { calls.push(request.url); return new Response(html, {headers: {'content-type': 'text/html; charset=utf-8'}}); }}};
  const hit = await handleAdventMeta(new Request('https://dpi-bot.com/advent/?id=20261202_sub'), env);
  assert.match(await hit.text(), /summary_large_image/);
  assert.equal(await handleAdventMeta(new Request('https://dpi-bot.com/advent/?id=20271201_main'), env), null);
  assert.equal(await handleAdventMeta(new Request('https://dpi-bot.com/advent/'), env), null);
  assert.equal(await handleAdventMeta(new Request('https://dpi-bot.com/advent/?id=20261202_sub', {method: 'POST'}), env), null);
  assert.equal(await handleAdventMeta(new Request('https://dpi-bot.com/site/?id=20261202_sub'), env), null);
  assert.equal(calls.length, 1);
});
