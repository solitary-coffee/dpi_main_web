import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { handleReuseRequest, __test as reuseTest } from '../worker/reuse.js';

test('Discordサーバーは所有者・管理者・サーバー管理権限だけを申請対象にする', () => {
    assert.equal(reuseTest.canManageGuild({ owner: true, permissions: '0' }), true);
    assert.equal(reuseTest.canManageGuild({ owner: false, permissions: String(1 << 3) }), true);
    assert.equal(reuseTest.canManageGuild({ owner: false, permissions: String(1 << 5) }), true);
    assert.equal(reuseTest.canManageGuild({ owner: false, permissions: String(1 << 10) }), false);
});

test('二次利用申請の選択肢・同意・入力長を検証する', () => {
    const valid = reuseTest.validateEditableApplicationInput({
        channelType: 5,
        deliveryTypes: ['地震情報', '津波情報'],
        serverPublic: 'public',
        channelVisibility: 'role_limited',
        announcementAutomated: 'yes',
        reuseMethod: 'edited',
        reuseMethodOther: '',
        usesPaidPlanContent: true,
        email: 'USER@example.com',
        emailConfirm: 'user@example.com',
        purpose: '防災情報を参加者へ迅速に共有するためです。',
        destinationUrl: 'https://example.com/server',
        notes: '出典を明記します。',
        consent: true,
        authorized: true,
        reusePolicyConsent: true,
    });
    assert.equal(valid.email, 'user@example.com');
    assert.deepEqual(valid.deliveryTypes, ['地震情報', '津波情報']);
    assert.equal(valid.usesPaidPlanContent, true);

    assert.throws(
        () => reuseTest.validateEditableApplicationInput({
            channelType: 0,
            deliveryTypes: ['地震情報'],
            serverPublic: 'public',
            channelVisibility: 'public',
            announcementAutomated: 'yes',
            reuseMethod: 'unchanged', usesPaidPlanContent: false, email: 'user@example.com', emailConfirm: 'user@example.com',
            purpose: '十分な長さの利用目的を記載します。', consent: true, authorized: true, reusePolicyConsent: true,
        }),
        (error) => error?.code === 'invalid_announcement_setting',
    );

    assert.throws(
        () => reuseTest.validateEditableApplicationInput({
            channelType: 0, deliveryTypes: ['地震情報'], serverPublic: 'private',
            channelVisibility: 'public', announcementAutomated: 'not_applicable', reuseMethod: 'unchanged', usesPaidPlanContent: false,
            email: 'user@example.com', emailConfirm: 'different@example.com',
            purpose: '十分な長さの利用目的を記載します。', consent: true, authorized: true, reusePolicyConsent: true,
        }),
        (error) => error?.code === 'email_mismatch',
    );
});

test('アナウンス指定と異なる公開先の自動化設定を申請者が選択できる', () => {
    const mappings = reuseTest.validateChannelMappings([{
        channelId: '123456789012345678',
        announcement: true,
        announcementAutomated: 'yes',
        publishChannelDifferent: true,
        publishChannelId: '223456789012345678',
        transferAutomated: 'no',
        destinationPublishAutomated: 'yes',
        deliveryTypes: ['地震情報'],
    }], [
        { id: '123456789012345678', name: 'source', type: 5 },
        { id: '223456789012345678', name: 'public', type: 5 },
    ]);

    assert.equal(mappings[0].announcement, true);
    assert.equal(mappings[0].announcementAutomated, 'yes');
    assert.equal(mappings[0].transferAutomated, 'no');
    assert.equal(mappings[0].destinationPublishAutomated, 'yes');

    assert.throws(
        () => reuseTest.validateChannelMappings([{
            channelId: '123456789012345678', announcement: false,
            announcementAutomated: 'not_applicable', publishChannelDifferent: false,
            publishChannelId: '', transferAutomated: 'not_applicable',
            destinationPublishAutomated: 'not_applicable', deliveryTypes: ['地震情報'],
        }], [{ id: '123456789012345678', name: 'source', type: 5 }]),
        (error) => error?.code === 'announcement_mismatch',
    );
});

test('管理画面から送る個別メールの種別・件名・本文を検証する', () => {
    assert.deepEqual(reuseTest.validateAdminMessageInput({
        category: 'inquiry', subject: '確認事項', message: '公開方法について確認があります。',
    }), {
        category: 'inquiry', categoryLabel: '不明点の確認', subject: '確認事項', message: '公開方法について確認があります。',
    });
    assert.throws(
        () => reuseTest.validateAdminMessageInput({ category: 'unknown', subject: '件名', message: '本文' }),
        (error) => error?.code === 'invalid_choice',
    );
});

