import assert from 'node:assert/strict';
import test from 'node:test';

import worker from '../worker/index.js';
import { INGEST_PATH, OVERRIDE_KEY, __test, handleWidgetStatusRequest, publicPathFor, sanitizeStatus, shortText } from '../worker/widget-status.js';

const PATH_ID = 'testpathid0123456789abcd';
const PUBLIC_PATH = `/api/w/${PATH_ID}.json`;

class FakeD1 {
    constructor() { this.row = null; this.writes = 0; this.reads = 0; }
    prepare(sql) {
        const db = this;
        return {
            bind(...args) { this.args = args; return this; },
            async run() {
                if (/INSERT INTO widget_status/u.test(sql)) { db.writes += 1; db.row = { body: this.args[0], received_at: this.args[1] }; }
                return {};
            },
            async first() { db.reads += 1; return /widget_status/u.test(sql) ? db.row : null; },
        };
    }
}

class FakeKV {
    constructor(values = {}) { this.values = values; }
    async get(key) { return this.values[key] ?? null; }
}

const SAMPLE = {
    status: 'online',
    message: null,
    version: '2.4.1',
    heartbeat: '2026-12-15T14:20:00+09:00',
    started_at: '2026-12-10T03:00:00+09:00',
    guilds: 1284,
    channels: 4210,
    deliveries_today: 57,
    aws_deliveries_today: 41,
    last_delivery_at: '2026-12-15T14:05:00+09:00',
    last_delivery_title: '大雪注意報（石狩地方）',
    delay_avg_sec: 12,
    delay_max_sec: 95,
    errors_today: 3,
    last_error_at: '2026-12-15T11:42:00+09:00',
    last_error: 'Discord 429 レート制限',
    missed_today: 0,
    queue: 0,
    ping_ms: 48,
    history: [132, 98, 141, 77, 160, 203, 57],
    error_history: [1, 0, 4, 0, 2, 7, 3],
    hourly: [3, 1, 0, 0, 0, 2, 4, 6, 9, 5, 3, 7, 4, 2, 6, 8, 3, 1, 5, 4, 6, 3, 2, 1],
    hourly_errors: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0],
    yesterday: { guilds: 1281, deliveries: 45, aws_deliveries: 30, errors: 5, delay_avg_sec: 15, missed: 0 },
};

function env(extra = {}) {
    return { REUSE_DB: new FakeD1(), WIDGET_STATUS_TOKEN: 'widget-secret', WIDGET_STATUS_PATH_ID: PATH_ID, ...extra };
}

