// 閲覧数の管理画面API（/site/access-admin/api/views）。
// サイトのアクセス記録（D1 の access_log_events・既定 30 日保存。access-log.js が書く）を読み取りだけで集計する。
// 範囲（scope）ごとに「何を 1 回の閲覧と数えるか」を決める。今はアドベントカレンダーだけ。
// 全ページの閲覧数を足すときは SCOPES に 1 件足す（HTML ページの取得を数えるなど）。
// 認証は admin-center.js（Cloudflare Access + ADMIN_EMAILS）で済ませてから呼ぶこと。
import { ADVENT_ARTICLES } from './advent-meta.js';

export class AccessAdminError extends Error {
    constructor(status, message, code) {
        super(message);
        this.status = status;
        this.publicMessage = message;
        this.code = code;
    }
}

// 検索エンジン・SNS のプレビュー・自動取得は数えない（利用者の目安の人数にするため）
const BOT_WORDS = Object.freeze(['bot', 'crawl', 'spider', 'slurp', 'preview', 'facebookexternalhit', 'embedly', 'headless', 'curl', 'wget', 'python', 'node-fetch', 'go-http-client']);
const NOT_BOT = BOT_WORDS.map((word) => `LOWER(COALESCE(user_agent, '')) NOT LIKE '%${word}%'`).join(' AND ');

// 表は 100 万件を超えるので、必ず索引 access_log_events_host_path_idx（host, path, occurred_at）で絞ってから数える。
// 条件は host の一致と path の範囲（前方一致）から始めること（LIKE だけだと全件を読む）。
const HOSTS = "host IN ('dpi-bot.com', 'www.dpi-bot.com')";

