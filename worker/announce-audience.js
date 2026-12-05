// 統合お知らせ（段階 1）: 宛先の絞り込み条件。AND・OR のグループで複数条件を組み合わせる。
// 純粋な関数だけ（D1・Discord・メールには触らない）。段階 2 以降で API・画面から使う。
//
// 条件の形:
//   { op: 'and'|'or',                       // グループ同士の結び方
//     groups: [ { op: 'and'|'or',           // グループ内の条件の結び方
//                 conditions: [ { field, values: [...], match: 'any'|'all' } ] } ] }
// 例: 「緊急地震速報（警報）の図を選んでいる かつ Pro か Ultra」
//   { op:'and', groups:[ {op:'and', conditions:[ {field:'imageKind', values:['eew_warning']}, {field:'plan', values:['pro','ultra']} ]} ] }
// 条件に negate:true を付けると「含まない」（例: 無料配信枠のチャンネルは送らない = kind が free_channel を含まない）。
// 受け手（recipient）の形:
//   { id, kind: 'paid_user'|'custom_user'|'free_channel'|'official_channel', plan, deliveryTypes:[], imageKinds:[],
//     guildId, channelId, slots:[], mailSubscribed, hasEmail }

export const RECIPIENT_KINDS = Object.freeze({
    paid_user: '有料プランの利用者',
    custom_user: 'カスタムプランの利用者',
    free_channel: '無料配信枠のチャンネル',
    official_channel: '公式サーバーのお知らせチャンネル',
    reuse_user: '許可済み二次利用者（メール）',
    subscriber: 'お知らせメールの購読者',
});

// field → { label, list: 受け手の値が配列か, allowed: 許す値（null なら自由）}
export const AUDIENCE_FIELDS = Object.freeze({
    kind: { label: '宛先の種類', list: false, allowed: Object.keys(RECIPIENT_KINDS) },
    // 'none' は「プランなし（該当なし）」。受け手の plan が空のときに合う。
    plan: { label: 'プラン', list: false, allowed: ['supporter', 'plus', 'pro', 'ultra', 'custom', 'none'], emptyAs: 'none' },
    deliveryType: { label: '配信の種類', list: true, allowed: null, recipientKey: 'deliveryTypes' },
    imageKind: { label: '画像の種類', list: true, allowed: null, recipientKey: 'imageKinds' },
    guildId: { label: 'サーバー', list: false, allowed: null },
    slot: { label: '配信枠', list: true, allowed: null, recipientKey: 'slots' },
    mailSubscribed: { label: 'お知らせメールの購読', list: false, allowed: ['true', 'false'] },
    hasEmail: { label: 'メールアドレスの有無', list: false, allowed: ['true', 'false'] },
});

export const MAX_GROUPS = 8;
export const MAX_CONDITIONS = 12;
export const MAX_VALUES = 50;
const OPS = new Set(['and', 'or']);
const MATCHES = new Set(['any', 'all']);
const text = (value, limit = 80) => String(value ?? '').trim().slice(0, limit);

// 入力を検証して、正規化した条件を返す。誤りがあれば { ok:false, errors:[...] }。
export function validateFilter(input) {
    const errors = [];
    if (!input || typeof input !== 'object') return { ok: false, errors: ['条件を指定してください。'] };
    const op = text(input.op || 'and', 3).toLowerCase();
    if (!OPS.has(op)) errors.push('グループの結び方は and か or です。');
    const rawGroups = Array.isArray(input.groups) ? input.groups : [];
    if (!rawGroups.length) errors.push('条件を 1 つ以上指定してください。');
    if (rawGroups.length > MAX_GROUPS) errors.push(`グループは ${MAX_GROUPS} 個までです。`);
    let total = 0;
    const groups = rawGroups.slice(0, MAX_GROUPS).map((group, gi) => {
        const gop = text(group?.op || 'and', 3).toLowerCase();
        if (!OPS.has(gop)) errors.push(`グループ ${gi + 1} の結び方は and か or です。`);
        const raw = Array.isArray(group?.conditions) ? group.conditions : [];
        if (!raw.length) errors.push(`グループ ${gi + 1} に条件がありません。`);
        const conditions = raw.map((condition, ci) => {
            total += 1;
            const field = text(condition?.field, 30);
            const definition = AUDIENCE_FIELDS[field];
            if (!definition) { errors.push(`グループ ${gi + 1} の条件 ${ci + 1}: 項目を確認してください。`); return null; }
            const values = [...new Set((Array.isArray(condition.values) ? condition.values : []).map((v) => text(v)))].filter(Boolean);
            if (!values.length) errors.push(`グループ ${gi + 1} の条件 ${ci + 1}（${definition.label}）: 値を選んでください。`);
            if (values.length > MAX_VALUES) errors.push(`条件の値は ${MAX_VALUES} 個までです。`);
            if (definition.allowed) {
                const bad = values.filter((v) => !definition.allowed.includes(v));
                if (bad.length) errors.push(`${definition.label} に使えない値があります。`);
            }
            const match = text(condition.match || 'any', 3).toLowerCase();
            if (!MATCHES.has(match)) errors.push(`グループ ${gi + 1} の条件 ${ci + 1}: match は any か all です。`);
            return { field, values: values.slice(0, MAX_VALUES), match: definition.list ? match : 'any', negate: condition.negate === true };
        }).filter(Boolean);
        return { op: gop, conditions };
    });
    if (total > MAX_CONDITIONS) errors.push(`条件は全体で ${MAX_CONDITIONS} 個までです。`);
    if (errors.length) return { ok: false, errors };
    return { ok: true, filter: { op, groups } };
}

