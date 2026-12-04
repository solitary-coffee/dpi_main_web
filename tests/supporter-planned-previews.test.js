import test from 'node:test';
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

const planned = [
 ['planned-thunder', 'planned-thunder-national.png', '雷レーダー', 'Plus以上'],
 ['planned-estimated-intensity', 'planned-estimated-intensity.png', '推計震度分布', 'Plus以上'],
 ['planned-typhoon', 'planned-typhoon.png', '台風の進路予想図', 'Plus以上'],
 ['planned-rain-disaster', 'planned-record-rain.png', '記録的短時間大雨情報の図', 'Plus以上'],
 ['planned-volcano', 'planned-volcano-warning.png', '火山（噴火警報・噴火速報・降灰予報）の図', 'Plus以上'],
 ['planned-volcano', 'planned-volcano-ash.png', '火山（噴火警報・噴火速報・降灰予報）の図', 'Plus以上'],
 ['planned-rain-forecast', 'planned-rain-forecast.gif', '今後の雨（15時間先までの予想）', 'Pro以上'],
 ['planned-himawari', 'planned-himawari-ir.png', '気象衛星（ひまわり）', 'Plus以上'],
 ['planned-weather-distribution', 'planned-weather-distribution.png', '天気分布予報', 'Pro以上'],
 ['planned-amedas', 'planned-amedas-temperature.png', 'アメダスの分布図', 'Plus以上'],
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
