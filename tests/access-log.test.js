import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import worker from '../worker/index.js';
import { __test, purgeAccessLog } from '../worker/access-log.js';

test('アクセスログは秘密値を含むクエリ値とRefererクエリを保存しない', () => {
    const request = new Request('https://dpi-bot.com/api/test?token=secret&category=eew', {
        method: 'POST',
        headers: {
            'content-length': '123',
            referer: 'https://dpi-bot.com/site/page?session=secret',
            'user-agent': 'test-agent',
            'cf-connecting-ip': '192.0.2.10',
        },
        body: '{}',
    });
    const event = __test.buildEvent(request, new Response('ok', { status: 201 }), 'main', Date.now());
    assert.deepEqual(event.queryKeys, ['token', 'category']);
    assert.equal(event.referer, 'https://dpi-bot.com/site/page');
    assert.equal(event.ip, '192.0.2.10');
    assert.equal(event.method, 'POST');
    assert.equal(event.status, 201);
    assert.doesNotMatch(JSON.stringify(event), /secret/u);
});

test('カーソルは同一時刻内のIDを維持する', () => {
    const cursor = __test.encodeCursor('2026-10-27T00:00:00.000Z', 'event-id');
    assert.deepEqual(__test.decodeCursor(cursor), {
        receivedAt: '2026-10-27T00:00:00.000Z',
        id: 'event-id',
    });
});

const DAY = 86_400_000;

function logDatabase() {
    const raw = new DatabaseSync(':memory:');
    raw.exec(readFileSync(new URL('../migrations/0009_access_log_events.sql', import.meta.url), 'utf8'));
    const sql = [];
    const statement = (text, values = []) => ({
        bind: (...next) => statement(text, next),
        all: async () => { sql.push(text); return { results: raw.prepare(text).all(...values) }; },
        run: async () => { sql.push(text); return raw.prepare(text).run(...values); },
    });
    const add = (id, receivedAt) => raw.prepare(`INSERT INTO access_log_events
        (id, occurred_at, received_at, site, host, method, path, status) VALUES (?, ?, ?, 'm', 'h', 'GET', '/', 200)`)
        .run(id, new Date(receivedAt).toISOString(), new Date(receivedAt).toISOString());
    return {
        raw, sql, add,
        count: () => raw.prepare('SELECT COUNT(*) AS n FROM access_log_events').get().n,
        prepare: (text) => statement(text),
        batch: (list) => Promise.all(list.map((item) => item.run())),
    };
}

test('期限を過ぎたアクセス記録だけを、分けて全部消す', async () => {
    const database = logDatabase();
    const now = Date.parse('2026-12-23T00:00:00.000Z');
    database.raw.exec('BEGIN');
    for (let i = 0; i < 4500; i += 1) database.add(`old-${i}`, now - 30 * DAY - 1 - i);
    database.add('edge', now - 30 * DAY);
    database.add('new', now);
    database.raw.exec('COMMIT');
    assert.equal(await purgeAccessLog({ ACCESS_LOG_DB: database }, now), 4500);
    assert.equal(database.count(), 2);
    assert.equal(database.sql.length, 3);
    assert.equal(await purgeAccessLog({ ACCESS_LOG_DB: database, ACCESS_LOG_RETENTION_DAYS: '7' }, now), 1);
    assert.equal(await purgeAccessLog({}, now), 0);
});

test('アクセス記録の掃除は索引を使い、表を全部読まない', async () => {
    const database = logDatabase();
    await purgeAccessLog({ ACCESS_LOG_DB: database });
    const plan = database.raw.prepare(`EXPLAIN QUERY PLAN ${database.sql[0]}`).all('2026-01-01', 10)
        .map((row) => row.detail).join('\n');
    assert.match(plan, /access_log_events_received_idx \(received_at</u);
    assert.doesNotMatch(plan, /SCAN access_log_events/u);
});

test('アクセスの記録時には古い記録を消さない', async () => {
    const database = logDatabase();
    const random = Math.random;
    Math.random = () => 0;
    try {
        await __test.insertEvents(database, [__test.sanitizeEvent({ id: 'a', occurredAt: new Date().toISOString() })]);
    } finally {
        Math.random = random;
    }
    assert.equal(database.count(), 1);
    assert.ok(database.sql.every((text) => !/DELETE/u.test(text)));
});

test('定時処理でアクセス記録を掃除し、掃除の失敗は定時処理を失敗にしない', async () => {
    const database = logDatabase();
    database.add('old', Date.now() - 31 * DAY);
    await worker.scheduled({ scheduledTime: Date.now() }, { ACCESS_LOG_DB: database });
    assert.equal(database.count(), 0);
    const error = console.error;
    const messages = [];
    console.error = (...args) => messages.push(args.join(' '));
    try {
        await worker.scheduled({ scheduledTime: Date.now() },
            { ACCESS_LOG_DB: { prepare() { throw new Error('D1 down'); } } });
    } finally {
        console.error = error;
    }
    assert.match(messages.join(), /access log purge failed/u);
});
