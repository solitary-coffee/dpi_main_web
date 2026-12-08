import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const excluded = new Set([
    'site/admin-center/index.html',
    'site/system-admin/index.html',
    'site/ec2-admin/index.html',
    'site/xml-admin/index.html',
    'site/status-admin/index.html',
    'site/delivery-admin/index.html',
    'site/delivery-flow-admin/index.html',
    'site/system-admin/audit/index.html',
    'site/discord-admin/index.html',
    'site/channel-admin/index.html',
    'site/ip-admin/index.html',
    'site/mail-admin/index.html',
    'site/reuse-admin/index.html',
    'site/supporter-admin/index.html',
    'site/cdn-admin/index.html',
    'site/access-admin/index.html',
    'site/supporter-admin/stats.html',
    'site/supporter-admin/payments.html',
    'site/supporter-admin/custom-requests.html',
    'site/patlite-admin/index.html',
]);

const menuItems = [
    ['/index.html', 'トップページ', 'home'],
    ['/site/status/index.html', 'お知らせ', 'status'],
    ['/site/info/index.html', '配信内容', 'info'],
    ['/site/about/index.html', 'コマンド', 'about'],
    ['/site/dever/index.html', '開発者紹介', 'dever'],
    null,
    ['/site/mail/index.html', 'メール配信', 'mail'],
    ['/site/survey/', '利用者アンケート', 'survey'],
    ['/site/reuse/', '二次利用申請', 'reuse'],
    ['/site/supporter/plans.html', '有料プラン', 'supporter'],
    null,
    ['/site/invi/index.html', 'BOTを招待', 'invi'],
    ['/terms/index.html', '利用規約等', 'terms'],
    ['/site/supp/index.html', 'お問い合わせ', 'supp'],
];

async function htmlFiles(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await htmlFiles(fullPath));
        else if (entry.isFile() && entry.name.endsWith('.html')) files.push(fullPath);
    }
    return files;
}

function activeSection(relativePath) {
    if (relativePath === 'index.html') return 'home';
    if (relativePath.startsWith('site/status/')) return 'status';
    if (relativePath.startsWith('site/info/')) return 'info';
    if (relativePath.startsWith('site/about/')) return 'about';
    if (relativePath.startsWith('site/dever/')) return 'dever';
    if (relativePath.startsWith('site/mail/')) return 'mail';
    if (relativePath.startsWith('site/survey/')) return 'survey';
    if (relativePath.startsWith('site/reuse/')) return 'reuse';
    if (relativePath.startsWith('site/supporter/')) return 'supporter';
    if (relativePath.startsWith('site/invi/')) return 'invi';
    if (relativePath.startsWith('site/buy/')) return 'buy';
    if (relativePath.startsWith('terms/')) return 'terms';
    if (relativePath.startsWith('site/supp/')) return 'supp';
    return '';
}

function menuHtml(relativePath, indent) {
    const active = activeSection(relativePath);
    return menuItems.map((item) => {
        if (!item) return `${indent}<li class="menu-spacer" aria-hidden="true" style="height:10px"></li>`;
        const [href, label, section] = item;
        const current = section === active ? ' class="active" aria-current="page"' : '';
        return `${indent}<li><a href="${href}"${current}>${label}</a></li>`;
    }).join('\n');
}

// 公開ページ共通のフッター（本文 main の末尾）。特定商取引法に基づく表記などへのリンクを置く。
// 各ページの style.css に依存しないよう、色は周囲の文字色を継承するインラインスタイルにする。
const FOOTER_START = '<!-- dpi-public-footer:start -->';
const FOOTER_END = '<!-- dpi-public-footer:end -->';
const footerLinks = [
    ['/terms/terms.html', '利用規約'],
    ['/terms/policy.html', 'プライバシーポリシー'],
    ['/terms/Specified.html', '特定商取引法に基づく表記'],
    ['/site/supp/index.html', 'お問い合わせ'],
];

function footerHtml(indent) {
    const linkStyle = 'color:inherit;text-decoration:underline;text-underline-offset:2px';
    const links = footerLinks
        .map(([href, label]) => `${indent}        <a href="${href}" style="${linkStyle}">${label}</a>`)
        .join(`\n${indent}        <span aria-hidden="true">｜</span>\n`);
    return [
        `${indent}${FOOTER_START}`,
        `${indent}<footer class="site-footer" style="margin-top:48px;padding:20px 0 8px;border-top:1px solid rgba(128,128,128,.35);font-size:13px;line-height:1.9;opacity:.85;text-align:center">`,
        `${indent}    <nav aria-label="サイト情報" style="display:flex;flex-wrap:wrap;justify-content:center;gap:4px 10px">`,
        links,
        `${indent}    </nav>`,
        `${indent}    <p style="margin:6px 0 0">&copy; DPI-Bot</p>`,
        `${indent}</footer>`,
        `${indent}${FOOTER_END}`,
    ].join('\n');
}

function withFooter(source) {
    const block = new RegExp(`[ \\t]*${FOOTER_START}[\\s\\S]*?${FOOTER_END}\\r?\\n?`, 'u');
    const base = source.replace(block, '');
    const close = base.lastIndexOf('</main>');
    if (close < 0) return source;
    const lineStart = base.lastIndexOf('\n', close) + 1;
    const mainIndent = base.slice(lineStart, close).match(/^\s*/u)?.[0] || '';
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    const html = footerHtml(`${mainIndent}    `).split('\n').join(eol);
    return `${base.slice(0, lineStart)}${html}${eol}${base.slice(lineStart)}`;
}

let updated = 0;
for (const file of await htmlFiles(root)) {
    const relativePath = path.relative(root, file).split(path.sep).join('/');
    if (excluded.has(relativePath)) continue;
    const source = await readFile(file, 'utf8');
    if (!/<nav class="sidebar(?:"|\s)/u.test(source)) continue;
    const next = withFooter(source).replace(
        /(<nav class="sidebar[^>]*>[\s\S]*?<ul>)[\s\S]*?(<\/ul>)/u,
        (match, start, end) => {
            const lineStart = source.lastIndexOf('\n', source.indexOf(match)) + 1;
            const navIndent = source.slice(lineStart, source.indexOf(match)).match(/^\s*/u)?.[0] || '';
            return `${start}\n${menuHtml(relativePath, `${navIndent}        `)}\n${navIndent}    ${end}`;
        },
    );
    if (next !== source) {
        await writeFile(file, next);
        updated += 1;
    }
}

console.log(`Updated ${updated} public sidebars.`);
