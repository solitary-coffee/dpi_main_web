// Paid image delivery rules (snapshot schemaVersion 4; weather-bulletin / river-flood require 5): hires-radar / tsunami-map / weather-map /
// earthquake-map / eew-map / warning-table, plus warning-timeseries (site only: delivered as warning-table).
// The home server (dpi_code Di/supporter_image_rules.py) re-validates every field and re-checks
// the paid options against `features` (sorted feature names of the owner, see plan-features.js)
// or, on an older home server, against `tier`; these definitions must stay in sync with it.
import { flagOpen } from './release.js';
import { PREFECTURES } from './supporter-geo.js';
import { hasFeature, imageTypeAllowed, featureList } from '../site/supporter/plan-features.js';

export const IMAGE_RULE_TYPES = Object.freeze(['hires-radar', 'thunder-radar', 'tsunami-map', 'weather-map', 'weather-bulletin', 'river-flood', 'earthquake-map', 'eew-map', 'warning-table', 'warning-timeseries', 'upcoming-rain', 'himawari', 'weather-distribution', 'amedas', 'volcano', 'typhoon']);

// 追加画像の「項目」（アメダス・ひまわり・天気分布予報）。先頭が既定（Bot の既定と同じ）。値は Bot の描画部品の項目名と一致させること。
export const LAYER_ELEMENTS = Object.freeze({
 amedas: Object.freeze([['temperature', '気温'], ['precipitation', '前1時間降水量'], ['precipitation24h', '24時間降水量'], ['wind', '風向・風速'], ['snow', '積雪の深さ'],
  ['precipitation10m', '前10分間降水量'], ['precipitation3h', '3時間降水量'], ['snowfall24h', '24時間降雪量'], ['humidity', '湿度'], ['sunshine1h', '前1時間日照時間']]),
 himawari: Object.freeze([['infrared', '赤外画像'], ['visible', '可視画像'], ['water-vapor', '水蒸気画像'], ['true-color', 'トゥルーカラー再現画像']]),
 'weather-distribution': Object.freeze([['weather', '天気'], ['temperature', '気温'], ['precipitation', '3時間降水量'], ['snowfall', '3時間降雪量']]),
});
// 項目を選べる種類の項目。未指定は既定（先頭）。不正な値は null（呼び出し側が拒否・配信しない）
function layerElement(type, value) {
 const list = LAYER_ELEMENTS[type];
 if (!list) return '';
 const id = clean(value);
 if (!id) return list[0][0];
 return list.some(([key]) => key === id) ? id : null;
}
export const IMAGE_RULE_TYPE_SET = new Set(IMAGE_RULE_TYPES);
// Types that need a home server and AWS Lambda that know them (SUPPORTER_IMAGE_RULES_V2_ENABLED).
export const IMAGE_RULE_TYPES_V2 = Object.freeze(['eew-map', 'warning-table', 'warning-timeseries']);
// Type name used in the delivery snapshot: the home servers and the AWS validator only know warning-table
// (an unknown type rejects the WHOLE snapshot), where the time series is tables: ['timeseries'].
export const deliveredImageType = type => type === 'warning-timeseries' ? 'warning-table' : type === 'thunder-radar' ? 'hires-radar' : type;
const V2_TYPE_SET = new Set(IMAGE_RULE_TYPES_V2);
export const IMAGE_RULE_TYPE_OPTIONS = Object.freeze([
 ['hires-radar', '雨雲レーダー（高解像度版）'],
 ['thunder-radar', '雷レーダー'],
 ['tsunami-map', '津波警報・注意報・津波観測（地図・表）'],
 ['weather-map', '気象警報・注意報の地図'],
 ['weather-bulletin', '気象防災速報'],
 ['river-flood', '指定河川洪水予報'],
 ['earthquake-map', '地震情報（図）'],
 ['eew-map', '緊急地震速報（警報）の図'],
 ['warning-table', '気象警報・注意報の表'],
 ['warning-timeseries', '気象警報・注意報の時系列予想'],
 ['upcoming-rain', '今後の雨'],
 ['himawari', '気象衛星ひまわり'],
 ['weather-distribution', '天気分布予報'],
 ['amedas', 'アメダス'],
 ['volcano', '火山情報の図'],
 ['typhoon', '台風の進路予想図'],
]);
// tsunami-map outputs: the map, the tables and the observations can go to different channels by separate rules.
export const TSUNAMI_MAP_OUTPUTS = Object.freeze([['map', '地図'], ['table', '表（満潮時刻を含む）'], ['observation', '津波観測の表（沖合・沿岸）']]);
// warning-table: national / regional = VPWS50（集約通報）. timeseries = VPWP50: now its own type (warning-timeseries);
// it stays valid inside warning-table for rules saved before.
export const WARNING_TABLE_KINDS = Object.freeze([
 ['national', '全国の表'],
 ['regional', '地方の表'],
 ['timeseries', '時系列予想'],
]);
export const WARNING_TABLE_DELIVER_ON = Object.freeze([
 ['changed', '内容が変わったときだけ'],
 ['every', '発表のたびに毎回'],
]);
const WARNING_TABLE_FEATURE = Object.freeze({national: 'warningTableNational', regional: 'warningTableRegional', timeseries: 'warningTableTimeseries'});
export const IMAGE_REGION_IDS = Object.freeze(['all', 'hokkaido', 'tohoku', 'kanto-koshin', 'hokuriku', 'tokai', 'kinki', 'chugoku', 'shikoku', 'kyushu-north', 'kyushu-south-amami', 'okinawa']);
export const HIRES_RADAR_CONDITIONS = Object.freeze([
 ['scheduled', '定時配信'],
 ['rainfall-threshold', '1時間降水量が閾値以上'],
]);
export const HIRES_RADAR_THRESHOLDS = Object.freeze([10, 20, 30, 50, 80].map(value => [String(value), `${value}mm/h以上`]));
export const THUNDER_RADAR_THRESHOLDS = Object.freeze([1, 2, 3, 4].map(value => [String(value), `活動度${value}以上`]));
// 配信頻度（分）。Plus は選択肢から、Pro（hiresRadarInterval）は10分単位で自由（現在の図 24 時間・予想 12 時間まで）。
// 選択肢と範囲は自宅の Di/supporter_image_rules.py（RADAR_PLUS_MINUTES ほか）と同じ。
export const HIRES_RADAR_INTERVALS = Object.freeze([['30', '30分ごと'], ['60', '1時間ごと'], ['180', '3時間ごと'], ['360', '6時間ごと'], ['720', '12時間ごと']]);
export const HIRES_RADAR_LIMITS = Object.freeze({step: 10, min: 10, max: 1440, forecastMax: 720});
export const HIRES_RADAR_CONTENTS = Object.freeze([['current', '現在の図'], ['forecast', '1時間先までの予想（GIF）']]);
export const radarIntervalText = minutes => {
 const hours = Math.floor(minutes / 60), rest = minutes % 60;
 return `${hours ? `${hours}時間` : ''}${rest ? `${rest}分` : ''}ごと`;
};
export const WEATHER_MAP_PRODUCTS = Object.freeze([
 ['VPWW55', '大雨'],
 ['VPWW56', '土砂災害'],
 ['VPWW57', '高潮'],
 ['VPWW58', '暴風雪・暴風'],
 ['VPWW59', '波浪'],
 ['VPWW60', '大雪'],
 // Opt-in extras (Plus+): never part of the default selection. VPWW61 is delivered as a
 // table; VPHW50 (VPHW51 sightings included) and VPBS50 are delivered as maps.
 ['VPWW61', 'その他注意報（一覧表）'],
 // 保存済み weather-map ルールとの互換用。新規画面では WEATHER_MAP_CHOICES だけを表示する。
 ['VPHW50', '竜巻注意情報（気象防災速報）'],
 ['VPBS50', '線状降水帯（発生・直前予想を含む）'],
]);
export const WEATHER_MAP_CHOICES = Object.freeze(WEATHER_MAP_PRODUCTS.filter(([id]) => !['VPHW50', 'VPBS50'].includes(id)));
export const WEATHER_BULLETIN_PRODUCTS = Object.freeze([
 ['VPHW50', '竜巻注意情報'],
 ['VPBS50', '線状降水帯（発生・直前予想を含む）'],
 ['VPOA50', '記録的短時間大雨情報'],
]);
// Initial selection for a new weather-map rule: the VPWW55..VPWW60 warning maps only.
export const WEATHER_MAP_DEFAULT_PRODUCTS = Object.freeze(['VPWW55', 'VPWW56', 'VPWW57', 'VPWW58', 'VPWW59', 'VPWW60']);
export const WEATHER_MAP_SEVERITIES = Object.freeze([
 ['warning', '警報以上'],
 ['advisory', '注意報以上'],
]);
export const MAX_WEATHER_MUNICIPALITIES = 50;
// earthquake-map (地震情報の図). Plus+: every earthquake info of the selected kinds.
// Pro+ (feature earthquakeMapFilter): national / per-region intensity thresholds and the
// municipality at the map centre. Intensity ids are exactly what the home server parses
// (Di/supporter_image_rules.py EARTHQUAKE_INTENSITIES: "5-" = 5弱, "5+" = 5強 ...).
export const EARTHQUAKE_MAP_PRODUCTS = Object.freeze([
 ['VXSE51', '震度速報'],
 ['VXSE52', '震源に関する情報'],
 ['VXSE53', '震源・震度に関する情報（各地の震度）'],
 ['VXSE62', '長周期地震動に関する観測情報'],
 ['EIM', '推計震度分布'],
]);
// Pro: 長周期地震動階級のしきい値（VXSE62 だけに効き、震度のしきい値と OR）。Di/supporter_image_rules.py minLgInt と同じ値。
export const EARTHQUAKE_MAP_LG_CLASSES = Object.freeze([
 ['1', '長周期地震動階級1以上'], ['2', '長周期地震動階級2以上'], ['3', '長周期地震動階級3以上'], ['4', '長周期地震動階級4'],
]);
export const EARTHQUAKE_MAP_INTENSITIES = Object.freeze([
 ['1', '震度1以上'], ['2', '震度2以上'], ['3', '震度3以上'], ['4', '震度4以上'],
 ['5-', '震度5弱以上'], ['5+', '震度5強以上'], ['6-', '震度6弱以上'], ['6+', '震度6強以上'], ['7', '震度7'],
]);
// Region thresholds use the image region ids except "all" (the national threshold is minIntensity).
export const EARTHQUAKE_MAP_REGION_IDS = Object.freeze(IMAGE_REGION_IDS.filter(id => id !== 'all'));
// Static list of the 7-digit 市町村等 codes accepted as centerMunicipality (built by
// scripts/build-earthquake-municipalities.mjs from dpi_code Di/jma_earthquake_areas.json).
export const EARTHQUAKE_MUNICIPALITIES_PATH = '/site/supporter/earthquake-municipalities.json';

