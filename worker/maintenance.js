/** DPI-Bot site maintenance; /api routes and background handlers remain operational. */
const DEFAULT_TEXT='現在、安全確認のためWebサイトを一時的に公開停止しています。';
function escapeHtml(t){return String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function maintenanceResponse(req,message){
 const html=`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>メンテナンス中 | DPI-Bot</title><style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:grid;place-items:center;background:#0c1425;color:#edf3ff;padding:24px}
main{max-width:650px;padding:clamp(28px,6vw,54px);border-radius:20px;background:#17253d;border:1px solid #344761}
.brand{font-weight:800;letter-spacing:.1em;color:#9ecaff}h1{font-size:clamp(26px,5vw,36px);margin:30px 0 16px}
p{white-space:pre-wrap;line-height:1.9;color:#ccd7e9}small{display:block;margin-top:28px;color:#9eaec5}a{color:#9ecaff}.st{margin-top:22px}
</style></head><body><main><div class="brand">DPI-Bot</div><h1>ただいまメンテナンス中です</h1><p>${escapeHtml(message)}</p><p class="st"><a href="https://coffeebousai.statuspage.io/" rel="noopener">ステータスページで最新の稼働状況を確認する</a></p><small>お問い合わせ：support@dpi-bot.com</small></main></body></html>`;
 return new Response(req.method==='HEAD'?null:html,{status:503,headers:{
 'content-type':'text/html; charset=utf-8','cache-control':'no-store, no-cache, must-revalidate, max-age=0',
 'retry-after':'300','x-robots-tag':'noindex, nofollow, noarchive','x-content-type-options':'nosniff',
 'referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
 }});
}
// 開発者の確認用：MAINTENANCE_BYPASS_TOKEN（秘密・24 文字以上）を ?dev=<合言葉> で一度渡すと、そのブラウザだけ Cookie でメンテナンスを素通りする。
const BYPASS_COOKIE='dpi_dev';
function sameSecret(a,b){a=String(a??'');b=String(b??'');let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;}
function bypassToken(env){const t=typeof env?.MAINTENANCE_BYPASS_TOKEN==='string'?env.MAINTENANCE_BYPASS_TOKEN.trim():'';return t.length>=24?t:'';}
function cookieValue(req,name){for(const part of String(req.headers.get('cookie')||'').split(';')){const i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim();}return '';}
function developerBypass(req,env,url){
 const token=bypassToken(env);if(!token)return null;
 if(sameSecret(cookieValue(req,BYPASS_COOKIE),token))return {pass:true};
 const given=url.searchParams.get('dev');
 if(given&&sameSecret(given,token)){
  url.searchParams.delete('dev');
  return {pass:false,response:new Response(null,{status:302,headers:{location:url.pathname+url.search,'cache-control':'no-store','set-cookie':`${BYPASS_COOKIE}=${token}; Path=/; Max-Age=43200; HttpOnly; Secure; SameSite=Lax`,'x-robots-tag':'noindex'}})};
 }
 return null;
}
export async function publicMaintenanceGate(req,env,siteKey){
 const url=new URL(req.url);const path=url.pathname;
 if(path==='/api'||path.startsWith('/api/'))return null;
 // 管理画面はメンテナンス中にこそ使う（Statuspage 更新・IP 緊急解除など）。認証は各管理ハンドラが Access で行う。
 if(/^\/site\/(?:[a-z0-9-]+-admin|admin-center)(?:\/|$)/.test(path)||path==='/site/admin-shell.css')return null;
 if(!env?.DPI_MAINTENANCE_KV)return null; // Stage safely before the shared KV binding exists.
 let rule;
 try{
  const globalRule=await env.DPI_MAINTENANCE_KV.get('maintenance:global','json');
  rule=globalRule?.enabled===true?globalRule:await env.DPI_MAINTENANCE_KV.get('maintenance:site:'+siteKey,'json');
 }catch(e){console.error('maintenance KV read failure',e?.name||'Error');return maintenanceResponse(req,DEFAULT_TEXT);}
 if(rule?.enabled!==true)return null;
 const bypass=developerBypass(req,env,url);
 if(bypass?.pass)return null;
 if(bypass?.response)return bypass.response;
 const message=typeof rule.message==='string'?rule.message.trim():'';
 return maintenanceResponse(req,message?message.slice(0,280):DEFAULT_TEXT);
}
