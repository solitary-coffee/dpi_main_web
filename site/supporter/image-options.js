export const IMAGE_OPTIONS = Object.freeze([
 Object.freeze({id:'eew-map',label:'緊急地震速報（警報）の図',yen:200,features:Object.freeze(['eewMap','eewMapRegion'])}),
 Object.freeze({id:'earthquake-map',label:'地震情報の図',yen:400,features:Object.freeze(['earthquakeMap','earthquakeMapFilter'])}),
 Object.freeze({id:'tsunami-map',label:'津波警報・注意報の図・表',yen:400,features:Object.freeze(['tsunamiMapNational','tsunamiMap','tsunamiEnlarged'])}),
 Object.freeze({id:'weather-map',label:'気象警報・注意報の地図',yen:400,features:Object.freeze(['weatherMap','weatherMunicipality'])}),
 Object.freeze({id:'warning-table',label:'気象警報・注意報の表',yen:200,features:Object.freeze(['warningTableNational','warningTableRegional','warningTableTimeseries','warningTableEvery'])}),
 Object.freeze({id:'hires-radar',label:'雨雲レーダー（高解像度版）',yen:300,features:Object.freeze(['hiresRadar','hiresRadarRainbandOnly','hiresRadarThreshold','hiresRadarInterval','hiresRadarForecast'])}),
 Object.freeze({id:'thunder-radar',label:'雷レーダー（全国）',yen:300,features:Object.freeze(['thunderRadar'])}),
 Object.freeze({id:'upcoming-rain',label:'今後の雨',yen:300,features:Object.freeze(['upcomingRain'])}),
 Object.freeze({id:'himawari',label:'気象衛星ひまわり',yen:200,features:Object.freeze(['himawari'])}),
 Object.freeze({id:'weather-distribution',label:'天気分布予報',yen:200,features:Object.freeze(['weatherDistribution'])}),
 Object.freeze({id:'amedas',label:'アメダス（全国）',yen:200,features:Object.freeze(['amedas'])}),
 Object.freeze({id:'volcano',label:'火山情報の図',yen:300,features:Object.freeze(['volcano'])}),
 Object.freeze({id:'typhoon',label:'台風の進路予想図',yen:300,features:Object.freeze(['typhoon'])}),
 Object.freeze({id:'record-heavy-rain',label:'記録的短時間大雨情報の図',yen:200,features:Object.freeze(['recordHeavyRain'])}),
]);

// 準備中の画像（プラン比較表の「準備中」と同じ）。正式リリースでは申し込めない。
export const PENDING_OPTION_IDS=Object.freeze(['thunder-radar','upcoming-rain','himawari','weather-distribution','amedas','volcano','typhoon','record-heavy-rain']);
export const optionPending=id=>PENDING_OPTION_IDS.includes(id);

const OPTION_BY_ID = new Map(IMAGE_OPTIONS.map(option => [option.id, option]));

export function imageOptionsMonthly(ids) {
 return [...new Set(Array.isArray(ids) ? ids : [])].reduce((total,id) => total + (OPTION_BY_ID.get(id)?.yen || 0), 0);
}

export function optionNeeded(planFeatures, option) {
 return planFeatures?.[option.features[0]] !== true;
}
