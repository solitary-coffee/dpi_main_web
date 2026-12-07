// 統合お知らせ（段階 2）: 宛先の件数確認・警告・プレビューだけ。送信はしない。DOM は textContent で組み立てる（HTML 文字列を入れない）。
const API = '/site/mail-admin/api/announce/';
const $ = (id) => document.getElementById(id);
let lastAudience = null; let currentSendId = '';
let config = null;

function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key in node) node[key] = value;
        else node.setAttribute(key, value);
    }
    for (const child of children) if (child) node.append(child);
    return node;
}
const status = (text, bad = false) => { const s = $('status'); s.textContent = text; s.classList.toggle('bad', bad); };

async function call(path, body) {
    const response = await fetch(API + path, {
        method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) throw new Error(data.error || `エラー（${response.status}）`);
    return data;
}

// ---- 文面 ----
function renderTemplateFields() {
    const template = config.templates.find((t) => t.id === $('template').value);
    const box = $('template-fields');
    box.replaceChildren();
    for (const name of template.fields) {
        // 「内容」は一般のお知らせの本文なので、長文を入れやすい広い欄にする。
        const longBody = name === '内容';
        const multiline = longBody || (name.length > 4 && /内容|変更|概要|状況|原因|影響|対策|防止/.test(name));
        const input = multiline ? el('textarea', { name, ...(longBody ? { className: 'big', rows: 16 } : { rows: 5 }) }) : el('input', { type: 'text', name, maxLength: 500 });
        box.append(el('label', { text: name }, input));
    }
    $('subject').placeholder = template.subject;
    for (const box2 of $('roles').querySelectorAll('input')) box2.checked = box2.value === template.suggestedRole;
}
const templateValues = () => Object.fromEntries([...$('template-fields').querySelectorAll('[name]')].map((i) => [i.name, i.value]));
const selectedRoles = () => [...$('roles').querySelectorAll('input:checked')].map((i) => i.value);
const sendOptions = () => ({ mail: $('send-mail').checked, discord: $('send-discord').checked });

// ---- 宛先の条件 ----
function conditionRow(group) {
    const row = el('div', { class: 'cond' });
    const field = el('select', {});
    for (const [key, f] of Object.entries(config.fields)) field.append(el('option', { value: key, text: f.label }));
    const body = el('div', {});
    const remove = el('button', { type: 'button', class: 'small secondary', text: '削除' });
    remove.addEventListener('click', () => { row.remove(); });
    const draw = () => {
        body.replaceChildren();
        const key = field.value, def = config.fields[key];
        const choices = config.options[key] || (def.allowed || []).map((v) => [v, v]);
        const values = el('div', { class: 'values' });
        for (const [value, label] of choices) values.append(el('label', {}, el('input', { type: 'checkbox', value }), document.createTextNode(label)));
        body.append(values);
        const extras = el('div', { class: 'values' });
        if (def.list) extras.append(el('label', {}, el('select', { class: 'match' }, el('option', { value: 'any', text: 'どれか（any）' }), el('option', { value: 'all', text: 'すべて（all）' }))));
        extras.append(el('label', {}, el('input', { type: 'checkbox', class: 'negate' }), document.createTextNode('含まない（除外）')));
        body.append(extras);
    };
    field.addEventListener('change', draw);
    draw();
    row.append(field, body, remove);
    group.querySelector('.conds').append(row);
}
function addGroup() {
    const group = el('div', { class: 'group' });
    const op = el('select', { class: 'group-op' }, el('option', { value: 'and', text: '条件をすべて満たす（and）' }), el('option', { value: 'or', text: '条件のどれかを満たす（or）' }));
    const removeGroup = el('button', { type: 'button', class: 'small secondary', text: 'このグループを削除' });
    removeGroup.addEventListener('click', () => { group.remove(); });
    const add = el('button', { type: 'button', class: 'small secondary', text: '条件を追加' });
    add.addEventListener('click', () => conditionRow(group));
    group.append(el('div', { class: 'values' }, op, add, removeGroup), el('div', { class: 'conds' }));
    $('groups').append(group);
    conditionRow(group);
}
function currentFilter() {
    return {
        op: $('top-op').value,
        groups: [...$('groups').querySelectorAll('.group')].map((group) => ({
            op: group.querySelector('.group-op').value,
            conditions: [...group.querySelectorAll('.cond')].map((row) => ({
                field: row.querySelector('select').value,
                values: [...row.querySelectorAll('.values input[type=checkbox]:not(.negate):checked')].map((i) => i.value),
                match: row.querySelector('.match')?.value || 'any',
                negate: row.querySelector('.negate').checked,
            })),
        })),
    };
}

// ---- 結果 ----
function renderSummary(report) {
    const kinds = Object.fromEntries(config.options.kind);
    const table = el('table', {},
        el('tr', {}, el('th', { text: '送信先' }), el('th', { text: '件数' })),
        el('tr', {}, el('td', { text: 'メール' + (report.summary.send.mail ? '' : '（送らない）') }), el('td', { text: String(report.summary.mail) })),
        el('tr', {}, el('td', { text: 'Discord チャンネル' + (report.summary.send.discord ? '' : '（送らない）') }), el('td', { text: String(report.summary.discord) })),
        el('tr', { class: 'total' }, el('td', { text: '合計（送信件数）' }), el('td', { text: String(report.summary.total) })));
    const detail = el('table', {}, el('tr', {}, el('th', { text: '宛先の種類' }), el('th', { text: '受け手' }), el('th', { text: 'メール' }), el('th', { text: 'Discord' })));
    for (const [kind, v] of Object.entries(report.summary.byKind)) {
        detail.append(el('tr', {}, el('td', { text: kinds[kind] || kind }), el('td', { text: String(v.recipients) }), el('td', { text: String(v.mail) }), el('td', { text: String(v.discord) })));
    }
    $('summary').replaceChildren(table, detail);
    const warn = $('warnings');
    warn.replaceChildren();
    if (report.warnings.requiresConfirm) {
        const list = el('ul', {});
        for (const w of report.warnings.warnings) list.append(el('li', { text: w.message }));
        warn.append(el('div', { class: 'warn' }, el('strong', { text: '警告：' + report.warnings.confirmText }), list,
            el('div', { class: 'hint', text: '通常、これらのチャンネルへお知らせは送りません。送る場合は、段階 3 の送信時にもう一度確認します。' })));
    } else if (report.viaAdminSlot) {
        warn.append(el('div', { class: 'hint', text: '「管理者お知らせ」の配信枠を指定した送信です（無料配信枠は警告の対象外）。' }));
    }
    $('notes').textContent = (report.notes || []).join(' ');
}

function renderDiscord(view) {
    const box = $('discord-view');
    box.replaceChildren();
    if (!view) { box.append(el('p', { class: 'hint', text: 'Discord は送らない設定です。' })); return; }
    if (view.mention) box.append(el('div', { class: 'mention-line' }, ...view.mention.split(' ').map((m) => el('span', { class: 'mention', text: roleLabel(m) }))));
    const embed = el('div', { class: 'embed' });
    embed.style.borderLeftColor = '#' + Number(view.color).toString(16).padStart(6, '0');
    embed.append(el('div', { class: 't', text: view.title }));
    let list = null;
    for (const raw of String(view.description).split('\n')) {
        const line = raw.trimEnd();
        if (/^\s*[-*] /.test(line)) { if (!list) { list = el('ul', {}); embed.append(list); } list.append(el('li', { text: line.replace(/^\s*[-*] /, '') })); continue; }
        list = null;
        if (!line.trim()) continue;
        if (/^#{1,3} /.test(line)) embed.append(el('div', { class: 't', text: line.replace(/^#{1,3} /, '') }));
        else if (line.startsWith('> ')) embed.append(el('blockquote', { text: line.slice(2) }));
        else embed.append(el('p', { text: line }));
    }
    box.append(embed);
}
function roleLabel(mention) {
    const id = mention.replace(/[<@&>]/g, '');
    const role = config.roles.find((r) => r.id === id);
    return '@' + (role ? role.label : id);
}
function renderMail(mail) {
    if (!mail) { $('mail-subject').textContent = 'メールは送らない設定です。'; $('mail-frame').removeAttribute('srcdoc'); return; }
    $('mail-subject').textContent = mail.subject;
    // blob の URL だと環境によって表示されないことがあるため、srcdoc（sandbox のまま）で表示する。
    $('mail-frame').srcdoc = mail.htmlDocument;
}

async function checkAudience() {
    status('宛先を確認しています…（Stripe と配信先の一覧を読むので、数十秒かかることがあります）');
    try {
        lastAudience = await call('audience', { filter: currentFilter(), send: sendOptions() });
        renderSummary(lastAudience);
        status('宛先を確認しました（送信はしていません）。');
    } catch (error) { status(error.message, true); }
}
async function checkPreview() {
    status('プレビューを作っています…');
    try {
        const result = await call('preview', { template: $('template').value, values: templateValues(), subject: $('subject').value.trim(), imageUrl: $('image-url').value.trim(), imageAlt: $('image-alt').value.trim(), roles: selectedRoles(), send: sendOptions() });
        renderMail(result.mail);
        renderDiscord(result.discord?.view);
        // 入力欄が広くなり、プレビューが画面の下に出るので、更新したら自動でそこまで移動する。
        document.getElementById('h-preview')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        status(result.missing.length ? `未入力の欄があります: ${result.missing.join('、')}` : 'プレビューを更新しました（送信はしていません）。');
    } catch (error) { status(error.message, true); }
}

// ---- 本送信（段階 3）----
const newSendId = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Date.now()) + Math.random().toString(36).slice(2, 12).padEnd(10, '0'));
const progressText = (c) => `送信済み ${c.sent} 件 / 失敗 ${c.failed} 件 / 残り ${c.pending + c.sending} 件`;
async function runBatches(sendId) {
    for (let i = 0; i < 2000; i += 1) {
        const r = await call('send-batch', { sendId });
        $('send-progress').textContent = progressText(r.counts);
        if (r.status !== 'running' || r.remaining === 0) return r;
    }
    return null;
}
async function showResult(sendId) {
    const r = await call(`send-status?id=${encodeURIComponent(sendId)}`);
    const lines = [`状態: ${r.status}。${progressText(r.counts)}（メール 成功 ${r.counts.byKind.mail.sent}・失敗 ${r.counts.byKind.mail.failed} / Discord 成功 ${r.counts.byKind.discord.sent}・失敗 ${r.counts.byKind.discord.failed}）`];
    if (r.problems.length) lines.push('届いたか分からない・失敗した宛先（自動では再送しません）: ' + r.problems.map((p) => `${p.kind === 'mail' ? 'メール' : 'Discord'} ${p.target}（${p.error}）`).join('、'));
    $('send-progress').textContent = lines.join(' ');
}
async function startRealSend() {
    if (!config.sendEnabled) { status('本送信は、送信スイッチが閉じているため使えません。', true); return; }
    if (!lastAudience) { status('先に「宛先を確認する」を押してください。', true); return; }
    const total = lastAudience.summary.total;
    if (!window.confirm(`【本送信】次の内容を、実際の利用者へ送ります。取り消せません。

メール ${lastAudience.summary.mail} 件 / Discord チャンネル ${lastAudience.summary.discord} 件（合計 ${total} 件）

件名: ${$('subject').value.trim() || '（テンプレートのまま）'}

プレビューと試験送信で内容を確認しましたか？`)) return;
    let acknowledge = false;
    if (lastAudience.warnings.requiresConfirm) {
        if (!window.confirm('【警告】' + lastAudience.warnings.confirmText)) return;
        acknowledge = true;
    }
    const typed = window.prompt('最終確認です。送信する場合は、「送信」と入力してください。');
    if (typed === null) return;
    $('send-button').disabled = true;
    currentSendId = newSendId();
    status('送信を始めています…');
    try {
        const body = { sendId: currentSendId, template: $('template').value, values: templateValues(), subject: $('subject').value.trim(), imageUrl: $('image-url').value.trim(), imageAlt: $('image-alt').value.trim(), roles: selectedRoles(), send: sendOptions(), filter: currentFilter(), expectedCount: lastAudience.count, confirmText: typed, acknowledgeWarnings: acknowledge };
        const started = await call('send', body);
        $('cancel-send').hidden = false;
        status(`送信中です（${started.total} 件）。この画面を閉じないでください。`);
        await runBatches(started.sendId);
        await showResult(started.sendId);
        status('送信が終わりました。結果を確認してください。');
    } catch (error) { status(error.message, true); if (currentSendId) { try { await showResult(currentSendId); } catch { /* 開始前の失敗 */ } } }
    $('cancel-send').hidden = true;
    $('send-button').disabled = false;
}
async function cancelRealSend() {
    if (!currentSendId || !window.confirm('残りの送信を止めます。送信済みの分は取り消せません。よろしいですか？')) return;
    try { await call('send-cancel', { sendId: currentSendId }); await showResult(currentSendId); status('残りの送信を止めました。'); } catch (error) { status(error.message, true); }
}