test('公開用の申請情報ではメールアドレスをマスクする', () => {
    const serialized = reuseTest.serializeApplication({
        id: 'id', reference: 'REUSE-1', status: 'pending', revision: 1,
        discord_username: 'User', guild_id: '123', guild_name: 'Guild',
        channel_id: '456', channel_name: 'news', channel_type: 5,
        delivery_types: '["地震情報"]',
        channel_mappings: '[{"channelId":"456","channelName":"news","channelType":5,"announcement":true,"announcementAutomated":"yes","publishChannelDifferent":true,"publishChannelId":"789","publishChannelName":"public-news","publishChannelType":0,"deliveryTypes":["地震情報"]}]',
        server_public: 'public',
        channel_visibility: 'public', announcement_automated: 'yes',
        reuse_method: 'unchanged', contact_email: 'person@example.com',
        uses_paid_plan_content: 1,
        purpose: 'purpose', created_at: '2026-10-14T00:00:00Z', updated_at: '2026-10-14T00:00:00Z',
    }, false);
    assert.equal(serialized.contactEmail, 'p***@example.com');
    assert.equal(serialized.channelMappings[0].publishChannelName, 'public-news');
    assert.equal(Object.hasOwn(serialized, 'discordUserId'), false);
    assert.equal(serialized.editable, false);
    assert.equal(serialized.usesPaidPlanContent, true);
});