const REGIONS = new Set(IMAGE_REGION_IDS);
const THRESHOLDS = new Set(HIRES_RADAR_THRESHOLDS.map(([id]) => Number(id)));
const PLUS_MINUTES = HIRES_RADAR_INTERVALS.map(([id]) => Number(id));
const CONTENT_IDS = HIRES_RADAR_CONTENTS.map(([id]) => id);
const LEGACY_HOURS = [1, 2, 3, 6, 12, 24];
const radarMinutes = (value, max) => {
 const text = clean(value), minutes = Number(text);
 return /^\d{1,4}$/.test(text) && minutes % HIRES_RADAR_LIMITS.step === 0 && minutes >= HIRES_RADAR_LIMITS.min && minutes <= max ? minutes : null;
};
// 以前の形（deliveryIntervalHours）のルール・受信側向けの値: 指定以上でいちばん短い時間数（配信を増やさない）
const legacyHours = minutes => LEGACY_HOURS.find(hours => hours * 60 >= minutes) || 24;
export const savedRadarMinutes = rule => radarMinutes(rule?.deliveryIntervalMinutes, HIRES_RADAR_LIMITS.max) ?? (Number(rule?.deliveryIntervalHours) || 1) * 60;
export const savedRadarContents = rule => {
 const chosen = Array.isArray(rule?.radarContents) ? CONTENT_IDS.filter(id => rule.radarContents.map(clean).includes(id)) : [];
 return chosen.length ? chosen : ['current'];
};
const PRODUCTS = WEATHER_MAP_PRODUCTS.map(([id]) => id);
const PRODUCT_SET = new Set(PRODUCTS);
const BULLETIN_PRODUCTS = WEATHER_BULLETIN_PRODUCTS.map(([id]) => id);
const BULLETIN_PRODUCT_SET = new Set(BULLETIN_PRODUCTS);
const SEVERITIES = new Set(WEATHER_MAP_SEVERITIES.map(([id]) => id));
const EQ_PRODUCTS = EARTHQUAKE_MAP_PRODUCTS.map(([id]) => id);
// Legacy hidden option: VXSE43（緊急地震速報（警報））inside earthquake-map. Never offered any more
// (use the eew-map type); kept valid so rules saved with it keep working (needs eewMap).
const EEW_WARNING_PRODUCT = 'VXSE43';
const EQ_PRODUCTS_WITH_LEGACY = [...EQ_PRODUCTS, EEW_WARNING_PRODUCT];
const EQ_PRODUCT_SET = new Set(EQ_PRODUCTS_WITH_LEGACY);
const EQ_INTENSITY_SET = new Set(EARTHQUAKE_MAP_INTENSITIES.map(([id]) => id));
const EQ_REGION_SET = new Set(EARTHQUAKE_MAP_REGION_IDS);
const EQ_LG_SET = new Set(EARTHQUAKE_MAP_LG_CLASSES.map(([id]) => id));
const reject = message => { throw Object.assign(new Error(message), {status: 400}); };
const clean = value => typeof value === 'string' ? value.trim() : (typeof value === 'number' ? String(value) : '');

