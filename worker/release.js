// 正式リリースのスイッチ（1 個）。wrangler.jsonc の vars の RELEASE_OPEN を "true" にすると、公開前に閉じていた機能がまとめて開く。
// 個別のスイッチ（SUPPORTER_ULTRA_PUBLIC など）は、開発・試験で単独で開けるために残す（どちらかが true なら開く）。
export const releaseOpen = (env) => String(env?.RELEASE_OPEN ?? '').trim().toLowerCase() === 'true';
export const flagOpen = (env, name) => releaseOpen(env) || String(env?.[name] ?? '').trim().toLowerCase() === 'true';
