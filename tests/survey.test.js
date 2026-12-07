import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { __test as reuseTest } from '../worker/reuse.js';
import { __test as surveyTest, handleSurveyRequest } from '../worker/survey.js';

function surveyDatabase() {
    return {
        prepare() {
            return {
                bind() { return this; },
                async first() { return null; },
            };
        },
    };
}

test('未ログインでもアンケート状態はJSON 200で返し、名前とUUIDはNoneにする', async () => {
    const response = await handleSurveyRequest(
        new Request('https://dpi-bot.com/api/survey/status'),
        { REUSE_DB: surveyDatabase() },
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.authenticated, false);
    assert.equal(body.user.username, 'None');
    assert.equal(body.participantUuid, 'None');
    assert.equal(body.csrfToken, '');
});

test('ログインせずに回答用URLを発行でき、匿名の回答者で送信を受け付ける', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const raw = new DatabaseSync(':memory:');
    raw.exec((await readFile(new URL('../migrations/0019_survey.sql', import.meta.url), 'utf8'))); raw.exec('CREATE TABLE reuse_applications (channel_mappings TEXT); CREATE TABLE reuse_sessions (token_hash TEXT, expires_at INTEGER)');
    const db = {
        prepare(sql) {
            let args = [];
            const api = {
                bind(...a) { args = a; return api; },
                async first() { return raw.prepare(sql).get(...args) || null; },
                async run() { raw.prepare(sql).run(...args); return { meta: {} }; },
            };
            return api;
        },
        async batch(list) { for (const item of list) await item.run(); return []; },
    };
    const env = {
        REUSE_DB: db,
        SURVEY_FORM_URL: 'https://docs.google.com/forms/d/e/x/viewform',
        SURVEY_TOKEN_ENTRY_ID: '123',
        SURVEY_SUBMISSION_SECRET: 's'.repeat(40),
        SURVEY_DATA_SECRET: 'd'.repeat(40),
    };
    const response = await handleSurveyRequest(new Request('https://dpi-bot.com/api/survey/access', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://dpi-bot.com' }, body: '{}',
    }), env);
    assert.equal(response.status, 200);
    const url = new URL((await response.json()).url);
    const credential = url.searchParams.get('entry.123');
    const [, participantUuid] = credential.split('.');
    const row = raw.prepare('SELECT discord_user_id FROM survey_participants WHERE participant_uuid = ?').get(participantUuid);
    assert.equal(row.discord_user_id, `anon:${participantUuid}`);
    const body = JSON.stringify({ accessToken: credential, responseId: 'r1', editUrl: 'https://docs.google.com/forms/d/e/x/viewform?edit2=abc' });
    const timestamp = String(Date.now());
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SURVEY_SUBMISSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const submit = await handleSurveyRequest(new Request('https://dpi-bot.com/api/survey/google-submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-survey-timestamp': timestamp, 'x-survey-signature': signature }, body,
    }), env);
    assert.equal(submit.status, 200);
    assert.equal((await submit.json()).mode, 'new');
});

test('Discord OAuthの戻り先は同一オリジンの相対パスだけを許可する', () => {
    assert.equal(reuseTest.safeOAuthReturnPath('/site/survey/'), '/site/survey/');
    assert.equal(reuseTest.safeOAuthReturnPath('/site/supporter/?plan=plus#billing'), '/site/supporter/?plan=plus#billing');
    assert.equal(reuseTest.safeOAuthReturnPath('https://example.com/'), '/site/reuse/');
    assert.equal(reuseTest.safeOAuthReturnPath('//evil.example/'), '/site/reuse/');
    assert.equal(reuseTest.safeOAuthReturnPath('https://dpi-bot.com/site/supporter/'), '/site/reuse/');
    assert.equal(reuseTest.safeOAuthReturnPath(123), '/site/reuse/');
});

test('Discord OAuthの戻り先は開始時のstateに結び付いた値だけを使う', () => {
    const cookie = reuseTest.oauthReturnCookieValue('state-a', '/site/supporter/custom/');
    assert.equal(reuseTest.oauthReturnPath(cookie, 'state-a'), '/site/supporter/custom/');
    assert.equal(reuseTest.oauthReturnPath(cookie, 'state-b'), '/site/reuse/');
});

