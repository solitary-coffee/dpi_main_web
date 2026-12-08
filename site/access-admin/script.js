// 閲覧数 管理画面: /site/access-admin/api/views（Access 認証済み管理者のみ）から、アクセス記録の集計を読んで表にする。
// 範囲（今はアドベントカレンダーだけ）と期間を選べる。全ページの閲覧数は、サーバー側の範囲を足せばここにも出る。
(() => {
    const API = '/site/access-admin/api/views';
    let data = null;
    let loading = false;

    const $ = (id) => document.getElementById(id);
    const cell = (text, className) => {
        const td = document.createElement('td');
        if (className) td.className = className;
        td.textContent = String(text);
        return td;
    };
    const row = (...cells) => {
        const tr = document.createElement('tr');
        tr.append(...cells);
        return tr;
    };
    const emptyRow = (columns, text) => {
        const td = cell(text, 'muted');
        td.colSpan = columns;
        return row(td);
    };
    const number = (value) => Number(value || 0).toLocaleString('ja-JP');

    function start() {
        $('refresh-btn').addEventListener('click', () => load());
        $('scope-select').addEventListener('change', () => load());
        $('days-select').addEventListener('change', () => load());
        $('item-select').addEventListener('change', () => renderDaily());
        loadDrafts();
        return load();
    }

    // 公開前の記事の下書き（/site/access-admin/api/drafts）。開くと記事ページの preview=1 で表示する。
    async function loadDrafts() {
        const tbody = $('draft-rows');
        try {
            const response = await fetch('/site/access-admin/api/drafts', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok || body.success !== true) throw new Error(body.message || `取得に失敗しました（HTTP ${response.status}）。`);
            const drafts = Array.isArray(body.drafts) ? body.drafts : [];
            if (!drafts.length) { tbody.replaceChildren(emptyRow(3, '下書きはありません。')); return; }
            tbody.replaceChildren(...drafts.map((draft) => {
                const td = document.createElement('td');
                const link = document.createElement('a');
                link.href = String(draft.url || '');
                link.target = '_blank';
                link.rel = 'noopener';
                link.textContent = draft.title || draft.id;
                const id = document.createElement('div');
                id.className = 'muted';
                id.textContent = draft.id;
                td.append(link, id);
                return row(td, cell(draft.updatedAt || ''), cell(number(draft.size)));
            }));
        } catch (error) {
            tbody.replaceChildren(emptyRow(3, error.message || '下書きを読み込めませんでした。'));
        }
    }

    async function load() {
        if (loading) return;
        loading = true;
        const button = $('refresh-btn');
        button.disabled = true;
        try {
            const params = new URLSearchParams({ scope: $('scope-select').value || 'advent', days: $('days-select').value || '30' });
            const response = await fetch(`${API}?${params}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok || body.success !== true) throw new Error(body.message || `取得に失敗しました（HTTP ${response.status}）。`);
            data = body;
            $('admin-email').textContent = body.admin || '';
            render();
            setStatus('', '');
        } catch (error) {
            setStatus(error.message || '取得に失敗しました。', 'error');
        } finally {
            button.disabled = false;
            loading = false;
        }
    }

    function render() {
        const scopeSelect = $('scope-select');
        if (!scopeSelect.options.length) {
            for (const scope of data.scopes || []) scopeSelect.append(new Option(scope.label, scope.id, scope.id === data.scope, scope.id === data.scope));
        }
        $('updated-at').textContent = `取得 ${new Date(data.fetchedAt).toLocaleString('ja-JP')}`;
        $('retention-note').textContent = `アクセス記録は${data.retentionDays}日分だけ残ります。それより前の閲覧は数えられません。`;

        const items = data.items || [];
        const total = items.reduce((sum, item) => sum + item.views, 0);
        $('total-note').textContent = `合計 ${number(total)} 閲覧（${data.days}日間）`;
        $('item-rows').replaceChildren(...(items.length ? items.map((item) => {
            const name = document.createElement('td');
            const link = document.createElement('a');
            link.href = item.url;
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = item.title || item.id;
            name.append(link);
            if (item.title) {
                const id = document.createElement('small');
                id.className = 'access-id';
                id.textContent = item.id;
                name.append(id);
            }
            return row(name, cell(number(item.views)), cell(number(item.visitors)), cell(item.first), cell(item.last));
        }) : [emptyRow(5, 'この期間の閲覧はありません。')]));

        const itemSelect = $('item-select');
        const current = itemSelect.value;
        itemSelect.replaceChildren(new Option('すべて', ''), ...items.map((item) => new Option(item.title || item.id, item.id)));
        itemSelect.value = items.some((item) => item.id === current) ? current : '';
        renderDaily();

        const referrers = data.referrers || [];
        $('ref-rows').replaceChildren(...(referrers.length
            ? referrers.map((ref) => row(cell(ref.source), cell(number(ref.count))))
            : [emptyRow(2, '記録がありません。')]));
    }

    function renderDaily() {
        if (!data) return;
        const id = $('item-select').value;
        const byDay = new Map();
        for (const entry of data.daily || []) {
            if (id && entry.id !== id) continue;
            const day = byDay.get(entry.day) || { views: 0, visitors: 0 };
            day.views += entry.views;
            day.visitors += entry.visitors;   // 「すべて」のときはページごとの人数の合計（同じ人を重ねて数える）
            byDay.set(entry.day, day);
        }
        const days = [...byDay].sort((a, b) => b[0].localeCompare(a[0]));
        const max = Math.max(1, ...days.map(([, day]) => day.views));
        $('daily-rows').replaceChildren(...(days.length ? days.map(([date, day]) => {
            const bar = document.createElement('td');
            bar.className = 'access-bar-cell';
            const fill = document.createElement('span');
            fill.className = 'access-bar';
            fill.style.width = `${Math.round((day.views / max) * 100)}%`;
            bar.append(fill);
            return row(cell(date), cell(number(day.views)), cell(number(day.visitors)), bar);
        }) : [emptyRow(4, 'この期間の閲覧はありません。')]));
    }

    function setStatus(message, type) {
        const box = $('global-status');
        box.textContent = message;
        box.className = type ? `status ${type}` : 'status';
    }

    start();
})();