// Default off: the paid image rules must stay hidden until every home server and the
// AWS Lambda understand schemaVersion 4 (old home servers reject the whole snapshot).
export function imageRulesEnabled(env) {
 return clean(env?.SUPPORTER_IMAGE_RULES_ENABLED) === '1';
}

// Default off: eew-map / warning-table are offered and published only once every home server
// and the AWS Lambda validator know these types (an unknown type rejects the WHOLE snapshot).
export function imageRulesV2Enabled(env) {
 return clean(env?.SUPPORTER_IMAGE_RULES_V2_ENABLED) === '1';
}

export function thunderRadarEnabled(env) {
 return flagOpen(env, 'SUPPORTER_THUNDER_RADAR_ENABLED');
}

export function extraImageTypesEnabled(env) {
 return flagOpen(env, 'SUPPORTER_IMAGE_OPTIONS_ENABLED');
}

export function isImageRuleType(type) {
 return IMAGE_RULE_TYPE_SET.has(clean(type));
}

export function isImageRuleV2Type(type) {
 return V2_TYPE_SET.has(clean(type));
}

export function imageRuleOptions(v2 = false, availability = {}) {
 const thunder = availability.thunderRadar === true;
 const extraImages = availability.extraImages === true;
 return {
  imageRuleTypes: IMAGE_RULE_TYPE_OPTIONS.filter(([id]) => (v2 || !V2_TYPE_SET.has(id)) && (id !== 'thunder-radar' || thunder) && (!['upcoming-rain','himawari','weather-distribution','amedas','volcano','typhoon'].includes(id) || extraImages)),
  tsunamiMapOutputs: TSUNAMI_MAP_OUTPUTS,
  warningTableKinds: WARNING_TABLE_KINDS.filter(([id]) => id !== 'timeseries'),
  warningTableDeliverOn: WARNING_TABLE_DELIVER_ON,
  imageRegions: IMAGE_REGION_IDS,
  layerElements: LAYER_ELEMENTS,
  hiresRadarConditions: HIRES_RADAR_CONDITIONS,
  hiresRadarThresholds: HIRES_RADAR_THRESHOLDS,
  thunderRadarThresholds: THUNDER_RADAR_THRESHOLDS,
  hiresRadarIntervals: HIRES_RADAR_INTERVALS,
  hiresRadarLimits: HIRES_RADAR_LIMITS,
  hiresRadarContents: HIRES_RADAR_CONTENTS,
  weatherMapProducts: WEATHER_MAP_CHOICES,
  weatherMapDefaultProducts: WEATHER_MAP_DEFAULT_PRODUCTS,
  weatherMapSeverities: WEATHER_MAP_SEVERITIES,
  weatherBulletinProducts: WEATHER_BULLETIN_PRODUCTS,
  maxWeatherMunicipalities: MAX_WEATHER_MUNICIPALITIES,
  earthquakeMapProducts: EARTHQUAKE_MAP_PRODUCTS,
  earthquakeMapIntensities: EARTHQUAKE_MAP_INTENSITIES,
  earthquakeMapLgClasses: EARTHQUAKE_MAP_LG_CLASSES,
  earthquakeMapRegions: EARTHQUAKE_MAP_REGION_IDS,
  earthquakeMunicipalitiesPath: EARTHQUAKE_MUNICIPALITIES_PATH,
 };
}

let earthquakeCache = null;
// Parse the static municipality list into Map(code -> {name, prefectureCode}).
export function parseEarthquakeMunicipalities(data) {
 const codes = new Map();
 for (const [prefectureCode, list] of Object.entries(data?.prefectures || {})) {
  if (!/^\d{2}$/.test(prefectureCode) || !Array.isArray(list)) continue;
  for (const entry of list) {
   const [code, name] = Array.isArray(entry) ? entry : [];
   if (typeof code === 'string' && /^\d{7}$/.test(code) && code.startsWith(prefectureCode) && typeof name === 'string') codes.set(code, {name, prefectureCode});
  }
 }
 if (codes.size < 1000) throw Object.assign(new Error('地震情報の市区町村一覧を確認できません。時間をおいて再試行してください。'), {status: 503});
 return codes;
}

