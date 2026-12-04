import TEMPLATE_VARIABLE_CONTRACT from './message-template-variables.json' with { type: 'json' };
import DETAIL_SAMPLES from './message-template-samples.json' with { type: 'json' };

export const SAMPLE_MESSAGES={earthquake:'地震情報が発表されました。',eew:'緊急地震速報が発表されました。',tsunami:'津波情報が発表されました。',weather:'気象情報が発表されました。'};
export const DATE_FORMATS=Object.freeze({jp:'12月3日 18時05分30秒',jp_short:'12月3日 18時05分',date_jp:'2026年12月3日',time_jp:'18時05分30秒',hm:'18:05'});
export const LOOP_COLLECTIONS=Object.freeze(TEMPLATE_VARIABLE_CONTRACT.collections||{});
const DATE_FILTERS=new Set(Object.keys(DATE_FORMATS));
const MAX_SOURCE_LENGTH=4000;

function variablesFor(typeDefinition,detail,type){
 const common=Array.isArray(typeDefinition?.commonVariables)?typeDefinition.commonVariables:[];
 const specific=Array.isArray(typeDefinition?.details?.[detail]?.variables)?typeDefinition.details[detail].variables:[];
 const samples=DETAIL_SAMPLES[type]?.[detail]||{};
 return [...common,...specific].map(({name,desc,sample})=>({name,desc,sample:samples[name]??sample,category:specific.some(item=>item.name===name)?'詳細':'共通'}));
}
export const TEMPLATE_VARIABLES=Object.freeze(Object.fromEntries(Object.entries(TEMPLATE_VARIABLE_CONTRACT.types).map(([type,definition])=>[type,Object.freeze(Object.fromEntries(Object.keys(definition.details).filter(detail=>detail!=='all').map(detail=>[detail,Object.freeze(variablesFor(definition,detail,type))])))])));

export function availableCollections(type,detail){
 const names=TEMPLATE_VARIABLE_CONTRACT.engineVariables?.[type]?.[detail]||[];
 return names.filter(name=>name in LOOP_COLLECTIONS);
}
export function allowedVariables(type,detail){
 if(!detail||detail==='all')return[];
 const scalarEngine=(TEMPLATE_VARIABLE_CONTRACT.engineVariables?.[type]?.[detail]||[]).filter(name=>!(name in LOOP_COLLECTIONS));
 return[...new Set([...(TEMPLATE_VARIABLES[type]?.[detail]||[]).map(variable=>variable.name),...scalarEngine])];
}

function templateError(message){return Object.assign(new Error(message),{status:400});}
function regexReason(pattern){
 if(pattern.length>200)return'正規表現の pattern は200文字以内にしてください。';
 if(/[{}]/u.test(pattern))return'正規表現の量指定子 {…} は使用できません。';
 if(/\(\?(?:[=!]|<[=!])/u.test(pattern))return'正規表現の lookaround は使用できません。';
 if(/\\(?:[1-9]|k<)/u.test(pattern))return'正規表現の後方参照は使用できません。';
 if(/(?:\*|\+|\?){2,}/u.test(pattern)||/\([^)]*(?:\*|\+)[^)]*\)(?:\*|\+|\?)/u.test(pattern))return'正規表現の危険な量指定・入れ子は使用できません。';
 try{new RegExp(pattern,'gu');}catch{return'正規表現の pattern が不正です。';}
 return'';
}

