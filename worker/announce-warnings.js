// 統合お知らせ（段階 1）: 送信先に対する警告の判定。純粋な関数だけ。
// 方針（ユーザー指示 2026-12-05）: 利用者が申請・登録したチャンネル（有料プラン・カスタムプラン）と、従来の無料配信枠のチャンネルへ
// お知らせを送るのは基本的に案内しないので、強い警告を出して確認を挟む。
// 例外: 「管理者お知らせ」の配信枠（DPI_Bot通知＝運営からのお知らせ）と、公式サーバーのお知らせチャンネル。

export const ADMIN_NOTICE_SLOT = 'DPI_Bot通知';

const KIND_MESSAGES = Object.freeze({
    paid_user: '有料プランの利用者が登録したチャンネルです。通常、お知らせは送りません。',
    custom_user: 'カスタムプランの利用者が申請したチャンネルです。通常、お知らせは送りません。',
    free_channel: '無料配信枠のチャンネルです。通常、お知らせは送りません。',
});

// 受け手 1 件が警告の対象か。対象なら kind を返し、対象外なら null。
// viaAdminSlot: 「管理者お知らせ」の配信枠を指定した送信（filterTargetsAdminSlot）。このときの無料配信枠チャンネルは警告しない。
export function warningKind(recipient, { viaAdminSlot = false } = {}) {
    if (!recipient) return null;
    if (recipient.kind === 'official_channel') return null;
    const slots = Array.isArray(recipient.slots) ? recipient.slots : [];
    if (recipient.slot === ADMIN_NOTICE_SLOT || (slots.length && slots.every((slot) => slot === ADMIN_NOTICE_SLOT))) return null;   // 管理者お知らせ枠だけのチャンネル
    if (viaAdminSlot && recipient.kind === 'free_channel' && slots.includes(ADMIN_NOTICE_SLOT)) return null;
    return KIND_MESSAGES[recipient.kind] ? recipient.kind : null;
}

// 受け手の一覧から、警告の一覧と「確認が必要か」を返す。
export function channelWarnings(recipients, options = {}) {
    const counts = {};
    for (const recipient of recipients || []) {
        const kind = warningKind(recipient, options);
        if (kind) counts[kind] = (counts[kind] || 0) + 1;
    }
    const warnings = Object.keys(KIND_MESSAGES)
        .filter((kind) => counts[kind])
        .map((kind) => ({ kind, count: counts[kind], message: `${counts[kind]} 件: ${KIND_MESSAGES[kind]}` }));
    const total = warnings.reduce((sum, item) => sum + item.count, 0);
    return {
        requiresConfirm: total > 0,
        total,
        warnings,
        // 画面に出す確認文。送信ボタンの前に、利用者の操作で承認させる。
        confirmText: total > 0 ? `利用者のチャンネル ${total} 件へ送信します。本当に送りますか？` : '',
    };
}