// Loaded from the static asset only when a rule names a centre municipality (fail closed).
export async function loadEarthquakeMunicipalities(env, requestUrl) {
 if (earthquakeCache) return earthquakeCache;
 let data;
 try {
  const response = await env.ASSETS.fetch(new Request(new URL(EARTHQUAKE_MUNICIPALITIES_PATH, requestUrl)));
  if (!response.ok) throw new Error('unavailable');
  data = await response.json();
 } catch { throw Object.assign(new Error('地震情報の市区町村一覧を取得できません。時間をおいて再試行してください。'), {status: 503}); }
 earthquakeCache = parseEarthquakeMunicipalities(data);
 return earthquakeCache;
}

function earthquakeIntensity(value, message) {
 const text = clean(value);
 if (!text || text === 'all') return null;
 if (!EQ_INTENSITY_SET.has(text)) reject(message);
 return text;
}

// earthquake-map fields. `region` is not used by the home server for this type; it is fixed to "all".
function normalizeEarthquakeMapFields(rule, limits, catalogue) {
 let products = [...EQ_PRODUCTS];
 if (rule?.products !== undefined && rule?.products !== null) {
  const requested = Array.isArray(rule.products) ? rule.products.map(clean) : [];
  if (!requested.length || requested.some(id => !EQ_PRODUCT_SET.has(id))) reject('地震情報（図）で送る情報の種類を1つ以上選択してください。');
  products = EQ_PRODUCTS_WITH_LEGACY.filter(id => requested.includes(id));
  if (products.includes(EEW_WARNING_PRODUCT) && !hasFeature(limits, 'eewMap')) reject('緊急地震速報（警報）の図は「緊急地震速報（警報）の図」の配信ルールで設定してください。');
 }
 const minIntensity = earthquakeIntensity(rule?.minIntensity, '地震情報（図）の震度のしきい値を確認してください。');
 const rawRegions = rule?.regionMinIntensity ?? {};
 if (!rawRegions || typeof rawRegions !== 'object' || Array.isArray(rawRegions)) reject('地震情報（図）の地方別の震度しきい値を確認してください。');
 const regionMinIntensity = {};
 for (const [region, value] of Object.entries(rawRegions)) {
  if (!EQ_REGION_SET.has(region)) reject('地震情報（図）の地方別の震度しきい値を確認してください。');
  const threshold = clean(value) === 'none' ? 'none' : earthquakeIntensity(value, '地震情報（図）の地方別の震度しきい値を確認してください。');
  if (threshold) regionMinIntensity[region] = threshold;
 }
 const ordered = Object.fromEntries(EARTHQUAKE_MAP_REGION_IDS.filter(id => id in regionMinIntensity).map(id => [id, regionMinIntensity[id]]));
 const lgText = clean(rule?.minLgInt);
 const minLgInt = lgText && lgText !== 'all' ? lgText : null;
 if (minLgInt && !EQ_LG_SET.has(minLgInt)) reject('地震情報（図）の長周期地震動階級のしきい値を確認してください。');
 const centerText = clean(rule?.centerMunicipality);
 const centerMunicipality = centerText && centerText !== 'all' ? centerText : null;
 if ((minIntensity || Object.keys(ordered).length || minLgInt || centerMunicipality) && !hasFeature(limits, 'earthquakeMapFilter'))
  reject('地震情報（図）の震度・長周期地震動階級のしきい値・地方別のしきい値・地図の中心にする市区町村はPro以上のプランで利用できます。');
 if (centerMunicipality) {
  const known = catalogue?.earthquakeMunicipalities;
  if (!/^\d{7}$/.test(centerMunicipality) || !(known instanceof Map) || !known.has(centerMunicipality))
   reject('地図の中心にする市区町村を一覧から選び直してください。');
 }
 return {region: 'all', products, minIntensity, regionMinIntensity: ordered, minLgInt, centerMunicipality};
}

function bool(value, fallback = false) {
 if (value === undefined || value === null || value === '') return fallback;
 if (value === true || value === false) return value;
 reject('画像配信ルールのON/OFF設定を確認してください。');
}

function regionList(value, message) {
 if (value === undefined || value === null) return [];
 if (!Array.isArray(value)) reject(message);
 const requested = value.map(clean).filter(id => id && id !== 'all');
 if (requested.some(id => !EQ_REGION_SET.has(id))) reject(message);
 return EARTHQUAKE_MAP_REGION_IDS.filter(id => requested.includes(id));
}

// eew-map: the same map image for every rule; `regions` only decides WHEN it is sent.
// [] = every 緊急地震速報（警報）(national, Basic+); regions = only when one of them becomes a
// target area (also when a later report adds it; Plus+ feature eewMapRegion).
function normalizeEewMapFields(rule, limits) {
 const regions = regionList(rule?.regions, '緊急地震速報（警報）の図の対象地方を確認してください。');
 if (regions.length && !hasFeature(limits, 'eewMapRegion')) reject('緊急地震速報（警報）の図で地方を選ぶ設定はPlus以上のプランで利用できます。');
 return {region: 'all', regions};
}

// warning-table: tables ⊆ national/regional/timeseries, regions for regional/timeseries,
// deliverOn changed (default) | every (Pro+), showAllAreas.
function normalizeWarningTableFields(rule, limits) {
 const requested = Array.isArray(rule?.tables) ? rule.tables.map(clean) : [];
 const kinds = WARNING_TABLE_KINDS.map(([id]) => id);
 if (!requested.length || requested.some(id => !kinds.includes(id))) reject('気象警報・注意報の表で送る表を1つ以上選択してください。');
 const tables = kinds.filter(id => requested.includes(id));
 for (const table of tables) {
  if (!hasFeature(limits, WARNING_TABLE_FEATURE[table])) reject(table === 'national' ? '気象警報・注意報の表（全国）はPlus以上のプランで利用できます。' : table === 'regional' ? '気象警報・注意報の表（地方）はPro以上のプランで利用できます。' : '気象警報・注意報の時系列予想はPro以上のプランで利用できます。');
 }
 const needsRegions = tables.includes('regional') || tables.includes('timeseries');
 const regions = needsRegions ? regionList(rule?.regions, '気象警報・注意報の対象地方を確認してください。') : [];
 if (needsRegions && !regions.length) reject('地方の表・時系列予想を送る地方を1つ以上選択してください。');
 const deliverOn = clean(rule?.deliverOn) || 'changed';
 if (!WARNING_TABLE_DELIVER_ON.some(([id]) => id === deliverOn)) reject('気象警報・注意報の配信のタイミングを確認してください。');
 if (deliverOn === 'every' && !hasFeature(limits, 'warningTableEvery')) reject('発表のたびに毎回配信する設定はPro以上のプランで利用できます。');
 return {region: 'all', tables, regions, deliverOn, showAllAreas: bool(rule?.showAllAreas)};
}

