// 統合お知らせ（段階 1）: 文面の共通モデルとテンプレート。メールと Discord の文面を同じ元から作る。
// 純粋な関数だけ。Discord は embed（基本）、メールはテキスト＋HTML（embed の表現は不要）。
import { mailSignatureHtml, mailSignatureText } from './mail-signature.js';
// 本文は簡易 Markdown（見出し ## / 箇条書き - / 引用 > / 太字 ** / リンク [名前](https://…)）。

export const OFFICIAL_ROLES = Object.freeze({
    '1538768646430793768': '障害・バグ情報',
    '1538768792648163368': 'アップデート情報',
    '1538768846989820005': 'その他お知らせ情報',
});
export const MAX_ROLES = 10;
const SNOWFLAKE = /^\d{17,20}$/;
const COLORS = Object.freeze({ maintenance: 0xf59e0b, update: 0x5865f2, incident: 0xdc2626, resolved: 0x16a34a, credit: 0x16a34a, notice: 0x3b82f6, plan: 0x3b82f6, policy: 0x6b7280 });

// テンプレート: fields は画面に出す入力欄、body の {{名前}} に入る。subject はメールの件名と embed の題名に共通。
export const TEMPLATES = Object.freeze({
    maintenance: {
        label: 'メンテナンス', color: COLORS.maintenance, suggestedRole: '1538768846989820005',
        subject: '【メンテナンス情報】DPI-Bot メンテナンスのお知らせ',
        fields: ['実施日時', '対象サービス', '影響範囲', '作業内容'],
        body: `## メンテナンスのお知らせ

DPI-Botをご利用いただきありがとうございます。以下の日程でメンテナンスを実施します。

- 実施日時：{{実施日時}}
- 対象サービス：{{対象サービス}}
- 影響範囲：{{影響範囲}}
- 作業内容：{{作業内容}}

> 作業状況により、終了時刻が前後する場合があります。

完了後、改めてお知らせします。`,
    },
    update: {
        label: 'アップデート', color: COLORS.update, suggestedRole: '1538768792648163368',
        subject: '【アップデート情報】DPI-Bot 更新のお知らせ',
        fields: ['実施日', '対象サービス', '主な変更内容', '利用者側で必要な操作'],
        body: `## アップデート情報

DPI-Botを更新しました。

- 実施日：{{実施日}}
- 対象サービス：{{対象サービス}}
- 主な変更内容：{{主な変更内容}}
- 利用者側で必要な操作：{{利用者側で必要な操作}}

詳しい内容は、[DPI-Bot公式サイト](https://dpi-bot.com/)をご確認ください。`,
    },
    incident: {
        label: 'インシデント（障害）', color: COLORS.incident, suggestedRole: '1538768646430793768',
        subject: '【障害情報】DPI-Botで発生している障害について',
        fields: ['発生日時', '対象サービス', '影響範囲', '現在の状況', '次回更新予定'],
        body: `## 障害情報

現在、DPI-Botの一部機能で障害が発生しています。

- 発生日時：{{発生日時}}
- 対象サービス：{{対象サービス}}
- 影響範囲：{{影響範囲}}
- 現在の状況：{{現在の状況}}
- 次回更新予定：{{次回更新予定}}

> 復旧作業を進めています。ご不便をおかけして申し訳ありません。`,
    },
    resolved: {
        label: 'インシデント（復旧）', color: COLORS.resolved, suggestedRole: '1538768646430793768',
        subject: '【復旧のお知らせ】DPI-Botの障害が解消しました',
        fields: ['発生日時', '復旧日時', '原因', '影響範囲', '再発防止'],
        body: `## 復旧のお知らせ

先にお知らせした障害は解消しました。ご不便をおかけして申し訳ありませんでした。

- 発生日時：{{発生日時}}
- 復旧日時：{{復旧日時}}
- 原因：{{原因}}
- 影響範囲：{{影響範囲}}
- 再発防止：{{再発防止}}`,
    },
    credit: {
        label: 'クレジット配布', color: COLORS.credit, suggestedRole: '',
        subject: '【お知らせ】クレジットを配布しました',
        fields: ['理由', '配布内容', '有効期限'],
        body: `## クレジット配布のお知らせ

{{理由}}のため、クレジットを配布しました。

- 配布内容：{{配布内容}}
- 有効期限：{{有効期限}}

残高と有効期限は、[有料プランの画面](https://dpi-bot.com/site/supporter/)で確認できます。`,
    },
    plan: {
        label: '料金・プランの変更', color: COLORS.plan, suggestedRole: '1538768846989820005',
        subject: '【お知らせ】料金・プランの変更について',
        fields: ['変更日', '変更内容', '契約中の方への影響'],
        body: `## 料金・プランの変更

- 変更日：{{変更日}}
- 変更内容：{{変更内容}}
- 契約中の方への影響：{{契約中の方への影響}}

詳しくは、[プランの比較](https://dpi-bot.com/site/supporter/plans.html)をご確認ください。`,
    },
    policy: {
        label: '規約・ポリシーの変更', color: COLORS.policy, suggestedRole: '1538768846989820005',
        subject: '【お知らせ】規約・ポリシーを変更します',
        fields: ['施行日', '変更の概要'],
        body: `## 規約・ポリシーの変更

- 施行日：{{施行日}}
- 変更の概要：{{変更の概要}}

全文は、[利用規約等](https://dpi-bot.com/terms/)をご確認ください。`,
    },
    notice: {
        label: '一般のお知らせ', color: COLORS.notice, suggestedRole: '1538768846989820005',
        subject: '【お知らせ】DPI-Bot からのお知らせ',
        fields: ['内容'],
        body: `## お知らせ

{{内容}}`,
    },
});

