import { TEMPLATE_VARIABLES, validateTemplate, allowedVariables } from './message-template.js';

// 配信文面のカスタム（別タブ）。ルールの画面（開いた元のタブ）と postMessage でやりとりする。
// 親 → 子: INIT {ruleType, detail, template, typeOptions:[[id,名前]], detailOptions:{種類:[[id,名前,無効?]]}}
// 子 → 親: READY / SAVE {template|null, ruleType, detail} / CANCEL（同じオリジンだけ）

const $ = id => document.getElementById(id);
let typeOptions = [['earthquake', '地震情報'], ['eew', '緊急地震速報'], ['tsunami', '津波情報'], ['weather', '気象情報']];
let detailOptions = {};
let activeField = null;
let ready = false;

function notice(message, kind = '') {
 const element = $('editor-status');
 element.textContent = message;
 element.className = `notice ${kind}`.trim();
 element.hidden = !message;
}

function fillSelect(select, values, current) {
 select.replaceChildren();
 for (const [value, text, disabled] of values) {
  const option = document.createElement('option');
  option.value = value; option.textContent = text; if (disabled) option.disabled = true;
  select.append(option);
 }
 if (values.some(([value]) => value === current)) select.value = current;
}

function currentVariables() {
 const type = $('info-type').value;
 const detail = $('info-detail').value || 'all';
 return TEMPLATE_VARIABLES[type]?.[detail] || [];
}

function renderVariables() {
 const container = $('variable-buttons');
 container.replaceChildren();
 for (const variable of currentVariables()) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = `${variable.desc} {${variable.name}}`;
  button.title = `例：${variable.sample}`;
  button.addEventListener('click', () => insertVariable(variable.name));
  container.append(button);
 }
}

function insertVariable(name) {
 const target = activeField && activeField.isConnected ? activeField : $('input-content');
 const start = target.selectionStart ?? target.value.length;
 const end = target.selectionEnd ?? start;
 target.value = target.value.slice(0, start) + `{${name}}` + target.value.slice(end);
 target.focus();
 target.selectionStart = target.selectionEnd = start + name.length + 2;
 updatePreview();
}

function substitute(text) {
 const values = Object.fromEntries(currentVariables().map(variable => [variable.name, variable.sample]));
 return String(text || '').replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => (key in values ? values[key] : match));
}

function hexToInt(hex) { return parseInt(String(hex || '#000000').replace('#', ''), 16) || 0; }
function intToHex(value) { return '#' + Number(value || 0).toString(16).padStart(6, '0'); }

function roleIds() {
 return $('input-roles').value.split(',').map(item => item.trim()).filter(Boolean);
}

