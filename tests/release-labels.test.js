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
