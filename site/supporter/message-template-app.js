import {TEMPLATE_VARIABLES,DATE_FORMATS,availableCollections,validateTemplate,renderTemplatePreviewParts,splitTemplatePreview} from './message-template.js';

// 配信文面のカスタム（別タブ）。親画面とは同一オリジンの postMessage だけで連携する。
const $=id=>document.getElementById(id);
let typeOptions=[['earthquake','地震情報'],['eew','緊急地震速報'],['tsunami','津波情報'],['weather','気象情報']];
let detailOptions={};let activeField=null;let ready=false;let templates={};let loadedKey='';

function notice(message,kind=''){const element=$('editor-status');element.textContent=message;element.className=`notice ${kind}`.trim();element.hidden=!message;}
function fillSelect(select,values,current){select.replaceChildren();for(const[value,text,disabled]of values.filter(([value])=>value!=='all')){const option=document.createElement('option');option.value=value;option.textContent=text;option.disabled=Boolean(disabled);select.append(option);}if([...select.options].some(option=>option.value===current))select.value=current;}
function key(){return`${$('info-type').value}:${$('info-detail').value}`;}
function currentVariables(){return TEMPLATE_VARIABLES[$('info-type').value]?.[$('info-detail').value]||[];}
function insertionTarget(){return activeField?.isConnected?activeField:$('input-content');}
function insertText(text,selectOffset=0){const target=insertionTarget();const start=target.selectionStart??target.value.length;const end=target.selectionEnd??start;target.value=target.value.slice(0,start)+text+target.value.slice(end);target.focus();target.selectionStart=target.selectionEnd=start+text.length+selectOffset;updatePreview();}

