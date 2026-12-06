// 正式リリースのスイッチ（Worker の RELEASE_OPEN）を、静的な表示にも反映する共通の小さなスクリプト。
// 使い方：リリース前だけ出したい要素に data-release="before"、リリース後だけ出したい要素に data-release="after" を付ける。
// /api/supporter/plans の released を読み、前回の値を覚えておく（次回からは読み込み直後に切り替わる）。
(() => {
 const KEY = 'dpi-released';
 const root = document.documentElement;
 const style = document.createElement('style');
 style.textContent = 'html:not([data-released]) [data-release]{visibility:hidden}'
  + 'html[data-released="true"] [data-release="before"],html[data-released="false"] [data-release="after"]{display:none!important}';
 document.head.append(style);
 const apply = value => { root.dataset.released = value ? 'true' : 'false'; };
 try { const saved = localStorage.getItem(KEY); if (saved === 'true' || saved === 'false') apply(saved === 'true'); } catch { /* 保存できなくても動く */ }
 fetch('/api/supporter/plans', {credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}})
  .then(response => response.ok ? response.json() : null)
  .then(data => {
   if (data && typeof data.released === 'boolean') {
    apply(data.released);
    try { localStorage.setItem(KEY, String(data.released)); } catch { /* 無視 */ }
   } else if (!root.dataset.released) apply(false);
  })
  .catch(() => { if (!root.dataset.released) apply(false); });
})();
