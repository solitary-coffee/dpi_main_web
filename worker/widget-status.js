// iPhone ウィジェット「DPI-Bot 概要 / 詳細」用の公開ステータス JSON。
// - GET  /api/w/<WIDGET_STATUS_PATH_ID>.json : 認証なし。集計した数と短い説明だけを返す（キャッシュ 60 秒）。
//   URL の後半は Worker の Secret WIDGET_STATUS_PATH_ID（英数字 16〜64 文字）で決め、コード・wrangler.jsonc には書かない
//   （このリポジトリは公開のため）。未設定・形式違いなら、このページは無い（404）。
//   推測されにくくするだけで、アクセス制限ではない。秘密の情報は絶対に入れない。
// - POST /api/widget-status/ingest : DPI-Bot 本体（dpi_code の disco/cogs/widget_status.py）が 1 分ごとに送る。
//   Authorization: Bearer <WIDGET_STATUS_TOKEN>。D1（REUSE_DB）の widget_status に 1 行だけ上書き保存する。
//   Bot 側でも公開してよい値だけにしているが、ここでも項目・型・長さを許可リストで絞り直してから保存する。
// - メンテナンス: Workers KV（DPI_MAINTENANCE_KV）の `widget:status` に
//   {"status":"maintenance","message":"15:00まで有料プラン切り替え"} を書くと、Bot の送った値より優先して返す。
//   解除は {"enabled":false} を書くかキーを消す。Bot が止まっていても「メンテ中」と出せる。
// 仕様: https://claude.ai/artifact/DvVyaYaqUp9W3FWxAsCK12（status 以外は欠けても動く）

const PATH_ID_PATTERN = /^[0-9A-Za-z]{16,64}$/u;
export const INGEST_PATH = '/api/widget-status/ingest';
export const OVERRIDE_KEY = 'widget:status';
const MAX_BODY_BYTES = 16 * 1024;
const MESSAGE_MAX = 40;
const TITLE_MAX = 40;
const ERROR_MAX = 40;
const CACHE_SECONDS = 60;
const MEMO_MS = 15_000;            // 同じ isolate では 15 秒間 D1・KV を読み直さない（公開 URL を叩かれても D1 を守る）
const STATUSES = new Set(['online', 'maintenance', 'degraded', 'offline']);
const COUNT_FIELDS = ['guilds', 'channels', 'deliveries_today', 'aws_deliveries_today', 'text_deliveries_today',
    'image_deliveries_today', 'errors_today', 'missed_today', 'queue'];
const NUMBER_FIELDS = ['delay_avg_sec', 'delay_max_sec', 'ping_ms'];
const TIME_FIELDS = ['heartbeat', 'started_at', 'last_delivery_at', 'last_error_at'];
const SERIES = { history: 7, error_history: 7, hourly: 24, hourly_errors: 24 };
const YESTERDAY_KEYS = ['guilds', 'deliveries', 'aws_deliveries', 'text_deliveries', 'image_deliveries', 'errors',
    'delay_avg_sec', 'missed'];
// 配信の種類（6 つの大枠）。ウィジェットはこの名前で読む。0 件でも 6 つとも出す
export const CATEGORIES = ['eew', 'earthquake', 'quake_advisory', 'tsunami', 'weather', 'landslide', 'flood', 'tornado',
    'typhoon', 'weather_info', 'heat', 'forecast', 'observation', 'volcano', 'other'];
// 上の一覧に無いキーも、半角英小文字と _ の 24 文字までなら通す（Bot 側で種類を足したとき、サイトを直さずに出せるように）
const CATEGORY_KEY = /^[a-z_]{1,24}$/u;
const CATEGORY_KEYS_MAX = 30;
const DETAIL_NAME_MAX = 16;
const DETAILS_MAX = 10;
// 中身の名前（地方・震源地・津波予報区・火山名）に、ID・URL・メンションのようなものを出さない
const UNSAFE_NAME = /https?:|discord|@|\d{6,}|[A-Za-z0-9_-]{12,}/iu;
const MAX_COUNT = 1e9;
const MAX_SECONDS = 7 * 86400;
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/u;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,23}$/u;

let memo = null;   // { at, body }

export async function handleWidgetStatusRequest(request, env) {
    const pathname = new URL(request.url).pathname;
    const publicPath = publicPathFor(env);
    if (publicPath && pathname === publicPath) return publicStatus(request, env);
    if (pathname.replace(/\/+$/u, '') === INGEST_PATH) return ingest(request, env);
    return null;
}

