import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { handleAdminCenterRequest } from '../worker/admin-center.js';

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
    const signingInput = `${encode({ alg: 'RS256', kid: 'drafts-test-key' })}.${encode({
        iss: 'https://test-team.cloudflareaccess.com', aud: 'test-audience', email, sub: 's', iat: now, exp: now + 300,
    })}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(signingInput));
    const token = `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ keys: [{ ...publicJwk, kid: 'drafts-test-key' }] });
    try {
        await run(token);
    } finally {
        globalThis.fetch = originalFetch;
    }
}

class FakeDb {
    constructor() { this.queries = []; this.rows = new Map([['20261201_main', { id: '20261201_main', body: '# 下書き', updated_at: '2026-12-08T10:00:00.000Z' }]]); }
    prepare(sql) {
        const db = this;
        const run = (params) => {
            db.queries.push({ sql, params });
            assert.match(sql, /^SELECT /u); // 読み取りだけ
        };
        return {
            async all() {
                run([]);
                return { results: [...db.rows.values()].map((row) => ({ id: row.id, updated_at: row.updated_at, size: row.body.length })) };
            },
            bind(...params) {
                return { async first() { run(params); return db.rows.get(params[0]) || null; } };
            },
        };
    }
}

const env = (db) => ({
    ACCESS_AUD: 'test-audience',
    ACCESS_TEAM_DOMAIN: 'https://test-team.cloudflareaccess.com',
    ADMIN_EMAILS: 'admin@example.com',
    ASSETS: { fetch: async () => new Response('page', { headers: { 'Content-Type': 'text/html' } }) },
    NEWSLETTER_DB: db,
});
const api = (query = '', headers = {}, method = 'GET') => new Request(`https://dpi-bot.com/site/access-admin/api/drafts${query}`, { method, headers });

test('下書きAPIはAccess認証済みの管理者だけに本文を返す', async () => {
    const db = new FakeDb();
    assert.equal((await handleAdminCenterRequest(api('?id=20261201_main'), env(db))).status, 403);
    await withAccess(async (token) => {
        assert.equal((await handleAdminCenterRequest(api('?id=20261201_main', { 'cf-access-jwt-assertion': token }), env(db))).status, 403);
    }, 'someone@example.com');
    assert.equal(db.queries.length, 0);

    await withAccess(async (token) => {
        const headers = { 'cf-access-jwt-assertion': token };
        const list = await (await handleAdminCenterRequest(api('', headers), env(db))).json();
        assert.equal(list.success, true);
        assert.deepEqual(list.drafts.map((draft) => [draft.id, draft.url, draft.size]), [['20261201_main', '/advent/?id=20261201_main&preview=1', 5]]);

        const one = await handleAdminCenterRequest(api('?id=20261201_main', headers), env(db));
        assert.equal(one.status, 200);
        assert.equal(one.headers.get('Cache-Control'), 'no-store');
        assert.equal((await one.json()).body, '# 下書き');

        assert.equal((await handleAdminCenterRequest(api('?id=nothing', headers), env(db))).status, 404);
        assert.equal((await handleAdminCenterRequest(api('?id=..%2Fx', headers), env(db))).status, 400);
        assert.equal((await handleAdminCenterRequest(api('?id=20261201_main', headers, 'POST'), env(db))).status, 405);
    });
});

test('記事ページは preview=1 のときだけ管理者用のAPIから読み、検索に載せない', async () => {
    const script = await readFile(new URL('../advent/script.js', import.meta.url), 'utf8');
    assert.match(script, /params\.get\('preview'\) === '1'/u);
    assert.match(script, /\/site\/access-admin\/api\/drafts\?id=/u);
    assert.match(script, /noindex,nofollow/u);
    assert.match(script, /redirect: 'manual'/u);
    const migration = await readFile(new URL('../migrations/0039_advent_drafts.sql', import.meta.url), 'utf8');
    assert.match(migration, /CREATE TABLE IF NOT EXISTS advent_drafts/u);
});