const TSUNAMI_OUTPUT_IDS = TSUNAMI_MAP_OUTPUTS.map(([id]) => id);

// What a rule sends. `tsunamiOutputs` is the current field; rules saved before it have `outputs`
// (["map"] / ["table"] / both; absent = both, legacy includeTables:false = map only), where the
// table always came with the observations.
export function savedTsunamiOutputs(rule) {
 if (Array.isArray(rule?.tsunamiOutputs)) return TSUNAMI_OUTPUT_IDS.filter(id => rule.tsunamiOutputs.map(clean).includes(id));
 const outputs = Array.isArray(rule?.outputs) ? rule.outputs.map(clean) : (rule?.includeTables === false ? ['map'] : ['map', 'table']);
 return TSUNAMI_OUTPUT_IDS.filter(id => outputs.includes(id === 'observation' ? 'table' : id));
}

// Fields stored in the rule and sent in the snapshot. `outputs` / `includeTables` stay for receivers that do
// not know tsunamiOutputs yet (an observation-only rule is a table rule there).
function tsunamiOutputFields(chosen) {
 const outputs = ['map', 'table'].filter(id => chosen.includes(id) || (id === 'table' && chosen.includes('observation')));
 return {tsunamiOutputs: chosen, outputs, includeTables: outputs.includes('table')};
}

function tsunamiOutputs(rule) {
 if (rule?.tsunamiOutputs !== undefined && rule?.tsunamiOutputs !== null) {
  const requested = Array.isArray(rule.tsunamiOutputs) ? rule.tsunamiOutputs.map(clean) : [];
  if (!requested.length || requested.some(id => !TSUNAMI_OUTPUT_IDS.includes(id))) reject('津波警報・注意報で送るもの（地図・表・津波観測の表）を1つ以上選択してください。');
  return TSUNAMI_OUTPUT_IDS.filter(id => requested.includes(id));
 }
 if (rule?.outputs !== undefined && rule?.outputs !== null) {
  const requested = Array.isArray(rule.outputs) ? rule.outputs.map(clean) : [];
  if (!requested.length || requested.some(id => !['map', 'table'].includes(id))) reject('津波警報・注意報で送るもの（地図・表・津波観測の表）を1つ以上選択してください。');
 }
 return savedTsunamiOutputs({...rule, includeTables: bool(rule?.includeTables, true)});
}

const TYPE_UPGRADE_MESSAGE = Object.freeze({
 'eew-map': '緊急地震速報（警報）の図は現在の契約では利用できません。',
 'river-flood': '指定河川洪水予報はPro以上のプランで利用できます。',
 'warning-table': '気象警報・注意報の表はPlus以上のプランで利用できます。',
 'warning-timeseries': '気象警報・注意報の時系列予想はPro以上のプランで利用できます。',
});