// ---------------- 公開 JSON ----------------
export function publicPathFor(env) {
    const id = String(env?.WIDGET_STATUS_PATH_ID || '').trim();
    return PATH_ID_PATTERN.test(id) ? `/api/w/${id}.json` : null;
}

async function publicStatus(request, env, now = Date.now()) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return json({ success: false, code: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' }, 'no-store');
    }
    let body = memo && now - memo.at < MEMO_MS ? memo.body : null;
    if (!body) {
        body = await buildPublicBody(env);
        memo = { at: now, body };
    }
    return json(body, 200, {}, `public, max-age=${CACHE_SECONDS}`, request.method === 'HEAD');
}

export async function buildPublicBody(env) {
    let stored = null;
    try {
        const row = await env.REUSE_DB?.prepare('SELECT body FROM widget_status WHERE id = 1').first();
        stored = row?.body ? sanitizeStatus(JSON.parse(row.body)) : null;
    } catch (error) {
        console.error('widget status read failed', { errorName: error?.name || 'Error' });
    }
    // Bot からまだ届いていない・読めないときも 200 を返す（iPhone は 404 だとウィジェットを追加できない）
    const body = stored || { status: 'offline', message: null };
    const override = await readOverride(env);
    if (override) {
        body.status = override.status;
        body.message = override.message;
    }
    return body;
}

async function readOverride(env) {
    const kv = env.DPI_MAINTENANCE_KV;
    if (!kv?.get) return null;
    try {
        const rule = await kv.get(OVERRIDE_KEY, { type: 'json', cacheTtl: CACHE_SECONDS });
        if (!rule || typeof rule !== 'object' || rule.enabled === false) return null;
        const status = STATUSES.has(rule.status) ? rule.status : 'maintenance';
        return { status, message: shortText(rule.message, MESSAGE_MAX) };
    } catch (error) {
        console.error('widget status override read failed', { errorName: error?.name || 'Error' });
        return null;
    }
}

// ---------------- Bot からの受け口 ----------------
async function ingest(request, env) {
    if (request.method !== 'POST') return json({ success: false, code: 'method_not_allowed' }, 405, { Allow: 'POST' });
    if (!await bearerMatches(request, env.WIDGET_STATUS_TOKEN)) return json({ success: false, code: 'unauthorized' }, 401);
    const declared = Number(request.headers.get('content-length')) || 0;
    if (declared > MAX_BODY_BYTES) return json({ success: false, code: 'payload_too_large' }, 413);
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return json({ success: false, code: 'payload_too_large' }, 413);
    let payload;
    try {
        payload = JSON.parse(text);
    } catch {
        return json({ success: false, code: 'invalid_json' }, 400);
    }
    const status = sanitizeStatus(payload);
    if (!status) return json({ success: false, code: 'invalid_status' }, 400);
    const database = env.REUSE_DB;
    if (!database) return json({ success: false, code: 'database_not_configured' }, 503);
    await database.prepare(`INSERT INTO widget_status (id, body, received_at) VALUES (1, ?1, ?2)
        ON CONFLICT(id) DO UPDATE SET body = excluded.body, received_at = excluded.received_at`)
        .bind(JSON.stringify(status), Date.now() / 1000).run();
    memo = null;
    return json({ success: true }, 202);
}

// ---------------- 許可リストで絞る（保存前と公開前の両方で使う） ----------------
export function sanitizeStatus(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || !STATUSES.has(input.status)) return null;
    const out = { status: input.status, message: shortText(input.message, MESSAGE_MAX) };
    if (typeof input.version === 'string' && VERSION_PATTERN.test(input.version.trim())) out.version = input.version.trim();
    for (const key of TIME_FIELDS) {
        const value = isoTime(input[key]);
        if (value !== undefined) out[key] = value;
    }
    for (const key of COUNT_FIELDS) {
        const value = count(input[key]);
        if (value !== undefined) out[key] = value;
    }
    for (const key of NUMBER_FIELDS) {
        const value = seconds(input[key]);
        if (value !== undefined) out[key] = value;
    }
    if ('last_delivery_title' in input) out.last_delivery_title = shortText(input.last_delivery_title, TITLE_MAX);
    if ('last_error' in input) out.last_error = shortText(input.last_error, ERROR_MAX);
    for (const [key, length] of Object.entries(SERIES)) {
        const value = series(input[key], length);
        if (value) out[key] = value;
    }
    if (input.yesterday && typeof input.yesterday === 'object' && !Array.isArray(input.yesterday)) {
        const yesterday = {};
        for (const key of YESTERDAY_KEYS) {
            const value = key === 'delay_avg_sec' ? seconds(input.yesterday[key]) : count(input.yesterday[key]);
            if (value !== undefined) yesterday[key] = value;
        }
        const categories = categoryCounts(input.yesterday.categories);
        if (categories) yesterday.categories = categories;
        if (Object.keys(yesterday).length) out.yesterday = yesterday;
    }
    const categories = categoryCounts(input.categories_today);
    if (categories) out.categories_today = categories;
    const details = categoryDetails(input.category_details_today);
    if (details) out.category_details_today = details;
    // 仕様の例と同じ並びにする（JSON の意味は変わらない。人が読みやすいように）
    return Object.fromEntries(ORDER.filter((key) => key in out).map((key) => [key, out[key]]));
}

