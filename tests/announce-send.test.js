import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleAnnounceAdminRequest } from '../worker/announce-admin.js';

// node:sqlite を D1 の形（prepare/bind/run/first/all/batch）に包む。
function d1() {
    const db = new DatabaseSync(':memory:');
    const stmt = (sql) => {
        let args = [];
        const api = {
            bind: (...a) => { args = a; return api; },
            run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
            first: async () => db.prepare(sql).get(...args) || null,
            all: async () => ({ results: db.prepare(sql).all(...args) }),
        };
        return api;
    };
    return { raw: db, prepare: stmt, batch: async (list) => { for (const s of list) await s.run(); return []; } };
}

const SECRET = 'x'.repeat(48);
const ID = 'A'.repeat(32);
const recipients = [
    { id: 'sub:a@example.com', kind: 'subscriber', plan: '', hasEmail: true, emailKey: 'a@example.com', mailSubscribed: true },
    { id: 'mail:1', kind: 'paid_user', plan: 'plus', hasEmail: true, emailKey: 'b@example.com', mailSubscribed: false },
    { id: 'official', kind: 'official_channel', plan: '', channelId: '1020702978426028104', hasEmail: false },
    { id: 'free:1', kind: 'free_channel', plan: '', slots: ['地震情報'], channelId: '111111111111111111', guildId: '9', hasEmail: false },
];
const filterOf = (kinds) => ({ op: 'and', groups: [{ op: 'and', conditions: [{ field: 'kind', values: kinds, match: 'any', negate: false }] }] });
const input = (over = {}) => ({ sendId: ID, template: 'notice', values: { 内容: 'テスト本文' }, roles: ['1538768846989820005'], send: { mail: true, discord: true }, filter: filterOf(['subscriber', 'paid_user', 'official_channel']), expectedCount: 3, confirmText: '送信', ...over });

function setup(over = {}) {
    const db = d1();
    db.raw.exec("CREATE TABLE newsletter_subscribers (id TEXT, email TEXT, status TEXT); INSERT INTO newsletter_subscribers VALUES ('s1','a@example.com','active')");
    const mails = []; const posts = [];
    const env = { NEWSLETTER_DB: db, ANNOUNCE_SEND_ENABLED: 'true', NOTICE_FROM_EMAIL: 'from@example.com', NEWSLETTER_TOKEN_SECRET: SECRET, NEWSLETTER_PUBLIC_ORIGIN: 'https://dpi-bot.com', NOTICE_EMAIL: { send: async (m) => mails.push(m) }, ...over };
    const deps = { authenticate: async () => ({ email: 'admin@example.com' }), loadRecipients: async () => ({ recipients, notes: [] }), sendDiscord: async (c, p) => posts.push([c, p]) };
    const call = (route, body, method = 'POST') => handleAnnounceAdminRequest(new Request(`https://x.test/site/mail-admin/api/announce/${route}`, method === 'GET' ? { method } : { method, headers: { 'Content-Type': 'application/json', Origin: 'https://x.test' }, body: JSON.stringify(body) }), env, deps);
    return { env, db, mails, posts, call };
}

test('送信スイッチが閉じていると、本送信は作れない（403）', async () => {
    const t = setup({ ANNOUNCE_SEND_ENABLED: 'false' });
    const res = await t.call('send', input());
    assert.equal(res.status, 403);
    assert.equal(t.mails.length + t.posts.length, 0);
});

test('確認文・件数・ID が合わないと作れない', async () => {
    const t = setup();
    assert.equal((await t.call('send', input({ confirmText: '' }))).status, 400);
    assert.equal((await t.call('send', input({ sendId: 'short' }))).status, 400);
    const stale = await t.call('send', input({ expectedCount: 2 }));
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).code, 'count_changed');
    assert.equal((await t.call('send', input({ values: {} }))).status, 400);
});

test('警告のある宛先（無料配信枠のチャンネル）は、確認なしでは作れない', async () => {
    const t = setup();
    const body = input({ filter: filterOf(['free_channel']), expectedCount: 1, send: { mail: false, discord: true } });
    const no = await t.call('send', body);
    assert.equal(no.status, 409);
    assert.equal((await no.json()).code, 'warnings_unacknowledged');
    assert.equal((await t.call('send', { ...body, acknowledgeWarnings: true })).status, 200);
});

