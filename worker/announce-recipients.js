// 統合お知らせ（段階 2）: 宛先（受け手）の一覧を作る。読み取りだけ（D1・AWS の配信先ディレクトリ・Stripe の契約状況）。
// 受け手 1 件 = メール 1 つ、または Discord チャンネル 1 つ。属性（プラン・配信の種類・画像の種類）は利用者のルールから付ける。
import { applicationChannelTargets, loadAwsDiscordDirectory } from './newsletter.js';
import { subscriptionSummariesByCustomer, billingReady } from './supporter-billing.js';
import { isImageRuleType } from './supporter-image-rules.js';
import { isSupporterDeveloper } from './supporter-developer.js';

export const OFFICIAL_CHANNEL_ID = '1020702978426028104';   // 公式サーバーのお知らせチャンネル（newsletter.js の OFFICIAL_SUPPORT_CHANNEL_ID と同じ）
const PLAN_RANK = ['supporter', 'plus', 'pro', 'ultra'];
const ACTIVE = new Set(['active', 'trialing', 'past_due', 'unpaid', 'paused']);
const lower = (v) => String(v ?? '').trim().toLowerCase();

// Stripe の契約の要約（subscriptionSummary）の一覧から、そのお客様のプランを決める。契約が無ければ ''。
export function planOf(summaries) {
    const live = (summaries || []).filter((s) => s && s.recognizedPlan !== false && ACTIVE.has(s.status));
    if (!live.length) return '';
    if (live.some((s) => s.customId)) return 'custom';
    return live.map((s) => s.planId).filter((id) => PLAN_RANK.includes(id)).sort((a, b) => PLAN_RANK.indexOf(b) - PLAN_RANK.indexOf(a))[0] || '';
}

function parseRules(settingsJson) {
    try {
        const rules = JSON.parse(settingsJson || '{}').rules;
        return Array.isArray(rules) ? rules : [];
    } catch { return []; }
}

// 取得済みのデータから受け手を作る（入出力なし。試験しやすいよう分けてある）。
export function buildRecipients({ paidRows = [], planByCustomer = new Map(), reuseRows = [], awsItems = [], subscribers = [] }) {
    const recipients = [];
    const subscribed = new Set(subscribers.map((r) => lower(r.email)).filter(Boolean));

    for (const row of paidRows) {
        const plan = planOf(planByCustomer.get(row.customer_id));
        const kind = plan === 'custom' ? 'custom_user' : 'paid_user';
        const rules = parseRules(row.settings_json);
        const attrsOf = (list) => ({
            deliveryTypes: [...new Set(list.filter((r) => r && r.type && !isImageRuleType(r.type)).map((r) => String(r.type)))],
            imageKinds: [...new Set(list.filter((r) => r && r.type && isImageRuleType(r.type)).map((r) => String(r.type)))],
        });
        const email = lower(row.billing_email);
        if (email) {
            recipients.push({ id: `mail:${row.discord_user_id}`, kind, plan, ...attrsOf(rules), hasEmail: true, emailKey: email, mailSubscribed: subscribed.has(email) });
        }
        const channels = new Map();
        for (const rule of rules) {
            const ids = Array.isArray(rule.channelIds) && rule.channelIds.length ? rule.channelIds : [rule.channelId];
            for (const id of ids.map((v) => String(v ?? '').trim()).filter((v) => /^\d{17,20}$/.test(v))) {
                const entry = channels.get(id) || { rules: [], guildId: String(rule.guildId ?? '') };
                entry.rules.push(rule);
                channels.set(id, entry);
            }
        }
        for (const [channelId, entry] of channels) {
            recipients.push({ id: `ch:${row.discord_user_id}:${channelId}`, kind, plan, ...attrsOf(entry.rules), guildId: entry.guildId, channelId, hasEmail: false, mailSubscribed: false });
        }
    }

    const free = new Map();
    const addFree = (channelId, guildId, slots) => {
        if (!channelId) return;
        const entry = free.get(channelId) || { channelId, guildId, slots: new Set() };
        for (const slot of slots || []) if (slot) entry.slots.add(slot);
        if (guildId) entry.guildId = guildId;
        free.set(channelId, entry);
    };
    for (const row of reuseRows) for (const t of applicationChannelTargets(row)) addFree(t.channelId, t.serverId, t.deliveryTypes);
    for (const item of awsItems) if (item.channelId && item.hasWebhook !== false) addFree(item.channelId, item.serverId, item.deliveryTypes);
    for (const entry of free.values()) {
        recipients.push({ id: `free:${entry.channelId}`, kind: 'free_channel', plan: '', slots: [...entry.slots], guildId: entry.guildId, channelId: entry.channelId, hasEmail: false, mailSubscribed: false });
    }

    const reuseEmails = new Set();
    for (const row of reuseRows) {
        const email = lower(row.contact_email);
        if (email && !reuseEmails.has(email)) {
            reuseEmails.add(email);
            recipients.push({ id: `reuse:${email}`, kind: 'reuse_user', plan: '', hasEmail: true, emailKey: email, mailSubscribed: subscribed.has(email) });
        }
    }
    for (const row of subscribers) {
        const email = lower(row.email);
        if (email) recipients.push({ id: `sub:${email}`, kind: 'subscriber', plan: '', hasEmail: true, emailKey: email, mailSubscribed: true });
    }
    recipients.push({ id: 'official', kind: 'official_channel', plan: '', channelId: OFFICIAL_CHANNEL_ID, hasEmail: false, mailSubscribed: false });
    return recipients;
}

