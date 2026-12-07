// 統合お知らせ（段階 2）の管理 API。送信はしない（宛先の件数確認・警告・プレビューだけ）。
// 経路は既存の管理画面と同じ Cloudflare Access の下（/site/mail-admin/api/announce/…）。認証は authenticateNewsletterAdmin。
import { AccessAuthError, authenticateNewsletterAdmin } from './access.js';
import { assertSameOrigin } from './reuse.js';
import { AUDIENCE_FIELDS, RECIPIENT_KINDS, filterTargetsAdminSlot, selectRecipients, sendSummary, validateFilter } from './announce-audience.js';
import { ADMIN_NOTICE_SLOT, channelWarnings } from './announce-warnings.js';
import { OFFICIAL_ROLES, MAX_ROLES, TEMPLATES, buildPreview, fillTemplate, normalizeImage } from './announce-content.js';
import { sendDiscordApiMessage } from './newsletter.js';
import { loadRecipients } from './announce-recipients.js';
import { cancelSend, sendBatch, sendEnabled, sendStatus, startSend } from './announce-send.js';
import { DELIVERY_CATALOG } from './delivery-catalog.js';
import { IMAGE_RULE_TYPE_OPTIONS } from './supporter-image-rules.js';

const PLAN_LABELS = Object.freeze({ supporter: 'Basic', plus: 'Plus', pro: 'Pro', ultra: 'Ultra', custom: 'カスタム', none: 'プランなし（該当なし）' });
const RULE_TYPE_LABELS = Object.freeze([['earthquake', '地震情報'], ['eew', '緊急地震速報'], ['tsunami', '津波情報'], ['weather', '気象情報'], ['rain-radar', '雨雲レーダー（簡略版）']]);
const YES_NO_LABELS = Object.freeze({ true: 'はい', false: 'いいえ' });

