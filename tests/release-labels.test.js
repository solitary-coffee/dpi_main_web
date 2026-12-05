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
