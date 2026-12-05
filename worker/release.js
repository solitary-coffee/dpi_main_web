// 正式リリースのスイッチ（1 個）。wrangler.jsonc の vars の RELEASE_OPEN を "true" にすると、公開前に閉じていた機能がまとめて開く。
// 個別のスイッチ（SUPPORTER_ULTRA_PUBLIC など）は、開発・試験で単独で開けるために残す（どちらかが true なら開く）。
export const releaseOpen = (env) => String(env?.RELEASE_OPEN ?? '').trim().toLowerCase() === 'true';
export const flagOpen = (env, name) => releaseOpen(env) || String(env?.[name] ?? '').trim().toLowerCase() === 'true';

// 準備中の画像オプションは、RELEASE_OPEN では開かない。開発・試験では、雷だけ SUPPORTER_THUNDER_RADAR_ENABLED、他は SUPPORTER_PENDING_OPTIONS_OPEN で個別に開ける。
export const pendingOptionOpen = (env, id) => String(env?.[id === 'thunder-radar' ? 'SUPPORTER_THUNDER_RADAR_ENABLED' : 'SUPPORTER_PENDING_OPTIONS_OPEN'] ?? '').trim().toLowerCase() === 'true';
