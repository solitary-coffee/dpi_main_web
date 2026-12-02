import { TEMPLATE_VARIABLES, validateTemplate, allowedVariables } from './message-template.js';

const $ = id => document.getElementById(id);
let currentType = 'earthquake';

function insertText(text) {
 const active = document.activeElement;
 if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
  const start = active.selectionStart;
  const end = active.selectionEnd;
  active.value = active.value.substring(0, start) + text + active.value.substring(end);
  active.selectionStart = active.selectionEnd = start + text.length;
  updatePreview();
 }
}

function updatePreview() {
 try {
  const tpl = buildTemplate();
  let vars = {};
  for(const v of TEMPLATE_VARIABLES[currentType] || []) vars[v.name] = v.sample;
  const replaceVars = text => text ? text.replace(/\{([^}]+)\}/g, (m, key) => vars[key] !== undefined ? vars[key] : m) : '';
  const parts = [];
  if(tpl.content) parts.push(replaceVars(tpl.content));
  if(tpl.format === 'embed' && tpl.embed) {
   parts.push(`[Embed] ${replaceVars(tpl.embed.title)}\n${replaceVars(tpl.embed.description)}\n${replaceVars(tpl.embed.footer)}`);
  }
  $('preview').textContent = parts.join('\n');
 } catch(e) {
  $('preview').textContent = e.message;
 }
}

function buildTemplate() {
 const colorHex = $('input-embed-color').value;
 const tpl = {
  format: $('input-format').value,
  content: $('input-content').value,
  username: $('input-username').value,
  avatarUrl: $('input-avatarUrl').value,
  roleMentions: $('input-roles').value.split(',').map(s=>s.trim()).filter(Boolean),
 };
 if(tpl.format === 'embed'){
  tpl.embed = {
   title: $('input-embed-title').value,
   description: $('input-embed-description').value,
   color: parseInt(colorHex.replace('#',''), 16) || 0,
   footer: $('input-embed-footer').value,
   url: $('input-embed-url').value,
  };
 }
 return tpl;
}

$('input-format').onchange = e => {
 $('embed-fields').style.display = e.target.value === 'embed' ? 'block' : 'none';
 updatePreview();
};
$('template-form').addEventListener('input', updatePreview);

window.addEventListener('message', e => {
 if (e.origin !== window.origin) return;
 if (e.data?.type === 'INIT') {
  currentType = e.data.ruleType;
  const vars = TEMPLATE_VARIABLES[currentType] || [];
  $('variable-buttons').replaceChildren();
  for (const v of vars) {
   const b = document.createElement('button');
   b.type = 'button';
   b.textContent = `${v.desc} {${v.name}}`;
   b.onclick = () => insertText(`{${v.name}}`);
   $('variable-buttons').append(b);
  }
  const tpl = e.data.template || {format: 'text'};
  $('input-format').value = tpl.format;
  $('input-content').value = tpl.content || '';
  $('input-username').value = tpl.username || '';
  $('input-avatarUrl').value = tpl.avatarUrl || '';
  if (tpl.embed) {
   $('input-embed-title').value = tpl.embed.title || '';
   $('input-embed-description').value = tpl.embed.description || '';
   $('input-embed-color').value = '#' + (tpl.embed.color || 0).toString(16).padStart(6, '0');
   $('input-embed-footer').value = tpl.embed.footer || '';
   $('input-embed-url').value = tpl.embed.url || '';
  }
  $('input-roles').value = (tpl.roleMentions || []).join(', ');
  $('input-format').dispatchEvent(new Event('change'));
 }
});

$('btn-save').onclick = () => {
 try {
  const tpl = buildTemplate();
  const valid = validateTemplate(tpl, currentType, {allowed: allowedVariables(currentType)});
  window.opener.postMessage({type: 'SAVE', template: valid}, window.origin);
 } catch(e) {
  alert(e.message);
 }
};
$('btn-cancel').onclick = () => {
 window.opener.postMessage({type: 'CANCEL'}, window.origin);
};

window.opener.postMessage({type: 'READY'}, window.origin);
