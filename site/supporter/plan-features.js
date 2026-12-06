import { IMAGE_OPTIONS, optionNeeded } from './image-options.js';

// Single source of truth for paid-plan feature flags.
// Imported by the Worker (worker/supporter-billing.js, supporter-geo.js, supporter.js,
// supporter-custom.js, supporter-snapshot.js, supporter-image-rules.js), by the dashboard
// (site/supporter/app.js) and by the admin screen (site/supporter-admin/app.js), so the server
// checks and the client UI can never drift apart. Keep this file dependency-free.
export const ACTIVE_PLAN_STATUSES = Object.freeze(['active', 'trialing', 'past_due', 'unpaid', 'paused']);
// Custom contracts keep their features while past_due/unpaid, like the standard plans: delivery stops at
// 0:00 JST on the 1st of the next month (supporter_dunning), not at the failed payment.
const PLAN_RANK = Object.freeze({supporter: 0, plus: 1, pro: 2, ultra: 3});
// ultra は通常は開発者アカウント専用。公開時だけ購入カタログに出す。

// Every grantable feature. `plan` = the cheapest standard plan that includes it
// (supporter = Basic). `requires` = at least one of these must also be granted
// (a custom contract that breaks this is rejected by the admin API).
// `section` groups the admin checkboxes; labels are shown to administrators as is.
export const FEATURE_SECTIONS = Object.freeze([
 ['message-template', '配信文面のカスタム'],
 ['text', '文字の通知ルール'],
 ['eew-map', '緊急地震速報（警報）の図'],
 ['weather-map', '気象警報・注意報の地図'],
 ['river-flood', '指定河川洪水予報'],
 ['warning-table', '気象警報・注意報の表'],
 ['warning-timeseries', '気象警報・注意報の時系列予想'],
 ['hires-radar', '雨雲レーダー（高解像度版）'],
 ['tsunami-map', '津波警報・注意報・津波観測（地図・表）'],
 ['earthquake-map', '地震情報（図）'],
 ['extra-images', '追加画像'],
]);
export const FEATURE_DEFINITIONS = Object.freeze([
 {name: 'messageTemplate', section: 'message-template', plan: 'ultra', label: '配信文面のカスタム（テキスト・embed・変数・ロールメンション）'},
 // --- text rules (earthquake / eew / weather / rain-radar) ---
 {name: 'rainfallThreshold', section: 'text', plan: 'plus', label: '雨雲レーダー（簡略版）：1時間降水量のしきい値'},
 {name: 'eewWarningArea', section: 'text', plan: 'plus', label: '緊急地震速報（警報）：警報の対象地方の条件'},
 {name: 'prefectureScope', section: 'text', plan: 'plus', label: '都道府県単位の指定'},
 {name: 'municipalityScope', section: 'text', plan: 'pro', label: '市区町村単位の指定', requires: ['prefectureScope']},
 {name: 'strictMunicipality', section: 'text', plan: 'pro', label: '指定した市区町村だけの本文抽出', requires: ['municipalityScope']},
 {name: 'complexConditions', section: 'text', plan: 'pro', label: 'AND・OR・追加条件'},
 {name: 'multiDestination', section: 'text', plan: 'pro', label: '1つのルールから複数チャンネルへ配信'},
 // --- eew-map: 緊急地震速報（警報）の図 (VXSE43) ---
 {name: 'eewMap', section: 'eew-map', plan: 'supporter', label: '全国：警報が発表されたら配信'},
 {name: 'eewMapRegion', section: 'eew-map', plan: 'plus', label: '地方を選んで、その地方が対象になったときだけ配信', requires: ['eewMap']},
 // --- weather-map: 気象警報・注意報の地図 ---
 {name: 'weatherMap', section: 'weather-map', plan: 'plus', label: '全国・地方の選択'},
 {name: 'weatherBulletin', section: 'weather-map', plan: 'plus', label: '気象防災速報（竜巻注意情報・線状降水帯・記録的短時間大雨情報）'},
 {name: 'weatherMunicipality', section: 'weather-map', plan: 'pro', label: '都道府県・市区町村の指定と市区町村の詳細', requires: ['weatherMap']},
 // --- river-flood: 指定河川洪水予報 (VXKO50-VXKO89) ---
 {name: 'riverFlood', section: 'river-flood', plan: 'pro', label: '全国・地方の選択'},
 // --- warning-table: 気象警報・注意報の表 (VPWS50) ---
 {name: 'warningTableNational', section: 'warning-table', plan: 'plus', label: '全国の表'},
 {name: 'warningTableRegional', section: 'warning-table', plan: 'pro', label: '地方の表（地方を選ぶ）'},
 {name: 'warningTableEvery', section: 'warning-table', plan: 'pro', label: '発表のたびに毎回配信（表・時系列予想。「内容が変わったときだけ」は常に利用可）', requires: ['warningTableNational', 'warningTableRegional', 'warningTableTimeseries']},
 // --- warning-timeseries: 気象警報・注意報の時系列予想 (VPWP50) ---
 {name: 'warningTableTimeseries', section: 'warning-timeseries', plan: 'pro', label: '時系列予想（地方を選ぶ・複数可）'},
 // --- hires-radar: 雨雲レーダー（高解像度版） ---
 {name: 'hiresRadar', section: 'hires-radar', plan: 'plus', label: '全国・地方の選択・定時配信（30分・1・3・6・12時間ごと）・線状降水帯の表示'},
 {name: 'hiresRadarRainbandOnly', section: 'hires-radar', plan: 'plus', label: '線状降水帯の解析があるときだけ配信', requires: ['hiresRadar']},
 {name: 'hiresRadarThreshold', section: 'hires-radar', plan: 'pro', label: '閾値以上で配信（10・20・30・50・80mm/h）', requires: ['hiresRadar']},
 {name: 'hiresRadarInterval', section: 'hires-radar', plan: 'pro', label: '配信頻度を自由に指定（10分〜24時間・10分単位）', requires: ['hiresRadar']},
 {name: 'hiresRadarForecast', section: 'hires-radar', plan: 'pro', label: '1時間先までの予想（GIF・配信頻度は10分〜12時間）', requires: ['hiresRadar']},
 // --- tsunami-map: 津波警報・注意報の図・表 ---
 {name: 'tsunamiMapNational', section: 'tsunami-map', plan: 'supporter', label: '全国の地図だけ'},
 {name: 'tsunamiMap', section: 'tsunami-map', plan: 'plus', label: '全国・地方の選択（地図・表・津波観測の表）'},
 {name: 'tsunamiEnlarged', section: 'tsunami-map', plan: 'pro', label: '発表地域の拡大図', requires: ['tsunamiMap']},
 // --- earthquake-map: 地震情報の図 ---
 {name: 'earthquakeMap', section: 'earthquake-map', plan: 'plus', label: 'すべての地震情報（種類を選択）'},
 {name: 'earthquakeMapFilter', section: 'earthquake-map', plan: 'pro', label: '震度・長周期地震動階級のしきい値と地図の中心の指定', requires: ['earthquakeMap']},
 // --- additional images ---
 {name: 'thunderRadar', section: 'extra-images', plan: 'plus', label: '雷レーダー（全国）'},
 {name: 'thunderRadarRegion', section: 'extra-images', plan: 'pro', label: '雷レーダーの地方指定', requires: ['thunderRadar']},
 {name: 'thunderRadarThreshold', section: 'extra-images', plan: 'pro', label: '雷活動度のしきい値', requires: ['thunderRadar']},
 {name: 'thunderRadarInterval', section: 'extra-images', plan: 'pro', label: '雷レーダーの配信頻度を自由に指定', requires: ['thunderRadar']},
 {name: 'thunderRadarForecast', section: 'extra-images', plan: 'pro', label: '雷レーダーの予想・履歴', requires: ['thunderRadar']},
 {name: 'upcomingRain', section: 'extra-images', plan: 'pro', label: '今後の雨'},
 {name: 'himawari', section: 'extra-images', plan: 'plus', label: '気象衛星ひまわり'},
 {name: 'weatherDistribution', section: 'extra-images', plan: 'pro', label: '天気分布予報'},
 {name: 'amedas', section: 'extra-images', plan: 'plus', label: 'アメダス（全国）'},
 {name: 'amedasRegion', section: 'extra-images', plan: 'pro', label: 'アメダスの地方指定・過去の実測', requires: ['amedas']},
 {name: 'volcano', section: 'extra-images', plan: 'plus', label: '火山情報の図'},
 {name: 'typhoon', section: 'extra-images', plan: 'plus', label: '台風の進路予想図'},
].map(item => Object.freeze({...item, requires: Object.freeze(item.requires || [])})));

