import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeSupporterRules, supporterOptions, supporterAdminDetails} from '../worker/supporter.js';
import {geographicEntitlements} from '../worker/supporter-geo.js';
import {planFeatures} from '../site/supporter/plan-features.js';
import {WEATHER_MAP_PRODUCTS, WEATHER_MAP_CHOICES, WEATHER_MAP_DEFAULT_PRODUCTS, WEATHER_BULLETIN_PRODUCTS, imageRuleSnapshotFields} from '../worker/supporter-image-rules.js';

const guilds=[{id:'12345678901234567',name:'DPI Test'}];
const CHANNEL='98765432109876543';
const active=planId=>({status:'active',recognizedPlan:true,planId});
const limitsFor=(...subscriptions)=>({servers:5,channels:20,rules:30,complexConditions:false,multiDestination:false,...planFeatures(subscriptions),...geographicEntitlements(subscriptions)});
const ENABLED={imageRules:true};
const catalogue={prefectures:[],districts:[],municipalities:[]};
const weather=products=>({name:'気象',guildId:guilds[0].id,channelId:CHANNEL,channelIds:[CHANNEL],type:'weather-map',region:'kanto-koshin',products,minSeverity:'warning'});
const bulletin=products=>({...weather(products),name:'速報',type:'weather-bulletin'});
const EXTRA=['VPWW61','VPHW50','VPBS50'];

test('weather-map keeps legacy bulletin products valid but no longer offers them for new rules',()=>{
 assert.deepEqual(WEATHER_MAP_PRODUCTS.map(([id])=>id),['VPWW55','VPWW56','VPWW57','VPWW58','VPWW59','VPWW60',...EXTRA]);
 const labels=Object.fromEntries(WEATHER_MAP_PRODUCTS);
 assert.equal(labels.VPWW61,'その他注意報（一覧表）');
 assert.equal(labels.VPHW50,'竜巻注意情報（気象防災速報）');
 assert.equal(labels.VPBS50,'線状降水帯（発生・直前予想を含む）');
 const options=supporterOptions({SUPPORTER_IMAGE_RULES_ENABLED:'1'});
 assert.deepEqual(options.weatherMapProducts,WEATHER_MAP_CHOICES);
 assert.deepEqual(options.weatherMapProducts.map(([id])=>id),['VPWW55','VPWW56','VPWW57','VPWW58','VPWW59','VPWW60','VPWW61']);
 assert.deepEqual(options.weatherMapDefaultProducts,WEATHER_MAP_DEFAULT_PRODUCTS);
});

test('Plus and Pro accept the new weather-map products and keep catalogue order',()=>{
 for(const plan of ['plus','pro']){
  const [w]=normalizeSupporterRules([weather(['VPBS50','VPWW55','VPHW50','VPWW61'])],guilds,limitsFor(active(plan)),catalogue,ENABLED);
  assert.deepEqual(w.products,['VPWW55','VPWW61','VPHW50','VPBS50']);
  for(const id of EXTRA)assert.deepEqual(normalizeSupporterRules([weather([id])],guilds,limitsFor(active(plan)),catalogue,ENABLED)[0].products,[id]);
 }
 // Basic still cannot save any image rule.
 assert.throws(()=>normalizeSupporterRules([weather(['VPWW61'])],guilds,limitsFor(active('supporter')),catalogue,ENABLED),/Plus以上/);
});

test('unknown weather-map products are rejected, not dropped',()=>{
 const limits=limitsFor(active('pro'));
 for(const products of [['VPHW51'],['VPWW62'],['VPWW55','VPBS51'],['vpww61'],[]])
  assert.throws(()=>normalizeSupporterRules([weather(products)],guilds,limits,catalogue,ENABLED),/1つ以上選択/);
});

test('weather-bulletin is Plus+, offers VPHW50 / VPBS50 / VPOA50, and validates strictly',()=>{
 const options=supporterOptions({SUPPORTER_IMAGE_RULES_ENABLED:'1'});
 assert.deepEqual(options.weatherBulletinProducts,WEATHER_BULLETIN_PRODUCTS);
 assert.deepEqual(WEATHER_BULLETIN_PRODUCTS,[['VPHW50','竜巻注意情報'],['VPBS50','線状降水帯（発生・直前予想を含む）'],['VPOA50','記録的短時間大雨情報']]);
 for(const plan of ['plus','pro']){
  const [rule]=normalizeSupporterRules([bulletin(['VPOA50','VPBS50','VPHW50'])],guilds,limitsFor(active(plan)),catalogue,ENABLED);
  assert.deepEqual(rule.products,['VPHW50','VPBS50','VPOA50']);
 }
 assert.throws(()=>normalizeSupporterRules([bulletin(['VPHW50'])],guilds,limitsFor(active('supporter')),catalogue,ENABLED),/Plus以上/);
 for(const products of [[],['VPWW55'],['VPHW51']])assert.throws(()=>normalizeSupporterRules([bulletin(products)],guilds,limitsFor(active('plus')),catalogue,ENABLED),/1つ以上選択/);
 const withExtras=supporterOptions({SUPPORTER_IMAGE_RULES_ENABLED:'1',SUPPORTER_IMAGE_OPTIONS_ENABLED:'true'});
 assert.equal(withExtras.imageRuleTypes.some(([id])=>id==='record-heavy-rain'),false);   // 記録的短時間大雨情報の図は廃止（12-06）
});