// Validate the type-specific fields of an image rule against the account's features.
// `limits` carries the plan features (planFeatures()) merged into supporterLimits().
export function normalizeImageRuleFields(rule, type, limits = {}, catalogue = null, availability = {}) {
 if (!IMAGE_RULE_TYPE_SET.has(type)) reject('情報種別を確認してください。');
 if (!imageTypeAllowed(limits, type)) reject(TYPE_UPGRADE_MESSAGE[type] || 'この画像配信ルールはPlus以上のプランで利用できます。');
 if (type === 'earthquake-map') return normalizeEarthquakeMapFields(rule, limits, catalogue);
 if (type === 'eew-map') return normalizeEewMapFields(rule, limits);
 if (type === 'warning-table') return normalizeWarningTableFields(rule, limits);
 if (type === 'warning-timeseries') return normalizeWarningTableFields({...rule, tables: ['timeseries']}, limits);
 let region = clean(rule?.region) || 'all';
 if (!REGIONS.has(region)) reject('画像配信の対象地方を確認してください。');
 if (type === 'thunder-radar' && !hasFeature(limits, 'thunderRadarRegion')) region = 'all';
 if (type === 'amedas' && !hasFeature(limits, 'amedasRegion')) region = 'all';
 if (type === 'hires-radar' || type === 'thunder-radar') {
  const thunder = type === 'thunder-radar';
  const label = thunder ? '雷レーダー' : '雨雲レーダー（高解像度版）';
  const thresholdCondition = thunder ? 'lightning-threshold' : 'rainfall-threshold';
  const thresholdFeature = thunder ? 'thunderRadarThreshold' : 'hiresRadarThreshold';
  const intervalFeature = thunder ? 'thunderRadarInterval' : 'hiresRadarInterval';
  const forecastFeature = thunder ? 'thunderRadarForecast' : 'hiresRadarForecast';
  const radarCondition = clean(rule?.radarCondition) || 'scheduled';
  if (!['scheduled', thresholdCondition].includes(radarCondition)) reject(`${label}の配信条件を確認してください。`);
  if (radarCondition === thresholdCondition && !hasFeature(limits, thresholdFeature)) reject(`${label}の閾値配信はPro以上のプラン（または追加オプション）で利用できます。`);
  const rainbandOnly = !thunder && bool(rule?.rainbandOnly);
  if (rainbandOnly && !hasFeature(limits, 'hiresRadarRainbandOnly')) reject('線状降水帯の解析があるときだけ配信する設定はPlus以上のプランで利用できます。');
  const requestedContents = rule?.radarContents === undefined || rule?.radarContents === null ? ['current'] : (Array.isArray(rule.radarContents) ? rule.radarContents.map(clean) : []);
  if (!requestedContents.length || requestedContents.some(id => !CONTENT_IDS.includes(id))) reject(`${label}で送るもの（現在の図・予想）を1つ以上選択してください。`);
  const radarContents = CONTENT_IDS.filter(id => requestedContents.includes(id));
  if (radarContents.includes('forecast') && !hasFeature(limits, forecastFeature)) reject(`${label}の予想はPro以上のプラン（または追加オプション）で利用できます。`);
  const given = value => value !== undefined && value !== null && clean(value) !== '';
  let deliveryIntervalMinutes = 60;
  if (radarContents.includes('current')) {
   if (!given(rule?.deliveryIntervalMinutes) && given(rule?.deliveryIntervalHours)) {
    const hours = Number(clean(rule.deliveryIntervalHours));
    if (!LEGACY_HOURS.includes(hours)) reject(`${label}の配信頻度を確認してください。`);
    deliveryIntervalMinutes = hours * 60;
   } else if (given(rule?.deliveryIntervalMinutes)) {
    deliveryIntervalMinutes = radarMinutes(rule.deliveryIntervalMinutes, HIRES_RADAR_LIMITS.max);
    if (deliveryIntervalMinutes === null) reject(`${label}の配信頻度は10分〜24時間（10分単位）で指定してください。`);
   }
   if (!PLUS_MINUTES.includes(deliveryIntervalMinutes) && !hasFeature(limits, intervalFeature)) reject(`${label}の配信頻度は30分・1時間・3時間・6時間・12時間から選択してください（自由な指定はPro以上）。`);
  }
  let forecastIntervalMinutes = 60;
  if (radarContents.includes('forecast') && given(rule?.forecastIntervalMinutes)) {
   forecastIntervalMinutes = radarMinutes(rule.forecastIntervalMinutes, HIRES_RADAR_LIMITS.forecastMax);
   if (forecastIntervalMinutes === null) reject(`${label}の予想の配信頻度は10分〜12時間（10分単位）で指定してください。`);
  }
  // 定時配信の送り方（Pro）: edit は送ったメッセージを編集して更新。閾値の配信は編集では通知が鳴らないので常に新しく送る
  const updateMode = !thunder && radarCondition === 'scheduled' && clean(rule?.updateMode) === 'edit' ? 'edit' : 'new';
  if (updateMode === 'edit' && !hasFeature(limits, 'hiresRadarForecast')) reject('雨雲レーダー（高解像度版）の「編集して更新」はPro以上のプランで利用できます。');
  if (thunder) {
   let thresholdLevel = null;
   if (radarCondition === thresholdCondition) {
    const thresholdText = clean(rule?.thresholdLevel);
    thresholdLevel = Number(thresholdText);
    if (!/^[1-4]$/.test(thresholdText)) reject('雷の活動度の閾値は1〜4から選択してください。');
   }
   return {region, radarCondition, thresholdLevel, radarContents, deliveryIntervalMinutes,
    deliveryIntervalHours: legacyHours(deliveryIntervalMinutes), forecastIntervalMinutes};
  }
  let rainfallThresholdMmPerHour = null;
  if (radarCondition === 'rainfall-threshold') {
   const thresholdText = clean(rule?.rainfallThresholdMmPerHour);
   rainfallThresholdMmPerHour = Number(thresholdText);
   if (!/^\d+$/.test(thresholdText) || !THRESHOLDS.has(rainfallThresholdMmPerHour)) reject('1時間降水量の閾値は10・20・30・50・80mm/hから選択してください。');
  }
  return {region, linearRainband: bool(rule?.linearRainband), rainbandOnly, radarCondition, rainfallThresholdMmPerHour, radarContents,
   deliveryIntervalMinutes, deliveryIntervalHours: legacyHours(deliveryIntervalMinutes), forecastIntervalMinutes, ...(updateMode === 'edit' ? {updateMode} : {})};
 }
 if (type === 'tsunami-map') {
  const outputs = tsunamiOutputs(rule);
  if (!hasFeature(limits, 'tsunamiMap')) {
   // Basic: 全国の地図だけ（tsunamiMapNational）
   if (region !== 'all') reject('津波の地方の配信はPlus以上のプランで利用できます（Basicは全国の地図だけ）。');
   if (outputs.length !== 1 || outputs[0] !== 'map') reject('津波の表・津波観測の表はPlus以上のプランで利用できます（Basicは全国の地図だけ）。');
  }
  // The enlarged images are maps: they are only attached to a rule that sends the map.
  const enlargedArea = bool(rule?.enlargedArea) && outputs.includes('map');
  if (enlargedArea && !hasFeature(limits, 'tsunamiEnlarged')) reject('津波の発表地域拡大版はPro以上のプランで利用できます。');
  return {region, ...tsunamiOutputFields(outputs), enlargedArea};
 }
 if (type === 'weather-bulletin') {
  const requested = Array.isArray(rule?.products) ? rule.products.map(clean) : [];
  if (!requested.length || requested.some(id => !BULLETIN_PRODUCT_SET.has(id))) reject('気象防災速報を1つ以上選択してください。');
  return {region, products: BULLETIN_PRODUCTS.filter(id => requested.includes(id))};
 }
 if (type === 'river-flood') return {region};
 if (['upcoming-rain','himawari','weather-distribution','amedas','volcano','typhoon'].includes(type)) {
  if (!LAYER_ELEMENTS[type]) return {region};
  const element = layerElement(type, rule?.element);
  if (element === null) reject('画像の項目を確認してください。');
  return {region, element};
 }
 if (type !== 'weather-map') reject('情報種別を確認してください。');
 const requested = Array.isArray(rule?.products) ? rule.products.map(clean) : [];
 if (!requested.length || requested.some(id => !PRODUCT_SET.has(id))) reject('気象警報・注意報の地図の対象を1つ以上選択してください。');
 const products = PRODUCTS.filter(id => requested.includes(id));
 const minSeverity = clean(rule?.minSeverity) || 'warning';
 if (!SEVERITIES.has(minSeverity)) reject('気象警報・注意報の地図の配信基準を確認してください。');
 const prefectureText = clean(rule?.prefecture);
 const prefecture = prefectureText && prefectureText !== 'all' ? prefectureText : null;
 const municipalities = [...new Set((Array.isArray(rule?.municipalities) ? rule.municipalities : []).map(clean).filter(Boolean))];
 const municipalityDetail = bool(rule?.municipalityDetail);
 if ((prefecture || municipalities.length || municipalityDetail) && !hasFeature(limits, 'weatherMunicipality'))
  reject('気象警報・注意報の地図の都道府県・市区町村の指定と市区町村の詳細はPro以上のプランで利用できます。');
 if (prefecture) {
  const pref = PREFECTURES.find(item => item.code === prefecture);
  if (!pref || (region !== 'all' && pref.region !== region)) reject('気象警報・注意報の地図の都道府県と対象地方を確認してください。');
 }
 if (municipalities.length) {
  if (!prefecture) reject('市区町村を指定する場合は都道府県を選択してください。');
  if (municipalities.length > MAX_WEATHER_MUNICIPALITIES) reject(`市区町村は${MAX_WEATHER_MUNICIPALITIES}件まで指定できます。`);
  const known = new Map((catalogue?.municipalities || []).map(item => [item.code, item]));
  if (municipalities.some(code => !/^\d{7}$/.test(code) || known.get(code)?.prefectureCode !== prefecture))
   reject('市区町村の気象庁コードと都道府県を確認してください。');
 }
 return {region, products, minSeverity, prefecture, municipalities, municipalityDetail};
}