export const FEATURE_NAMES = Object.freeze(FEATURE_DEFINITIONS.map(item => item.name));
const FEATURE_SET = new Set(FEATURE_NAMES);
const DEFINITION = new Map(FEATURE_DEFINITIONS.map(item => [item.name, item]));

// Image rule type -> features that allow creating that type at all (any one is enough).
export const IMAGE_TYPE_FEATURES = Object.freeze({
 'eew-map': Object.freeze(['eewMap']),
 'hires-radar': Object.freeze(['hiresRadar']),
 'tsunami-map': Object.freeze(['tsunamiMap', 'tsunamiMapNational']),
 'weather-map': Object.freeze(['weatherMap']),
 'weather-bulletin': Object.freeze(['weatherBulletin']),
 'river-flood': Object.freeze(['riverFlood']),
 'earthquake-map': Object.freeze(['earthquakeMap']),
 'warning-table': Object.freeze(['warningTableNational', 'warningTableRegional']),
 'warning-timeseries': Object.freeze(['warningTableTimeseries']),
 'thunder-radar': Object.freeze(['thunderRadar']),
 'upcoming-rain': Object.freeze(['upcomingRain']),
 'himawari': Object.freeze(['himawari']),
 'weather-distribution': Object.freeze(['weatherDistribution']),
 'amedas': Object.freeze(['amedas']),
 'volcano': Object.freeze(['volcano']),
 'typhoon': Object.freeze(['typhoon']),
});
const IMAGE_BASE_FEATURES = [...new Set(Object.values(IMAGE_TYPE_FEATURES).flat())];