// 公式サーバーのお知らせで、複数のロールを指定する。重複と不正な ID を取り除き、確認用の一覧も返す。
export function normalizeRoles(input) {
    const list = Array.isArray(input) ? input : [];
    const roles = [...new Set(list.map((v) => String(v ?? '').trim()))].filter((v) => SNOWFLAKE.test(v));
    const rejected = list.length - roles.length;
    if (roles.length > MAX_ROLES) return { ok: false, error: `ロールは ${MAX_ROLES} 個までです。` };
    return { ok: true, roles, ignored: rejected, mention: roles.map((id) => `<@&${id}>`).join(' '), allowedMentions: { parse: [], roles } };
}

// テンプレートに値を入れる。未入力の欄は missing に入れる（送信前に画面で止める）。
export function fillTemplate(templateId, values = {}) {
    const template = TEMPLATES[templateId];
    if (!template) return { ok: false, error: 'テンプレートを確認してください。' };
    const missing = [];
    const body = template.body.replace(/\{\{([^}]+)\}\}/g, (_m, name) => {
        const value = String(values[name] ?? '').trim();
        if (!value) { missing.push(name); return `（${name}）`; }
        return value;
    });
    return { ok: true, subject: String(values.subject || template.subject).trim(), body, color: template.color, missing: [...new Set(missing)] };
}

// ---- 同じ文面から、Discord の embed とメールを作る ----
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (url) => (/^https:\/\/[^\s"'<>]+$/.test(url) ? url : '');

function inlineHtml(line) {
    let out = escapeHtml(line);
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_m, label, url) => (safeUrl(url) ? `<a href="${url}">${label}</a>` : label));
    return out;
}

export function markdownToHtml(markdown) {
    const html = [];
    let list = false;
    const close = () => { if (list) { html.push('</ul>'); list = false; } };
    for (const raw of String(markdown).split(/\r?\n/)) {
        const line = raw.trimEnd();
        if (/^\s*[-*] /.test(line)) { if (!list) { html.push('<ul>'); list = true; } html.push(`<li>${inlineHtml(line.replace(/^\s*[-*] /, ''))}</li>`); continue; }
        close();
        if (!line.trim()) continue;
        if (/^#{1,3} /.test(line)) html.push(`<h2>${inlineHtml(line.replace(/^#{1,3} /, ''))}</h2>`);
        else if (line.startsWith('> ')) html.push(`<blockquote>${inlineHtml(line.slice(2))}</blockquote>`);
        else html.push(`<p>${inlineHtml(line)}</p>`);
    }
    close();
    return html.join('\n');
}

export function markdownToText(markdown) {
    return String(markdown).replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '$1 ($2)').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#{1,3} /gm, '').replace(/^> /gm, '');
}

// 画像（https の URL だけ）。不正なら空にする。alt は 200 文字まで。
export function normalizeImage(input) {
    const url = String(input?.url ?? '').trim();
    if (!url) return { ok: true, image: null };
    if (url.length > 2000 || !safeUrl(url)) return { ok: false, error: '画像の URL は https:// で始まる形式にしてください。' };
    return { ok: true, image: { url, alt: String(input?.alt ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200) } };
}

// 共通モデル { subject, body, color } → Discord の送信内容（embed 形式、ロールのメンションを本文の外に付ける）。
export function toDiscordPayload(content, { roles = [] } = {}) {
    const normalized = normalizeRoles(roles);
    if (!normalized.ok) return { ok: false, error: normalized.error };
    const description = String(content.body).slice(0, 4000);
    return {
        ok: true,
        payload: {
            content: normalized.mention || undefined,
            embeds: [{ title: String(content.subject).slice(0, 250), description, color: content.color, ...(content.image ? { image: { url: content.image.url } } : {}) }],
            allowed_mentions: normalized.allowedMentions,
        },
    };
}

// 共通モデル → メール（件名・テキスト・HTML）。本文は Discord の description と同じ元の文章。
export function toMail(content) {
    const image = content.image;
    const imageText = image ? `\n\n画像: ${image.url}` : '';
    const imageHtml = image ? `\n<p><img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.alt)}" style="max-width:100%;height:auto"></p>` : '';
    return {
        subject: String(content.subject),
        text: `${content.subject}\n\n${markdownToText(content.body)}${imageText}\n\n${mailSignatureText()}`,
        html: `${markdownToHtml(content.body)}${imageHtml}\n${mailSignatureHtml()}`,
    };
}

// 送信前のプレビュー（画面に出す）。実際に送る内容と同じ関数から作る。
// mail: 件名・テキスト・HTML（HTML は画面では sandbox の iframe の srcdoc などで表示する）。
// discord: 送信する JSON そのもの＋画面用の見え方（題名・説明・色・メンション）。
export function buildPreview(content, { roles = [], send = { mail: true, discord: true } } = {}) {
    const preview = { ok: true, send: { mail: send.mail !== false, discord: send.discord !== false } };
    if (preview.send.mail) {
        const mail = toMail(content);
        preview.mail = { ...mail, htmlDocument: `<!doctype html><html lang="ja"><head><meta charset="utf-8"></head><body>${mail.html}</body></html>` };
    }
    if (preview.send.discord) {
        const discord = toDiscordPayload(content, { roles });
        if (!discord.ok) return { ok: false, error: discord.error };
        const embed = discord.payload.embeds[0];
        preview.discord = { payload: discord.payload, view: { mention: discord.payload.content || '', title: embed.title, description: embed.description, color: embed.color } };
    }
    return preview;
}