function ingestRequest(body, token = 'widget-secret') {
    return new Request(`https://dpi-bot.com${INGEST_PATH}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

const publicRequest = (method = 'GET') => new Request(`https://dpi-bot.com${PUBLIC_PATH}`, { method });

test('データがまだ無くても 200 の JSON を返す（iPhone がウィジェットを追加できるように）', async () => {
    __test.resetMemo();
    const response = await handleWidgetStatusRequest(publicRequest(), env());
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/json/u);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
    assert.deepEqual(await response.json(), { status: 'offline', message: null });
});

test('Bot が送った値を保存し、仕様の例と同じ形で公開する', async () => {
    __test.resetMemo();
    const bindings = env();
    const accepted = await handleWidgetStatusRequest(ingestRequest(SAMPLE), bindings);
    assert.equal(accepted.status, 202);
    assert.equal(bindings.REUSE_DB.writes, 1);
    const response = await handleWidgetStatusRequest(publicRequest(), bindings);
    assert.deepEqual(await response.json(), SAMPLE);
});

test('合言葉が違う・無い送信は保存しない', async () => {
    const bindings = env();
    assert.equal((await handleWidgetStatusRequest(ingestRequest(SAMPLE, 'wrong'), bindings)).status, 401);
    assert.equal((await handleWidgetStatusRequest(ingestRequest(SAMPLE), { ...bindings, WIDGET_STATUS_TOKEN: '' })).status, 401);
    assert.equal(bindings.REUSE_DB.writes, 0);
});

test('壊れた送信・status の無い送信・大きすぎる送信は受け付けない', async () => {
    const bindings = env();
    assert.equal((await handleWidgetStatusRequest(ingestRequest('{'), bindings)).status, 400);
    assert.equal((await handleWidgetStatusRequest(ingestRequest({ guilds: 1 }), bindings)).status, 400);
    assert.equal((await handleWidgetStatusRequest(ingestRequest({ status: 'ok' }), bindings)).status, 400);
    assert.equal((await handleWidgetStatusRequest(ingestRequest({ status: 'online', message: 'x'.repeat(20000) }), bindings)).status, 413);
    assert.equal(bindings.REUSE_DB.writes, 0);
});

test('許可していない項目は捨て、文字は短く、数は 0 以上に絞る', () => {
    const result = sanitizeStatus({
        status: 'degraded',
        message: '<@123456789012345678> https://discord.com/api/webhooks/1/abc 配信が遅れています。原因を調査中です。しばらくお待ちください。続きの文章',
        token: 'secret',
        guild_ids: ['1'],
        channel_names: ['general'],
        guilds: -1,
        channels: 12.6,
        ping_ms: Number.NaN,
        version: '2.4.1; rm -rf',
        heartbeat: 'yesterday',
        last_delivery_at: null,
        history: [1, 2, 3],
        hourly: Array(24).fill(1),
        hourly_errors: [...Array(23).fill(0), -1],
        yesterday: { deliveries: 4, secret: 'x' },
    });
    assert.deepEqual(Object.keys(result).sort(), ['channels', 'hourly', 'last_delivery_at', 'message', 'status', 'yesterday'].sort());
    assert.equal(result.status, 'degraded');
    assert.ok(Array.from(result.message).length <= 40);
    assert.doesNotMatch(result.message, /https?:|<@|webhooks/u);
    assert.equal(result.channels, 13);
    assert.equal(result.last_delivery_at, null);
    assert.deepEqual(result.yesterday, { deliveries: 4 });
});

test('短い説明: 空や文字以外は null、@everyone・制御文字を消す', () => {
    assert.equal(shortText('', 40), null);
    assert.equal(shortText(42, 40), null);
    assert.equal(shortText('  @everyone \u0000 停止中  ', 40), '停止中');
    assert.equal(Array.from(shortText('あ'.repeat(50), 40)).length, 40);
});

test('KV の widget:status でメンテ中にできる（Bot が止まっていても）', async () => {
    __test.resetMemo();
    const bindings = env({ DPI_MAINTENANCE_KV: new FakeKV({ [OVERRIDE_KEY]: { status: 'maintenance', message: '15:00まで有料プラン切り替え' } }) });
    await handleWidgetStatusRequest(ingestRequest(SAMPLE), bindings);
    const body = await (await handleWidgetStatusRequest(publicRequest(), bindings)).json();
    assert.equal(body.status, 'maintenance');
    assert.equal(body.message, '15:00まで有料プラン切り替え');
    assert.equal(body.guilds, 1284);

    __test.resetMemo();
    const off = env({ DPI_MAINTENANCE_KV: new FakeKV({ [OVERRIDE_KEY]: { enabled: false, status: 'maintenance' } }) });
    await handleWidgetStatusRequest(ingestRequest(SAMPLE), off);
    assert.equal((await (await handleWidgetStatusRequest(publicRequest(), off)).json()).status, 'online');
});

test('公開 JSON は GET と HEAD だけ。15 秒以内は D1 を読み直さない', async () => {
    __test.resetMemo();
    const bindings = env();
    assert.equal((await handleWidgetStatusRequest(publicRequest('POST'), bindings)).status, 405);
    const head = await handleWidgetStatusRequest(publicRequest('HEAD'), bindings);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    await handleWidgetStatusRequest(publicRequest(), bindings);
    assert.equal(bindings.REUSE_DB.reads, 1);
});

test('サイト全体の入口から: リダイレクトせず 200 の JSON、メンテ中のサイトでも返す', async () => {
    __test.resetMemo();
    const bindings = {
        ...env(),
        ASSETS: { fetch: async () => new Response('asset', { status: 404 }) },
        DPI_MAINTENANCE_KV: new FakeKV({ 'maintenance:global': { enabled: true } }),
    };
    const request = new Request(`https://dpi-bot.com${PUBLIC_PATH}`, { headers: { 'cf-visitor': '{"scheme":"https"}' } });
    const response = await worker.fetch(request, bindings, { waitUntil() {} });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('location'), null);
    assert.match(response.headers.get('content-type'), /^application\/json/u);
    assert.equal((await response.json()).status, 'offline');
});

