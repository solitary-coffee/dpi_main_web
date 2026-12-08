// 公開前のアドベントカレンダーの記事を、管理者だけが読める下書き（D1 の advent_drafts）に置く。
// サイトのリポジトリは公開なので、公開日までは本文を Git に入れずにこれを使う。
// 読むときは /site/access-admin/ にログインしてから /advent/?id=<id>&preview=1。
//   node scripts/advent-draft.mjs put 20261201_main <下書きの .md>   … 置く・上書き
//   node scripts/advent-draft.mjs list                                 … 一覧
//   node scripts/advent-draft.mjs delete 20261201_main                 … 消す（公開したあとなど）
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { wrangler } from './stripe-setup-lib.mjs';

const DB = 'dpi-newsletter';
const [command, id, file] = process.argv.slice(2);
const fail = (message) => { console.error(message); process.exit(2); };
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;

function run(args) {
  const result = wrangler(['d1', 'execute', DB, '--remote', '--json', ...args]);
  if (result.status !== 0) { console.error((result.stderr || result.stdout || '').trim().slice(0, 800)); process.exit(1); }
  const text = result.stdout.slice(result.stdout.indexOf('['));
  return JSON.parse(text)[0]?.results || [];
}

if (command === 'list') {
  console.table(run(['--command', '"SELECT id, updated_at, length(body) AS size FROM advent_drafts ORDER BY id"']));
} else if (command === 'put' || command === 'delete') {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id || '')) fail('記事の ID が正しくありません。');
  let sql;
  if (command === 'put') {
    if (!file) fail('下書きのファイルを指定してください。');
    const body = readFileSync(file, 'utf8').replace(/^﻿/, '');
    if (!body.trim()) fail('下書きが空です。');
    sql = `INSERT INTO advent_drafts (id, body, updated_at) VALUES (${quote(id)}, ${quote(body)}, ${quote(new Date().toISOString())})
ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at;`;
  } else {
    sql = `DELETE FROM advent_drafts WHERE id = ${quote(id)};`;
  }
  // 本文は長く改行も含むので、コマンドの引数ではなく一時ファイルで渡す
  const dir = mkdtempSync(path.join(tmpdir(), 'advent-draft-'));
  try {
    const sqlFile = path.join(dir, 'draft.sql');
    writeFileSync(sqlFile, sql, 'utf8');
    run(['--file', `"${sqlFile}"`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(command === 'put' ? `下書きを置きました：/advent/?id=${id}&preview=1` : `下書きを消しました：${id}`);
} else {
  fail('使い方: node scripts/advent-draft.mjs put <id> <file> | list | delete <id>');
}
