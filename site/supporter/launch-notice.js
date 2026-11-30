// 2026年11月25日の夜だけの案内。26日0時30分（日本時間）を過ぎたら表示しない。
export const LAUNCH_NOTICE_UNTIL=Date.UTC(2026,10,25,15,30);
export function showLaunchNotice(doc=document,now=Date.now()){
 const visible=now<LAUNCH_NOTICE_UNTIL;
 for(const item of doc.querySelectorAll('[data-launch-notice]'))item.hidden=!visible;
 return visible;
}
// 2026年11月の申込みの特典の案内。12月1日0時（日本時間。worker/supporter-billing.js の NOVEMBER_OFFER.until と同じ）を過ぎたら表示しない。
export const OFFER_NOTICE_UNTIL=Date.UTC(2026,10,30,15);
export function showOfferNotice(doc=document,now=Date.now()){
 const visible=now<OFFER_NOTICE_UNTIL;
 for(const item of doc.querySelectorAll('[data-offer-notice]'))item.hidden=!visible;
 return visible;
}
// 開いたままのページでも、時刻を過ぎたら消す。
if(typeof document!=='undefined'){
 const update=()=>[showLaunchNotice(),showOfferNotice()].some(Boolean);
 if(update()){const timer=setInterval(()=>{if(!update())clearInterval(timer);},15000);}
}