function renderVariables(){
 const container=$('variable-buttons');container.replaceChildren();
 for(const select of [$('date-variable'),$('regex-variable')]){select.replaceChildren();for(const variable of currentVariables()){const option=document.createElement('option');option.value=variable.name;option.textContent=`${variable.desc} {${variable.name}}`;select.append(option);}}
 for(const category of ['共通','詳細']){const variables=currentVariables().filter(variable=>variable.category===category);if(!variables.length)continue;const group=document.createElement('div');group.className='variable-group';const heading=document.createElement('strong');heading.textContent=category;group.append(heading);for(const variable of variables){const button=document.createElement('button');button.type='button';button.textContent=`${variable.desc} {${variable.name}}`;button.title=`例：${variable.sample}`;button.addEventListener('click',()=>insertText(`{${variable.name}}`));group.append(button);}container.append(group);}
}
function renderLoops(){
 const container=$('loop-buttons');container.replaceChildren();const labels={prefectures:'府県ごとの震度',areas:'地域ごとの震度',cities:'市区町村ごとの震度'};
 for(const collection of availableCollections($('info-type').value,$('info-detail').value)){const button=document.createElement('button');button.type='button';button.textContent=`${labels[collection]}：ループを挿入`;button.addEventListener('click',()=>insertText(`{#each ${collection} sep=、 max=10}{item.name}（{item.intensity}）{/each}`));container.append(button);}
 container.closest('.tool-row').hidden=!container.children.length;
}
const MD_INLINE=/`([^`\n]+)`|\|\|([\s\S]+?)\|\||\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*([^*\n]+)\*/u;
function appendMarkdown(container,text,depth=0){let rest=String(text);while(rest){const match=depth<4?MD_INLINE.exec(rest):null;if(!match){container.append(document.createTextNode(rest));return;}if(match.index)container.append(document.createTextNode(rest.slice(0,match.index)));const[,code,spoiler,bold,underline,strike,italic]=match;const tag=code!==undefined?['code','md-code']:spoiler!==undefined?['span','md-spoiler']:bold!==undefined?['strong','']:underline!==undefined?['span','md-underline']:strike!==undefined?['s','']:['em',''];const element=document.createElement(tag[0]);if(tag[1])element.className=tag[1];const inner=code??spoiler??bold??underline??strike??italic;if(code!==undefined)element.textContent=inner;else appendMarkdown(element,inner,depth+1);if(spoiler!==undefined)element.addEventListener('click',()=>element.classList.toggle('revealed'));container.append(element);rest=rest.slice(match.index+match[0].length);}}
function appendMarkdownLines(container,text){const lines=String(text).split('\n');lines.forEach((line,index)=>{if(index)container.append(document.createTextNode('\n'));const quote=/^> ?/u.exec(line);if(quote){const block=document.createElement('span');block.className='md-quote';appendMarkdown(block,line.slice(quote[0].length));container.append(block);}else appendMarkdown(container,line);});}
function appendPreviewParts(container,parts){for(const part of parts){if(typeof part==='string'){appendMarkdownLines(container,part);continue;}const loop=document.createElement('span');loop.className='loop-preview';loop.dataset.label=`ループ ×${part.iterations.length}`;part.iterations.forEach((iteration,index)=>{if(index)loop.append(document.createTextNode(part.sep));const item=document.createElement('span');item.className='loop-iteration';appendPreviewParts(item,iteration);loop.append(item);});container.append(loop);}}
function renderPreviewField(element,text,type,detail){element.replaceChildren();appendPreviewParts(element,renderTemplatePreviewParts(text,type,detail));}
function hexToInt(hex){return parseInt(String(hex||'#000000').replace('#',''),16)||0;}
function intToHex(value){return'#'+Number(value||0).toString(16).padStart(6,'0');}
function roleIds(){return $('input-roles').value.split(',').map(item=>item.trim()).filter(Boolean);}
function buildTemplate(){const template={format:$('input-format').value,content:$('input-content').value,username:$('input-username').value.trim(),avatarUrl:$('input-avatarUrl').value.trim(),roleMentions:roleIds()};if(template.format==='embed')template.embed={title:$('input-embed-title').value,description:$('input-embed-description').value,color:hexToInt($('input-embed-color').value),footer:$('input-embed-footer').value,url:$('input-embed-url').value.trim()};return template;}
function loadTemplate(template){const t=template||{format:'text'};$('input-format').value=t.format==='embed'?'embed':'text';$('input-username').value=t.username||'';$('input-avatarUrl').value=t.avatarUrl||'';$('input-content').value=t.content||'';const embed=t.embed||{};$('input-embed-title').value=embed.title||'';$('input-embed-description').value=embed.description||'';$('input-embed-color').value=intToHex(embed.color===undefined?0x2e86de:embed.color);$('input-embed-footer').value=embed.footer||'';$('input-embed-url').value=embed.url||'';$('input-roles').value=(t.roleMentions||[]).join(', ');}
function remember(){if(loadedKey)templates[loadedKey.split(':')[1]]=buildTemplate();}
function switchTemplate(){remember();loadedKey=key();loadTemplate(templates[$('info-detail').value]);renderVariables();renderLoops();updatePreview();}

function updatePreview(){
 const type=$('info-type').value,detail=$('info-detail').value,template=buildTemplate();$('embed-fields').hidden=template.format!=='embed';$('color-text').textContent=$('input-embed-color').value.toUpperCase();$('pv-user').textContent=template.username||'DPI-Bot';
 const avatar=template.avatarUrl;$('pv-avatar').style.backgroundImage=/^https:\/\//u.test(avatar)?`url("${avatar.replace(/"/g,'%22')}")`:'';
 const content=$('pv-content');content.replaceChildren();for(const id of template.roleMentions.slice(0,10)){const mention=document.createElement('span');mention.className='mention';mention.textContent=`@ロール(${id.slice(-4)})`;content.append(mention,' ');}appendPreviewParts(content,renderTemplatePreviewParts(template.content,type,detail));
 const embed=$('pv-embed');embed.hidden=template.format!=='embed';if(template.format==='embed'){embed.style.borderLeftColor=$('input-embed-color').value;renderPreviewField($('pv-title'),template.embed.title,type,detail);$('pv-title').className='embed-title'+(/^https:\/\//u.test(template.embed.url)?'':' plain');renderPreviewField($('pv-description'),template.embed.description,type,detail);renderPreviewField($('pv-footer'),template.embed.footer,type,detail);}
 const split=splitTemplatePreview(template,type,detail);$('split-preview').textContent=split.exceeded?'10通を超えるため、このサンプルは送信できません。':split.count===1?'このサンプルは1通で送信されます。':`上限超過のため、このサンプルは${split.count}通に自動分割されます。`;
}
function refreshDetails(preferred){const type=$('info-type').value;fillSelect($('info-detail'),detailOptions[type]||[],preferred);if(!$('info-detail').value){notice('この情報種別には編集できる具体的な詳細がありません。','error');return;}switchTemplate();}
function postToParent(message){if(!window.opener){notice('ルールの画面（開いた元のタブ）が見つかりません。ルールの画面から開き直してください。','error');return false;}window.opener.postMessage(message,window.location.origin);return true;}

window.addEventListener('message',event=>{
 if(event.origin!==window.location.origin||event.source!==window.opener)return;const data=event.data;if(!data||data.type!=='INIT')return;
 if(Array.isArray(data.typeOptions)&&data.typeOptions.length)typeOptions=data.typeOptions;detailOptions=data.detailOptions&&typeof data.detailOptions==='object'?data.detailOptions:{};templates=data.templates&&typeof data.templates==='object'?structuredClone(data.templates):{};
 fillSelect($('info-type'),typeOptions,data.ruleType);currentType=$('info-type').value;loadedKey='';refreshDetails(data.detail==='all'?undefined:data.detail);ready=true;notice(Object.keys(templates).length?'設定済みの文面を読み込みました。':'新しい文面を作成します。');
});
function hasContent(template){return Boolean(template&&(template.content||template.username||template.avatarUrl||(template.roleMentions||[]).length||template.embed&&(template.embed.title||template.embed.description||template.embed.footer||template.embed.url)));}
let currentType='earthquake';
$('info-type').addEventListener('change',()=>{remember();const next=$('info-type').value;if(Object.values(templates).some(hasContent)&&!window.confirm('情報の種類を変更すると、編集中の文面（他の詳細の分も含む）はすべて破棄されます。変更しますか？')){$('info-type').value=currentType;return;}currentType=next;templates={};loadedKey='';refreshDetails();});
$('btn-clear-all').addEventListener('click',()=>{if(!window.confirm('すべての文面と入力欄をクリアします。この画面で編集中の全詳細のカスタム文面が空になり、保存するとルールのカスタムはすべて解除されます。よろしいですか？'))return;templates={};loadedKey='';loadTemplate(null);renderVariables();renderLoops();updatePreview();notice('すべての文面をクリアしました。保存ボタンで反映してください。','ok');});
$('info-detail').addEventListener('change',switchTemplate);
$('template-form').addEventListener('input',updatePreview);
$('template-form').addEventListener('focusin',event=>{if(event.target.matches('input[type=text],textarea'))activeField=event.target;});
$('date-insert').addEventListener('click',()=>{const variable=$('date-variable').value||'report_time';insertText(`{${variable}|${$('date-format').value}}`);});
$('regex-insert').addEventListener('click',()=>{const variable=$('regex-variable').value||currentVariables()[0]?.name;if(variable)insertText(`{${variable}|re(pattern=>replacement)}`,-21);});
for(const button of document.querySelectorAll('[data-markdown]'))button.addEventListener('click',()=>{const wrappers={bold:['**','**'],italic:['*','*'],underline:['__','__'],strike:['~~','~~'],code:['`','`'],spoiler:['||','||'],quote:['> ','']};const[prefix,suffix]=wrappers[button.dataset.markdown];const target=insertionTarget();const selected=target.value.slice(target.selectionStart??0,target.selectionEnd??0)||'テキスト';insertText(`${prefix}${selected}${suffix}`);});
$('btn-save').addEventListener('click',()=>{if(!ready)return notice('ルールの画面から開き直してください。','error');try{remember();const type=$('info-type').value;const valid={};for(const[detail,template]of Object.entries(templates)){if(!hasContent(template))continue;valid[detail]=validateTemplate(template,type,{detail});}if(postToParent({type:'SAVE',templates:valid,ruleType:type,detail:$('info-detail').value}))notice('保存しました。ルールの画面に反映しています…','ok');}catch(error){notice(error.message,'error');}});
$('btn-clear').addEventListener('click',()=>{if(!ready)return notice('ルールの画面から開き直してください。','error');if(!window.confirm('選択中の詳細のカスタムを解除しますか？'))return;delete templates[$('info-detail').value];loadedKey='';loadTemplate(null);updatePreview();notice('選択中の詳細の文面を解除しました。保存ボタンで反映してください。','ok');});
$('btn-cancel').addEventListener('click',()=>{postToParent({type:'CANCEL'});window.close();});
for(const[name,example]of Object.entries(DATE_FORMATS)){const option=document.createElement('option');option.value=name;option.textContent=`${name}（${example}）`;$('date-format').append(option);}
fillSelect($('info-type'),typeOptions,'earthquake');refreshDetails();if(!postToParent({type:'READY'})){$('btn-save').disabled=true;$('btn-clear').disabled=true;$('btn-clear-all').disabled=true;}