function analyzeText(text,type,detail,state){
 if(typeof text!=='string')throw templateError('文面は文字列で指定してください。');
 if(text.length>MAX_SOURCE_LENGTH)throw templateError(`文面の入力は${MAX_SOURCE_LENGTH}文字以内にしてください。`);
 const allowed=new Set(allowedVariables(type,detail));
 const collections=new Set(availableCollections(type,detail));
 const stack=[];let totalIterations=0;const tokens=text.match(/\{[^{}]*\}/gu)||[];
 if(/[{}]/u.test(text.replace(/\{[^{}]*\}/gu,'')))throw templateError('テンプレートの波括弧が閉じられていません。');
 for(const token of tokens){
  const inner=token.slice(1,-1).trim();
  if(inner.startsWith('#each ')){
   const match=inner.match(/^#each\s+([a-z_]+)(?:\s+sep=([^\s}]+))?(?:\s+max=(\d+))?$/u);
   if(!match)throw templateError(`ループ構文が不正です: ${token}`);
   if(!collections.has(match[1]))throw templateError(`この詳細では ${match[1]} のループを使用できません。`);
   if(stack.length>=2)throw templateError('ループのネストは最大2階層です。');
   const max=match[3]===undefined?20:Number(match[3]);
   if(!Number.isInteger(max)||max<1||max>500)throw templateError('ループの max は1〜500で指定してください。');
   totalIterations+=stack.reduce((value,item)=>value*item.max,1)*max;
   if(totalIterations>500)throw templateError('ループの合計反復数は500回までです。');
   stack.push({collection:match[1],max});continue;
  }
  if(inner==='/each'){
   if(!stack.length)throw templateError('対応する開始タグがない {/each} があります。');
   stack.pop();continue;
  }
  const item=inner.match(/^item\.([a-z_]+)$/u);
  if(item){
   const collection=stack.at(-1)?.collection;
   if(!collection||!LOOP_COLLECTIONS[collection]?.includes(item[1]))throw templateError(`ループ内で使用できない項目です: ${token}`);
   continue;
  }
  const regex=inner.match(/^([A-Za-z][A-Za-z0-9_]*)\|re\((.*)=>([\s\S]*)\)$/u);
  if(regex){
   if(!allowed.has(regex[1]))throw templateError(`この情報種別・詳細では使用できない変数です: {${regex[1]}}`);
   state.regexCount+=1;if(state.regexCount>5)throw templateError('正規表現フィルターはテンプレート全体で5個までです。');
   const reason=regexReason(regex[2]);if(reason)throw templateError(reason);
   continue;
  }
  const filtered=inner.match(/^([A-Za-z][A-Za-z0-9_]*)(?:\|([a-z_]+))?$/u);
  if(!filtered)throw templateError(`テンプレート構文が不正です: ${token}`);
  if(!allowed.has(filtered[1]))throw templateError(`この情報種別・詳細では使用できない変数です: {${filtered[1]}}`);
  if(filtered[2]&&!DATE_FILTERS.has(filtered[2]))throw templateError(`日時書式 ${filtered[2]} は使用できません。`);
 }
 if(stack.length)throw templateError('閉じられていない {#each …} があります。');
}

export function validateTemplate(template,type,options={}){
 if(!template||typeof template!=='object'||Array.isArray(template))throw templateError('テンプレートの形式が不正です。');
 const detail=options.detail;
 if(!detail||detail==='all')throw templateError('「すべての情報」には文面を設定できません。具体的な詳細を選択してください。');
 if(!TEMPLATE_VARIABLES[type]?.[detail])throw templateError('情報種別または詳細が不正です。');
 const{format,content='',username='',avatarUrl='',embed,roleMentions}=template;
 if(!['text','embed'].includes(format))throw templateError('formatはtextまたはembedを指定してください。');
 if(typeof username!=='string'||username.length>80)throw templateError('usernameは80文字以内で指定してください。');
 if(avatarUrl&&(typeof avatarUrl!=='string'||avatarUrl.length>512||!avatarUrl.startsWith('https://')))throw templateError('avatarUrlは512文字以内のhttps URLを指定してください。');
 if(roleMentions&&(!Array.isArray(roleMentions)||roleMentions.length>10||roleMentions.some(id=>typeof id!=='string'||!/^[0-9]{17,20}$/u.test(id))))throw templateError('roleMentionsには17〜20桁の数字を10件まで指定してください。');
 const state={regexCount:0};analyzeText(content,type,detail,state);analyzeText(username,type,detail,state);
 let validEmbed;
 if(format==='embed'){
  if(embed!==undefined&&(!embed||typeof embed!=='object'||Array.isArray(embed)))throw templateError('embedの形式が不正です。');
  const{title='',description='',color=0,footer='',url=''}=embed||{};
  if(typeof title!=='string'||title.length>256)throw templateError('embed.titleは256文字以内で指定してください。');
  if(typeof description!=='string'||typeof footer!=='string'||footer.length>2048)throw templateError('embedの説明またはフッターが長すぎます。');
  if(!Number.isInteger(color)||color<0||color>16777215)throw templateError('embed.colorは0から16777215の整数を指定してください。');
  if(url&&(typeof url!=='string'||!url.startsWith('https://')))throw templateError('embed.urlはhttps URLを指定してください。');
  analyzeText(title,type,detail,state);analyzeText(description,type,detail,state);analyzeText(footer,type,detail,state);
  validEmbed={title,description,color,footer,url};
 }
 return{format,content,username,avatarUrl,embed:validEmbed,roleMentions:roleMentions?[...roleMentions]:[]};
}

const SAMPLE_COLLECTIONS=Object.freeze({
 prefectures:[{name:'静岡県',int:'5弱',intensity:'5弱',place:'静岡県',area_intensity:'5弱',index:1},{name:'神奈川県',int:'4',intensity:'4',place:'神奈川県',area_intensity:'4',index:2},{name:'山梨県',int:'3',intensity:'3',place:'山梨県',area_intensity:'3',index:3}],
 areas:[{name:'静岡県伊豆',int:'5弱',intensity:'5弱',pref:'静岡県',prefecture:'静岡県',place:'西伊豆町',area_intensity:'5弱',index:1},{name:'神奈川県西部',int:'4',intensity:'4',pref:'神奈川県',prefecture:'神奈川県',place:'小田原市',area_intensity:'4',index:2},{name:'山梨県東部・富士五湖',int:'3',intensity:'3',pref:'山梨県',prefecture:'山梨県',place:'大月市',area_intensity:'3',index:3}],
 cities:[{name:'西伊豆町',int:'5弱',intensity:'5弱',pref:'静岡県',prefecture:'静岡県',place:'西伊豆町',area_intensity:'5弱',index:1},{name:'小田原市',int:'4',intensity:'4',pref:'神奈川県',prefecture:'神奈川県',place:'小田原市',area_intensity:'4',index:2},{name:'大月市',int:'3',intensity:'3',pref:'山梨県',prefecture:'山梨県',place:'大月市',area_intensity:'3',index:3}],
});
function loopTree(text){
 const root=[];const stack=[root];let last=0;const re=/\{#each\s+([a-z_]+)(?:\s+sep=([^\s}]+))?(?:\s+max=(\d+))?\}|\{\/each\}/gu;let match;
 while((match=re.exec(text))){stack.at(-1).push(text.slice(last,match.index));if(match[0]==='{/each}')stack.pop();else{const node={collection:match[1],sep:match[2]||'',max:Number(match[3]||20),children:[]};stack.at(-1).push(node);stack.push(node.children);}last=re.lastIndex;}
 stack.at(-1).push(text.slice(last));return root;
}
function formatDate(value,format){const date=new Date(value);if(Number.isNaN(date.valueOf()))return String(value??'');const parts=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).formatToParts(date);const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return{jp:`${Number(p.month)}月${Number(p.day)}日 ${p.hour}時${p.minute}分${p.second}秒`,jp_short:`${Number(p.month)}月${Number(p.day)}日 ${p.hour}時${p.minute}分`,date_jp:`${p.year}年${Number(p.month)}月${Number(p.day)}日`,time_jp:`${p.hour}時${p.minute}分${p.second}秒`,hm:`${p.hour}:${p.minute}`}[format]||String(value??'');}
function renderPreviewText(text,values,item){
 let result=text.replace(/\{item\.([a-z_]+)\}/gu,(_,key)=>String(item?.[key]??''));
 result=result.replace(/\{([A-Za-z][A-Za-z0-9_]*)\|re\(([^{}]*)=>([^{}]*)\)\}/gu,(match,key,pattern,replacement)=>{try{return String(values[key]??'').replace(new RegExp(pattern,'gu'),replacement);}catch{return match;}});
 result=result.replace(/\{([A-Za-z][A-Za-z0-9_]*)\|([a-z_]+)\}/gu,(_,key,format)=>formatDate(values[key],format));
 return result.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/gu,(_,key)=>String(values[key]??''));
}
function renderPreviewNodes(nodes,values,item){return nodes.map(node=>typeof node==='string'?renderPreviewText(node,values,item):{collection:node.collection,sep:node.sep,iterations:(SAMPLE_COLLECTIONS[node.collection]||[]).slice(0,node.max).map(value=>renderPreviewNodes(node.children,values,value))});}
function flattenPreviewParts(parts){return parts.map(part=>typeof part==='string'?part:part.iterations.map(iteration=>flattenPreviewParts(iteration)).join(part.sep)).join('');}
export function renderTemplatePreviewParts(text,type,detail){const values=Object.fromEntries((TEMPLATE_VARIABLES[type]?.[detail]||[]).map(variable=>[variable.name,variable.sample]));return renderPreviewNodes(loopTree(String(text||'')),values,null);}
export function renderTemplatePreview(text,type,detail){return flattenPreviewParts(renderTemplatePreviewParts(text,type,detail));}
function chunks(text,limit){const chars=Array.from(text);const result=[];for(let i=0;i<chars.length;i+=limit)result.push(chars.slice(i,i+limit).join(''));return result.length?result:[''];}
export function splitTemplatePreview(template,type,detail){
 const content=chunks(renderTemplatePreview(template?.content,type,detail),2000);const description=chunks(renderTemplatePreview(template?.embed?.description,type,detail),4096);
 const count=Math.max(content.length,template?.format==='embed'?description.length:1);
 return{count:Math.min(count,10),exceeded:count>10,parts:Array.from({length:Math.min(count,10)},(_,index)=>({content:content[index]||'',description:description[index]||''}))};
}