const ORDER = ['status', 'message', 'version', 'heartbeat', 'started_at', 'guilds', 'channels', 'deliveries_today',
    'aws_deliveries_today', 'text_deliveries_today', 'image_deliveries_today', 'categories_today',
    'category_details_today', 'last_delivery_at', 'last_delivery_title', 'delay_avg_sec', 'delay_max_sec', 'errors_today',
    'last_error_at', 'last_error', 'missed_today', 'queue', 'ping_ms', 'history', 'error_history', 'hourly', 'hourly_errors',
    'yesterday'];

// 短い説明: 制御文字・URL・メンション・<...> を消して、指定の文字数で切る。空なら null
export function shortText(value, max) {
    if (typeof value !== 'string') return null;
    const cleaned = value
        .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/gu, ' ')
        .replace(/https?:\/\/\S+/giu, '')
        .replace(/<[^>]{0,100}>/gu, '')
        .replace(/@(?:everyone|here)\b/giu, '')
        .replace(/\s+/gu, ' ')
        .trim();
    if (!cleaned) return null;
    return Array.from(cleaned).slice(0, max).join('');
}

// 送られてきたキーのうち、出してよい名前のもの（一覧の順、続けて一覧に無いもの）
function categoryKeys(value) {
    const extra = Object.keys(value).filter((key) => CATEGORY_KEY.test(key) && !CATEGORIES.includes(key)).sort();
    return [...CATEGORIES, ...extra].slice(0, CATEGORY_KEYS_MAX);
}

// { eew: 数, ... }。一覧のキーは送られなければ 0。値が 1 つでも数でなければ出さない（合計が合わなくなるため）
function categoryCounts(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const out = {};
    for (const key of categoryKeys(value)) {
        if (!(key in value)) { out[key] = 0; continue; }
        const number = count(value[key]);
        if (number === undefined) return null;
        out[key] = number;
    }
    return out;
}

// { weather: [{ name, count }, ...], ... }。名前は短くして危ないものを除き、count の多い順に 10 個まで
function categoryDetails(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const out = {};
    for (const key of categoryKeys(value)) {
        const list = Array.isArray(value[key]) ? value[key] : [];
        const seen = new Set();
        const items = [];
        for (const item of list.slice(0, 50)) {
            if (!item || typeof item !== 'object') continue;
            const name = shortText(item.name, DETAIL_NAME_MAX);
            const number = count(item.count);
            if (!name || UNSAFE_NAME.test(name) || number === undefined || number === 0 || seen.has(name)) continue;
            seen.add(name);
            items.push({ name, count: number });
        }
        items.sort((a, b) => b.count - a.count);
        out[key] = items.slice(0, DETAILS_MAX);
    }
    return out;
}

function count(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
    return Math.min(MAX_COUNT, Math.round(value));
}

function seconds(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
    return Math.min(MAX_SECONDS, Math.round(value * 10) / 10);
}

function series(value, length) {
    if (!Array.isArray(value) || value.length !== length) return null;
    const numbers = value.map(count);
    return numbers.every((item) => item !== undefined) ? numbers : null;
}

function isoTime(value) {
    if (value === null) return null;
    if (typeof value !== 'string' || !ISO_PATTERN.test(value) || Number.isNaN(Date.parse(value))) return undefined;
    return value;
}

// ---------------- 共通 ----------------
async function bearerMatches(request, expectedValue) {
    const expected = String(expectedValue || '').trim();
    const match = String(request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/iu);
    const provided = match ? match[1].trim() : '';
    if (!expected || !provided) return false;
    const [left, right] = await Promise.all([digest(expected), digest(provided)]);
    return left.length === right.length && left.every((value, index) => value === right[index]);
}

async function digest(value) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

function json(body, status = 200, extraHeaders = {}, cacheControl = 'no-store', headOnly = false) {
    return new Response(headOnly ? null : JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': cacheControl,
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
            ...extraHeaders,
        },
    });
}

export const __test = Object.freeze({ resetMemo() { memo = null; }, publicStatus });