export function sortFeatureNames(names) {
 return [...new Set((Array.isArray(names) ? names : []).filter(name => FEATURE_SET.has(name)))].sort();
}

// Feature names of a legacy custom contract (saved before per-contract feature flags existed):
// every image feature (custom used to match Pro) plus the rainfall threshold, and the text
// features its old columns allowed. migrations/0032 writes exactly this list into features_json.
const AFTER_LEGACY = new Set(['messageTemplate', 'tsunamiMapNational', 'hiresRadarRainbandOnly', 'hiresRadarInterval', 'hiresRadarForecast', 'riverFlood', 'thunderRadar', 'thunderRadarRegion', 'thunderRadarThreshold', 'thunderRadarInterval', 'thunderRadarForecast', 'upcomingRain', 'himawari', 'weatherDistribution', 'amedas', 'amedasRegion', 'volcano', 'typhoon', 'weatherBulletin']);
export function legacyCustomFeatureNames(flags = {}) {
 const branching = flags.municipalityBranching === true;
 // 後から増えた機能（AFTER_LEGACY）は含めない（従来のカスタム契約の一覧 = migrations/0032 は変えない）
 const names = FEATURE_DEFINITIONS.filter(item => item.section !== 'text' && !AFTER_LEGACY.has(item.name)).map(item => item.name);
 names.push('rainfallThreshold');
 if (branching) names.push('prefectureScope', 'municipalityScope');
 if (branching && flags.contentExtraction === true) names.push('strictMunicipality');
 if (flags.complexConditions === true) names.push('complexConditions');
 if (flags.multiDestination === true) names.push('multiDestination');
 return sortFeatureNames(names);
}

// Adds the derived legacy flag `imageDelivery` (= at least one image rule type is available).
// It is kept so older call sites keep working; it is never a grantable feature by itself.
function withDerived(flags) {
 // 気象防災速報は、気象警報・注意報の地図（weatherMap）を使える契約には従来どおり含まれる
 return Object.freeze({...flags, weatherBulletin: flags.weatherBulletin === true || flags.weatherMap === true, imageDelivery: IMAGE_BASE_FEATURES.some(name => flags[name] === true || (name === 'weatherBulletin' && flags.weatherMap === true))});
}
const featureSet = enabled => withDerived(Object.fromEntries(FEATURE_NAMES.map(name => [name, enabled.includes(name)])));
const upTo = plan => FEATURE_DEFINITIONS.filter(item => PLAN_RANK[item.plan] <= PLAN_RANK[plan]).map(item => item.name);

export const NO_FEATURES = featureSet([]);
// Feature names per standard plan (also used by the admin presets).
export const PLAN_FEATURE_NAMES = Object.freeze({
 supporter: Object.freeze(upTo('supporter')),
 plus: Object.freeze(upTo('plus')),
 pro: Object.freeze(upTo('pro')),
 ultra: Object.freeze(upTo('ultra')),
});
export const PLAN_FEATURES = Object.freeze({
 supporter: featureSet(PLAN_FEATURE_NAMES.supporter),
 plus: featureSet(PLAN_FEATURE_NAMES.plus),
 pro: featureSet(PLAN_FEATURE_NAMES.pro),
 ultra: featureSet(PLAN_FEATURE_NAMES.ultra),
 // Fallback for a custom contract without per-contract flags (legacy columns all off).
 custom: featureSet(legacyCustomFeatureNames({})),
});