test('Discordログインを始める各画面が現在のパスを渡す', async () => {
    const paths = [
        ['../site/supporter/index.html', '%2Fsite%2Fsupporter%2F'],
        ['../site/supporter/custom/index.html', '%2Fsite%2Fsupporter%2Fcustom%2F'],
        ['../site/reuse/index.html', '%2Fsite%2Freuse%2F'],
        ['../site/survey/index.html', '%2Fsite%2Fsurvey%2F'],
    ];
    for (const [path, encodedReturnTo] of paths) {
        const html = await readFile(new URL(path, import.meta.url), 'utf8');
        assert.match(html, new RegExp(`/api/reuse/oauth/start\\?returnTo=${encodedReturnTo}`));
    }
});

test('GoogleフォームURLと回答編集URLをGoogle Formsへ限定する', () => {
    assert.equal(
        surveyTest.validatedFormUrl('https://docs.google.com/forms/d/e/form-id/viewform').hostname,
        'docs.google.com',
    );
    assert.equal(
        surveyTest.validatedEditUrl('https://docs.google.com/forms/d/e/form-id/viewform?edit2=secret').searchParams.get('edit2'),
        'secret',
    );
    assert.throws(() => surveyTest.validatedFormUrl('https://example.com/forms/viewform'));
    assert.throws(() => surveyTest.validatedEditUrl('https://docs.google.com/forms/d/e/form-id/viewform'));
});

test('回答トークン1項目から回答者UUIDと秘密トークンを復元する', () => {
    const participantUuid = 'c9a6fffb-b326-4599-bdd8-c29fad214afb';
    const accessToken = 'A'.repeat(43);
    assert.deepEqual(
        surveyTest.parseAccessCredential(`v1.${participantUuid}.${accessToken}`),
        { participantUuid, accessToken, legacy: false },
    );
    assert.deepEqual(
        surveyTest.parseAccessCredential(accessToken, participantUuid),
        { participantUuid, accessToken, legacy: true },
    );
    assert.throws(() => surveyTest.parseAccessCredential(`v2.${participantUuid}.${accessToken}`));
});

test('回答編集URLは暗号化して保存し復号できる', async () => {
    const secret = 'test-secret-at-least-long-enough-for-derivation';
    const editUrl = 'https://docs.google.com/forms/d/e/form-id/viewform?edit2=response-secret';
    const encrypted = await surveyTest.encryptValue(editUrl, secret);
    assert.doesNotMatch(encrypted, /response-secret/u);
    assert.equal(await surveyTest.decryptValue(encrypted, secret), editUrl);
    await assert.rejects(() => surveyTest.decryptValue(encrypted, 'wrong-secret'));
});

test('アンケート画面はフォームURLを埋め込まず認証APIから取得する', async () => {
    const [html, script, migration, appsScript] = await Promise.all([
        readFile(new URL('../site/survey/index.html', import.meta.url), 'utf8'),
        readFile(new URL('../site/survey/script.js', import.meta.url), 'utf8'),
        readFile(new URL('../migrations/0019_survey.sql', import.meta.url), 'utf8'),
        readFile(new URL('../google-apps-script/survey/Code.gs', import.meta.url), 'utf8'),
    ]);
    assert.doesNotMatch(html, /docs\.google\.com/u);
    assert.match(script, /\/api\/survey\/access/u);
    assert.match(script, /回答内容を編集する/u);
    assert.match(migration, /participant_uuid TEXT NOT NULL UNIQUE/u);
    assert.match(migration, /edit_url_ciphertext/u);
    assert.match(appsScript, /deleteResponse/u);
    assert.match(appsScript, /setAllowResponseEdits\(true\)/u);
});

test('GoogleフォームURLと連携Secretを公開設定へ保存しない', async () => {
    const wrangler = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    assert.match(wrangler, /"SURVEY_UUID_ENTRY_ID": "266196952"/u);
    assert.match(wrangler, /"SURVEY_TOKEN_ENTRY_ID": "1806004575"/u);
    assert.doesNotMatch(wrangler, /SURVEY_FORM_URL/u);
    assert.doesNotMatch(wrangler, /SURVEY_SUBMISSION_SECRET/u);
    assert.doesNotMatch(wrangler, /SURVEY_DATA_SECRET/u);
});