// Fields sent in the delivery snapshot, or null when the rule must be suspended
// because the current contract no longer covers it. Never silently widen a paid
// filter (threshold / prefecture / municipalities); purely additive extras
// (enlarged tsunami map, municipality detail) are dropped instead.
// Every returned object carries `tier` (older home servers) and `features` (the owner's sorted
// feature names; newer home servers check paid options against it instead of tier).
export function imageRuleSnapshotFields(rule, features, tier, availability = {}) {
 const fields = imageRuleSnapshotFieldsOnly(rule, features, tier, availability);
 return fields ? {...fields, features: featureList(features)} : null;
}

function imageRuleSnapshotFieldsOnly(rule, features, tier, availability) {
 const type = clean(rule?.type);
 if (!IMAGE_RULE_TYPE_SET.has(type) || !tier || !imageTypeAllowed(features, type)) return null;
 if (type === 'thunder-radar' && availability?.thunderRadar !== true) return null;
 if (['upcoming-rain','himawari','weather-distribution','amedas','volcano','typhoon'].includes(type) && availability?.extraImages !== true) return null;
 if (type === 'earthquake-map') return earthquakeMapSnapshotFields(rule, features, tier);
 if (type === 'eew-map') {
  const regions = Array.isArray(rule?.regions) ? rule.regions.map(clean).filter(id => id && id !== 'all') : [];
  if (regions.some(id => !EQ_REGION_SET.has(id))) return null;
  // Never widen a region-limited rule to every warning after a downgrade.
  if (regions.length && !hasFeature(features, 'eewMapRegion')) return null;
  return {region: 'all', tier, regions: EARTHQUAKE_MAP_REGION_IDS.filter(id => regions.includes(id))};
 }
 if (type === 'warning-table') return warningTableSnapshotFields(rule, features, tier);
 if (type === 'warning-timeseries') return warningTableSnapshotFields({...rule, tables: ['timeseries']}, features, tier);
 let region = REGIONS.has(clean(rule?.region)) ? clean(rule.region) : null;
 if (!region) return null;
 if (type === 'thunder-radar' && !hasFeature(features, 'thunderRadarRegion')) region = 'all';
 if (type === 'amedas' && !hasFeature(features, 'amedasRegion')) region = 'all';
 if (type === 'hires-radar' || type === 'thunder-radar') {
  const thunder = type === 'thunder-radar';
  const threshold = rule?.radarCondition === (thunder ? 'lightning-threshold' : 'rainfall-threshold');
  if (threshold && !hasFeature(features, thunder ? 'thunderRadarThreshold' : 'hiresRadarThreshold')) return null;
  if (thunder && threshold && (!Number.isInteger(Number(rule?.thresholdLevel)) || Number(rule?.thresholdLevel) < 1 || Number(rule?.thresholdLevel) > 4)) return null;
  const rainbandOnly = !thunder && rule?.rainbandOnly === true;
  if (rainbandOnly && !hasFeature(features, 'hiresRadarRainbandOnly')) return null;
  // Forecast (Pro) is dropped after a downgrade; a forecast-only rule is suspended, never turned into maps.
  const radarContents = savedRadarContents(rule).filter(id => id !== 'forecast' || hasFeature(features, thunder ? 'thunderRadarForecast' : 'hiresRadarForecast'));
  if (!radarContents.length) return null;
  // A custom interval falls back to the next longer Plus choice (12 hours at most).
  let minutes = savedRadarMinutes(rule);
  if (!hasFeature(features, thunder ? 'thunderRadarInterval' : 'hiresRadarInterval')) minutes = PLUS_MINUTES.find(value => value >= minutes) || PLUS_MINUTES.at(-1);
  return {
   region, tier, ...(thunder ? {layer: 'lightning'} : {linearRainband: rule?.linearRainband === true, rainbandOnly}),
   radarCondition: threshold ? (thunder ? 'lightning-threshold' : 'rainfall-threshold') : 'scheduled',
   ...(threshold ? (thunder ? {thresholdLevel: Number(rule?.thresholdLevel)} : {rainfallThresholdMmPerHour: Number(rule?.rainfallThresholdMmPerHour)}) : {}),
   radarContents, deliveryIntervalMinutes: minutes, deliveryIntervalHours: legacyHours(minutes),
   // Pro でなくなった場合は、毎回新しく配信する
   ...(!thunder && !threshold && rule?.updateMode === 'edit' && hasFeature(features, 'hiresRadarForecast') ? {updateMode: 'edit'} : {}),
   ...(radarContents.includes('forecast') ? {forecastIntervalMinutes: radarMinutes(rule?.forecastIntervalMinutes, HIRES_RADAR_LIMITS.forecastMax) ?? 60} : {}),
  };
 }
 if (type === 'tsunami-map') {
  let outputs = savedTsunamiOutputs(rule);
  if (!hasFeature(features, 'tsunamiMap')) {
   // Basic (tsunamiMapNational): a regional rule is suspended, never widened; tables are dropped.
   if (region !== 'all') return null;
   outputs = outputs.filter(id => id === 'map');
  }
  if (!outputs.length) return null;
  return {region, tier, ...tsunamiOutputFields(outputs), enlargedArea: rule?.enlargedArea === true && outputs.includes('map') && hasFeature(features, 'tsunamiEnlarged')};
 }
 if (type === 'weather-bulletin') {
  const products = Array.isArray(rule?.products) ? BULLETIN_PRODUCTS.filter(id => rule.products.includes(id)) : [];
  return products.length ? {region, tier, products} : null;
 }
 if (type === 'river-flood') return {region, tier};
 if (['upcoming-rain','himawari','weather-distribution','amedas','volcano','typhoon'].includes(type)) {
  if (!LAYER_ELEMENTS[type]) return {region, tier};
  // 不正な項目は既定へ戻さず配信しない（別の画像が届かないように）
  const element = layerElement(type, rule?.element);
  return element === null ? null : {region, tier, element};
 }
 const prefecture = clean(rule?.prefecture);
 const municipalities = Array.isArray(rule?.municipalities) ? rule.municipalities.map(clean).filter(Boolean) : [];
 const scoped = (prefecture && prefecture !== 'all') || municipalities.length > 0;
 const municipalityAllowed = hasFeature(features, 'weatherMunicipality');
 if (scoped && !municipalityAllowed) return null;
 const products = Array.isArray(rule?.products) ? rule.products.filter(id => PRODUCT_SET.has(id)) : [];
 // The home server treats an empty list as "all products"; never send that by accident.
 if (!products.length) return null;
 return {
  region, tier, products,
  minSeverity: SEVERITIES.has(rule?.minSeverity) ? rule.minSeverity : 'warning',
  ...(scoped ? {prefecture, municipalities} : {}),
  municipalityDetail: rule?.municipalityDetail === true && municipalityAllowed,
 };
}

