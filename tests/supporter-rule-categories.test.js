// 設定画面の大枠（2026-11-27）：大枠 → 種類 → 設定。準備中は選べない
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, categoryOf, typeChoices } from '../site/supporter/rule-categories.js';

const CURRENT = ['earthquake', 'eew', 'weather', 'rain-radar', 'hires-radar', 'tsunami-map', 'weather-map', 'weather-bulletin', 'river-flood', 'earthquake-map',
 'eew-map', 'warning-table', 'warning-timeseries'];

test('今ある種類はすべてどこかの大枠に入る', () => {
 const all = CATEGORIES.flatMap(c => c.types.map(([value]) => value));
 for (const type of CURRENT) assert.ok(all.includes(type), type);
 assert.equal(CATEGORIES.length, 6);
 assert.deepEqual(CATEGORIES.map(c => c.name), ['緊急地震速報', '地震・津波関連', '気象警報・注意報関連', '気象情報関連', '火山関連', '気象関連（その他）']);
});

test('categoryOf は種類から大枠を求める', () => {
 assert.equal(categoryOf('eew-map'), 'eew');
 assert.equal(categoryOf('tsunami-map'), 'earthquake');
 assert.equal(categoryOf('warning-timeseries'), 'warning');
 assert.equal(categoryOf('weather-bulletin'), 'weather');
 assert.equal(categoryOf('river-flood'), 'weather');
 assert.equal(categoryOf('hires-radar'), 'radar');
});

test('準備中は選べず、今の画面に無い種類は出ない', () => {
 const available = [['earthquake', '地震情報']];
 const choices = typeChoices('earthquake', available);
 assert.deepEqual(choices.filter(c => !c[2]).map(c => c[0]), ['earthquake']);         // earthquake-map・tsunami-map は無い
 assert.equal(choices.some(([value]) => value === 'pending:estimated-intensity'), false);
 assert.ok(typeChoices('volcano', available).every(([, , disabled]) => disabled));     // 火山関連はすべて準備中
 assert.ok(typeChoices('volcano', available).every(([value]) => value.startsWith('pending:')));
});

test('公開後（サーバーが種類を返す）は、準備中だった項目が選べる項目に置き換わる', () => {
 const available = [['hires-radar', '雨雲レーダー（高解像度版）'], ['thunder-radar', '雷レーダー'], ['amedas', 'アメダス'], ['typhoon', '台風の進路予想図']];
 const choices = typeChoices('radar', available);
 const open = choices.filter(c => !c[2]).map(c => c[0]);
 assert.ok(['thunder-radar', 'amedas', 'typhoon'].every(v => open.includes(v)));
 assert.equal(choices.some(([v]) => v === 'pending:thunder' || v === 'pending:amedas'), false);
 assert.ok(choices.some(([v, , disabled]) => v === 'pending:himawari' && disabled));   // 返ってこない種類は準備中のまま
});

test('公開後の種類（アメダスなど）は準備中だった大枠に戻る（大枠が緊急地震速報へ戻らない）', () => {
 const released = { amedas: 'radar', 'thunder-radar': 'radar', 'upcoming-rain': 'radar', himawari: 'radar', 'weather-distribution': 'radar', typhoon: 'radar', volcano: 'volcano' };
 for (const [type, category] of Object.entries(released)) assert.equal(categoryOf(type), category, type);
});

test('公開後の種類は 大枠→種類 の選択を往復しても同じ大枠・同じ種類のまま', () => {
 const available = [['hires-radar', '雨雲レーダー（高解像度版）'], ['thunder-radar', '雷レーダー'], ['upcoming-rain', '今後の雨'], ['himawari', '気象衛星ひまわり'],
  ['weather-distribution', '天気分布予報'], ['amedas', 'アメダス'], ['volcano', '火山情報の図'], ['typhoon', '台風の進路予想図']];
 for (const [type] of available) {
  const category = categoryOf(type);
  const choices = typeChoices(category, available);
  assert.ok(choices.some(([value, , disabled]) => value === type && !disabled), `${type} は ${category} で選べる`);
 }
});
