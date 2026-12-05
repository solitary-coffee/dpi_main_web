import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAnnounceAdminRequest } from '../worker/announce-admin.js';

const call = async (env, body, deps = {}) => handleAnnounceAdminRequest(new Request('https://x.test/site/mail-admin/api/announce/test-send', { method: 'POST', headers: { origin: 'https://x.test', 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, { authenticate: async () => ({ email: 'admin@example.com' }), ...deps });
const body = { template: 'notice', values: { 内容: 'テスト' }, send: { mail: true, discord: true } };

test('試験送信は管理者本人と試験チャンネルだけへ送る', async () => {
    const mails = []; const posts = [];
    const env = { NOTICE_FROM_EMAIL: 'from@example.com', NOTICE_EMAIL: { send: async (m) => mails.push(m) }, ANNOUNCE_TEST_CHANNEL_ID: '123456789012345678' };
    const res = await call(env, { ...body, roles: ['1538768646430793768'] }, { sendDiscord: async (c, p) => posts.push([c, p]) });
    assert.equal(res.status, 200);
    assert.deepEqual(mails.map((m) => m.to), ['admin@example.com']);
    assert.equal(posts.length, 1);
    assert.equal(posts[0][0], '123456789012345678');
    assert.equal(posts[0][1].content, undefined);
    assert.deepEqual(posts[0][1].allowed_mentions, { parse: [] });
});
test('試験用チャンネル未設定なら送らず 409', async () => {
    const mails = [];
    const env = { NOTICE_FROM_EMAIL: 'from@example.com', NOTICE_EMAIL: { send: async (m) => mails.push(m) } };
    const res = await call(env, { ...body, send: { mail: false, discord: true } });
    assert.equal(res.status, 409);
    assert.equal(mails.length, 0);
});
