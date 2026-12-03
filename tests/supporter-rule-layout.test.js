import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('ルール作成フォームは指定された行順で描画する',async()=>{
 const source=await readFile(new URL('../site/supporter/app.js',import.meta.url),'utf8');
 const render=source.slice(source.indexOf('function render()'),source.indexOf('function setRuleAccess'));
 const markers=['rule-row-primary','rule-row-destination','rule-row-type','rule-row-selection','rule-row-logic','intensity-condition-row','magnitude-condition-row','ruleSummary(rule)'];
 let previous=-1;
 for(const marker of markers){const index=render.indexOf(marker);assert.ok(index>previous,`${marker} の順序`);previous=index;}
 assert.match(render,/primaryRow\.append\(channelRefreshButton\(rule\)\)/u);
 assert.match(render,/const custom=templateButton\(rule\)/u);
 assert.match(source,/aria-live','polite'/u);
 assert.match(source,/Array\.isArray\(rule\.details\).*\[oldDetail\]/u);
 assert.match(source,/Array\.isArray\(rule\.regions\).*\[oldRegion\]/u);
});

test('詳細と対象地方はキーボード操作可能なcheckbox複数選択を使う',async()=>{
 const source=await readFile(new URL('../site/supporter/app.js',import.meta.url),'utf8');
 assert.match(source,/詳細（複数選択可）/u);
 assert.match(source,/対象地方（複数選択可）/u);
 assert.match(source,/checkbox\.type='checkbox'/u);
 assert.match(source,/button\.setAttribute\('aria-expanded'/u);
});
