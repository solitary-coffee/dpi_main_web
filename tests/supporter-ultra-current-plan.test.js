import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('契約中プランの表示は Ultra も認識する（Ultra 契約者が「未契約」と出ない）',async()=>{
 const app=await readFile(new URL('../site/supporter/app.js',import.meta.url),'utf8');
 const start=app.indexOf('function highlightCurrentPlans');
 const body=app.slice(start,start+1800);
 assert.match(body,/\['supporter','plus','pro','ultra','custom'\]\.includes\(item\.planId\)/u);
 assert.match(body,/ultra:'Ultra'/u);
});