// 本番のデータを読む（書き込みなし）。取得できなかった部分は notes に書き、取れたものだけで続ける。
export async function loadRecipients(env, deps = {}) {
    const notes = [];
    const load = { loadAwsDiscordDirectory, subscriptionSummariesByCustomer, ...deps };
    let paidRows = [];
    let planByCustomer = new Map();
    try {
        const result = await env.REUSE_DB.prepare(`SELECT a.discord_user_id, a.billing_email, a.settings_json, b.customer_id
            FROM supporter_accounts a LEFT JOIN supporter_billing b ON b.discord_user_id = a.discord_user_id
            WHERE COALESCE(a.account_status,'active') <> 'suspended' ORDER BY a.discord_user_id`).all();
        paidRows = (result.results || []).filter((row) => !isSupporterDeveloper(env, row.discord_user_id));
    } catch { notes.push('有料プランの利用者を読み込めませんでした。'); }
    if (paidRows.length && billingReady(env)) {
        try { planByCustomer = await load.subscriptionSummariesByCustomer(env, paidRows.map((r) => r.customer_id).filter(Boolean)); }
        catch { notes.push('契約状況（Stripe）を取得できませんでした。プランの条件は参考になりません。'); }
    } else if (paidRows.length) notes.push('決済設定が未完了のため、プランを判定できません。');
    let reuseRows = [];
    let subscribers = [];
    try {
        reuseRows = ((await env.NEWSLETTER_DB.prepare(`SELECT id, guild_id, guild_name, channel_id, channel_name, channel_mappings, delivery_types, contact_email
            FROM reuse_applications WHERE status = 'approved'`).all()).results) || [];
    } catch { notes.push('許可済みの配信サーバーを読み込めませんでした。'); }
    try {
        subscribers = ((await env.NEWSLETTER_DB.prepare(`SELECT email FROM newsletter_subscribers WHERE status = 'active'`).all()).results) || [];
    } catch { notes.push('お知らせメールの購読者を読み込めませんでした。'); }
    const directory = await load.loadAwsDiscordDirectory(env);
    if (directory.configured && !directory.available) notes.push('AWS の配信先ディレクトリを取得できませんでした。無料配信枠の件数は不足している可能性があります。');
    if (!directory.configured) notes.push('AWS の配信先ディレクトリが未設定です。');
    return { recipients: buildRecipients({ paidRows, planByCustomer, reuseRows, awsItems: directory.items || [], subscribers }), notes };
}