test('通しで送る: 配信停止リンク・メンション・二重送信なし・同じ ID の再開始は拒否', async () => {
    const t = setup();
    const start = await t.call('send', input());
    assert.equal(start.status, 200);
    const info = await start.json();
    assert.equal(info.total, 3);   // メール 2 ＋ Discord 1
    assert.equal((await t.call('send', input())).status, 409);   // 同じ ID
    const b1 = await (await t.call('send-batch', { sendId: ID })).json();
    assert.equal(b1.status, 'done');
    assert.equal(b1.counts.sent, 3);
    const b2 = await (await t.call('send-batch', { sendId: ID })).json();
    assert.equal(b2.counts.sent, 3);
    assert.equal(t.mails.length, 2);   // 2 回目では増えない
    assert.equal(t.posts.length, 1);
    const sub = t.mails.find((m) => m.to === 'a@example.com');
    const plain = t.mails.find((m) => m.to === 'b@example.com');
    assert.match(sub.headers['List-Unsubscribe'], /\/api\/newsletter\/unsubscribe\?token=/);
    assert.match(sub.text, /配信停止:/);
    assert.equal(plain.headers['List-Unsubscribe'], undefined);
    assert.match(plain.text, /運用上のお知らせ/);
    assert.equal(t.posts[0][0], '1020702978426028104');
    assert.match(t.posts[0][1].content, /<@&1538768846989820005>/);
    const status = await (await t.call(`send-status?id=${ID}`, null, 'GET')).json();
    assert.equal(status.status, 'done');
    assert.equal(status.problems.length, 0);
});

test('公式以外のチャンネルでは、ロールのメンションを付けない', async () => {
    const t = setup();
    const body = input({ filter: filterOf(['free_channel']), expectedCount: 1, send: { mail: false, discord: true }, acknowledgeWarnings: true });
    assert.equal((await t.call('send', body)).status, 200);
    await t.call('send-batch', { sendId: ID });
    assert.equal(t.posts[0][1].content, undefined);
    assert.deepEqual(t.posts[0][1].allowed_mentions, { parse: [] });
});

test('429 は後でもう一度、永続エラーと不明は再送しない', async () => {
    const t = setup();
    let n = 0;
    t.posts.push = (...a) => Array.prototype.push.apply(t.posts, a);
    const deps429 = async () => { n += 1; if (n === 1) throw Object.assign(new Error('x'), { code: 'DISCORD_HTTP_429' }); };
    const db = t.db;
    const call = (route, body) => handleAnnounceAdminRequest(new Request(`https://x.test/site/mail-admin/api/announce/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://x.test' }, body: JSON.stringify(body) }), t.env, { authenticate: async () => ({ email: 'a@x' }), loadRecipients: async () => ({ recipients, notes: [] }), sendDiscord: deps429 });
    const body = input({ filter: filterOf(['official_channel']), expectedCount: 1, send: { mail: false, discord: true } });
    assert.equal((await call('send', body)).status, 200);
    const b1 = await (await call('send-batch', { sendId: ID })).json();
    assert.equal(b1.remaining, 1);   // 429 → もう一度
    const b2 = await (await call('send-batch', { sendId: ID })).json();
    assert.equal(b2.status, 'done');
    assert.equal(n, 2);
    assert.ok(db);
});

test('Discord が 404（永続）なら失敗として記録し、再送しない', async () => {
    const t = setup();
    const call = (route, body) => handleAnnounceAdminRequest(new Request(`https://x.test/site/mail-admin/api/announce/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://x.test' }, body: JSON.stringify(body) }), t.env, { authenticate: async () => ({ email: 'a@x' }), loadRecipients: async () => ({ recipients, notes: [] }), sendDiscord: async () => { throw Object.assign(new Error('x'), { code: 'DISCORD_HTTP_404', permanent: true }); } });
    const body = input({ filter: filterOf(['official_channel']), expectedCount: 1, send: { mail: false, discord: true } });
    await call('send', body);
    const b = await (await call('send-batch', { sendId: ID })).json();
    assert.equal(b.status, 'done');
    assert.equal(b.counts.failed, 1);
});

test('中止すると、残りは送らない', async () => {
    const t = setup();
    await t.call('send', input());
    const c = await (await t.call('send-cancel', { sendId: ID })).json();
    assert.equal(c.status, 'cancelled');
    await t.call('send-batch', { sendId: ID });
    assert.equal(t.mails.length + t.posts.length, 0);
});
