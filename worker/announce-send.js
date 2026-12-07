// 統合お知らせ（段階 3）: 本送信。
// 方針:
//  - 送信は「ジョブを作る」→「少しずつ送る」の 2 段階。画面が /send-batch を繰り返し呼ぶので、時間切れで途中の状態が分からなくならない。
//  - 受け手ごとに 1 行（メールは宛先、Discord はチャンネル）を D1 に記録し、送る直前に pending → sending に切り替えた行だけを送る。
//    同じ行を 2 回送らない（二重送信の防止）。応答が分からなかった行（sending のまま・Discord の 5xx など）は自動で再送しない。
//  - 本送信は環境変数 ANNOUNCE_SEND_ENABLED が "true" のときだけ作れる（スイッチ）。
//  - 送信ごとに ID（クライアントが作る）を持ち、同じ ID の再送信は拒否する。
import { channelWarnings } from './announce-warnings.js';
import { filterTargetsAdminSlot, selectRecipients, sendSummary, validateFilter } from './announce-audience.js';
import { ADMIN_NOTICE_SLOT } from './announce-warnings.js';
import { loadRecipients } from './announce-recipients.js';
import { sendDiscordApiMessage, createUnsubscribeToken, normalizePublicOrigin } from './newsletter.js';

export const CONFIRM_TEXT = '送信';
const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const BATCH_LIMIT = 20;
const CONCURRENCY = 4;
const MAX_ATTEMPTS = 3;

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS announce_sends (
        id TEXT PRIMARY KEY, created_at TEXT NOT NULL, admin_email TEXT NOT NULL, template TEXT NOT NULL, subject TEXT NOT NULL,
        content_json TEXT NOT NULL, filter_json TEXT NOT NULL, send_mail INTEGER NOT NULL, send_discord INTEGER NOT NULL,
        total INTEGER NOT NULL, status TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS announce_send_items (
        send_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, extra TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0, error TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (send_id, kind, target))`,
    'CREATE INDEX IF NOT EXISTS idx_announce_items_status ON announce_send_items(send_id, status)',
];
const schemaDone = new WeakMap();

const fail = (status, message, code, extra = {}) => Object.assign(new Error(message), { status, code, publicMessage: message, ...extra });
const nowIso = () => new Date().toISOString();

async function ensureSchema(env) {
    const db = env.NEWSLETTER_DB;
    if (!db) throw fail(500, '配信用のデータベースが設定されていません。', 'db_not_configured');
    let initialization = schemaDone.get(db);
    if (!initialization) {
        initialization = db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((error) => { schemaDone.delete(db); throw error; });
        schemaDone.set(db, initialization);
    }
    await initialization;
    return db;
}

export const sendEnabled = (env) => String(env?.ANNOUNCE_SEND_ENABLED ?? '').trim().toLowerCase() === 'true';

// 受け手の一覧から、実際に送る行（メール・Discord）を作る。同じ宛先は 1 回だけ。
export function buildItems(recipients, send) {
    const mail = new Map();
    const discord = new Map();
    for (const r of recipients || []) {
        if (send.mail !== false && r.hasEmail === true && r.emailKey) {
            const key = String(r.emailKey).toLowerCase();
            const subscribed = r.mailSubscribed === true;
            const current = mail.get(key);
            mail.set(key, { target: key, extra: subscribed || current?.extra === 'sub' ? 'sub' : 'plain' });
        }
        if (send.discord !== false && r.channelId) {
            const key = String(r.channelId);
            const official = r.kind === 'official_channel' || discord.get(key)?.extra === 'official';
            discord.set(key, { target: key, extra: official ? 'official' : 'plain' });
        }
    }
    return [
        ...[...mail.values()].map((item) => ({ kind: 'mail', ...item })),
        ...[...discord.values()].map((item) => ({ kind: 'discord', ...item })),
    ];
}

// ジョブを作る（まだ送らない）。previewReport は announce-admin から渡される（循環参照を避けるため）。
export async function startSend(env, input, admin, { previewReport, loadRecipientsFn = loadRecipients } = {}) {
    if (!sendEnabled(env)) throw fail(403, '本送信はまだ有効になっていません（送信スイッチが閉じています）。', 'send_disabled');
    const sendId = String(input?.sendId ?? '');
    if (!ID_PATTERN.test(sendId)) throw fail(400, '送信の ID が正しくありません。画面を読み込み直してください。', 'bad_send_id');
    if (String(input?.confirmText ?? '').trim() !== CONFIRM_TEXT) throw fail(400, `確認のため「${CONFIRM_TEXT}」と入力してください。`, 'confirm_required');
    if (!admin?.email) throw fail(403, '管理者のメールアドレスを確認できません。', 'no_admin');

    const preview = previewReport(input);
    if (preview.missing?.length) throw fail(400, `未入力の欄があります: ${preview.missing.join('、')}`, 'missing_fields');
    const send = preview.send;
    if (!send.mail && !send.discord) throw fail(400, 'メールか Discord のどちらかは送る設定にしてください。', 'no_channel');

    const checked = validateFilter(input?.filter);
    if (!checked.ok) throw fail(400, checked.errors.join(' '), 'bad_filter');
    const { recipients } = await loadRecipientsFn(env);
    const selection = selectRecipients(checked.filter, recipients);
    if (!selection.count) throw fail(400, '宛先が 0 件です。', 'no_recipients');
    const items = buildItems(selection.recipients, send);
    if (!items.length) throw fail(400, '選んだ送信手段で届く宛先がありません。', 'no_items');

    if (Number(input?.expectedCount) !== selection.count) {
        throw fail(409, `宛先の件数が確認時から変わりました（確認時 ${Number(input?.expectedCount) || 0} 件 → 現在 ${selection.count} 件）。もう一度「宛先を確認する」を押してください。`, 'count_changed', { currentCount: selection.count });
    }
    const via = filterTargetsAdminSlot(checked.filter, ADMIN_NOTICE_SLOT);
    const warnings = channelWarnings(send.discord ? selection.recipients.filter((r) => r.channelId) : [], { viaAdminSlot: via });
    if (warnings.requiresConfirm && input?.acknowledgeWarnings !== true) {
        throw fail(409, `警告の確認が必要です: ${warnings.confirmText}`, 'warnings_unacknowledged');
    }

    const db = await ensureSchema(env);
    const content = { mail: preview.mail ? { subject: preview.mail.subject, text: preview.mail.text, html: preview.mail.html } : null, discord: preview.discord ? { payload: preview.discord.payload } : null };
    const subject = String(preview.mail?.subject || preview.discord?.view?.title || '').slice(0, 300);
    try {
        await db.prepare('INSERT INTO announce_sends (id, created_at, admin_email, template, subject, content_json, filter_json, send_mail, send_discord, total, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            .bind(sendId, nowIso(), String(admin.email), String(input?.template || ''), subject, JSON.stringify(content), JSON.stringify(checked.filter), send.mail ? 1 : 0, send.discord ? 1 : 0, items.length, 'running').run();
    } catch (error) {
        if (/UNIQUE|constraint/i.test(String(error?.message))) throw fail(409, 'この送信はすでに開始されています（二重の送信を防ぎました）。', 'already_started');
        throw error;
    }
    const at = nowIso();
    for (let i = 0; i < items.length; i += 50) {
        await db.batch(items.slice(i, i + 50).map((item) => db.prepare('INSERT INTO announce_send_items (send_id, kind, target, extra, status, attempts, updated_at) VALUES (?,?,?,?,?,0,?)').bind(sendId, item.kind, item.target, item.extra, 'pending', at)));
    }
    return { success: true, sendId, total: items.length, mail: items.filter((i) => i.kind === 'mail').length, discord: items.filter((i) => i.kind === 'discord').length };
}

async function counts(db, sendId) {
    const rows = ((await db.prepare('SELECT status, kind, COUNT(*) AS n FROM announce_send_items WHERE send_id = ? GROUP BY status, kind').bind(sendId).all()).results) || [];
    const by = { pending: 0, sending: 0, sent: 0, failed: 0, cancelled: 0 };
    const byKind = { mail: { sent: 0, failed: 0 }, discord: { sent: 0, failed: 0 } };
    for (const row of rows) {
        by[row.status] = (by[row.status] || 0) + Number(row.n);
        if (byKind[row.kind] && (row.status === 'sent' || row.status === 'failed')) byKind[row.kind][row.status] += Number(row.n);
    }
    return { ...by, byKind };
}

const maskEmail = (value) => String(value).replace(/^[^@]{1,2}[^@]*@/, (m) => `${m.slice(0, 1)}***@`);

export async function sendStatus(env, sendId) {
    if (!ID_PATTERN.test(String(sendId || ''))) throw fail(400, '送信の ID が正しくありません。', 'bad_send_id');
    const db = await ensureSchema(env);
    const job = await db.prepare('SELECT id, created_at, subject, total, status FROM announce_sends WHERE id = ?').bind(sendId).first();
    if (!job) throw fail(404, '指定された送信が見つかりません。', 'not_found');
    const c = await counts(db, sendId);
    const failedRows = ((await db.prepare("SELECT kind, target, error FROM announce_send_items WHERE send_id = ? AND status IN ('failed','sending') ORDER BY updated_at LIMIT 30").bind(sendId).all()).results) || [];
    return { success: true, id: job.id, createdAt: job.created_at, subject: job.subject, total: Number(job.total), status: job.status, counts: c, problems: failedRows.map((r) => ({ kind: r.kind, target: r.kind === 'mail' ? maskEmail(r.target) : r.target, error: r.error || 'unknown' })) };
}

const permanentDiscord = (error) => error?.permanent === true;

function mailFooter(extra, unsubscribeUrl) {
    if (extra === 'sub') {
        return {
            text: `\nこのメールは DPI-Bot のお知らせメールに登録した方へお送りしています。\n配信停止: ${unsubscribeUrl}`,
            html: `<p style="font-size:12px;color:#596273">このメールは DPI-Bot のお知らせメールに登録した方へお送りしています。<br><a href="${unsubscribeUrl}">すべての配信を停止する</a></p>`,
        };
    }
    return {
        text: '\nこのメールは、DPI-Bot をご利用中の方へ、運用上のお知らせとしてお送りしています。',
        html: '<p style="font-size:12px;color:#596273">このメールは、DPI-Bot をご利用中の方へ、運用上のお知らせとしてお送りしています。</p>',
    };
}

async function deliverMail(env, db, sendId, item, content) {
    const from = String(env.NOTICE_FROM_EMAIL || '').trim();
    if (!env.NOTICE_EMAIL || !from) throw Object.assign(new Error('mail_not_configured'), { code: 'MAIL_NOT_CONFIGURED', permanent: true });
    let unsubscribeUrl = '';
    if (item.extra === 'sub') {
        const subscriber = await db.prepare("SELECT id, email FROM newsletter_subscribers WHERE email = ? AND status = 'active'").bind(item.target).first();
        if (!subscriber) throw Object.assign(new Error('subscriber_not_active'), { code: 'SUBSCRIBER_NOT_ACTIVE', permanent: true });
        const token = await createUnsubscribeToken(subscriber, env.NEWSLETTER_TOKEN_SECRET);
        const origin = normalizePublicOrigin(env.NEWSLETTER_PUBLIC_ORIGIN);
        if (!origin) throw Object.assign(new Error('origin_not_configured'), { code: 'MAIL_NOT_CONFIGURED', permanent: true });
        const url = new URL('/api/newsletter/unsubscribe', origin);
        url.searchParams.set('token', token);
        unsubscribeUrl = url.toString();
    }
    const footer = mailFooter(item.extra, unsubscribeUrl);
    await env.NOTICE_EMAIL.send({
        to: item.target,
        from: { email: from, name: 'DPI-Bot' },
        subject: content.mail.subject,
        text: content.mail.text + footer.text,
        html: content.mail.html + footer.html,
        replyTo: String(env.NOTICE_REPLY_TO_EMAIL || '').trim() || 'support@dpi-bot.com',
        headers: {
            'X-DPI-Mail-Type': 'announce', 'X-Announce-ID': sendId, 'Content-Language': 'ja',
            ...(unsubscribeUrl ? { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {}),
        },
    });
}

async function deliverDiscord(env, item, content, deps) {
    const base = content.discord.payload;
    // ロールのメンションは公式サーバーのお知らせチャンネルだけ。ほかのチャンネルでは、メンションを付けない。
    const payload = item.extra === 'official' ? base : { ...base, content: undefined, allowed_mentions: { parse: [] } };
    await (deps.sendDiscord || sendDiscordApiMessage)(item.target, payload, env);
}

async function processItem(env, db, sendId, item, content, deps) {
    const claim = await db.prepare("UPDATE announce_send_items SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE send_id = ? AND kind = ? AND target = ? AND status = 'pending'")
        .bind(nowIso(), sendId, item.kind, item.target).run();
    if (Number(claim?.meta?.changes ?? claim?.changes ?? 0) !== 1) return 'skipped';
    let status = 'sent';
    let error = null;
    try {
        if (item.kind === 'mail') await deliverMail(env, db, sendId, item, content);
        else await deliverDiscord(env, item, content, deps);
    } catch (e) {
        error = String(e?.code || e?.message || 'error').slice(0, 80);
        // 429（混み合い）だけ、あとでもう一度。ほかは、届いたか分からない場合があるので、自動では再送しない。
        if (e?.code === 'DISCORD_HTTP_429' && Number(item.attempts) + 1 < MAX_ATTEMPTS) status = 'pending';
        else status = 'failed';
        if (!permanentDiscord(e) && status === 'failed' && !/^DISCORD_HTTP_4|^MAIL_NOT|^SUBSCRIBER/.test(error)) error = `unknown:${error}`;
    }
    await db.prepare('UPDATE announce_send_items SET status = ?, error = ?, updated_at = ? WHERE send_id = ? AND kind = ? AND target = ?')
        .bind(status, error, nowIso(), sendId, item.kind, item.target).run();
    return status;
}

// 少しずつ送る。1 回の呼び出しで最大 BATCH_LIMIT 件。画面が残りが無くなるまで繰り返し呼ぶ。
export async function sendBatch(env, input, deps = {}) {
    const sendId = String(input?.sendId ?? '');
    if (!ID_PATTERN.test(sendId)) throw fail(400, '送信の ID が正しくありません。', 'bad_send_id');
    const db = await ensureSchema(env);
    const job = await db.prepare('SELECT id, content_json, status FROM announce_sends WHERE id = ?').bind(sendId).first();
    if (!job) throw fail(404, '指定された送信が見つかりません。', 'not_found');
    if (job.status === 'running') {
        const content = JSON.parse(job.content_json);
        const rows = ((await db.prepare("SELECT kind, target, extra, attempts FROM announce_send_items WHERE send_id = ? AND status = 'pending' ORDER BY kind, target LIMIT ?").bind(sendId, BATCH_LIMIT).all()).results) || [];
        for (let i = 0; i < rows.length; i += CONCURRENCY) {
            await Promise.all(rows.slice(i, i + CONCURRENCY).map((row) => processItem(env, db, sendId, row, content, deps)));
        }
    }
    const c = await counts(db, sendId);
    let status = job.status;
    if (status === 'running' && c.pending === 0) {
        status = 'done';
        await db.prepare("UPDATE announce_sends SET status = 'done' WHERE id = ? AND status = 'running'").bind(sendId).run();
    }
    return { success: true, id: sendId, status, counts: c, remaining: c.pending };
}

// 残りを止める（送信済みは取り消せない）。
export async function cancelSend(env, input) {
    const sendId = String(input?.sendId ?? '');
    if (!ID_PATTERN.test(sendId)) throw fail(400, '送信の ID が正しくありません。', 'bad_send_id');
    const db = await ensureSchema(env);
    await db.prepare("UPDATE announce_send_items SET status = 'cancelled', updated_at = ? WHERE send_id = ? AND status = 'pending'").bind(nowIso(), sendId).run();
    await db.prepare("UPDATE announce_sends SET status = 'cancelled' WHERE id = ? AND status = 'running'").bind(sendId).run();
    return sendStatus(env, sendId);
}