function recipientValues(recipient, field) {
    const definition = AUDIENCE_FIELDS[field];
    const raw = recipient[definition.recipientKey || field];
    if (definition.list) return (Array.isArray(raw) ? raw : []).map((v) => String(v));
    if (raw === undefined || raw === null || raw === '') return definition.emptyAs ? [definition.emptyAs] : [];
    return [String(raw)];
}

function matchCondition(recipient, condition) {
    const have = new Set(recipientValues(recipient, condition.field));
    const hit = have.size > 0 && (condition.match === 'all'
        ? condition.values.every((v) => have.has(v))
        : condition.values.some((v) => have.has(v)));
    return condition.negate ? !hit : hit;
}

// 検証済みの条件に、受け手が合うか。
export function matchesFilter(filter, recipient) {
    const groupResults = filter.groups.map((group) => {
        const results = group.conditions.map((condition) => matchCondition(recipient, condition));
        return group.op === 'or' ? results.some(Boolean) : results.every(Boolean);
    });
    return filter.op === 'or' ? groupResults.some(Boolean) : groupResults.every(Boolean);
}

// 受け手の一覧から対象を選び、件数・種類別の内訳・見本（個人を特定しない形）を返す。
export function selectRecipients(filterInput, recipients, { sampleSize = 5 } = {}) {
    const checked = validateFilter(filterInput);
    if (!checked.ok) return { ok: false, errors: checked.errors };
    const selected = (recipients || []).filter((recipient) => matchesFilter(checked.filter, recipient));
    const byKind = {};
    for (const recipient of selected) byKind[recipient.kind] = (byKind[recipient.kind] || 0) + 1;
    return {
        ok: true,
        filter: checked.filter,
        count: selected.length,
        byKind,
        sample: selected.slice(0, sampleSize).map((r) => ({ kind: r.kind, plan: r.plan || '', slot: (r.slots || [])[0] || '', guildId: r.guildId || '' })),
        recipients: selected,
    };
}

// ---- 送信前のまとめ ----
// send: { mail: true|false, discord: true|false }（それぞれ送らない選択）。受け手の hasEmail / channelId で、何件に送るかを数える。
// メールは同じアドレスを 1 通にまとめる（emailKey があれば使う）。Discord は同じチャンネルを 1 件にまとめる。
export function sendSummary(recipients, send = { mail: true, discord: true }) {
    const list = recipients || [];
    const mailKeys = new Set();
    const discordKeys = new Set();
    for (const r of list) {
        if (send.mail !== false && r.hasEmail === true) mailKeys.add(String(r.emailKey || r.id));
        if (send.discord !== false && r.channelId) discordKeys.add(String(r.channelId));
    }
    const byKind = {};
    for (const r of list) {
        const entry = byKind[r.kind] || (byKind[r.kind] = { recipients: 0, mail: 0, discord: 0 });
        entry.recipients += 1;
        if (send.mail !== false && r.hasEmail === true) entry.mail += 1;
        if (send.discord !== false && r.channelId) entry.discord += 1;
    }
    return {
        send: { mail: send.mail !== false, discord: send.discord !== false },
        mail: mailKeys.size,
        discord: discordKeys.size,
        total: mailKeys.size + discordKeys.size,
        recipients: list.length,
        byKind,
    };
}

// 「管理者お知らせ」の配信枠を指定した送信か。この場合の無料配信枠チャンネルは、通常のお知らせの経路なので警告しない。
// 条件: 最上位が and なら「含む指定の配信枠条件を持つ and グループが 1 つある」、or なら「すべてのグループにある」。
export function filterTargetsAdminSlot(filter, adminSlot) {
    const groups = filter?.groups || [];
    if (!groups.length) return false;
    const hasSlot = (group) => group.conditions.some((c) => c.field === 'slot' && !c.negate && c.values.includes(adminSlot));
    if (filter.op === 'or') return groups.every((g) => g.op === 'and' && hasSlot(g));
    return groups.some((g) => g.op === 'and' && hasSlot(g));
}