async function testSend() {
    if (!window.confirm('あなた本人のメールと、試験用チャンネルだけに試験送信します。利用者には送られません。よろしいですか？')) return;
    $('test-send').disabled = true;
    status('試験送信しています…');
    try {
        const r = await call('test-send', { template: $('template').value, values: templateValues(), subject: $('subject').value.trim(), roles: selectedRoles(), send: sendOptions() });
        const label = (v) => (v === 'sent' ? '送信しました' : '送っていません');
        status(`試験送信: メール ${label(r.mail)} / Discord ${label(r.discord)}（利用者には送っていません）。`);
    } catch (error) { status(error.message, true); }
    $('test-send').disabled = false;
}

async function init() {
    try {
        config = await call('config');
        for (const t of config.templates) $('template').append(el('option', { value: t.id, text: t.label }));
        for (const r of config.roles) $('roles').append(el('label', { class: 'check' }, el('input', { type: 'checkbox', value: r.id }), document.createTextNode('@' + r.label)));
        $('template').addEventListener('change', renderTemplateFields);
        renderTemplateFields();
        $('add-group').addEventListener('click', addGroup);
        $('check-audience').addEventListener('click', checkAudience);
        $('check-preview').addEventListener('click', checkPreview);
        $('test-send').addEventListener('click', testSend);
        $('send-button').addEventListener('click', startRealSend);
        $('cancel-send').addEventListener('click', cancelRealSend);
        if (config.sendEnabled) { $('send-button').disabled = false; $('send-button').textContent = '本送信（利用者へ送ります）'; $('send-button').title = ''; }
        addGroup();
        status(config.note);
    } catch (error) { status('読み込めませんでした: ' + error.message, true); }
}
init();

// 共通の管理メニュー（スマートフォン幅の開閉）
{
    const toggle = $('menu-toggle-btn'); const side = document.querySelector('.sidebar'); const overlay = document.querySelector('.overlay');
    const flip = () => { side?.classList.toggle('open'); overlay?.classList.toggle('open'); };
    toggle?.addEventListener('click', flip); overlay?.addEventListener('click', flip);
}