export const SCOPES = Object.freeze({
    advent: Object.freeze({
        label: 'アドベントカレンダー',
        // 記事のページは開くたびに本文の Markdown（/advent/<id>.md）を読み込むので、その取得を 1 回の閲覧とする
        viewWhere: `${HOSTS} AND path >= '/advent/' AND path < '/advent0' AND path LIKE '%.md'`,
        // どこから来たかは、記事ページ（/advent/?id=...）の参照元で見る
        pageWhere: `${HOSTS} AND path IN ('/advent', '/advent/', '/advent/index.html')`,
        itemId: (path) => path.replace(/^\/advent\//u, '').replace(/\.md$/u, ''),
        itemTitle: (id) => ADVENT_ARTICLES[id]?.title?.replace(/ \| 防災アプリ開発 Advent Calendar \d{4}$/u, '') || '',
        itemUrl: (id) => `/advent/?id=${encodeURIComponent(id)}`,
    }),
});

const MAX_DAYS = 30;
const DAY_JST = "substr(datetime(occurred_at, '+9 hours'), 1, 10)";
const TIME_JST = (column) => `substr(datetime(${column}, '+9 hours'), 1, 16)`;

export async function accessAdminViews(env, admin, url) {
    const database = env.ACCESS_LOG_DB;
    if (!database || typeof database.prepare !== 'function') {
        throw new AccessAdminError(503, 'アクセス記録のデータベース（ACCESS_LOG_DB）が設定されていません。', 'access_log_not_configured');
    }
    const scopeName = url.searchParams.get('scope') || 'advent';
    const scope = Object.hasOwn(SCOPES, scopeName) ? SCOPES[scopeName] : null;
    if (!scope) throw new AccessAdminError(400, '集計の範囲が正しくありません。', 'invalid_scope');
    const days = Math.min(MAX_DAYS, Math.max(1, Math.trunc(Number(url.searchParams.get('days')) || MAX_DAYS)));
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const base = `method = 'GET' AND status IN (200, 304) AND occurred_at >= ?1 AND ${NOT_BOT}`;
    const views = `${base} AND ${scope.viewWhere}`;

    // 共用のデータベースに負荷をかけないよう、1 つずつ順に読む
    const items = await all(database, `SELECT path, COUNT(*) AS views, COUNT(DISTINCT ip) AS visitors,
            ${TIME_JST('MIN(occurred_at)')} AS first, ${TIME_JST('MAX(occurred_at)')} AS last
            FROM access_log_events WHERE ${views} GROUP BY path ORDER BY views DESC LIMIT 100`, since);
    const daily = await all(database, `SELECT ${DAY_JST} AS day, path, COUNT(*) AS views, COUNT(DISTINCT ip) AS visitors
            FROM access_log_events WHERE ${views} GROUP BY day, path ORDER BY day DESC, views DESC LIMIT 1000`, since);
    const referrers = await all(database, `SELECT COALESCE(referer, '') AS referer, COUNT(*) AS count
            FROM access_log_events WHERE ${scope.pageWhere} AND ${base} GROUP BY referer ORDER BY count DESC LIMIT 500`, since);
    // グラフ用：閲覧 1 回ずつの時刻と、同じ人が直前に開いた記事ページの参照元（流入元の目安）。IP は返さない
    const viewRows = await all(database, `SELECT occurred_at, path, ip FROM access_log_events WHERE ${views}
            ORDER BY occurred_at LIMIT ${MAX_HITS}`, since);
    const pageRows = await all(database, `SELECT occurred_at, ip, COALESCE(referer, '') AS referer FROM access_log_events
            WHERE ${scope.pageWhere} AND ${base} ORDER BY occurred_at LIMIT ${MAX_HITS}`, since);

    const toItem = (row) => {
        const id = scope.itemId(String(row.path || ''));
        return { id, title: scope.itemTitle(id), url: scope.itemUrl(id) };
    };
    return {
        success: true,
        admin: admin?.email || '',
        fetchedAt: new Date().toISOString(),
        scope: scopeName,
        scopes: Object.entries(SCOPES).map(([id, value]) => ({ id, label: value.label })),
        days,
        retentionDays: retentionDays(env),
        items: items.map((row) => ({ ...toItem(row), views: num(row.views), visitors: num(row.visitors), first: row.first || '', last: row.last || '' })),
        daily: daily.map((row) => ({ day: row.day || '', id: toItem(row).id, views: num(row.views), visitors: num(row.visitors) })),
        referrers: groupReferrers(referrers),
        hits: matchSources(viewRows, pageRows).map((hit) => ({ t: hit.t, id: scope.itemId(hit.path), source: hit.source })),
        hitsTruncated: viewRows.length >= MAX_HITS,
    };
}

const MAX_HITS = 20000;
// 記事ページを開いてから本文を読み込むまでの間（これより離れていれば別の閲覧とみなす）
const PAGE_TO_VIEW_MS = 120_000;

// 参照元を「防災アドカレ・X・検索・サイト内・直接・不明・その他（サイト名）」に分ける
export function classifyReferrer(referer) {
    let host = '';
    try { host = referer ? new URL(referer).hostname.toLowerCase() : ''; } catch { host = ''; }
    if (!host) return '直接・不明';
    const is = (domain) => host === domain || host.endsWith(`.${domain}`);
    if (is('dpi-bot.com')) return 'サイト内';
    if (is('adventar.org')) return '防災アドカレ（Adventar）';
    if (is('t.co') || is('x.com') || is('twitter.com')) return 'X';
    if (/(^|\.)google\.[a-z.]+$/u.test(host) || is('bing.com') || is('search.yahoo.co.jp') || is('search.yahoo.com')
        || is('duckduckgo.com') || is('yandex.ru') || is('ecosia.org')) return '検索';
    return host;
}

// 本文の取得（閲覧）ごとに、同じ IP が直前（2 分以内）に開いた記事ページの参照元を流入元とする。
// 見つからなければ「直接・不明」。記事ページの参照元がサイト内（別の記事から移動など）なら「サイト内」。
function matchSources(viewRows, pageRows) {
    const pagesByIp = new Map();
    for (const row of pageRows) {
        const time = Date.parse(row.occurred_at);
        if (!Number.isFinite(time) || !row.ip) continue;
        const list = pagesByIp.get(row.ip) || [];
        list.push({ time, source: classifyReferrer(row.referer) });
        pagesByIp.set(row.ip, list);
    }
    return viewRows.flatMap((row) => {
        const time = Date.parse(row.occurred_at);
        if (!Number.isFinite(time)) return [];
        let source = '直接・不明';
        const pages = pagesByIp.get(row.ip) || [];
        for (let i = pages.length - 1; i >= 0; i -= 1) {   // 時刻順なので後ろから探す
            if (pages[i].time > time + 5_000) continue;
            if (time - pages[i].time <= PAGE_TO_VIEW_MS) source = pages[i].source;
            break;
        }
        return [{ t: new Date(time).toISOString(), path: String(row.path || ''), source }];
    });
}

async function all(database, sql, since) {
    try {
        const result = await database.prepare(sql.replace(/\s+/gu, ' ')).bind(since).all();
        return Array.isArray(result?.results) ? result.results : [];
    } catch (error) {
        console.error('Access admin query failed', { errorName: error?.name || 'Error' });
        throw new AccessAdminError(502, 'アクセス記録を読み取れませんでした。', 'access_log_query_failed');
    }
}

// 参照元はサイト名（ホスト）ごとにまとめる。自サイト内の移動は「サイト内」、無いものは「直接・不明」
function groupReferrers(rows) {
    const counts = new Map();
    for (const row of rows) {
        let host = '';
        try { host = row.referer ? new URL(row.referer).hostname : ''; } catch { host = ''; }
        const label = host ? classifyReferrer(row.referer) : '直接・不明';
        counts.set(label, (counts.get(label) || 0) + num(row.count));
    }
    return [...counts].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count).slice(0, 20);
}

