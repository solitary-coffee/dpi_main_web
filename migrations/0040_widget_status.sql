-- iPhone ウィジェット用の公開ステータス: DPI-Bot 本体（dpi_code disco/cogs/widget_status.py）が
-- 1 分ごとに送る集計値（公開してよい数と短い説明だけ）を 1 行だけ保存する。公開は GET /api/w/<ランダム>.json。
CREATE TABLE IF NOT EXISTS widget_status (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    body TEXT NOT NULL,
    received_at REAL NOT NULL
);
