import test from 'node:test';
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

const planned = [
 ['planned-thunder', 'planned-thunder-national.png', '雷レーダー', '見本'],
 ['planned-estimated-intensity', 'planned-estimated-intensity.png', '推計震度分布', '見本'],
 ['planned-typhoon', 'planned-typhoon.png', '台風の進路予想図', '見本'],
 ['planned-rain-disaster', 'planned-record-rain.png', '記録的短時間大雨情報の図', '見本'],
 ['planned-volcano', 'planned-volcano-warning.png', '火山（噴火警報・噴火速報・降灰予報）の図', '見本'],
 ['planned-volcano', 'planned-volcano-ash.png', '火山（噴火警報・噴火速報・降灰予報）の図', '見本'],
 ['planned-rain-forecast', 'planned-rain-forecast.gif', '今後の雨（15時間先までの予想）', '見本'],
 ['planned-himawari', 'planned-himawari-ir.png', '気象衛星（ひまわり）', '見本'],
 ['planned-weather-distribution', 'planned-weather-distribution.png', '天気分布予報', '見本'],
 ['planned-amedas', 'planned-amedas-temperature.png', 'アメダスの分布図', '見本'],
 ['planned-thunder', 'planned-thunder-kanto.png', '雷レーダー', '見本'],
 ['planned-rain-disaster', 'planned-dosha-alert.png', '記録的短時間大雨情報の図', '見本'],
 ['planned-himawari', 'planned-himawari-tc.png', '気象衛星（ひまわり）', '見本'],
 ['planned-weather-distribution', 'planned-wdist-temperature.png', '天気分布予報', '見本'],
 ['planned-amedas', 'planned-amedas-wind.png', 'アメダスの分布図', '見本'],
];

test('各画像区分のPlus・Pro境界とBasicの対象外表示を示す', async () => {
 const html = await read('site/supporter/plans.html');
 for (const label of ['雷レーダー','アメダス','気象衛星（ひまわり）','台風','進路予想図','記録的短時間大雨情報の図','火山','噴火警報・噴火速報・降灰予報の図','今後の雨（15時間先までの予想）','天気分布予報']) assert.ok(html.includes(label), label);
 assert.match(html, />地方指定<\/th><td>—<\/td><td>—<\/td><td>○<\/td>/);
 assert.match(html, />今後の雨（15時間先までの予想）<\/th><td>—<\/td><td>—<\/td><td>○<\/td>/);
 assert.match(html, /<th scope="rowgroup" rowspan="1" class="comparison-kind">火山<\/th>/);
 assert.match(html, /<th scope="rowgroup" rowspan="1" class="comparison-kind">台風<\/th>/);
 assert.match(html, /<th scope="rowgroup" rowspan="2" class="comparison-kind">気象衛星・天気分布<\/th>/);
 assert.doesNotMatch(html, /追加購入|追加画像配信/);
});

test('画像配信の比較表と見本をルール設定と同じ6大枠の順で示す', async () => {
 const html = await read('site/supporter/plans.html');
 const table = html.match(/<h3 class="comparison-subtitle">画像配信<\/h3>[\s\S]*?<table class="comparison-table comparison-table-grouped">([\s\S]*?)<\/table>/)?.[1] || '';
 const categories = [...table.matchAll(/<tbody class="comparison-category">\s*<tr><th scope="rowgroup" colspan="7">([^<]+)<\/th><\/tr>\s*<\/tbody>/g)].map(match => match[1]);
 assert.deepEqual(categories, ['緊急地震速報', '地震・津波関連', '気象警報・注意報関連', '気象情報関連', '火山関連', '気象関連（その他）']);
 for (const [category, members] of [
  ['地震・津波関連', ['地震情報の図', '津波']],
  ['気象情報関連', ['気象防災速報', '竜巻注意情報', '線状降水帯（発生・直前予想を含む）', '記録的短時間大雨情報（準備中）', '指定河川洪水予報']],
  ['火山関連', ['火山']],
  ['気象関連（その他）', ['雨雲レーダー（簡略版）', '雨雲レーダー（高解像度版）', '雷レーダー', '台風', '気象衛星・天気分布', 'アメダス']],
 ]) {
  const start = table.indexOf(`>${category}</th>`);
  const next = table.indexOf('<tbody class="comparison-category">', start + 1);
  const section = table.slice(start, next < 0 ? undefined : next);
  for (const member of members) assert.ok(section.includes(`>${member}`), `${category}: ${member}`);
 }
 const existingPreviews = html.match(/<section class="comparison-previews"[\s\S]*?<div class="preview-gallery">([\s\S]*?)<\/div>\s*<div class="planned-previews">/)?.[1] || '';
 assert.deepEqual([...existingPreviews.matchAll(/data-preview-type="([^"]+)"/g)].map(match => match[1]), [
  'eew-map', 'earthquake-map', 'tsunami-map', 'tsunami-map', 'tsunami-map',
  'weather-map', 'weather-map', 'weather-map', 'warning-table', 'warning-table', 'warning-timeseries',
  'weather-bulletin', 'hires-radar', 'hires-radar', 'hires-radar',
 ]);
 assert.deepEqual([...html.matchAll(/data-preview-type="(planned-[^"]+)"/g)].map(match => match[1]), [
  'planned-estimated-intensity', 'planned-rain-disaster', 'planned-rain-disaster', 'planned-volcano', 'planned-volcano',
  'planned-thunder', 'planned-thunder', 'planned-typhoon', 'planned-rain-forecast', 'planned-himawari', 'planned-himawari',
  'planned-weather-distribution', 'planned-weather-distribution', 'planned-amedas', 'planned-amedas',
 ]);
});

test('追加画像の見本は遅延読み込みで、画像ファイルと対象プランが揃う', async () => {
 const html = await read('site/supporter/plans.html');
 const section = html.match(/<div class="planned-previews">([\s\S]*?)<\/section>/)?.[1] || '';
 assert.match(section, /<h3>各画像配信の見本<\/h3>/);
 assert.match(section, /対象プランは上の比較表の各区分をご確認ください。/);
 const figures = [...section.matchAll(/<figure class="preview-thumb" data-preview-type="([^"]+)" data-preview-file="([^"]+)" data-preview-plan="([^"]+)">([\s\S]*?)<\/figure>/g)];
 assert.equal(figures.length, planned.length);
 assert.equal(new Set(figures.map(([, type]) => type)).size, 9);
 for (const [type, file, , plan] of planned) {
  const figure = figures.find(([, actualType, actualFile]) => actualType === type && actualFile === file);
  assert.ok(figure, `${type}: ${file}`);
  assert.equal(figure[3], plan);
  assert.match(figure[4], new RegExp(`>${plan}<\\/span>`));
  assert.match(figure[4], /<img [^>]*loading="lazy"[^>]*decoding="async"/);
  assert.match(figure[4], /alt="[^"]+"/);
  await access(new URL(`site/supporter/previews/${file}`, root));
 }
});

test('同種の準備中見本は既存見本と分離してlightboxで切り替える', async () => {
 const [plansJs, lightbox] = await Promise.all([
  read('site/supporter/plans-previews.js'),
  read('site/supporter/preview-lightbox.js'),
 ]);
 assert.match(plansJs, /filter\(item => item\.dataset\.previewType === type\)/);
 assert.match(lightbox, /typeof fallback === 'function'/);
 assert.match(lightbox, /'planned-rain-disaster'/);
 assert.match(lightbox, /'planned-volcano'/);
});