// A custom contract always includes every Basic feature (the comparison page promises it).
export function withBasicFeatures(names) {
 return sortFeatureNames([...(Array.isArray(names) ? names : []), ...PLAN_FEATURE_NAMES.supporter]);
}

// The first broken dependency in a list of feature names ({name, requires}), or null.
export function missingFeatureDependency(names) {
 const set = new Set(names);
 for (const name of FEATURE_NAMES) {
  if (!set.has(name)) continue;
  const requires = DEFINITION.get(name).requires;
  if (requires.length && !requires.some(item => set.has(item))) return {name, requires};
 }
 return null;
}

export function featureLabel(name) {
 const item = DEFINITION.get(name);
 if (!item) return name;
 const section = FEATURE_SECTIONS.find(([id]) => id === item.section)?.[1] || '';
 return `${section}：${item.label}`;
}

function isCustom(item) {
 return item?.managedCustom === true || item?.planId === 'custom';
}

// Per-contract feature names of a custom subscription summary (enrichCustomSubscriptions sets
// `customFeatures`); falls back to the legacy column flags for older data.
function customFeatureNames(item) {
 if (Array.isArray(item?.customFeatures)) return withBasicFeatures(item.customFeatures);
 return withBasicFeatures(legacyCustomFeatureNames(item || {}));
}

// Features granted by one subscription summary, or null when it grants nothing.
export function subscriptionFeatures(item) {
 if (!item || item.recognizedPlan === false || !ACTIVE_PLAN_STATUSES.includes(item.status)) return null;
 if (isCustom(item)) {
  if (item.managedCustom !== true && item.recognizedPlan !== true) return null;
  return featureSet(customFeatureNames(item));
 }
 const base = PLAN_FEATURES[item.planId];
 if (!base) return null;
 const names = FEATURE_NAMES.filter(name => base[name] === true);
 // 画像オプションは通常プランだけに加算し、カスタム契約の機能には混ぜない。
 for (const id of Array.isArray(item.imageOptions) ? item.imageOptions : []) {
  const option = IMAGE_OPTIONS.find(candidate => candidate.id === id);
  if (option && optionNeeded(base, option)) names.push(...option.features);
 }
 return featureSet(sortFeatureNames(names));
}

// Union of the features of every active subscription of one account.
export function planFeatures(subscriptions = []) {
 const result = {...NO_FEATURES};
 for (const item of Array.isArray(subscriptions) ? subscriptions : []) {
  const features = subscriptionFeatures(item);
  if (!features) continue;
  for (const name of FEATURE_NAMES) if (features[name] === true) result[name] = true;
 }
 return withDerived(result);
}

export function hasFeature(features, name) {
 return features?.[name] === true;
}

// Sorted names of the granted features (sent to the home server as `features` on image rules).
export function featureList(features) {
 return FEATURE_NAMES.filter(name => features?.[name] === true).sort();
}

// True when the features allow creating at least the basic form of an image rule type.
export function imageTypeAllowed(features, type) {
 return (IMAGE_TYPE_FEATURES[type] || []).some(name => features?.[name] === true);
}

// Best plan tier for image rules ("supporter" | "plus" | "pro" | "custom"), or '' when the
// account has no image delivery. Sent to the home server as `tier` (fallback for home servers
// that do not read `features` yet; "supporter" only ever accompanies an eew-map rule or a national tsunami-map rule).
export function imageTier(subscriptions = []) {
 const rank = {supporter: 1, plus: 2, pro: 3, ultra: 3, custom: 4};
 let best = '';
 for (const item of Array.isArray(subscriptions) ? subscriptions : []) {
  const features = subscriptionFeatures(item);
  if (!features?.imageDelivery) continue;
  // ultra は自宅側が未対応の tier のため pro として送る（features で追加分を伝える）
  // Basic の追加画像と Ultra は、旧受信側の画像種類検査を通すため pro として送る。
  const tier = isCustom(item) ? 'custom' : item.planId === 'ultra' || (item.planId === 'supporter' && Array.isArray(item.imageOptions) && item.imageOptions.length) ? 'pro' : item.planId;
  if (rank[tier] && (!best || rank[tier] > rank[best])) best = tier;
 }
 return best;
}
