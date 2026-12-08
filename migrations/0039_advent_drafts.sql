-- アドベントカレンダーの公開前の下書き（管理者だけが /advent/?id=<id>&preview=1 で読む）。
-- サイトのリポジトリは公開なので、公開前の本文は Git に入れずここに置く（scripts/advent-draft.mjs で書く）。
CREATE TABLE IF NOT EXISTS advent_drafts (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
