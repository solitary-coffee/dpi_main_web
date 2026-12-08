import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DELIVERY_CATALOG } from '../worker/delivery-catalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const excluded = new Set([
    'site/mail-admin/announce/index.html',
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
    'site/supporter-admin/stats.html',
    'site/supporter-admin/payments.html',
    'site/supporter-admin/custom-requests.html',
    'site/supporter/free/index.html',
    'site/dashboard/index.html',
    'site/cdn-admin/index.html',
    'site/access-admin/index.html',
    'site/patlite-admin/index.html',
]);
const expectedMenu = [
    ['/index.html', 'トップページ'],
    ['/site/status/index.html', 'お知らせ'],
    ['/site/info/index.html', '配信内容'],
    ['/site/about/index.html', 'コマンド'],
    ['/site/dever/index.html', '開発者紹介'],
    ['/site/survey/', '利用者アンケート'],
    ['/site/reuse/', '二次利用申請'],
    ['/site/supporter/plans.html', '有料プラン'],
    ['/site/dashboard/', 'ダッシュボード'],
    ['/site/invi/index.html', 'BOTを招待'],
    ['/terms/index.html', '利用規約等'],
    ['/site/supp/index.html', 'お問い合わせ'],
];

async function listHtmlFiles(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await listHtmlFiles(fullPath));
        else if (entry.isFile() && entry.name.endsWith('.html')) files.push(fullPath);
    }
    return files;
}

test('公開ページの左メニューは同じ項目と順序を使用する', async () => {
    let checked = 0;
    for (const file of await listHtmlFiles(root)) {
        const relativePath = path.relative(root, file).split(path.sep).join('/');
        if (excluded.has(relativePath)) continue;
        const html = await readFile(file, 'utf8');
        const sidebar = html.match(/<nav class="sidebar[^>]*>[\s\S]*?<ul>([\s\S]*?)<\/ul>/u)?.[1];
        if (!sidebar) continue;
        const links = [...sidebar.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/gu)]
            .map((match) => [match[1], match[2]]);
        assert.deepEqual(links, expectedMenu, relativePath);
        checked += 1;
    }
    assert.equal(checked, 64);
});

test('配信一覧と申請用カタログの状態が一致する', async () => {
    const html = await readFile(path.join(root, 'site/info/index.html'), 'utf8');
    const activeIds = ['大雨警戒レベル', '土砂警戒レベル', '高潮警戒レベル', '暴風、暴風雪警報・注意報', '波浪警報・注意報', '大雪警報・注意報', 'その他注意報', '気象防災速報', '線状降水帯', '顕著な大雪', '気象解説', '気象解説[潮位]'];
    const adjustingIds = ['時系列予想', '全国分通報'];
    const endedIds = ['気象警報_注意報', '気象情報_概況', '土砂災害警戒情報', '顕著な大雨', '気象特別警報報知', '潮位情報', '大雨危険度通知', '土砂災害危険度', '洪水害危険度', '浸水害危険度'];
    const statuses = Object.fromEntries(DELIVERY_CATALOG.map((item) => [item.id, item.status]));

    for (const id of activeIds) assert.equal(statuses[id], 'active', id);
    for (const id of adjustingIds) assert.equal(statuses[id], 'adjusting', id);
    for (const id of endedIds) assert.equal(statuses[id], 'ended', id);
    assert.doesNotMatch(html, /class="content-card is-disabled"/u);
    assert.equal((html.match(/class="content-card is-abolished"/gu) || []).length, 13);
    assert.doesNotMatch(html, /new_info/u);

    const endedDetail = await Promise.all(['kisyo_kei.html', 'kisyo_info.html', 'dosya.html', 'kent.html', 'tokub.html', 'tyoui.html', 'ooam.html', 'kikend.html'].map((name) =>
        readFile(path.join(root, 'site/info/deta', name), 'utf8')));
    for (const detail of endedDetail) {
        assert.match(detail, /この配信は終了しました/u);
        assert.match(detail, /移行先/u);
    }
    for (const destination of ['大雨に関する警戒レベル情報', '土砂災害に関する警戒レベル情報', '線状降水帯に関する情報', '気象解説情報（潮位）']) {
        assert.match(html, new RegExp(destination, 'u'), destination);
    }
    assert.doesNotMatch(html, /2026年出水期より配信電文が大幅に変更される予定です/u);

    const detailFiles = await listHtmlFiles(path.join(root, 'site/info/deta'));
    for (const file of detailFiles) {
        const detail = await readFile(file, 'utf8');
        assert.doesNotMatch(detail, /この配信は廃止される予定です/u, path.basename(file));
    }
});

test('トップページのクイックリンクはホバー時も暗色背景を保つ', async () => {
    const css = await readFile(path.join(root, 'style.css'), 'utf8');
    assert.match(css, /\.link-card:hover\s*\{[^}]*background-color:\s*#3f454b;/su);
    assert.doesNotMatch(css, /\.link-card:hover\s*\{[^}]*background-color:\s*#fff;/su);
});

test('共通レイアウトは動的viewportを使い、復元時にメニューの覆いを閉じる', async () => {
    const [css, menu] = await Promise.all([
        readFile(path.join(root, 'site/reuse/style.css'), 'utf8'),
        readFile(path.join(root, 'site-menu-a11y.js'), 'utf8'),
    ]);
    assert.match(css, /\.page-container\{height:auto;min-height:100vh;min-height:100dvh\}/u);
    assert.match(css, /\.main-content\{height:auto;[^}]*overflow:visible\}/u);
    assert.match(menu, /addEventListener\?\.\('pageshow', close\)/u);
    assert.match(menu, /matchMedia\?\.\('\(max-width: 768px\)'\)/u);
});



test('トップページにはアンケートの案内と回答導線を目立つ位置に表示する', async () => {
    const html = await readFile(path.join(root, 'index.html'), 'utf8');
    const css = await readFile(path.join(root, 'style.css'), 'utf8');
    assert.match(html, /<aside class="survey-callout" aria-labelledby="survey-callout-heading">/u);
    assert.match(html, /href="\/site\/survey\/">アンケートに回答する<\/a>/u);
    assert.ok(html.indexOf('class="survey-callout"') < html.indexOf('<h2>BOTについて</h2>'));
    assert.match(css, /\.survey-callout\s*\{/u);
    assert.match(css, /@media \(max-width: 768px\)\s*\{\s*\.survey-callout/u);
});
