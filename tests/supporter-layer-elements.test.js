// アメダス・ひまわり・天気分布予報の「項目」選択（2026-12-14）
import test from 'node:test';
import assert from 'node:assert/strict';
import {LAYER_ELEMENTS, normalizeImageRuleFields, imageRuleSnapshotFields, imageRuleOptions} from '../worker/supporter-image-rules.js';
import {planFeatures} from '../site/supporter/plan-features.js';

const features = {...planFeatures({}), amedas: true, himawari: true, weatherDistribution: true, upcomingRain: true, volcano: true, typhoon: true};
const open = {extraImages: true};
const ids = type => LAYER_ELEMENTS[type].map(([id]) => id);

test('項目の一覧はアメダス・ひまわり・天気分布予報だけで、先頭が既定', () => {
 assert.deepEqual(Object.keys(LAYER_ELEMENTS).sort(), ['amedas', 'himawari', 'weather-distribution']);
 assert.deepEqual(ids('amedas'), ['temperature', 'precipitation', 'precipitation24h', 'wind', 'snow',
  'precipitation10m', 'precipitation3h', 'snowfall24h', 'humidity', 'sunshine1h']);
 assert.deepEqual(ids('himawari'), ['infrared', 'visible', 'water-vapor', 'true-color']);
 assert.deepEqual(ids('weather-distribution'), ['weather', 'temperature', 'precipitation', 'snowfall']);
 assert.deepEqual(imageRuleOptions(true, open).layerElements, LAYER_ELEMENTS);
});

test('選んだ項目はそのまま保存され、未指定は既定になる', () => {
 for (const type of Object.keys(LAYER_ELEMENTS)) {
  for (const id of ids(type)) assert.equal(normalizeImageRuleFields({region: 'all', element: id}, type, features, null, open).element, id, `${type}/${id}`);
  assert.equal(normalizeImageRuleFields({region: 'all'}, type, features, null, open).element, ids(type)[0], `${type} 既定`);
 }
});

test('不正な項目は保存できず、別の種類の項目も使えない', () => {
 assert.throws(() => normalizeImageRuleFields({region: 'all', element: 'snow'}, 'himawari', features, null, open));
 assert.throws(() => normalizeImageRuleFields({region: 'all', element: 'infrared'}, 'amedas', features, null, open));
 assert.throws(() => normalizeImageRuleFields({region: 'all', element: 'x'}, 'weather-distribution', features, null, open));
});

test('項目の無い種類は element を持たない', () => {
 for (const type of ['upcoming-rain', 'volcano', 'typhoon']) {
  assert.equal('element' in normalizeImageRuleFields({region: 'all', element: 'snow'}, type, features, null, open), false, type);
 }
});

test('Bot へ渡すスナップショットに項目が入り、不正・未指定の扱いは安全側', () => {
 const snap = (type, element) => imageRuleSnapshotFields({type, region: 'all', ...(element === undefined ? {} : {element})}, features, 'plus', open);
 assert.equal(snap('amedas', 'snow').element, 'snow');
 assert.equal(snap('himawari', 'water-vapor').element, 'water-vapor');
 assert.equal(snap('amedas').element, 'temperature');       // 未指定は既定（古い保存済みルール）
 assert.equal(snap('himawari').element, 'infrared');
 assert.equal(snap('amedas', 'infrared'), null);            // 不正は既定へ戻さず配信しない
 assert.equal('element' in snap('typhoon'), false);
});