function num(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function retentionDays(env) {
    const value = Number(env.ACCESS_LOG_RETENTION_DAYS);
    return Number.isInteger(value) && value > 0 ? value : 30;
}

export const __test = Object.freeze({ groupReferrers, NOT_BOT, matchSources, classifyReferrer });

// --- 公開前の記事の下書き（/site/access-admin/api/drafts） ---------------------------------
// 本文は D1 の advent_drafts（scripts/advent-draft.mjs で書く）。Git には入れない（公開リポジトリのため）。
// id なし＝一覧、id あり＝本文。記事ページ（/advent/?id=<id>&preview=1）がここから本文を読む。
const DRAFT_ID = /^[A-Za-z0-9_-]{1,80}$/u;

export async function adventDrafts(env, admin, url) {
    const database = env.NEWSLETTER_DB || env.ACCESS_LOG_DB;
    if (!database || typeof database.prepare !== 'function') {
        throw new AccessAdminError(503, '下書きのデータベースが設定されていません。', 'drafts_not_configured');
    }
    const id = url.searchParams.get('id');
    try {
        if (id === null) {
            const result = await database.prepare('SELECT id, updated_at, length(body) AS size FROM advent_drafts ORDER BY id').all();
            const rows = Array.isArray(result?.results) ? result.results : [];
            return {
                success: true,
                admin: admin?.email || '',
                drafts: rows.map((row) => ({
                    id: String(row.id), updatedAt: row.updated_at || '', size: num(row.size),
                    title: ADVENT_ARTICLES[row.id]?.title || '',
                    url: `/advent/?id=${encodeURIComponent(row.id)}&preview=1`,
                })),
            };
        }
        if (!DRAFT_ID.test(id)) throw new AccessAdminError(400, '記事の ID が正しくありません。', 'invalid_draft_id');
        const row = await database.prepare('SELECT id, body, updated_at FROM advent_drafts WHERE id = ?1').bind(id).first();
        if (!row) throw new AccessAdminError(404, 'この ID の下書きはありません。', 'draft_not_found');
        return { success: true, id: String(row.id), body: String(row.body), updatedAt: row.updated_at || '' };
    } catch (error) {
        if (error instanceof AccessAdminError) throw error;
        console.error('Advent draft query failed', { errorName: error?.name || 'Error' });
        throw new AccessAdminError(502, '下書きを読み取れませんでした。', 'draft_query_failed');
    }
}
