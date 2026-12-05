// 統合お知らせ（段階 2）の管理 API。送信はしない（宛先の件数確認・警告・プレビューだけ）。
// 経路は既存の管理画面と同じ Cloudflare Access の下（/site/mail-admin/api/announce/…）。認証は authenticateNewsletterAdmin。
import { AccessAuthError, authenticateNewsletterAdmin } from './access.js';
import { assertSameOrigin } from './reuse.js';
import { AUDIENCE_FIELDS, RECIPIENT_KINDS, filterTargetsAdminSlot, selectRecipients, sendSummary, validateFilter } from './announce-audience.js';
import { ADMIN_NOTICE_SLOT, channelWarnings } from './announce-warnings.js';
import { OFFICIAL_ROLES, MAX_ROLES, TEMPLATES, buildPreview, fillTemplate } from './announce-content.js';
import { loadRecipients } from './announce-recipients.js';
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

export function announceConfig() {
    return {
        success: true,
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
        note: '段階 2: 宛先の件数確認・警告・プレビューだけです。この画面からは送信されません。',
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
    const preview = buildPreview(filled, { roles: input?.roles, send });
    if (!preview.ok) throw fail(400, preview.error, 'bad_roles');
    return { success: true, missing: filled.missing, ...preview };
}

export async function handleAnnounceAdminRequest(request, env, deps = {}) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(PREFIX)) return null;
    try {
        await (deps.authenticate || authenticateNewsletterAdmin)(request, env);
        const route = url.pathname.slice(PREFIX.length).replace(/\/+$/, '');
        if (route === 'config' && request.method === 'GET') return json(announceConfig());
        if (route === 'audience' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(await audienceReport(env, await readBody(request), deps));
        }
        if (route === 'preview' && request.method === 'POST') {
            assertSameOrigin(request);
            return json(previewReport(await readBody(request)));
        }
        throw fail(404, '指定された管理 API はありません。', 'not_found');
    } catch (error) {
        const status = Number(error?.status) || 500;
        if (status >= 500 && !(error instanceof AccessAuthError)) console.error('announce admin error', error?.message);
        return json({ success: false, error: status >= 500 && !error?.publicMessage ? 'サーバーで問題が起きました。' : (error.publicMessage || error.message), code: error?.code || 'error' }, status);
    }
}
