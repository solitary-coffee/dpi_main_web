// 正式リリースのスイッチ（Worker の RELEASE_OPEN）が開いたら、「準備中」の表示をまとめて切り替える。
// スイッチは公開後に廃止する予定。そのときはこのファイルを「常に公開状態」に直して消す。
try {
 const response = await fetch('/api/supporter/plans', {credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}});
 const data = response.ok ? await response.json() : {};
 if (data.released === true) {
  for (const soon of document.querySelectorAll('.plan-soon')) soon.remove();
  for (const th of document.querySelectorAll('th[scope="row"]')) {
   if (th.textContent.trim() !== '記録的短時間大雨情報（準備中）') continue;
   th.textContent = '記録的短時間大雨情報';
   ['—', '○', '○', '○', '契約による'].forEach((text, i) => { const td = th.parentElement.children[i + 1]; if (td) td.textContent = text; });
  }
  const note = document.getElementById('pending-note');
  if (note) {
   note.textContent = '表の○は対象プランです。画像は「各画像配信の見本」で確認できます。';
   note.classList.remove('pending-note');
  }
 }
} catch { /* 取得できなければ今の表示のまま */ }
