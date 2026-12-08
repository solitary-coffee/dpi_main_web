import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { handleAdminCenterRequest } from '../worker/admin-center.js';
import { __test } from '../worker/access-admin.js';

const keyPair = crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
);

async function withAccess(run, email = 'admin@example.com') {
    const { privateKey, publicKey } = await keyPair;
    const publicJwk = await crypto.subtle.exportKey('jwk', publicKey);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1_000);
    const signingInput = `${encode({ alg: 'RS256', kid: 'access-admin-test-key' })}.${encode({
        iss: 'https://test-team.cloudflareaccess.com', aud: 'test-audience', email, sub: 's', iat: now, exp: now + 300,
    })}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(signingInput));
    const token = `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ keys: [{ ...publicJwk, kid: 'access-admin-test-key' }] });
    try {
        await run(token);
    } finally {
        globalThis.fetch = originalFetch;
    }
}

// 読み取りだけの D1 の代わり。SQL を記録し、内容に応じて決まった行を返す。
class FakeDb {
    constructor() { this.queries = []; }
    prepare(sql) {
        const db = this;
        return {
            bind(...params) {
                return {
                    async all() {
                        db.queries.push({ sql, params });
                        if (/GROUP BY day, path/u.test(sql)) return { results: [{ day: '2026-12-09', path: '/advent/20261202_sub.md', views: 5, visitors: 4 }] };
                        if (/GROUP BY referer/u.test(sql)) return { results: [{ referer: 'https://adventar.org/calendars/12918', count: 3 }, { referer: 'https://dpi-bot.com/', count: 1 }, { referer: '', count: 2 }, { referer: 'https://adventar.org/', count: 1 }] };
                        return { results: [{ path: '/advent/20261202_sub.md', views: 9, visitors: 6, first: '2026-12-09 00:01', last: '2026-12-09 21:00' }] };
                    },
                };
            },
        };
    }
}

const adminEnv = (db) => ({
    ACCESS_AUD: 'test-audience',
    ACCESS_TEAM_DOMAIN: 'https://test-team.cloudflareaccess.com',
    ADMIN_EMAILS: 'admin@example.com',
    ASSETS: { fetch: async () => new Response('access page', { headers: { 'Content-Type': 'text/html' } }) },
    ...(db ? { ACCESS_LOG_DB: db } : {}),
});
const api = (headers = {}, query = '', method = 'GET') => new Request(`https://dpi-bot.com/site/access-admin/api/views${query}`, { method, headers });

test('閲覧数APIはAccess認証済みの管理者だけに返し、読み取りの集計だけを行う', async () => {
    const db = new FakeDb();
    assert.equal((await handleAdminCenterRequest(api(), adminEnv(db))).status, 403);
    assert.equal((await handleAdminCenterRequest(new Request('https://dpi-bot.com/site/access-admin/'), adminEnv(db))).status, 403);
    assert.equal(db.queries.length, 0);

    await withAccess(async (token) => {
        assert.equal((await handleAdminCenterRequest(api({ 'cf-access-jwt-assertion': token }), adminEnv(db))).status, 403);
        assert.equal(db.queries.length, 0);
    }, 'someone@example.com');

    await withAccess(async (token) => {
        const headers = { 'cf-access-jwt-assertion': token };
        const response = await handleAdminCenterRequest(api(headers, '?scope=advent&days=7'), adminEnv(db));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const body = await response.json();
        assert.equal(body.success, true);
        assert.equal(body.admin, 'admin@example.com');
        assert.equal(body.days, 7);
        assert.equal(body.retentionDays, 30);
        assert.deepEqual(body.items[0], {
            id: '20261202_sub', title: 'LAN対応の積層灯が高すぎたので、Arduinoを使って自作してみた話', url: '/advent/?id=20261202_sub',
            views: 9, visitors: 6, first: '2026-12-09 00:01', last: '2026-12-09 21:00',
        });
        assert.deepEqual(body.daily, [{ day: '2026-12-09', id: '20261202_sub', views: 5, visitors: 4 }]);
        assert.deepEqual(body.referrers, [{ source: '防災アドカレ（Adventar）', count: 4 }, { source: '直接・不明', count: 2 }, { source: 'サイト内', count: 1 }]);
        assert.deepEqual(body.scopes, [{ id: 'advent', label: 'アドベントカレンダー' }]);

        assert.equal(db.queries.length, 5);   // 集計 3 つ＋グラフ用の閲覧と記事ページ 2 つ
        for (const query of db.queries) {
            assert.match(query.sql, /^SELECT /u);
            assert.ok(query.sql.includes("host IN ('dpi-bot.com', 'www.dpi-bot.com')"));   // 索引で絞れる形（全件を読まない）
            assert.doesNotMatch(query.sql, /INSERT|UPDATE|DELETE|DROP/iu);
            assert.match(query.sql, /NOT LIKE '%bot%'/u);
            assert.equal(query.params.length, 1);
            const since = Date.parse(query.params[0]);
            assert.ok(Math.abs(Date.now() - 7 * 86_400_000 - since) < 60_000);
        }

        const clamped = await (await handleAdminCenterRequest(api(headers, '?days=999'), adminEnv(new FakeDb()))).json();
        assert.equal(clamped.days, 30);
        const badScope = await handleAdminCenterRequest(api(headers, '?scope=../../x'), adminEnv(db));
        assert.equal(badScope.status, 400);
        assert.equal((await badScope.json()).code, 'invalid_scope');
        assert.equal((await handleAdminCenterRequest(api(headers, '', 'POST'), adminEnv(db))).status, 405);
        const unbound = await handleAdminCenterRequest(api(headers), adminEnv(null));
        assert.equal(unbound.status, 503);
        assert.equal((await unbound.json()).code, 'access_log_not_configured');

        const page = await handleAdminCenterRequest(new Request('https://dpi-bot.com/site/access-admin/', { headers }), adminEnv(db));
        assert.equal(page.status, 200);
    });
});

