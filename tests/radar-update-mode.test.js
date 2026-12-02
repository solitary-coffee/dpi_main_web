import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('雨雲レーダーの「編集して更新」は Pro の定時配信だけで保存・配信される',async()=>{
 const source=await readFile(new URL('../worker/supporter-image-rules.js',import.meta.url),'utf8');
 assert.match(source,/radarCondition === 'scheduled' && clean\(rule\?\.updateMode\) === 'edit'/);
 assert.match(source,/updateMode === 'edit' && !hasFeature\(limits, 'hiresRadarForecast'\)\) reject/);
 assert.match(source,/!threshold && rule\?\.updateMode === 'edit' && hasFeature\(features, 'hiresRadarForecast'\)/);
 const app=await readFile(new URL('../site/supporter/app.js',import.meta.url),'utf8');
 assert.match(app,/entitlements\.hiresRadarForecast&&rule\.radarCondition!=='rainfall-threshold'/);
 assert.match(app,/updateMode: rule\.updateMode==='edit'\?'edit':'new'/);
});
