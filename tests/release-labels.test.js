import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('プランの応答に released が含まれ、比較表が release-labels.js を読む', async () => {
    const worker = await readFile(new URL('../worker/supporter.js', import.meta.url), 'utf8');
    const html = await readFile(new URL('../site/supporter/plans.html', import.meta.url), 'utf8');
    const script = await readFile(new URL('../site/supporter/release-labels.js', import.meta.url), 'utf8');
    assert.match(worker, /released:releaseOpen\(env\)/u);
    assert.match(html, /release-labels\.js/u);
    assert.match(html, /id="pending-note"/u);
    assert.doesNotMatch(script, /innerHTML/u);
    assert.match(script, /data\.released === true/u);
});

test('正式リリース: 人数の上限は外れ、β版の案内は同意の文言まで切り替わる', async () => {
    const billing = await readFile(new URL('../worker/supporter-billing.js', import.meta.url), 'utf8');
    const labels = await readFile(new URL('../site/supporter/release-labels.js', import.meta.url), 'utf8');
    const app = await readFile(new URL('../site/supporter/app.js', import.meta.url), 'utf8');
    const html = await readFile(new URL('../site/supporter/index.html', import.meta.url), 'utf8');
    assert.match(billing, /async function subscriberLimitReached\(env\)\{\s*if\(releaseOpen\(env\)\)return false;/u);
    assert.match(labels, /aside\.pre-release-notice/u);
    assert.match(html, /release-labels\.js/u);
    assert.match(app, /flags\.released===true\)applyReleasedConsent\(\)/u);
    assert.match(app, /legalConsent\.required=true|legalConsent\.type='checkbox';legalConsent\.id='legal-consent';legalConsent\.required=true/u);   // 同意のチェックは必須のまま
});

test('公開スイッチは静的な表示（トップ・状況・開発者・有料プラン各ページ）も data-release で切り替える', async () => {
    const script = await readFile(new URL('../site/release-switch.js', import.meta.url), 'utf8');
    assert.match(script, /\/api\/supporter\/plans/u);
    assert.match(script, /data-release="before"/u);
    assert.match(script, /data-release="after"/u);
    for (const file of ['../index.html', '../site/status/index.html', '../site/dever/index.html', '../site/supporter/index.html', '../site/supporter/plans.html']) {
        const html = await readFile(new URL(file, import.meta.url), 'utf8');
        assert.match(html, /<script src="\/site\/release-switch\.js"><\/script>/u, file);
        assert.match(html, /data-release="before"/u, file);
    }
});