test('参照元はサイト名ごとにまとめ、壊れた URL は直接・不明にする', () => {
    assert.deepEqual(__test.groupReferrers([
        { referer: 'https://x.com/a', count: 2 }, { referer: 'https://t.co/b', count: 1 }, { referer: 'not a url', count: 1 },
        { referer: 'https://www.dpi-bot.com/advent/', count: 1 },
    ]), [{ source: 'X', count: 3 }, { source: '直接・不明', count: 1 }, { source: 'サイト内', count: 1 }]);
});

test('閲覧数の画面は文字を textContent で入れ、管理メニューと管理センターから開ける', async () => {
    const script = await readFile(new URL('../site/access-admin/script.js', import.meta.url), 'utf8');
    assert.doesNotMatch(script, /innerHTML/u);
    const html = await readFile(new URL('../site/access-admin/index.html', import.meta.url), 'utf8');
    assert.match(html, /<a href="\/site\/access-admin\/" class="active" aria-current="page">閲覧数<\/a>/u);
    assert.match(html, /noindex,nofollow/u);
    const center = await readFile(new URL('../site/admin-center/script.js', import.meta.url), 'utf8');
    assert.match(center, /href: '\/site\/access-admin\/'/u);
});

test('流入元は防災アドカレ・X・検索などに分け、閲覧の直前に開いた記事ページの参照元を使う', () => {
    const { classifyReferrer, matchSources } = __test;
    assert.equal(classifyReferrer('https://adventar.org/calendars/12918'), '防災アドカレ（Adventar）');
    assert.equal(classifyReferrer('https://t.co/abc'), 'X');
    assert.equal(classifyReferrer('https://mobile.twitter.com/'), 'X');
    assert.equal(classifyReferrer('https://www.google.co.jp/'), '検索');
    assert.equal(classifyReferrer('https://dpi-bot.com/advent/'), 'サイト内');
    assert.equal(classifyReferrer(''), '直接・不明');
    assert.equal(classifyReferrer('https://qiita.com/x'), 'qiita.com');
    const hits = matchSources([
        { occurred_at: '2026-12-09T00:00:30Z', path: '/advent/20261202_sub.md', ip: 'a' },   // 1 秒前に X から記事ページ
        { occurred_at: '2026-12-09T00:10:00Z', path: '/advent/20261202_sub.md', ip: 'a' },   // 10 分後：つながらない
        { occurred_at: '2026-12-09T00:00:31Z', path: '/advent/20261201_main.md', ip: 'b' },  // 別の人
    ], [{ occurred_at: '2026-12-09T00:00:29Z', ip: 'a', referer: 'https://t.co/x' }]);
    assert.deepEqual(hits.map((hit) => hit.source), ['X', '直接・不明', '直接・不明']);
    assert.ok(hits.every((hit) => !('ip' in hit)));   // IP は返さない
});
