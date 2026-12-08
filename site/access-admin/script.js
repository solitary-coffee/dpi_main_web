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
        for (const control of ['chart-unit', 'chart-item', 'chart-split']) $(control).addEventListener('change', () => renderChart());
        let resizeTimer = 0;
        window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderChart, 200); });
        setupChartPointer();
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
        const chartItem = $('chart-item');
        const chartCurrent = chartItem.value;
        chartItem.replaceChildren(new Option('すべて', ''), ...items.map((item) => new Option(item.title || item.id, item.id)));
        chartItem.value = items.some((item) => item.id === chartCurrent) ? chartCurrent : '';
        renderChart();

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

    // --- 閲覧の推移（折れ線グラフ）と流入元 ------------------------------------------
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const COLORS = ['#5aa9ff', '#ffb020', '#4caf50', '#e57373', '#ba68c8', '#4dd0e1', '#a1887f', '#90a4ae'];
    const JST = 9 * 3_600_000;
    const svgEl = (name, attrs = {}, text = '') => {
        const el = document.createElementNS(SVG_NS, name);
        for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
        if (text) el.textContent = text;
        return el;
    };
    const bucketOf = (time, unit) => Math.floor((time + JST) / unit) * unit - JST;
    const label = (time, unit) => {
        const d = new Date(time + JST);
        const md = `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
        return unit >= 86_400_000 ? md : `${md} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    };

    function renderChart() {
        if (!data) return;
        const unit = Number($('chart-unit').value) || 3_600_000;
        const id = $('chart-item').value;
        const split = $('chart-split').value;
        const hits = (data.hits || []).filter((hit) => !id || hit.id === id);

        // 流入元の表
        const sources = new Map();
        for (const hit of hits) sources.set(hit.source, (sources.get(hit.source) || 0) + 1);
        const sourceList = [...sources].sort((a, b) => b[1] - a[1]);
        $('source-rows').replaceChildren(...(sourceList.length
            ? sourceList.map(([name, count]) => row(cell(name), cell(number(count)), cell(`${Math.round((count / hits.length) * 1000) / 10}%`)))
            : [emptyRow(3, 'この期間の閲覧はありません。')]));

        // 時間の区切り（期間の最初から今まで、閲覧 0 の区切りも 0 として並べる）
        const end = bucketOf(Date.parse(data.fetchedAt) || Date.now(), unit);
        const start = bucketOf((Date.parse(data.fetchedAt) || Date.now()) - data.days * 86_400_000, unit);
        const slots = Math.max(1, Math.round((end - start) / unit) + 1);
        const names = split === 'source' ? sourceList.slice(0, COLORS.length).map(([name]) => name) : ['合計'];
        const series = new Map(names.map((name) => [name, new Array(slots).fill(0)]));
        for (const hit of hits) {
            const slot = Math.round((bucketOf(Date.parse(hit.t), unit) - start) / unit);
            if (slot < 0 || slot >= slots) continue;
            const key = split === 'source' ? hit.source : '合計';
            const values = series.get(key);
            if (values) values[slot] += 1;
        }
        // 吹き出しの「合計」は流入元を上位だけに絞る前の全件で数える
        const totals = new Array(slots).fill(0);
        for (const hit of hits) {
            const slot = Math.round((bucketOf(Date.parse(hit.t), unit) - start) / unit);
            if (slot >= 0 && slot < slots) totals[slot] += 1;
        }
        const max = Math.max(1, ...[...series.values()].flat());
        $('chart-note').textContent = `${number(hits.length)} 閲覧・最大 ${number(max)}／${$('chart-unit').selectedOptions[0].textContent}`
            + (data.hitsTruncated ? '（件数が多いため一部だけ）' : '');

        const W = Math.max(320, Math.round($('chart').clientWidth || 900)), H = W < 600 ? 220 : 280, L = 44, R = 12, T = 12, B = 36;
        const x = (i) => L + (slots === 1 ? 0 : (i / (slots - 1)) * (W - L - R));
        const y = (v) => T + (1 - v / max) * (H - T - B);
        const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'access-chart-svg' });
        const step = Math.max(1, Math.ceil(max / 4));
        for (let v = 0; v <= max; v += step) {
            svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }));
            svg.append(svgEl('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'axis' }, number(v)));
        }
        const ticks = Math.min(W < 600 ? 3 : 6, slots);   // スマホの幅では目盛りの文字が重ならないように減らす
        for (let k = 0; k < ticks; k += 1) {
            const i = ticks === 1 ? 0 : Math.round((k / (ticks - 1)) * (slots - 1));
            svg.append(svgEl('text', { x: x(i), y: H - 12, 'text-anchor': k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle', class: 'axis' },
                label(start + i * unit, unit)));
        }
        names.forEach((name, n) => {
            const values = series.get(name);
            const color = COLORS[n % COLORS.length];
            svg.append(svgEl('polyline', { points: values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '),
                fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
            if (slots <= 200) {
                values.forEach((v, i) => {
                    if (!v) return;
                    svg.append(svgEl('circle', { cx: x(i), cy: y(v), r: 3, fill: color }));
                });
            }
        });
        // タップ・マウスで選んだ区切りの縦線と丸印（showChartPoint で動かす）
        const guide = svgEl('g', { class: 'access-chart-guide', visibility: 'hidden' });
        guide.append(svgEl('line', { x1: 0, x2: 0, y1: T, y2: H - B, class: 'guide-line' }));
        names.forEach((name, n) => guide.append(svgEl('circle', { r: 5, fill: COLORS[n % COLORS.length], class: 'guide-dot' })));
        svg.append(guide);
        const tip = document.createElement('div');
        tip.className = 'access-tip';
        tip.hidden = true;
        tip.setAttribute('aria-live', 'polite');
        const previous = chartState && chartState.unit === unit && chartState.start === start ? chartState.active : null;
        chartState = { start, unit, slots, names, series, totals, x, y, W, L, R, svg, guide, tip, active: null };
        $('chart').replaceChildren(svg, tip);
        if (previous !== null && previous < slots) showChartPoint(previous);
        $('chart-legend').replaceChildren(...names.map((name, n) => {
            const item = document.createElement('span');
            item.className = 'access-legend-item';
            const swatch = document.createElement('span');
            swatch.className = `access-swatch access-swatch-${n % COLORS.length}`;
            item.append(swatch, document.createTextNode(name));
            return item;
        }));
    }

    // --- グラフのタップ・マウス・キー操作で、その時点の数値を吹き出しに出す ---------------
    let chartState = null;
    const clock = (time) => {
        const d = new Date(time + JST);
        return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    };
    // 区切り i の時間帯の文字列（1日単位は日付だけ、それ以外は「12/8 14:00〜15:00」）
    function slotRange(state, i) {
        const from = state.start + i * state.unit;
        if (state.unit >= 86_400_000) return label(from, state.unit);
        return `${label(from, state.unit)}〜${clock(from + state.unit)}`;
    }
    // 画面上の x 座標（clientX）から一番近い区切りの番号
    function slotAt(state, clientX) {
        const rect = state.svg.getBoundingClientRect();
        if (!rect.width) return null;
        const px = (clientX - rect.left) * (state.W / rect.width);
        if (state.slots === 1) return 0;
        const i = Math.round(((px - state.L) / (state.W - state.L - state.R)) * (state.slots - 1));
        return Math.min(state.slots - 1, Math.max(0, i));
    }
    function showChartPoint(i) {
        const state = chartState;
        if (!state || i === null || i < 0 || i >= state.slots) return;
        state.active = i;
        const px = state.x(i);
        const [line, ...dots] = state.guide.children;
        line.setAttribute('x1', px);
        line.setAttribute('x2', px);
        state.names.forEach((name, n) => {
            dots[n].setAttribute('cx', px);
            dots[n].setAttribute('cy', state.y(state.series.get(name)[i]));
        });
        state.guide.setAttribute('visibility', 'visible');

        const time = document.createElement('div');
        time.className = 'access-tip-time';
        time.textContent = slotRange(state, i);
        const lines = state.names.map((name, n) => {
            const item = document.createElement('div');
            item.className = 'access-tip-row';
            const swatch = document.createElement('span');
            swatch.className = `access-swatch access-swatch-${n % COLORS.length}`;
            const value = document.createElement('strong');
            value.textContent = `${number(state.series.get(name)[i])} 閲覧`;
            item.append(swatch, document.createTextNode(`${name}：`), value);
            return item;
        });
        if (state.names.length > 1 || state.names[0] !== '合計') {
            const total = document.createElement('div');
            total.className = 'access-tip-row access-tip-total';
            const value = document.createElement('strong');
            value.textContent = `${number(state.totals[i])} 閲覧`;
            total.append(document.createTextNode('合計：'), value);
            lines.push(total);
        }
        state.tip.replaceChildren(time, ...lines);
        state.tip.hidden = false;
        // 吹き出しは縦線の横に出し、右半分では左側へ回す
        const rect = state.svg.getBoundingClientRect();
        const scale = rect.width ? rect.width / state.W : 1;
        const left = px * scale;
        if (left > rect.width / 2) {
            state.tip.style.left = '';
            state.tip.style.right = `${Math.max(0, rect.width - left + 10)}px`;
        } else {
            state.tip.style.right = '';
            state.tip.style.left = `${left + 10}px`;
        }
    }
    function hideChartPoint() {
        if (!chartState) return;
        chartState.active = null;
        chartState.guide.setAttribute('visibility', 'hidden');
        chartState.tip.hidden = true;
    }
    function setupChartPointer() {
        const box = $('chart');
        const pick = (event) => { if (chartState) showChartPoint(slotAt(chartState, event.clientX)); };
        box.addEventListener('pointerdown', pick);
        box.addEventListener('pointermove', (event) => {
            // マウスは乗せるだけで、指・ペンは触れている間だけ追いかける
            if (event.pointerType === 'mouse' || event.buttons) pick(event);
        });
        box.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') hideChartPoint(); });
        box.addEventListener('keydown', (event) => {
            if (!chartState) return;
            const current = chartState.active === null ? chartState.slots - 1 : chartState.active;
            const moves = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
            if (event.key === 'Escape') { hideChartPoint(); return; }
            if (!(event.key in moves)) return;
            event.preventDefault();
            const next = Math.min(chartState.slots - 1, Math.max(0, current + moves[event.key]));
            showChartPoint(chartState.active === null && Math.abs(moves[event.key]) === 1 ? current : next);
        });
        // グラフの外をタップ・クリックしたら消す
        document.addEventListener('pointerdown', (event) => { if (!box.contains(event.target)) hideChartPoint(); });
    }

    function setStatus(message, type) {
        const box = $('global-status');
        box.textContent = message;
        box.className = type ? `status ${type}` : 'status';
    }

    start();
})();
