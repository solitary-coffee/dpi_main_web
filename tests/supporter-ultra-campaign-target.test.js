import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL(name,import.meta.url),'utf8');

test('クレジット配布の対象プランに Ultra を選べる（画面・表示名・サーバーの検証）',async()=>{
 assert.match(await read('../site/supporter-admin/index.html'),/<option value="ultra">Ultra<\/option>/u);
 assert.match(await read('../worker/supporter.js'),/\['supporter','plus','pro','ultra'\]\.includes\(targetValue\)/u);
 assert.doesNotMatch(await read('../site/supporter-admin/app.js'),/\{supporter:'Basic',plus:'Plus',pro:'Pro'\}/u);
});

test('プラン比較の注意書きにも、設定が有効なときだけ出るカスタム申請リンクがある',async()=>{
 assert.match(await read('../site/supporter/plans.html'),/お問い合わせ<\/a>ください。<a href="\/site\/supporter\/custom\/" data-feature-gate="customRequests" hidden>/u);
});
