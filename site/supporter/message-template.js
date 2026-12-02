import TEMPLATE_VARIABLE_CONTRACT from './message-template-variables.json' with { type: 'json' };

export const SAMPLE_MESSAGES = {
 earthquake: '地震情報が発表されました。',
 eew: '緊急地震速報が発表されました。',
 tsunami: '津波情報が発表されました。',
 weather: '気象情報が発表されました。',
};

function variablesFor(typeDefinition, detail) {
 const common = Array.isArray(typeDefinition?.commonVariables) ? typeDefinition.commonVariables : [];
 const specific = Array.isArray(typeDefinition?.details?.[detail]?.variables) ? typeDefinition.details[detail].variables : [];
 return [...common, ...specific].map(({name, desc, sample}) => ({name, desc, sample}));
}
export const TEMPLATE_VARIABLES = Object.freeze(Object.fromEntries(
 Object.entries(TEMPLATE_VARIABLE_CONTRACT.types).map(([type, definition]) => [
  type,
  Object.freeze(Object.fromEntries(Object.keys(definition.details).map(detail => [detail, Object.freeze(variablesFor(definition, detail))]))),
 ])
));

export function allowedVariables(type, detail = 'all') {
 return (TEMPLATE_VARIABLES[type]?.[detail] || []).map(variable => variable.name);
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
 const invalidVariables = new Set();
 const validateVars = text => {
  if (!text) return;
  const matches = text.match(/\{[^}]+\}/g);
  if (matches) {
   for (const match of matches) {
    const varName = match.slice(1, -1);
    if (!allowed.has(varName)) invalidVariables.add(varName);
   }
  }
 };
 validateVars(content);
 validateVars(username);
 let validEmbed = undefined;
 if (format === 'embed' && embed) {
  if (typeof embed !== 'object') throw new Error('embedの形式が不正です。');
  const { title, description, color, footer, url } = embed;
  if (title && typeof title !== 'string') throw new Error('embed.titleは文字列を指定してください。');
  if (title && title.length > 256) throw new Error('embed.titleは256文字以内で指定してください。');
  validateVars(title);
  if (description && typeof description !== 'string') throw new Error('embed.descriptionは文字列を指定してください。');
  if (description && description.length > 4096) throw new Error('embed.descriptionは4096文字以内で指定してください。');
  validateVars(description);
  if (color !== undefined) {
   if (!Number.isInteger(color) || color < 0 || color > 16777215) throw new Error('embed.colorは0から16777215の整数を指定してください。');
  }
  if (footer && typeof footer !== 'string') throw new Error('embed.footerは文字列を指定してください。');
  if (footer && footer.length > 2048) throw new Error('embed.footerは2048文字以内で指定してください。');
  validateVars(footer);
  if (url) {
   if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('embed.urlはhttps URLを指定してください。');
  }
  validEmbed = { title: title || '', description: description || '', color: color !== undefined ? color : 0, footer: footer || '', url: url || '' };
 }
 if (invalidVariables.size) {
  const variables = [...invalidVariables].map(name => `{${name}}`).join('、');
  throw Object.assign(new Error(`この情報種別・詳細では使用できない変数があります: ${variables}`), {status: 400});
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
