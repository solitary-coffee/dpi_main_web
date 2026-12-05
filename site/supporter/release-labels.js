// 正式リリースのスイッチ（Worker の RELEASE_OPEN）が開いたら、「準備中」の表示をまとめて切り替える。
// スイッチは公開後に廃止する予定。そのときはこのファイルを「常に公開状態」に直して消す。
const STILL_PENDING = '噴火速報・噴火警報・降灰予報・記録的短時間大雨情報';
try {
 const response = await fetch('/api/supporter/plans', {credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}});
 const data = response.ok ? await response.json() : {};
 if (data.released === true) {
  for (const soon of document.querySelectorAll('.plan-soon')) soon.remove();
  const note = document.getElementById('pending-note');
  if (note) {
   const badge = document.createElement('strong'); badge.className = 'pending-badge'; badge.textContent = '準備中';
   note.replaceChildren(badge, document.createTextNode(` ${STILL_PENDING}は準備中です。表の○は対象プランで、画像は「各画像配信の見本」で確認できます。`));
  }
 }
} catch { /* 取得できなければ今の表示のまま */ }
