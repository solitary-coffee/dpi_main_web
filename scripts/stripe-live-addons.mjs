// Stripe の本番に、Ultra と画像オプションの「料金」だけを追加する（既存の 4 料金・ポータル・Webhook には触れない）。
// 本番決済のスイッチは変えない。Worker の公開スイッチ（SUPPORTER_ULTRA_ENABLED など）も開かない。
//
//   node scripts/stripe-live-addons.mjs
//
// 1. 設定用のキー（sk_live_ または料金を作れる rk_live_）を入力する。画面には表示せず、保存もしない。
// 2. 作成する内容を表示し、「はい」と入力したときだけ作る。
//    - Ultra            月額 1,980 円（税込・月次）  lookup_key: dpi_supporter_ultra_monthly
//    - 画像オプション   月額 100 円（税込・月次）× 個数  lookup_key: dpi_supporter_image_option_monthly
//      （申し込む画像の合計金額 ÷ 100 を個数にする）
//    同じ lookup_key の料金が既にあれば、内容が同じ場合だけ再利用し、違えば止まる。
// 3. wrangler.jsonc の STRIPE_LIVE_PRICE_ULTRA・STRIPE_LIVE_PRICE_IMAGE_OPTION を書き込む（PR にしてマージするまで本番には反映されない）。
import { ask, askHidden, stripeClient, writeConfigValues } from './stripe-setup-lib.mjs';

export const ADDON_PRICES = Object.freeze([
 ['STRIPE_LIVE_PRICE_ULTRA', 'dpi_supporter_ultra_monthly', 'DPI-Bot Ultra プラン', 1980],
 ['STRIPE_LIVE_PRICE_IMAGE_OPTION', 'dpi_supporter_image_option_monthly', 'DPI-Bot 画像配信の追加オプション（100円単位）', 100],
]);

export async function ensureAddonPrices(stripe, log = console.log) {
 const ids = {};
 const query = new URLSearchParams(ADDON_PRICES.map(([, lookup]) => ['lookup_keys[]', lookup])).toString();
 const found = await stripe('GET', `prices?${query}&limit=20`);
 for (const [name, lookup, title, yen] of ADDON_PRICES) {
  const existing = (found.data || []).find(price => price.lookup_key === lookup && price.active);
  if (existing && (existing.unit_amount !== yen || existing.currency !== 'jpy' || existing.recurring?.interval !== 'month'
   || (existing.recurring?.interval_count ?? 1) !== 1 || existing.recurring?.usage_type !== 'licensed' || existing.tax_behavior !== 'inclusive')) {
   throw new Error(`${title} の料金（${existing.id}）の内容が想定と違います。Stripe で確認してください。`);
  }
  const price = existing || await stripe('POST', 'prices', {
   currency: 'jpy', unit_amount: String(yen), 'recurring[interval]': 'month', tax_behavior: 'inclusive',
   lookup_key: lookup, 'product_data[name]': title,
  });
  ids[name] = price.id;
  log(`${existing ? '既存' : '作成'}: ${title} 月額${yen}円 → ${price.id}`);
 }
 return ids;
}

async function main() {
 console.log('Stripe の本番に、Ultra と画像オプションの料金を追加します（既存の料金には触れません）。');
 const key = await askHidden('設定用のキー（sk_live_... / rk_live_...、保存しません）: ');
 if (!/^(?:sk|rk)_live_[A-Za-z0-9]+$/.test(key)) throw new Error('本番のキー（sk_live_ / rk_live_）を入力してください。');
 const stripe = stripeClient(key);
 const account = await stripe('GET', 'account').catch(() => null);
 if (account) console.log(`アカウント: ${account.settings?.dashboard?.display_name || account.id}（${account.country}・${account.default_currency}）`);
 console.log('作成する料金:');
 for (const [, lookup, title, yen] of ADDON_PRICES) console.log(` - ${title}  月額${yen}円（税込・月次）  ${lookup}`);
 if (await ask('よければ「はい」と入力してください: ') !== 'はい') throw new Error('中止しました（何も作っていません）。');
 const ids = await ensureAddonPrices(stripe);
 await writeConfigValues(ids);
 console.log('更新: wrangler.jsonc の STRIPE_LIVE_PRICE_ULTRA・STRIPE_LIVE_PRICE_IMAGE_OPTION');
 console.log('\n完了しました。wrangler.jsonc の変更を PR にしてマージするまで、本番には反映されません。公開スイッチは開いていません。');
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
 main().catch(error => { console.error(`\nエラー: ${error.message}`); process.exitCode = 1; });
}