// プレビュー（Discord 風）。textContent だけで組み立てる
function updatePreview() {
 const format = $('input-format').value;
 $('embed-fields').hidden = format !== 'embed';
 $('color-text').textContent = $('input-embed-color').value.toUpperCase();
 $('pv-user').textContent = $('input-username').value || 'DPI-Bot';
 const avatar = $('input-avatarUrl').value.trim();
 $('pv-avatar').style.backgroundImage = /^https:\/\//.test(avatar) ? `url("${avatar.replace(/"/g, '%22')}")` : '';
 const content = $('pv-content');
 content.replaceChildren();
 for (const id of roleIds().slice(0, 10)) {
  const mention = document.createElement('span');
  mention.className = 'mention';
  mention.textContent = `@ロール(${id.slice(-4)})`;
  content.append(mention, ' ');
 }
 content.append(document.createTextNode(substitute($('input-content').value)));
 const embed = $('pv-embed');
 embed.hidden = format !== 'embed';
 if (format === 'embed') {
  embed.style.borderLeftColor = $('input-embed-color').value;
  const title = $('pv-title');
  title.textContent = substitute($('input-embed-title').value);
  title.className = 'embed-title' + (/^https:\/\//.test($('input-embed-url').value.trim()) ? '' : ' plain');
  $('pv-description').textContent = substitute($('input-embed-description').value);
  $('pv-footer').textContent = substitute($('input-embed-footer').value);
 }
}

function refreshDetails(keepDetail) {
 const type = $('info-type').value;
 fillSelect($('info-detail'), detailOptions[type] || [['all', 'すべて']], keepDetail || 'all');
 renderVariables();
 updatePreview();
}

function buildTemplate() {
 const template = {
  format: $('input-format').value,
  content: $('input-content').value,
  username: $('input-username').value.trim(),
  avatarUrl: $('input-avatarUrl').value.trim(),
  roleMentions: roleIds(),
 };
 if (template.format === 'embed') {
  template.embed = {
   title: $('input-embed-title').value,
   description: $('input-embed-description').value,
   color: hexToInt($('input-embed-color').value),
   footer: $('input-embed-footer').value,
   url: $('input-embed-url').value.trim(),
  };
 }
 return template;
}

function loadTemplate(template) {
 const t = template || { format: 'text' };
 $('input-format').value = t.format === 'embed' ? 'embed' : 'text';
 $('input-username').value = t.username || '';
 $('input-avatarUrl').value = t.avatarUrl || '';
 $('input-content').value = t.content || '';
 const embed = t.embed || {};
 $('input-embed-title').value = embed.title || '';
 $('input-embed-description').value = embed.description || '';
 $('input-embed-color').value = intToHex(embed.color === undefined ? 0x2e86de : embed.color);
 $('input-embed-footer').value = embed.footer || '';
 $('input-embed-url').value = embed.url || '';
 $('input-roles').value = (t.roleMentions || []).join(', ');
}

function postToParent(message) {
 if (!window.opener) { notice('ルールの画面（開いた元のタブ）が見つかりません。ルールの画面から開き直してください。', 'error'); return false; }
 window.opener.postMessage(message, window.location.origin);
 return true;
}

window.addEventListener('message', event => {
 if (event.origin !== window.location.origin || event.source !== window.opener) return;
 const data = event.data;
 if (!data || data.type !== 'INIT') return;
 if (Array.isArray(data.typeOptions) && data.typeOptions.length) typeOptions = data.typeOptions;
 detailOptions = data.detailOptions && typeof data.detailOptions === 'object' ? data.detailOptions : {};
 fillSelect($('info-type'), typeOptions, data.ruleType);
 loadTemplate(data.template);
 refreshDetails(data.detail);
 ready = true;
 notice(data.template ? '設定済みの文面を読み込みました。' : '新しい文面を作成します。');
});

$('info-type').addEventListener('change', () => refreshDetails('all'));
$('info-detail').addEventListener('change', () => { renderVariables(); updatePreview(); });
$('template-form').addEventListener('input', updatePreview);
$('template-form').addEventListener('focusin', event => {
 if (event.target.matches('input[type=text],textarea')) activeField = event.target;
});

$('btn-save').addEventListener('click', () => {
 if (!ready) return notice('ルールの画面から開き直してください。', 'error');
 const type = $('info-type').value;
 try {
  const detail = $('info-detail').value || 'all';
  const template = validateTemplate(buildTemplate(), type, { allowed: allowedVariables(type, detail) });
  if (postToParent({ type: 'SAVE', template, ruleType: type, detail: $('info-detail').value || 'all' })) notice('保存しました。ルールの画面に反映しています…', 'ok');
 } catch (error) {
  notice(error.message, 'error');
 }
});

$('btn-clear').addEventListener('click', () => {
 if (!ready) return notice('ルールの画面から開き直してください。', 'error');
 if (!window.confirm('文面のカスタムを解除して、標準の文面に戻します。よろしいですか？')) return;
 const type = $('info-type').value;
 postToParent({ type: 'SAVE', template: null, ruleType: type, detail: $('info-detail').value || 'all' });
});

$('btn-cancel').addEventListener('click', () => { postToParent({ type: 'CANCEL' }); window.close(); });

fillSelect($('info-type'), typeOptions, 'earthquake');
refreshDetails('all');
if (!postToParent({ type: 'READY' })) {
 $('btn-save').disabled = true; $('btn-clear').disabled = true;
}
