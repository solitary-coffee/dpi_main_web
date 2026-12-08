// アドベントカレンダーの記事の閲覧数を、サイトのアクセス記録（D1・30 日保存）から読み取りだけで数える。
// 記事のページは開くたびに本文の Markdown（/advent/<id>.md）を読み込むので、その取得を 1 回の閲覧として数える。
// 検索エンジンや SNS のプレビュー（bot・crawler など）は除く。人数は IP アドレスの種類の数（目安）。
//   node scripts/advent-views.mjs                 … 全記事の合計
//   node scripts/advent-views.mjs 20261202_sub    … 1 記事の日別・参照元つき
//   node scripts/advent-views.mjs 20261202_sub --exclude-ip 203.0.113.1   … 自分の IP を除く（複数可）
import { wrangler } from './stripe-setup-lib.mjs';

const DB = 'dpi-newsletter';
const BOT = ['bot', 'crawl', 'spider', 'slurp', 'preview', 'facebookexternalhit', 'embedly', 'headless', 'curl', 'wget', 'python', 'node-fetch'];
const args = process.argv.slice(2);
const excludeIps = [];
let id = '';
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--exclude-ip') excludeIps.push(args[++i] || '');
  else if (!id) id = args[i];
}
if (id && !/^[\w-]{1,80}$/.test(id)) { console.error('記事の ID が正しくありません。'); process.exit(2); }
for (const ip of excludeIps) if (!/^[0-9a-fA-F:.]{2,45}$/.test(ip)) { console.error(`IP アドレスが正しくありません: ${ip}`); process.exit(2); }

const base = [
  "method = 'GET'", 'status IN (200, 304)',
  // 表は 100 万件を超えるので、索引（host, path）で絞れる形にする（LIKE だけだと全件を読む）
  "host IN ('dpi-bot.com', 'www.dpi-bot.com')",
  id ? `path = '/advent/${id}.md'` : "path >= '/advent/' AND path < '/advent0' AND path LIKE '%.md'",
  ...BOT.map(word => `LOWER(COALESCE(user_agent, '')) NOT LIKE '%${word}%'`),
  ...(excludeIps.length ? [`ip NOT IN (${excludeIps.map(ip => `'${ip}'`).join(', ')})`] : []),
].join(' AND ');

function query(sql) {
  const result = wrangler(['d1', 'execute', DB, '--remote', '--json', '--command', `"${sql.replace(/\s+/g, ' ')}"`]);
  if (result.status !== 0) { console.error((result.stderr || result.stdout || '').trim().slice(0, 800)); process.exit(1); }
  const text = result.stdout.slice(result.stdout.indexOf('['));
  return JSON.parse(text)[0]?.results || [];
}
// 日付は日本時間で区切る
const day = "substr(datetime(occurred_at, '+9 hours'), 1, 10)";

console.log(`アドカレ記事の閲覧数（bot を除く・アクセス記録は 30 日分）${excludeIps.length ? `／除外 IP ${excludeIps.length} 件` : ''}`);
console.table(query(`SELECT replace(replace(path, '/advent/', ''), '.md', '') AS 記事, COUNT(*) AS 閲覧, COUNT(DISTINCT ip) AS 人数,
  substr(datetime(MIN(occurred_at), '+9 hours'), 1, 16) AS 最初, substr(datetime(MAX(occurred_at), '+9 hours'), 1, 16) AS 最後
  FROM access_log_events WHERE ${base} GROUP BY path ORDER BY 閲覧 DESC`));
if (id) {
  console.log('日別（日本時間）');
  console.table(query(`SELECT ${day} AS 日付, COUNT(*) AS 閲覧, COUNT(DISTINCT ip) AS 人数 FROM access_log_events WHERE ${base} GROUP BY 日付 ORDER BY 日付`));
  // 本文の Markdown の参照元は記事ページ自身なので、記事ページ（/advent/）の参照元から、どこから来たかを見る
  const pageBase = base.replace(`path = '/advent/${id}.md'`, "path IN ('/advent/', '/advent/index.html')");
  console.log('記事ページへの参照元（上位 15・同じ IP が本文も読んだもの）');
  console.table(query(`SELECT COALESCE(NULLIF(substr(referer, 1, instr(substr(referer, 9), '/') + 8), ''), '(直接・不明)') AS 参照元, COUNT(*) AS 回数
    FROM access_log_events WHERE ${pageBase} AND ip IN (SELECT ip FROM access_log_events WHERE ${base})
    GROUP BY 参照元 ORDER BY 回数 DESC LIMIT 15`));
}