const PREFIX = '/site/mail-admin/api/announce/';
const HEADERS = Object.freeze({
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status, message, code) => Object.assign(new Error(message), { status, code, publicMessage: message });

async function readBody(request) {
    const text = await request.text();
    if (text.length > 64 * 1024) throw fail(413, '送信内容が大きすぎます。', 'too_large');
    try { return JSON.parse(text || '{}'); } catch { throw fail(400, 'JSON の形式を確認してください。', 'bad_json'); }
}
const sendOptions = (input) => ({ mail: input?.mail !== false, discord: input?.discord !== false });

export function announceConfig(env = {}) {
    return {
        success: true,
        sendEnabled: sendEnabled(env),
        kinds: RECIPIENT_KINDS,
        fields: Object.fromEntries(Object.entries(AUDIENCE_FIELDS).map(([key, f]) => [key, { label: f.label, list: f.list, allowed: f.allowed }])),
        slotOptions: DELIVERY_CATALOG.map(({ id, label, status }) => ({ id, label, status })),
        options: {
            kind: Object.entries(RECIPIENT_KINDS),
            plan: Object.entries(PLAN_LABELS),
            deliveryType: RULE_TYPE_LABELS,
            imageKind: IMAGE_RULE_TYPE_OPTIONS,
            slot: DELIVERY_CATALOG.map(({ id, label }) => [id, label]),
            mailSubscribed: Object.entries(YES_NO_LABELS),
            hasEmail: Object.entries(YES_NO_LABELS),
        },
        adminSlot: ADMIN_NOTICE_SLOT,
        roles: Object.entries(OFFICIAL_ROLES).map(([id, label]) => ({ id, label })),
        maxRoles: MAX_ROLES,
        templates: Object.entries(TEMPLATES).map(([id, t]) => ({ id, label: t.label, subject: t.subject, fields: t.fields, suggestedRole: t.suggestedRole })),
        note: '宛先の件数確認・警告・プレビュー・試験送信ができます。本送信は、送信スイッチが有効なときだけ使えます。',
    };
}

export async function audienceReport(env, input, deps = {}) {
    const checked = validateFilter(input?.filter);
    if (!checked.ok) throw fail(400, checked.errors.join(' '), 'bad_filter');
    const { recipients, notes } = await (deps.loadRecipients || loadRecipients)(env);
    const selection = selectRecipients(checked.filter, recipients);
    const send = sendOptions(input?.send);
    const via = filterTargetsAdminSlot(checked.filter, ADMIN_NOTICE_SLOT);
    // 件数は「送る手段で届く受け手」。メールを送らない・Discord を送らない選択に合わせて、警告もチャンネルへ送る場合だけ数える。
    const warnings = channelWarnings(send.discord ? selection.recipients.filter((r) => r.channelId) : [], { viaAdminSlot: via });
    return {
        success: true,
        count: selection.count,
        byKind: selection.byKind,
        sample: selection.sample,
        summary: sendSummary(selection.recipients, send),
        warnings,
        viaAdminSlot: via,
        notes,
    };
}

export function previewReport(input) {
    const send = sendOptions(input?.send);
    const filled = fillTemplate(String(input?.template || ''), { ...(input?.values || {}), ...(input?.subject ? { subject: input.subject } : {}) });
    if (!filled.ok) throw fail(400, filled.error, 'bad_template');
    const image = normalizeImage({ url: input?.imageUrl, alt: input?.imageAlt });
    if (!image.ok) throw fail(400, image.error, 'bad_image');
    if (image.image) filled.image = image.image;
    const preview = buildPreview(filled, { roles: input?.roles, send });
    if (!preview.ok) throw fail(400, preview.error, 'bad_roles');
    return { success: true, missing: filled.missing, ...preview };
}

// 試験送信: 送り先は「ログインした管理者本人のメール」と「試験用チャンネル 1 つ（ANNOUNCE_TEST_CHANNEL_ID）」だけ。利用者へは送らない。
export async function testSend(env, input, admin, deps = {}) {
    const preview = previewReport(input);
    const result = { success: true, mail: 'skipped', discord: 'skipped' };
    if (preview.mail) {
        const from = String(env.NOTICE_FROM_EMAIL || '').trim();
        if (!env.NOTICE_EMAIL || !from || !admin?.email) throw fail(409, 'メールの試験送信は設定されていません。', 'mail_not_configured');
        await env.NOTICE_EMAIL.send({ to: admin.email, from: { email: from, name: 'DPI-Bot' }, subject: `【試験】${preview.mail.subject}`, text: preview.mail.text, html: preview.mail.html, replyTo: String(env.NOTICE_REPLY_TO_EMAIL || '').trim() || 'support@dpi-bot.com', headers: { 'X-DPI-Mail-Type': 'announce-test' } });
        result.mail = 'sent';
    }
    if (preview.discord) {
        const channel = String(env.ANNOUNCE_TEST_CHANNEL_ID || '').trim();
        if (!/^\d{17,20}$/.test(channel)) throw fail(409, 'Discord の試験用チャンネルが設定されていません。', 'discord_test_not_configured');
        const payload = { ...preview.discord.payload, content: undefined, allowed_mentions: { parse: [] } };   // 試験ではメンションしない
        await (deps.sendDiscord || sendDiscordApiMessage)(channel, payload, env);
        result.discord = 'sent';
    }
    return result;
}

export async function handleAnnounceAdminRequest(request, env, deps = {}) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(PREFIX)) return null;
    try {
        const admin = await (deps.authenticate || authenticateNewsletterAdmin)(request, env);
        const route = url.pathname.slice(PREFIX.length).replace(/\/+$/, '');
        if (route === 'config' && request.method === 'GET') return json(announceConfig(env));
        if (route === 'audience' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(await audienceReport(env, await readBody(request), deps));
        }
        if (route === 'preview' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(previewReport(await readBody(request)));
        }
        if (route === 'test-send' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(await testSend(env, await readBody(request), admin, deps));
        }
        if (route === 'send' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(await startSend(env, await readBody(request), admin, { previewReport, loadRecipientsFn: deps.loadRecipients || loadRecipients }));
        }
        if (route === 'send-batch' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(await sendBatch(env, await readBody(request), deps));
        }
        if (route === 'send-cancel' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(await cancelSend(env, await readBody(request)));
        }
        if (route === 'send-status' && request.method === 'GET') return json(await sendStatus(env, url.searchParams.get('id')));
        throw fail(404, '指定された管理 API はありません。', 'not_found');
    } catch (error) {
        const status = Number(error?.status) || 500;
        if (status >= 500 && !(error instanceof AccessAuthError)) console.error('announce admin error', error?.message);
        return json({ success: false, error: status >= 500 && !error?.publicMessage ? 'サーバーで問題が起きました。' : (error.publicMessage || error.message), code: error?.code || 'error' }, status);
    }
}
