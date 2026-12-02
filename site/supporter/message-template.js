export const SAMPLE_MESSAGES = {
 earthquake: '地震がありました。最大震度は{MaxInt}です。',
 eew: '緊急地震速報です。予想最大震度は{MaxInt}です。',
 weather: '気象情報が発表されました。',
};
const COMMON_VARS = [
 {name:'type',desc:'情報種別',sample:'地震情報'},
 {name:'detail',desc:'詳細種別',sample:'震度速報'},
 {name:'headline',desc:'見出し',sample:'見出しテキスト'},
 {name:'report_time',desc:'発表時刻',sample:'2023/01/01 12:00'},
 {name:'event_id',desc:'識別ID',sample:'20230101120000'},
 {name:'info_type',desc:'情報の種類',sample:'発表'},
 {name:'regions',desc:'対象地方',sample:'関東甲信地方'},
 {name:'prefectures',desc:'対象都道府県',sample:'東京都'},
 {name:'tsunami',desc:'津波の有無',sample:'津波の心配なし'}
];
const TSUNAMI_VARS = [
 {name:'tsunami_grade',desc:'津波の種別',sample:'津波注意報'},
 {name:'tsunami_areas',desc:'対象の津波予報区',sample:'東京湾内湾'},
 {name:'tsunami_max_height',desc:'予想される津波の高さ',sample:'1m'},
 {name:'tsunami_arrival',desc:'到達予想時刻',sample:'第1波到達を確認'},
];
export const TEMPLATE_VARIABLES = {
 common: COMMON_VARS.filter(v=>v.name!=='tsunami'),
 earthquake: [...COMMON_VARS, {name:'magnitude',desc:'マグニチュード',sample:'7.0'},{name:'MaxInt',desc:'最大震度',sample:'5強'},{name:'epicenter',desc:'震央地名',sample:'東京湾'},{name:'depth',desc:'深さ',sample:'50km'},{name:'origin_time',desc:'発生時刻',sample:'2023/01/01 11:59'},{name:'comment',desc:'付加情報',sample:'津波の心配はありません'},{name:'max_int_areas',desc:'最大震度の地域',sample:'東京都２３区'},{name:'prev_magnitude',desc:'前回マグニチュード',sample:'6.8'},{name:'prev_MaxInt',desc:'前回最大震度',sample:'5弱'}],
 eew: [...COMMON_VARS.filter(v=>v.name!=='tsunami'), {name:'magnitude',desc:'マグニチュード',sample:'7.0'},{name:'MaxInt',desc:'最大震度',sample:'5強'},{name:'epicenter',desc:'震央地名',sample:'東京湾'},{name:'depth',desc:'深さ',sample:'50km'},{name:'origin_time',desc:'発生時刻',sample:'2023/01/01 11:59'},{name:'eew_serial',desc:'報数',sample:'第1報'},{name:'eew_areas',desc:'警報対象地域',sample:'関東'},{name:'is_warning',desc:'警報かどうか',sample:'警報'}],
 weather: [...COMMON_VARS.filter(v=>v.name!=='tsunami'), {name:'warning_names',desc:'警報等の名前',sample:'大雨警報'},{name:'areas',desc:'対象地域',sample:'東京都'},{name:'cities',desc:'対象市区町村',sample:'千代田区'},{name:'kind',desc:'種類',sample:'警報'},{name:'status',desc:'状態',sample:'発表'},...TSUNAMI_VARS],
 tsunami: [...COMMON_VARS.filter(v=>v.name!=='tsunami'), ...TSUNAMI_VARS]
};
export function allowedVariables(type) {
 return TEMPLATE_VARIABLES[type]?.map(v=>v.name) || [];
}
export function validateTemplate(template, type, options = {}) {
 if (!template || typeof template !== 'object') throw new Error('テンプレートの形式が不正です。');
 const { format, content, username, avatarUrl, embed, roleMentions } = template;
 if (!['text', 'embed'].includes(format)) throw new Error('formatはtextまたはembedを指定してください。');
 if (content && typeof content !== 'string') throw new Error('contentは文字列を指定してください。');
 if (content && content.length > 2000) throw new Error('contentは2000文字以内で指定してください。');
 if (username && typeof username !== 'string') throw new Error('usernameは文字列を指定してください。');
 if (username && username.length > 80) throw new Error('usernameは80文字以内で指定してください。');
 if (avatarUrl) {
  if (typeof avatarUrl !== 'string' || avatarUrl.length > 512 || !avatarUrl.startsWith('https://')) throw new Error('avatarUrlは512文字以内のhttps URLを指定してください。');
 }
 if (roleMentions) {
  if (!Array.isArray(roleMentions) || roleMentions.length > 10) throw new Error('roleMentionsは10件までの配列を指定してください。');
  if (roleMentions.some(id => typeof id !== 'string' || !/^\d{17,20}$/.test(id))) throw new Error('roleMentionsには17〜20桁の数字を指定してください。');
 }
 const allowed = new Set(options.allowed || []);
 const validateVars = (text, fieldName) => {
  if (!text) return;
  const matches = text.match(/\{[^}]+\}/g);
  if (matches) {
   for (const match of matches) {
    const varName = match.slice(1, -1);
    if (!allowed.has(varName)) throw new Error(`${fieldName}に未対応の変数 {${varName}} が含まれています。`);
   }
  }
 };
 validateVars(content, 'content');
 validateVars(username, 'username');
 let validEmbed = undefined;
 if (format === 'embed' && embed) {
  if (typeof embed !== 'object') throw new Error('embedの形式が不正です。');
  const { title, description, color, footer, url } = embed;
  if (title && typeof title !== 'string') throw new Error('embed.titleは文字列を指定してください。');
  if (title && title.length > 256) throw new Error('embed.titleは256文字以内で指定してください。');
  validateVars(title, 'embed.title');
  if (description && typeof description !== 'string') throw new Error('embed.descriptionは文字列を指定してください。');
  if (description && description.length > 4096) throw new Error('embed.descriptionは4096文字以内で指定してください。');
  validateVars(description, 'embed.description');
  if (color !== undefined) {
   if (!Number.isInteger(color) || color < 0 || color > 16777215) throw new Error('embed.colorは0から16777215の整数を指定してください。');
  }
  if (footer && typeof footer !== 'string') throw new Error('embed.footerは文字列を指定してください。');
  if (footer && footer.length > 2048) throw new Error('embed.footerは2048文字以内で指定してください。');
  validateVars(footer, 'embed.footer');
  if (url) {
   if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('embed.urlはhttps URLを指定してください。');
  }
  validEmbed = { title: title || '', description: description || '', color: color !== undefined ? color : 0, footer: footer || '', url: url || '' };
 }
 return {
  format,
  content: content || '',
  username: username || '',
  avatarUrl: avatarUrl || '',
  embed: validEmbed,
  roleMentions: roleMentions ? [...roleMentions] : []
 };
}
