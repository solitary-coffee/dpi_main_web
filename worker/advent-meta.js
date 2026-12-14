// アドベントカレンダーの記事ごとに、X・Discord などのリンク表示（タイトル・説明・画像）を変える。
// 記事の本文はブラウザで読み込むので、クローラーには同じ index.html しか見えない。記事の URL（?id=）に合わせて
// 先頭のメタタグだけを差し替える。ここに書いた記事だけが対象（書いていない ID は今までどおり）。
const ORIGIN = 'https://dpi-bot.com';
const DEFAULT_IMAGE = `${ORIGIN}/img/dpi.png`;
export const ADVENT_ARTICLES = Object.freeze({
  '20261201_main': Object.freeze({
    title: 'Discordへの高速配信と冗長性の両立化 | 防災アプリ開発 Advent Calendar 2026',
    description: 'DPI-Botで、自宅サーバーとAWSの東京・大阪を組み合わせ、防災情報をDiscordへ速く・止めずに・二重にせずに届けるための仕組みと、配信時間の実測。',
    image: `${ORIGIN}/img/advent2026_main_architecture.png`,
    card: 'summary_large_image',
  }),
  '20261202_sub': Object.freeze({
    title: 'LAN対応の積層灯が高すぎたので、Arduinoを使って自作してみた話 | 防災アプリ開発 Advent Calendar 2026',
    description: 'DPI-Botの状態や緊急地震速報を光で知らせる積層灯を、中古のPATLITEとArduino・リレーで自作した話。約1万9,000円でネットワークから操作できるようにしました。',
    image: `${ORIGIN}/img/advent2026_sub_og.png`,
    card: 'summary_large_image',
  }),
  '20251217': Object.freeze({
    title: 'AWSでやらかした話。 | 防災アプリ開発 Advent Calendar 2025',
    description: 'DPI-Botの運用中に、AWSで1日400ドルを請求された話。',
    image: DEFAULT_IMAGE,
    card: 'summary',
  }),
});

const escapeAttr = text => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function adventArticle(id) {
  return typeof id === 'string' && Object.hasOwn(ADVENT_ARTICLES, id) ? ADVENT_ARTICLES[id] : null;
}
export function renderAdventHead(html, id, article = adventArticle(id)) {
  if (!article) return html;
  const title = escapeAttr(article.title), description = escapeAttr(article.description), image = escapeAttr(article.image);
  const url = `${ORIGIN}/advent/?id=${encodeURIComponent(id)}`;
  const replaced = String(html)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(/<meta property="og:title"[^>]*>/, () => `<meta property="og:title" content="${title}">`)
    .replace(/<meta property="og:image"[^>]*>/, () => `<meta property="og:image" content="${image}">`)
    .replace(/<meta name="twitter:card"[^>]*>/, () => `<meta name="twitter:card" content="${article.card === 'summary_large_image' ? 'summary_large_image' : 'summary'}">`)
    .replace(/<meta property="twitter:image"[^>]*>/, () => `<meta property="twitter:image" content="${image}">`);
  const extra = [
    `<meta name="description" content="${description}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:url" content="${escapeAttr(url)}">`,
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${description}">`,
  ].join('\n    ');
  return replaced.replace('</head>', () => `    ${extra}\n</head>`);
}
export async function handleAdventMeta(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  if (!['/advent', '/advent/', '/advent/index.html'].includes(url.pathname)) return null;
  const id = url.searchParams.get('id');
  const article = adventArticle(id);
  if (!article) return null;
  const response = await env.ASSETS.fetch(request);
  if (!response.ok || !String(response.headers.get('content-type') || '').includes('text/html')) return response;
  const headers = new Headers(response.headers);
  headers.delete('content-length'); headers.delete('etag');
  headers.set('Cache-Control', 'public, max-age=300');
  const body = renderAdventHead(await response.text(), id, article);
  return new Response(request.method === 'HEAD' ? null : body, {status: 200, headers});
}