test('URL の後半は Secret で決める。未設定・形式違いならこのページは無い', async () => {
    assert.equal(publicPathFor({ WIDGET_STATUS_PATH_ID: PATH_ID }), PUBLIC_PATH);
    for (const value of [undefined, '', 'short', '../../etc/passwd0000', 'a'.repeat(65)]) {
        assert.equal(publicPathFor({ WIDGET_STATUS_PATH_ID: value }), null);
    }
    assert.equal(await handleWidgetStatusRequest(publicRequest(), env({ WIDGET_STATUS_PATH_ID: '' })), null);
    assert.equal(await handleWidgetStatusRequest(new Request('https://dpi-bot.com/api/w/otherpathid0123456789ab.json'), env()), null);
});

test('種類別の件数・中身・前日の種類を受け付け、名前を絞る', () => {
    const categories = { eew: 2, earthquake: 12, tsunami: 0, weather: 38, volcano: 1, other: 4 };
    const many = Array.from({ length: 13 }, (_, index) => ({ name: `地方${index}`, count: index + 1 }));
    const out = sanitizeStatus({
        status: 'online',
        deliveries_today: 57,
        text_deliveries_today: 50,
        image_deliveries_today: 7,
        categories_today: categories,
        category_details_today: {
            weather: [{ name: '石狩地方', count: 14 }, { name: '上川地方', count: 9 }, { name: 'https://example.com', count: 99 },
                { name: '123456789012345678', count: 50 }, { name: '<@1234>', count: 3 }, { name: '空', count: 0 }],
            earthquake: many,
            volcano: [{ name: 'とても長い火山の名前がここに入りますあいうえお', count: 1 }],
            other: 'bad',
        },
        yesterday: { deliveries: 40, text_deliveries: 35, image_deliveries: 5, categories: { ...categories, weather: 23 } },
    });
    assert.deepEqual(out.categories_today, { eew: 2, earthquake: 12, quake_advisory: 0, tsunami: 0, weather: 38, landslide: 0, flood: 0,
        tornado: 0, typhoon: 0, weather_info: 0, heat: 0, forecast: 0, observation: 0, volcano: 1, other: 4 });
    assert.equal(out.text_deliveries_today, 50);
    assert.equal(out.image_deliveries_today, 7);
    assert.deepEqual(out.category_details_today.weather, [{ name: '石狩地方', count: 14 }, { name: '上川地方', count: 9 }]);
    assert.equal(out.category_details_today.earthquake.length, 10);
    assert.deepEqual(out.category_details_today.earthquake[0], { name: '地方12', count: 13 });
    assert.equal(Array.from(out.category_details_today.volcano[0].name).length, 16);
    assert.deepEqual(out.category_details_today.tsunami, []);
    assert.deepEqual(out.category_details_today.other, []);
    assert.deepEqual(Object.keys(out.category_details_today), ['eew', 'earthquake', 'quake_advisory', 'tsunami', 'weather', 'landslide', 'flood', 'tornado', 'typhoon', 'weather_info', 'heat', 'forecast', 'observation', 'volcano', 'other']);
    assert.equal(out.yesterday.categories.weather, 23);
    assert.equal(Object.values(out.yesterday.categories).reduce((a, b) => a + b, 0), 42);
});

test('種類別の件数は値が 1 つでも数でなければ出さない', () => {
    const out = sanitizeStatus({ status: 'online', categories_today: { eew: 1, earthquake: '2' }, yesterday: { categories: { eew: 'x' } } });
    assert.equal(out.categories_today, undefined);
    assert.equal(out.yesterday, undefined);
});

test('一覧に無い種類のキーも決まった形なら通し、変な名前のキーは捨てる', () => {
    const out = sanitizeStatus({
        status: 'online',
        categories_today: { eew: 1, other: 2, snow_info: 3, 'Bad-Key': 9, ['x'.repeat(25)]: 9 },
        category_details_today: { snow_info: [{ name: '石狩地方', count: 3 }], 'Bad-Key': [{ name: 'a', count: 1 }] },
    });
    assert.deepEqual(Object.keys(out.categories_today), [...['eew', 'earthquake', 'quake_advisory', 'tsunami', 'weather', 'landslide', 'flood', 'tornado', 'typhoon', 'weather_info', 'heat', 'forecast', 'observation', 'volcano', 'other'], 'snow_info']);
    assert.equal(out.categories_today.snow_info, 3);
    assert.equal(out.categories_today.landslide, 0);
    assert.equal(Object.values(out.categories_today).reduce((a, b) => a + b, 0), 6);
    assert.deepEqual(out.category_details_today.snow_info, [{ name: '石狩地方', count: 3 }]);
    assert.equal('Bad-Key' in out.category_details_today, false);
});