test('審査中以外の確定済み申請を編集でき、再申請・停止状態と署名を定義する', () => {
    assert.equal(reuseTest.isApplicationEditable('approved'), true);
    assert.equal(reuseTest.isApplicationEditable('changes_requested'), true);
    assert.equal(reuseTest.isApplicationEditable('rejected'), true);
    assert.equal(reuseTest.isApplicationEditable('stopped'), true);
    assert.equal(reuseTest.isApplicationEditable('pending'), false);
    assert.equal(reuseTest.isApplicationEditable('resubmitted'), false);
    assert.equal(reuseTest.isApplicationEditable('stop_requested'), false);
    assert.match(reuseTest.reuseEmailSignature(), /https:\/\/dpi-bot\.com\//u);
    assert.match(reuseTest.reuseEmailSignature(), /https:\/\/discord\.gg\/qFuZcGUb4K/u);
    assert.match(reuseTest.reuseEmailSignature(), /© 2026 DPI-Bot/u);
});

test('申請画面と管理画面は安全なDOM APIで表示し、審査操作を備える', async () => {
    const publicScript = await readFile(new URL('../site/reuse/script.js', import.meta.url), 'utf8');
    const adminScript = await readFile(new URL('../site/reuse-admin/script.js', import.meta.url), 'utf8');
    const publicHtml = await readFile(new URL('../site/reuse/index.html', import.meta.url), 'utf8');
    const adminHtml = await readFile(new URL('../site/reuse-admin/index.html', import.meta.url), 'utf8');

    assert.doesNotMatch(publicScript, /\.innerHTML\s*=/u);
    assert.doesNotMatch(adminScript, /\.innerHTML\s*=/u);
    assert.match(adminScript, /changes_requested/u);
    assert.match(adminScript, /approved/u);
    assert.match(adminScript, /rejected/u);
    assert.match(adminScript, /\/message/u);
    assert.match(adminScript, /個別メール送信/u);
    assert.match(adminScript, /MAIL_TEMPLATES/u);
    assert.match(adminScript, /REVIEW_TEMPLATES/u);
    assert.match(adminScript, /openAdminConfirmation/u);
    assert.doesNotMatch(publicScript, /name = announcementName; input\.value = valueText; input\.disabled = true/u);
    assert.match(publicScript, /transferAutomated/u);
    assert.match(publicScript, /destinationPublishAutomated/u);
    assert.match(publicScript, /reviewSubmission/u);
    assert.match(publicHtml, /id="confirmation-dialog"/u);
    assert.match(publicHtml, /緊急地震速報は二次利用できません/u);
    assert.match(publicHtml, /id="uses-paid-plan-content"/u);
    assert.match(publicHtml, /契約解除、クレジット没収、アカウント停止/u);
    assert.match(publicScript, /usesPaidPlanContent/u);
    assert.match(adminScript, /有料プランの配信を二次利用/u);
    assert.match(publicHtml, /id="channel-mappings"/u);
    assert.match(publicHtml, /id="email-confirm"/u);
    assert.match(publicHtml, /notice@dpi-bot\.com/u);
    assert.match(publicHtml, /別の申請を行う/u);
    assert.match(publicScript, /app\.editable/u);
    assert.match(publicScript, /\['pending', 'resubmitted', 'stop_requested'\]/u);
    assert.match(publicScript, /loadUserApplications/u);
    assert.match(publicScript, /resubmit-channel-mappings/u);
    assert.match(publicScript, /\/stop/u);
    assert.match(publicHtml, /id="my-applications"/u);
    assert.match(publicHtml, /利用停止を申請する/u);
    assert.match(adminScript, /公開先の種別/u);
    assert.match(adminScript, /アナウンスチャンネル/u);
    assert.match(adminScript, /テキストチャンネル/u);
    assert.match(adminHtml, /Cloudflare|二次利用申請管理/u);
    assert.match(adminHtml, /id="admin-confirmation-dialog"/u);
    for (const html of [publicHtml, adminHtml]) {
        assert.match(html, /class="page-container"/u);
        assert.match(html, /class="sidebar/u);
        assert.match(html, /\.\.\/\.\.\/script\.js/u);
    }
});

test('既存D1 bindingを二次利用申請でも利用でき、設定状態を項目別に返す', async () => {
    const response = await handleReuseRequest(new Request('https://dpi-bot.com/api/reuse/config'), {
        NEWSLETTER_DB: {},
        DISCORD_CLIENT_ID: 'client-id',
        DISCORD_CLIENT_SECRET: 'client-secret',
        DISCORD_BOT_TOKEN: 'bot-token',
        REUSE_SESSION_SECRET: 'session-secret',
        NOTICE_EMAIL: {},
        NOTICE_FROM_EMAIL: 'notice@dpi-bot.com',
    });
    const body = await response.json();

    assert.equal(body.configured, true);
    assert.ok(body.deliveryTypes.length > 20);
    for (const denied of ['緊急地震速報_警報', '緊急地震速報', 'EEW震度変化']) {
        assert.equal(body.deliveryTypes.some((delivery) => delivery.id === denied), false);
    }
    const officialInfo = await readFile(new URL('../site/info/index.html', import.meta.url), 'utf8');
    for (const delivery of body.deliveryTypes) {
        assert.ok(officialInfo.includes(delivery.applicationName), `${delivery.applicationName} must come from the official delivery page`);
    }
    assert.deepEqual(body.configuration, {
        database: true,
        discord: true,
        session: true,
        email: true,
    });
});

test('未ログインのセッション確認は通常応答として扱う', async () => {
    const response = await handleReuseRequest(
        new Request('https://dpi-bot.com/api/reuse/session'),
        {},
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, { success: true, authenticated: false });
});

test('二次利用申請のD1 migrationとDiscord OAuth設定を同梱する', async () => {
    const migration = await readFile(new URL('../migrations/0004_reuse_applications.sql', import.meta.url), 'utf8');
    const mappingMigration = await readFile(new URL('../migrations/0005_reuse_channel_mappings.sql', import.meta.url), 'utf8');
    const paidPlanMigration = await readFile(new URL('../migrations/0024_reuse_paid_plan_content.sql', import.meta.url), 'utf8');
    const config = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
    assert.match(migration, /CREATE TABLE IF NOT EXISTS reuse_applications/u);
    assert.match(migration, /CREATE TABLE IF NOT EXISTS reuse_application_events/u);
    assert.match(mappingMigration, /ADD COLUMN channel_mappings/u);
    assert.match(paidPlanMigration, /ADD COLUMN uses_paid_plan_content/u);
    assert.equal(config.d1_databases.find((item) => item.binding === 'REUSE_DB').database_name, 'dpi-newsletter');
    assert.equal(config.vars.DISCORD_CLIENT_ID, '943752169029505114');
    for (const secret of ['DISCORD_CLIENT_SECRET', 'DISCORD_BOT_TOKEN', 'REUSE_SESSION_SECRET']) {
        assert.equal(Object.hasOwn(config.vars || {}, secret), false, `${secret} must not be committed`);
    }
});

test('認証なしで呼ばれる非同期の経路も 500 で落とさず、エラー応答として返す', async () => {
    for (const path of ['channels', 'applications', 'manage']) {
        const response = await handleReuseRequest(new Request(`https://dpi-bot.com/api/reuse/${path}`), {});
        assert.ok(response.status >= 400 && response.status < 500 || response.status === 503, `${path}: ${response.status}`);
    }
});