// earthquake-map snapshot fields. Pro-only keys are emitted only when set and only for a
// Pro/custom account: the home server drops a Plus rule that carries any of them.
// Thresholds narrow the delivery, so a downgraded rule with thresholds is suspended (never
// widened to "every earthquake"); the centre municipality only changes the framing and is dropped.
// warning-table snapshot fields. Tables the contract no longer covers are dropped (fewer images,
// never wider); "every" falls back to "changed" (fewer deliveries) when warningTableEvery is gone.
function warningTableSnapshotFields(rule, features, tier) {
 const requested = Array.isArray(rule?.tables) ? rule.tables : [];
 const tables = WARNING_TABLE_KINDS.map(([id]) => id).filter(id => requested.includes(id) && hasFeature(features, WARNING_TABLE_FEATURE[id]));
 if (!tables.length) return null;
 const rawRegions = Array.isArray(rule?.regions) ? rule.regions.map(clean).filter(id => id && id !== 'all') : [];
 if (rawRegions.some(id => !EQ_REGION_SET.has(id))) return null;
 const needsRegions = tables.includes('regional') || tables.includes('timeseries');
 const regions = needsRegions ? EARTHQUAKE_MAP_REGION_IDS.filter(id => rawRegions.includes(id)) : [];
 if (needsRegions && !regions.length) return null;
 const deliverOn = rule?.deliverOn === 'every' && hasFeature(features, 'warningTableEvery') ? 'every' : 'changed';
 return {region: 'all', tier, tables, regions, deliverOn, showAllAreas: rule?.showAllAreas === true};
}

function earthquakeMapSnapshotFields(rule, features, tier) {
 const allowedProducts = hasFeature(features, 'eewMap') ? EQ_PRODUCTS_WITH_LEGACY : EQ_PRODUCTS;
 const products = Array.isArray(rule?.products) ? allowedProducts.filter(id => rule.products.includes(id)) : [...allowedProducts.filter(id => id !== EEW_WARNING_PRODUCT)];
 // The home server treats an empty list as "all products"; never send that by accident.
 if (!products.length) return null;
 const minText = clean(rule?.minIntensity);
 const minIntensity = minText && minText !== 'all' ? minText : null;
 if (minIntensity && !EQ_INTENSITY_SET.has(minIntensity)) return null;
 const rawRegions = rule?.regionMinIntensity && typeof rule.regionMinIntensity === 'object' && !Array.isArray(rule.regionMinIntensity) ? rule.regionMinIntensity : {};
 const regionMinIntensity = {};
 for (const [region, value] of Object.entries(rawRegions)) {
  const threshold = clean(value);
  if (!threshold || threshold === 'all') continue;
  if (!EQ_REGION_SET.has(region) || (threshold !== 'none' && !EQ_INTENSITY_SET.has(threshold))) return null;
  regionMinIntensity[region] = threshold;
 }
 const regions = EARTHQUAKE_MAP_REGION_IDS.filter(id => id in regionMinIntensity);
 const lgText = clean(rule?.minLgInt);
 const minLgInt = lgText && lgText !== 'all' ? lgText : null;
 if (minLgInt && !EQ_LG_SET.has(minLgInt)) return null;
 const pro = hasFeature(features, 'earthquakeMapFilter') && (tier === 'pro' || tier === 'custom');
 if ((minIntensity || regions.length || minLgInt) && !pro) return null;
 const centre = clean(rule?.centerMunicipality);
 const centerMunicipality = pro && /^\d{7}$/.test(centre) ? centre : null;
 return {
  region: 'all', tier, products,
  ...(minIntensity ? {minIntensity} : {}),
  ...(regions.length ? {regionMinIntensity: Object.fromEntries(regions.map(id => [id, regionMinIntensity[id]]))} : {}),
  ...(minLgInt ? {minLgInt} : {}),
  ...(centerMunicipality ? {centerMunicipality} : {}),
 };
}