test('snapshot sends the new products for Plus, and never adds them to rules without them',()=>{
 const plus=planFeatures([active('plus')]);
 assert.deepEqual(imageRuleSnapshotFields(weather(['VPWW55',...EXTRA]),plus,'plus').products,['VPWW55',...EXTRA]);
 assert.deepEqual(imageRuleSnapshotFields(weather(['VPWW55','VPWW58']),plus,'plus').products,['VPWW55','VPWW58']);
 assert.deepEqual(imageRuleSnapshotFields(weather(['VPWW55','VPWWXX']),plus,'plus').products,['VPWW55']);
 assert.equal(imageRuleSnapshotFields(weather(['VPWW61']),planFeatures([active('supporter')]),'supporter'),null);
});

test('default selection stays VPWW55-60 on the server and in the dashboard',async()=>{
 assert.deepEqual([...WEATHER_MAP_DEFAULT_PRODUCTS],['VPWW55','VPWW56','VPWW57','VPWW58','VPWW59','VPWW60']);
 for(const id of EXTRA)assert.equal(WEATHER_MAP_DEFAULT_PRODUCTS.includes(id),false);
 const source=await readFile(new URL('../site/supporter/app.js',import.meta.url),'utf8');
 assert.match(source,/const WEATHER_MAP_DEFAULT_PRODUCT_IDS = \['VPWW55','VPWW56','VPWW57','VPWW58','VPWW59','VPWW60'\];/);
 assert.match(source,/const WEATHER_MAP_PRODUCT_IDS = \[\.\.\.WEATHER_MAP_DEFAULT_PRODUCT_IDS,'VPWW61','VPHW50','VPBS50'\];/);
 assert.match(source,/const WEATHER_BULLETIN_PRODUCT_IDS = \['VPHW50','VPBS50','VPOA50'\];/);
 assert.match(source,/LEGACY_WEATHER_MAP_BULLETINS\.filter\(\(\[id\]\)=>rule\.products\.includes\(id\)\)/);
 assert.match(source,/:\[\.\.\.WEATHER_MAP_DEFAULT_PRODUCT_IDS\]/);
 assert.match(source,/新しく設定する場合は「気象防災速報」を使ってください/);
});

test('admin details label the new products',()=>{
 const details=supporterAdminDetails({discord_user_id:'1',settings_json:JSON.stringify({rules:[weather(EXTRA)]}),guilds_json:'[]'});
 const w=Object.fromEntries(details.rules[0].details.map(item=>[item.label,item.value]));
 assert.equal(w['対象の警報・注意報'],'その他注意報（一覧表）、竜巻注意情報（気象防災速報）、線状降水帯（発生・直前予想を含む）');
});

test('admin details describe weather-bulletin separately',()=>{
 const details=supporterAdminDetails({discord_user_id:'1',settings_json:JSON.stringify({rules:[bulletin(EXTRA.slice(1))]}),guilds_json:'[]'});
 const values=Object.fromEntries(details.rules[0].details.map(item=>[item.label,item.value]));
 assert.equal(values['情報種別'],'気象防災速報');
 assert.equal(values['配信する気象防災速報'],'竜巻注意情報（気象防災速報）、線状降水帯（発生・直前予想を含む）');
});

test('気象防災速報の記録的短時間大雨情報は、配信側の既存の描画（record-heavy-rain）へ内部ルールとして渡す',async()=>{
 const {buildSupporterSnapshot}=await import('../worker/supporter-snapshot.js');
 const guildId='12345678901234567',channelId='98765432109876543';
 const make=products=>({name:'速報',guildId,channelId,channelIds:[channelId],type:'weather-bulletin',detail:'all',details:['all'],region:'all',regions:['all'],products});
 const row=rules=>({discord_user_id:'99999999999999999',customer_id:'cus_x',revision:1,settings_json:JSON.stringify({rules}),guilds_json:'[]'});
 const load=async()=>new Map([['cus_x',[{status:'active',recognizedPlan:true,planId:'plus'}]]]);
 const env={SUPPORTER_IMAGE_RULES_ENABLED:'1',SUPPORTER_IMAGE_RULES_V2_ENABLED:'1',SUPPORTER_IMAGE_OPTIONS_ENABLED:'true',RELEASE_OPEN:'true'};
 const snap=async rules=>(await buildSupporterSnapshot({prepare:()=>({all:async()=>({results:[row(rules)]})})},env,load,1800000001000)).rules;
 const both=await snap([make(['VPHW50','VPOA50'])]);
 assert.deepEqual(both.map(rule=>rule.type).sort(),['record-heavy-rain','weather-bulletin']);
 assert.deepEqual(both.find(rule=>rule.type==='weather-bulletin').products,['VPHW50']);
 assert.ok(both.find(rule=>rule.type==='record-heavy-rain').features.includes('recordHeavyRain'));
 const only=await snap([make(['VPOA50'])]);
 assert.deepEqual(only.map(rule=>rule.type),['record-heavy-rain']);
 assert.deepEqual((await snap([make(['VPHW50','VPBS50'])])).map(rule=>rule.type),['weather-bulletin']);
});
