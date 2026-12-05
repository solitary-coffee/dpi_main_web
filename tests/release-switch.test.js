import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseOpen, flagOpen } from '../worker/release.js';
import { ultraPublic, imageOptionsEnabled } from '../worker/supporter-billing.js';
import { thunderRadarEnabled, extraImageTypesEnabled } from '../worker/supporter-image-rules.js';

test('RELEASE_OPEN が閉じていれば、個別スイッチも閉じたまま', () => {
    const env = { RELEASE_OPEN: 'false', SUPPORTER_ULTRA_PUBLIC: 'false', SUPPORTER_IMAGE_OPTIONS_ENABLED: 'false', STRIPE_PRICE_IMAGE_OPTION: 'p' };
    assert.equal(releaseOpen(env), false);
    assert.equal(ultraPublic(env), false);
    assert.equal(imageOptionsEnabled(env), false);
    assert.equal(thunderRadarEnabled(env), false);
    assert.equal(extraImageTypesEnabled(env), false);
    assert.equal(releaseOpen({}), false);
});
test('RELEASE_OPEN=true で、Ultra・画像オプション・雷が 1 個のスイッチで開く（画像オプションは料金 ID も必要）', () => {
    const env = { RELEASE_OPEN: 'true', STRIPE_PRICE_IMAGE_OPTION: 'p' };
    assert.equal(ultraPublic(env), true);
    assert.equal(imageOptionsEnabled(env), true);
    assert.equal(imageOptionsEnabled({ RELEASE_OPEN: 'true' }), false);
    assert.equal(thunderRadarEnabled(env), false);   // 雷レーダーは準備中。RELEASE_OPEN では開かない
    assert.equal(extraImageTypesEnabled(env), true);
});
test('個別スイッチは単独でも開ける（試験用）', () => {
    assert.equal(flagOpen({ SUPPORTER_ULTRA_PUBLIC: 'true' }, 'SUPPORTER_ULTRA_PUBLIC'), true);
});

test('準備中の画像オプション（雷・アメダスなど）は、RELEASE_OPEN でも申し込めない', async () => {
    const { PENDING_OPTION_IDS, optionPending } = await import('../site/supporter/image-options.js');
    const { pendingOptionOpen } = await import('../worker/release.js');
    assert.deepEqual([...PENDING_OPTION_IDS].sort(), ['amedas', 'himawari', 'record-heavy-rain', 'thunder-radar', 'typhoon', 'upcoming-rain', 'volcano', 'weather-distribution']);
    assert.equal(optionPending('eew-map'), false);
    const env = { RELEASE_OPEN: 'true' };
    for (const id of PENDING_OPTION_IDS) assert.equal(pendingOptionOpen(env, id), false, id);
    assert.equal(pendingOptionOpen({ SUPPORTER_THUNDER_RADAR_ENABLED: 'true' }, 'thunder-radar'), true);
    assert.equal(pendingOptionOpen({ SUPPORTER_PENDING_OPTIONS_OPEN: 'true' }, 'amedas'), true);
});
