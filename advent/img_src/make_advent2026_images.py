# ==============================================================
# ファイル: advent/img_src/make_advent2026_images.py
# 役割: 防災アドカレ 2026 の 2 記事（20261201_main.md・20261202_sub.md）の図とグラフを作る。
#   見た目はサイトの運用構成の図（site/infre/img/aws_new.png・draw.io）に合わせる：
#   白地・細い黒枠・自宅鯖／AWS の枠・東京／大阪の水色の点線枠・緑／青／赤の矢印・利用者の人形。
#   SVG を HTML に入れて、Edge（画面なし）で PNG に書き出す（2 倍の解像度）。
# 使い方: py -3.11 advent/img_src/make_advent2026_images.py [名前 ...]   → img/advent2026_*.png
# ==============================================================
from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "img"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
FONT = "Meiryo, 'Yu Gothic', 'Noto Sans JP', sans-serif"

GREEN, BLUE, RED, TEAL, NAVY = "#5a9e2f", "#6c8ebf", "#c00000", "#00a4a6", "#232f3e"
LAMP = {"赤": "#e53935", "黄": "#ffc107", "緑": "#43a047", "青": "#1e88e5", "白": "#f5f5f5"}
MARK = {GREEN: "g", BLUE: "b", RED: "r"}


# ---------- 部品 ----------
def text(x, y, s, fs=13, bold=False, anchor="middle", color="#000"):
    lines = str(s).split("\n")
    top = y - (len(lines) - 1) * fs * 0.62
    spans = "".join(f'<tspan x="{x}" y="{top + i * fs * 1.25:.1f}">{escape(l)}</tspan>' for i, l in enumerate(lines))
    w = "bold" if bold else "normal"
    return (f'<text font-size="{fs}" font-weight="{w}" text-anchor="{anchor}" dominant-baseline="middle" '
            f'fill="{color}">{spans}</text>')


def box(x, y, w, h, s="", fs=13, bold=False, fill="#fff", stroke="#000", dash=None, rx=0, color="#000"):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}"{d}/>'
            + (text(x + w / 2, y + h / 2, s, fs, bold, color=color) if s else ""))


def group(x, y, w, h, title):
    """draw.io の「自宅鯖」の枠（上に見出しの帯）"""
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#fff" stroke="#000"/>'
            f'<line x1="{x}" y1="{y + 22}" x2="{x + w}" y2="{y + 22}" stroke="#000"/>'
            + text(x + 4, y + 11, title, 12, True, anchor="start"))


def aws_group(x, y, w, h):
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="none" stroke="{NAVY}"/>'
            f'<rect x="{x}" y="{y}" width="26" height="26" fill="{NAVY}"/>'
            + text(x + 13, y + 10, "aws", 10, True, color="#fff")
            + f'<path d="M{x + 6} {y + 18} q7 4 14 0" stroke="#ff9900" stroke-width="1.6" fill="none"/>'
            + text(x + 32, y + 13, "AWS", 12, anchor="start"))


def region(x, y, w, h, label):
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="none" stroke="{TEAL}" stroke-dasharray="4 3"/>'
            f'<rect x="{x}" y="{y}" width="24" height="24" fill="{TEAL}"/>'
            f'<path d="M{x + 8} {y + 19} V{y + 5} h9 l-2 3 l2 3 h-9" stroke="#fff" stroke-width="1.4" fill="none"/>'
            + text(x + 30, y + 12, label, 12, anchor="start", color="#147eba"))


def arrow(points, color=GREEN, dash=None, width=1.3):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    pts = " ".join(f"{px},{py}" for px, py in points)
    return (f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="{width}"{d} '
            f'marker-end="url(#a{MARK.get(color, "k")})"/>')


def curve(p0, c1, c2, p1, color=RED, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (f'<path d="M{p0[0]} {p0[1]} C{c1[0]} {c1[1]} {c2[0]} {c2[1]} {p1[0]} {p1[1]}" fill="none" '
            f'stroke="{color}" stroke-width="1.2"{d} marker-end="url(#a{MARK.get(color, "k")})"/>')


def person(cx, y, label="利用者"):
    return (f'<circle cx="{cx}" cy="{y + 9}" r="9" fill="#fff" stroke="#000"/>'
            f'<path d="M{cx} {y + 18} V{y + 48} M{cx - 20} {y + 28} H{cx + 20} M{cx} {y + 48} L{cx - 18} {y + 72} '
            f'M{cx} {y + 48} L{cx + 18} {y + 72}" stroke="#000" fill="none"/>' + text(cx, y + 86, label, 12))


def legend(x, y, items):
    out = []
    for i, (color, label, dash) in enumerate(items):
        yy = y + i * 22
        out.append(arrow([(x, yy), (x + 46, yy)], color, dash))
        out.append(text(x + 56, yy, label, 12, anchor="start"))
    return "".join(out)


def lambda_stack(x, y, w, h, title, last, with_icon=False):
    """元の図の「津波配信／配信1…配信10」の枠"""
    cx = x + w / 2
    return (group(x, y, w, h, "")
            + (icon(x + 3, y + 2, "lambda", 18) if with_icon else "")
            + text(cx + (8 if with_icon else 0), y + 11, title, 12, True)
            + box(cx - 36, y + 36, 72, 30, "配信1", 12)
            + f'<line x1="{cx}" y1="{y + 70}" x2="{cx}" y2="{y + h - 50}" stroke="#000" stroke-width="2" stroke-dasharray="2 5"/>'
            + box(cx - 36, y + h - 44, 72, 30, last, 12))


def tower(cx, y, on: dict, scale=1.0, order=("赤", "黄", "緑", "青", "白")):
    """積層灯。on = {色: "on" | "flash"}。点滅は点線の枠で表す。"""
    w, h = 46 * scale, 26 * scale
    out = []
    for i, name in enumerate(order):
        yy = y + i * (h + 2 * scale)
        mode = on.get(name)
        fill = LAMP[name] if mode else "#d9d9d9"
        if mode == "flash":   # 点滅：左右に光の線（隣のランプにかぶらない）
            ray = LAMP[name] if name != "白" else "#9e9e9e"
            my = yy + h / 2
            for side in (-1, 1):
                x1 = cx + side * (w / 2 + 5 * scale)
                x2 = cx + side * (w / 2 + 15 * scale)
                for dy in (-9, 0, 9):
                    out.append(f'<line x1="{x1}" y1="{my + dy * scale * 0.5}" x2="{x2}" y2="{my + dy * scale}" '
                               f'stroke="{ray}" stroke-width="{2.4 * scale}" stroke-linecap="round"/>')
        op = "1" if mode else "0.55"
        out.append(f'<rect x="{cx - w / 2}" y="{yy}" width="{w}" height="{h}" rx="{4 * scale}" fill="{fill}" '
                   f'stroke="#555" opacity="{op}"/>')
    base_y = y + len(order) * (h + 2 * scale)
    out.append(f'<rect x="{cx - w / 2 - 3 * scale}" y="{base_y}" width="{w + 6 * scale}" height="{12 * scale}" fill="#9e9e9e" stroke="#555"/>')
    out.append(f'<rect x="{cx - 4 * scale}" y="{base_y + 12 * scale}" width="{8 * scale}" height="{22 * scale}" fill="#bdbdbd" stroke="#555"/>')
    return "".join(out)


def svg(w, h, body):
    marks = "".join(
        f'<marker id="a{k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
        f'<path d="M0 0 L10 5 L0 10 z" fill="{c}"/></marker>'
        for k, c in (("g", GREEN), ("b", BLUE), ("r", RED), ("k", "#000")))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
            f'font-family="{FONT}"><defs>{marks}</defs><rect width="{w}" height="{h}" fill="#fff"/>{body}</svg>')


# ---------- 1 枠目（高速配信と冗長性） ----------
def main_architecture():
    # 2026-12-07 から記事の構成図はサイトの運用構成図（site/infre/img/aws_new2.png）を使う。この関数は以前の簡略図。
    b = [box(100, 30, 1000, 54, "DM-D.S.S様　または　気象庁XML（上流の防災情報）", 18)]
    b.append(group(100, 120, 1000, 140, "自宅鯖"))
    b += [box(160, 175, 200, 56, "受信・XML解析", 13), box(500, 175, 200, 56, "Discord用データの生成", 13),
          box(850, 175, 180, 56, "配信監視", 13)]
    b.append(aws_group(100, 300, 1000, 560))
    for rx, name, title, last in ((120, "東京（主に地震・津波）", "地震・津波配信", "配信16"),
                                  (620, "大阪（主に気象・火山）", "気象・火山配信", "配信10")):
        b.append(region(rx, 340, 460, 480, name))
        b += [box(rx + 20, 380, 160, 50, "予備の受信\n（EC2）", 12), box(rx + 250, 380, 180, 50, "受付API", 13),
              box(rx + 20, 480, 180, 50, "受付データの保存\n（バックアップ用）", 12),
              box(rx + 250, 480, 180, 56, "配信する系統を\n1つに決める", 12)]
        b.append(lambda_stack(rx + 60, 600, 150, 190, title, last))
        b.append(lambda_stack(rx + 250, 600, 150, 190, "バックアップ用", "配信10"))
        # 通常（緑）：受付 → 決める → 配信
        b.append(arrow([(rx + 340, 430), (rx + 340, 480)]))
        b.append(arrow([(rx + 300, 536), (rx + 300, 565), (rx + 135, 565), (rx + 135, 600)]))
        # バックアップ（青）：予備の受信 → 受付、受付 → 保存、保存 → 決める、決める → バックアップ用
        b.append(arrow([(rx + 180, 405), (rx + 250, 405)], BLUE))
        b.append(arrow([(rx + 100, 430), (rx + 100, 480)], BLUE, "5 3"))
        b.append(arrow([(rx + 200, 508), (rx + 250, 508)], BLUE, "5 3"))
        b.append(arrow([(rx + 380, 536), (rx + 380, 580), (rx + 325, 580), (rx + 325, 600)], BLUE))
        # 配信 → 利用者（緑）
        b.append(curve((rx + 135, 790), (rx + 135, 850), (590, 830), (595, 885), GREEN))
        b.append(curve((rx + 325, 790), (rx + 325, 840), (600, 845), (603, 885), GREEN))
    # 状態の報告（赤）：配信 → 配信監視
    b.append(arrow([(520, 700), (600, 700), (600, 268), (900, 268), (900, 231)], RED))
    b.append(arrow([(1020, 700), (1062, 700), (1062, 268), (985, 268), (985, 231)], RED))
    # 上流 → 自宅（緑）・予備（青）
    b.append(arrow([(260, 84), (260, 175)]))
    b.append(arrow([(940, 84), (940, 175)]))
    b.append(arrow([(360, 203), (500, 203)]))
    b.append(arrow([(700, 203), (850, 203)], RED))
    b.append(arrow([(560, 231), (560, 285), (460, 285), (460, 380)]))
    b.append(arrow([(640, 231), (640, 285), (960, 285), (960, 380)]))
    b.append(arrow([(120, 84), (120, 100), (88, 100), (88, 370), (220, 370), (220, 380)], BLUE))
    b.append(arrow([(1080, 84), (1080, 100), (1112, 100), (1112, 370), (720, 370), (720, 380)], BLUE))
    # 東京と大阪の相互バックアップ
    b.append(f'<polyline points="530,538 530,553 890,553 890,538" fill="none" stroke="{BLUE}" stroke-width="1.3" '
             f'stroke-dasharray="2 3" marker-start="url(#ab)" marker-end="url(#ab)"/>')
    b.append(text(710, 542, "東京⇔大阪の相互バックアップ", 11, color="#3d5f8f"))
    b.append(person(600, 885, "利用者（Discord）"))
    b.append(legend(820, 895, [(GREEN, "通常の流れ", None), (BLUE, "障害時・バックアップ", None),
                               (RED, "状態の報告（監視）", None)]))
    return svg(1200, 990, "".join(b))


def main_dedup():
    b = [text(600, 30, "同じ情報が複数の経路から届いても、配信するのは1つの系統だけ", 18, True)]
    for name, y in (("自宅サーバー経由", 90), ("東京の予備の受信", 200), ("大阪の予備の受信", 310)):
        b.append(box(40, y, 190, 56, name, 14))
        b.append(arrow([(230, y + 28), (290, y + 28), (290, 228), (330, 228)]))
    b.append(box(330, 190, 190, 76, "同じ情報として\nまとめる", 14))
    b.append(arrow([(520, 228), (585, 228)]))
    b.append('<polygon points="690,150 795,228 690,306 585,228" fill="#fff" stroke="#000"/>')
    b.append(text(690, 228, "配信する権利を\n取れた？", 14))
    b.append(arrow([(795, 228), (850, 228)]))
    b.append(text(822, 214, "はい", 12, color=GREEN))
    b.append(box(850, 190, 170, 76, "配信Lambdaへ\n振り分け", 14))
    b.append(arrow([(1020, 228), (1085, 228)]))
    b.append(person(1120, 185, "Discord"))
    b.append(arrow([(690, 306), (690, 360)], RED))
    b.append(text(705, 333, "いいえ", 12, anchor="start", color=RED))
    b.append(box(600, 360, 180, 50, "待機（送らない）", 14, stroke=RED))
    b.append(box(240, 440, 780, 58, "ポイント：Webhook 1件ごとではなく、配信Lambdaへ振り分ける「前」に1回だけ決める", 14,
                 fill="#f4f8fc", stroke=BLUE))
    return svg(1200, 530, "".join(b))


def main_latency():
    # 2026-12-08 に直近 7 日（12-01〜12-08）の配信の記録（AWS が受け付けてから全配信先へ送り終わるまで）を集計。
    # 遅い配信先を除く＝Discord への 1 回の送信に 1.5 秒以上かかった配信先を含む配信処理を除いた値。
    rows = [("緊急地震速報", 1.6, 3.5, 6.1, 8.4), ("地震情報", 1.7, 3.8, 5.3, 8.4), ("気象情報", 1.4, 3.1, 4.2, 8.2),
            ("火山情報", 1.5, 3.7, 5.0, 9.3), ("その他（お知らせなど）", 1.1, 2.8, 4.0, 8.2)]
    x0, y0, scale = 230, 80, 88   # 1 秒 = 88px
    b = [text(600, 30, "AWSが受け付けてからすべての配信先へ送り終わるまで（直近7日間）", 18, True)]
    bottom = y0 + len(rows) * 70
    for s in range(0, 11):
        x = x0 + s * scale
        b.append(f'<line x1="{x}" y1="{y0 - 6}" x2="{x}" y2="{bottom}" stroke="#e5e5e5"/>')
        b.append(text(x, bottom + 16, f"{s}秒", 12, color="#555"))
    for i, (name, fast, p50, p95, mx) in enumerate(rows):
        y = y0 + i * 70
        b.append(text(x0 - 14, y + 25, name, 14, anchor="end"))
        b.append(f'<rect x="{x0}" y="{y + 8}" width="{p95 * scale}" height="34" fill="#cfe2f3" stroke="{BLUE}"/>')
        b.append(f'<rect x="{x0}" y="{y + 8}" width="{p50 * scale}" height="34" fill="#8fb8de"/>')
        b.append(f'<rect x="{x0}" y="{y + 8}" width="{fast * scale}" height="34" fill="{GREEN}"/>')
        b.append(text(x0 + fast * scale - 5, y + 25, f"{fast:.1f}", 12, True, anchor="end", color="#fff"))
        b.append(text(x0 + p50 * scale - 5, y + 25, f"{p50:.1f}", 12, True, anchor="end"))
        b.append(text(x0 + p95 * scale + 6, y + 25, f"95% {p95:.1f}", 12, anchor="start", color="#3d5f8f"))
        b.append(f'<line x1="{x0 + mx * scale}" y1="{y + 2}" x2="{x0 + mx * scale}" y2="{y + 48}" stroke="{RED}" stroke-width="3"/>')
        b.append(text(x0 + mx * scale + 8, y + 25, f"最大 {mx:.1f}", 12, anchor="start", color=RED))
    ly = bottom + 46
    b.append(f'<rect x="{x0 - 120}" y="{ly - 8}" width="22" height="16" fill="{GREEN}"/>'
             + text(x0 - 92, ly, "遅い配信先を除く（中央値）", 12, anchor="start"))
    b.append(f'<rect x="{x0 + 130}" y="{ly - 8}" width="22" height="16" fill="#8fb8de"/>'
             + text(x0 + 158, ly, "すべて含む（中央値）", 12, anchor="start"))
    b.append(f'<rect x="{x0 + 330}" y="{ly - 8}" width="22" height="16" fill="#cfe2f3" stroke="{BLUE}"/>'
             + text(x0 + 358, ly, "95%（すべて含む）", 12, anchor="start"))
    b.append(f'<line x1="{x0 + 490}" y1="{ly - 9}" x2="{x0 + 490}" y2="{ly + 9}" stroke="{RED}" stroke-width="3"/>'
             + text(x0 + 500, ly, "最大", 12, anchor="start"))
    b.append(text(600, ly + 30, "※遅い配信先＝Discordへの1回の送信に1.5秒以上かかった配信先。利用者の画面に表示されるまでの時間ではありません。",
                  12, color="#555"))
    return svg(1200, ly + 56, "".join(b))


def main_image_lambda():
    b = [text(600, 30, "画像の配信：地図を描く場所をAWS Lambdaへ", 18, True)]
    b.append(text(60, 75, "以前", 15, True, anchor="start"))
    b.append(group(60, 90, 700, 110, "自宅鯖"))
    b += [box(80, 135, 150, 50, "電文を受信", 13), box(290, 135, 200, 50, "地図を描く（重い）", 13, stroke=RED),
          box(550, 135, 190, 50, "自宅から画像を送る", 13)]
    b += [arrow([(230, 160), (290, 160)]), arrow([(490, 160), (550, 160)]), arrow([(740, 160), (845, 160)])]
    b.append(person(880, 112, "Discord"))
    b.append(text(60, 245, "現在", 15, True, anchor="start"))
    b.append(group(60, 300, 230, 100, "自宅鯖"))
    b.append(box(80, 335, 150, 50, "電文を受信", 13))
    b.append(aws_group(330, 300, 430, 140))
    b.append(text(745, 313, "東京で描く（大阪は予備）", 11, anchor="end", color="#555"))
    b += [box(350, 345, 170, 50, "Lambdaで\n地図を描く", 13), box(570, 345, 170, 50, "画像の置き場所へ\n直接保存", 12)]
    b += [arrow([(230, 360), (350, 360)]), arrow([(520, 370), (570, 370)])]
    b.append(arrow([(655, 395), (655, 420), (155, 420), (155, 385)], GREEN, "5 3"))
    b.append(text(450, 408, "自宅へは「どこに置いたか」だけ返す", 12, color="#3a6e1c"))
    b.append(arrow([(175, 300), (175, 270), (880, 270), (880, 300)], GREEN))
    b.append(text(520, 258, "自宅からは画像のURLだけを送る", 12, color="#3a6e1c"))
    b.append(person(880, 305, "Discord"))
    b.append(box(60, 460, 700, 36, "Lambdaに何かあったときは、今までどおり自宅で描いて送る（予備の経路）", 13, stroke=BLUE, dash="5 3"))
    b.append(text(1060, 75, "津波の図\n最初の画像を送るまで", 14, True))
    top, base = 140, 470
    for x, sec, lab, col in ((1000, 23.0, "約23秒", "#bdbdbd"), (1120, 1.7, "約1.7秒", GREEN)):
        h = (base - top) * sec / 23.0
        b.append(f'<rect x="{x - 35}" y="{base - h}" width="70" height="{h}" fill="{col}"/>')
        b.append(text(x, base - h - 14, lab, 14, True))
    b.append(f'<line x1="950" y1="{base}" x2="1170" y2="{base}" stroke="#000"/>')
    b.append(text(1000, base + 16, "以前", 13) + text(1120, base + 16, "現在", 13))
    return svg(1200, 515, "".join(b))


GREY = "#9e9e9e"
ICONS = {"lambda": ("#ED7100", "λ", 15), "ec2": ("#ED7100", "EC2", 8), "api": ("#E7157B", "API", 8),
         "sqs": ("#E7157B", "SQS", 8), "ddb": ("#C925D1", "DB", 9)}


def icon(x, y, kind, size=22, faded=False):
    """AWS のアイコンの色に合わせた小さな印（λ=Lambda、EC2、API=API Gateway、SQS、DB=DynamoDB）"""
    color, glyph, fs = ICONS[kind]
    op = ' opacity="0.4"' if faded else ""
    return (f'<g{op}><rect x="{x}" y="{y}" width="{size}" height="{size}" rx="3" fill="{color}"/>'
            + text(x + size / 2, y + size / 2 + 0.5, glyph, fs * size / 22, True, color="#fff") + "</g>")


def ibox(x, y, w, h, s, kind, fs=13, faded=False, **kw):
    """左にアイコンを付けた箱。文字はアイコンの分だけ右へずらす。"""
    out = box(x, y, w, h, "", fs, **kw)
    out += icon(x + 8, y + h / 2 - 11, kind, faded=faded)
    return out + text(x + w / 2 + 14, y + h / 2, s, fs, color=kw.get("color", "#000"))


def _cross(cx, cy, r=16):
    return (f'<line x1="{cx - r}" y1="{cy - r}" x2="{cx + r}" y2="{cy + r}" stroke="{RED}" stroke-width="5"/>'
            f'<line x1="{cx - r}" y1="{cy + r}" x2="{cx + r}" y2="{cy - r}" stroke="{RED}" stroke-width="5"/>')


def _regions(y, *, tokyo="primary", osaka="standby", stack_tokyo=("配信Lambda", "配信16"), with_store=True,
             osaka_note="東京が権利を取っていれば送らない"):
    """AWS の枠と東京・大阪の 2 列（受付API → 権利 → 配信Lambda）。y は AWS の枠の上端。
    tokyo / osaka: "primary"（すぐ権利を取る）/ "standby"（3 秒待って空いていれば）/ "takeover"（代わりに配信）/ "down"
    戻り値: (SVG, 東京の配信の下端 (x, y), 大阪の配信の下端 (x, y), 受付APIの上端 [東京, 大阪])"""
    b = [aws_group(10, y, 1180, 500)]
    cols = {}
    for rx, name, state in ((30, "東京", tokyo), (730, "大阪", osaka)):
        label = {"primary": f"{name}（主担当）", "standby": f"{name}（予備）", "takeover": f"{name}（代わりに配信）",
                 "down": f"{name}（停止）"}[state]
        b.append(region(rx, y + 30, 440, 450, name))
        b.append(text(rx + 430, y + 42, label[len(name):].strip("（）"), 12, anchor="end", color="#147eba"))
        down = state == "down"
        ink = GREY if down else "#000"
        cx = rx + 130
        b.append(ibox(cx - 100, y + 65, 200, 46, "受付API", "api", 14, faded=down, stroke=ink, color=ink))
        if state == "primary" or down:
            mid = ibox(cx - 100, y + 150, 200, 56, "主担当：すぐに\n配信する権利を取る", "ddb", 12, faded=down, stroke=ink, color=ink)
            col, dash = (GREY if down else GREEN), None
        elif state == "standby":
            mid = ibox(cx - 100, y + 150, 200, 56, "予備：3秒待ってから\n権利が空いていれば配信", "ddb", 11, stroke=BLUE,
                       dash="5 3", color="#3d5f8f")
            col, dash = BLUE, "5 3"
        else:
            mid = ibox(cx - 100, y + 150, 200, 56, "3秒待つ → 権利が\n空いていれば取って配信", "ddb", 11, stroke=BLUE)
            col, dash = BLUE, None
        b.append(mid)
        title, last = stack_tokyo if rx == 30 and state != "standby" else ("バックアップ用", "配信10")
        b.append(lambda_stack(cx - 75, y + 260, 150, 140, title, last, with_icon=True))
        b.append(arrow([(cx, y + 111), (cx, y + 150)], col))
        b.append(arrow([(cx, y + 206), (cx, y + 260)], col, dash))
        if with_store and not down:
            b.append(ibox(rx + 270, y + 150, 155, 72, "受付データの保存\n（SQS・S3）\n失敗時はここから", "sqs", 11,
                          stroke="#555", dash="3 3", color="#333"))
            b.append(arrow([(cx + 100, y + 88), (rx + 347, y + 88), (rx + 347, y + 150)], "#555", "3 3"))
            b.append(arrow([(rx + 270, y + 200), (cx + 100, y + 200)], "#555", "3 3"))
        if state == "standby" and osaka_note:
            b.append(text(cx, y + 425, osaka_note, 12, color="#555"))
        if down:
            b.append(f'<rect x="{rx + 1}" y="{y + 56}" width="438" height="423" fill="#fff" opacity="0.5"/>')
            b.append(_cross(rx + 400, y + 70))
        cols[rx] = (cx, y + 400)
    b.append(ibox(480, y + 170, 240, 64, "配信する権利\n（東京・大阪で共通）\n取れるのは1つの系統だけ", "ddb", 11,
                  fill="#f4f8fc", stroke=BLUE, rx=6))
    b.append(f'<line x1="470" y1="{y + 202}" x2="480" y2="{y + 202}" stroke="{BLUE}" stroke-dasharray="2 3"/>')
    b.append(f'<line x1="720" y1="{y + 202}" x2="730" y2="{y + 202}" stroke="{BLUE}" stroke-dasharray="2 3"/>')
    return "".join(b), cols[30], cols[730], [(160, y + 65), (860, y + 65)]


def _to_both(src_x, src_y, tops, y_bus, color, label, dash=None):
    (tx, ty), (ox, oy) = tops
    return (arrow([(src_x, src_y), (src_x, y_bus), (tx, y_bus), (tx, ty)], color, dash)
            + arrow([(src_x, y_bus), (ox, y_bus), (ox, oy)], color, dash)
            + text(src_x - 20, y_bus - 12, label, 12, anchor="end",
                   color="#3a6e1c" if color == GREEN else "#3d5f8f"))


def _icon_legend(x, y):
    items = (("lambda", "Lambda"), ("ec2", "EC2"), ("api", "API Gateway"), ("sqs", "SQS"), ("ddb", "DynamoDB"))
    out = []
    xx = x
    for kind, lab in items:
        out.append(icon(xx, y - 9, kind, 18) + text(xx + 24, y, lab, 12, anchor="start"))
        xx += 24 + len(lab) * 7 + 18
    return "".join(out)


def _notes(y, lines):
    return "".join(text(50, y + i * 24, n, 13, anchor="start") for i, n in enumerate(lines))


def main_flow_normal():
    b = [text(600, 26, "通常時の配信の流れ（地震・津波の例）", 18, True)]
    b.append(box(300, 50, 600, 44, "DM-D.S.S様　または　気象庁XML", 15))
    b.append(group(300, 120, 600, 100, "自宅鯖"))
    b += [box(330, 156, 240, 46, "受信・XML解析", 13), box(630, 156, 240, 46, "Discord用データの生成", 13)]
    b += [arrow([(600, 94), (600, 120)]), arrow([(570, 179), (630, 179)])]
    reg, tk, osk, tops = _regions(290)
    b.append(reg)
    b.append(_to_both(750, 202, tops, 262, GREEN, "同じデータを東京・大阪へ同時に送る"))
    b.append(arrow([(tk[0], tk[1]), (tk[0], 830), (575, 830)]))
    b.append(person(600, 800, "Discord"))
    b.append(legend(830, 820, [(GREEN, "速い経路（通常）", None), (BLUE, "予備（待機）", "5 3"),
                               ("#555", "保存しておいたデータ", "3 3")]))
    b.append(_icon_legend(660, 893))
    b.append(_notes(915, ["・受付APIは、配信Lambdaをすぐに起動する（速い経路）のと同時に、同じデータを保存する。",
                          "・直接の起動に失敗しても、保存したデータから配信をやり直す。",
                          "・気象・火山の情報では、大阪が主担当・東京が予備になる。"]))
    return svg(1200, 990, "".join(b))


def main_flow_region_down():
    b = [text(600, 26, "東京が止まったとき（別リージョンから配信）", 18, True)]
    b.append(group(300, 50, 600, 90, "自宅鯖"))
    b.append(box(450, 84, 300, 44, "Discord用データの生成", 13))
    reg, tk, osk, tops = _regions(210, tokyo="down", osaka="takeover", with_store=False)
    b.append(reg)
    (tx, ty), (ox, oy) = tops
    b.append(arrow([(600, 128), (600, 175), (tx, 175), (tx, ty)], GREY, "5 3"))
    b.append(arrow([(600, 175), (ox, 175), (ox, oy)], GREEN))
    b.append(text(580, 163, "いつもどおり両方へ送る", 12, anchor="end", color="#3a6e1c"))
    b.append(arrow([(osk[0], osk[1]), (osk[0], 750), (625, 750)], BLUE))
    b.append(person(600, 720, "Discord"))
    b.append(_icon_legend(660, 800))
    b.append(_notes(835, ["・東京が動いているときは東京が先に権利を取るので、大阪は送らない（二重配信にならない）。",
                          "・東京が止まっていると権利が空いたままなので、3秒後に大阪が権利を取って配信する。",
                          "・止まったかどうかの判断を待たず、1通ごとに「空いていれば代わりに送る」ので、止まった直後の情報から届く。",
                          "・大阪が止まったとき（気象・火山）も同じで、東京が代わりに配信する。"]))
    return svg(1200, 940, "".join(b))


def main_flow_home_down():
    b = [text(600, 26, "自宅サーバーが止まったとき（予備のEC2が受信してAWS経由で配信）", 18, True)]
    b.append(box(300, 50, 600, 44, "DM-D.S.S様　または　気象庁XML", 15))
    b.append(group(40, 118, 240, 76, "自宅鯖"))
    b.append(box(60, 150, 200, 36, "受信・解析（停止中）", 12, stroke=GREY, color=GREY))
    b.append(_cross(258, 132, 12))
    b.append(arrow([(330, 94), (330, 106), (160, 106), (160, 118)], GREY, "5 3"))
    # 予備の受信（EC2 4 台）
    b.append(box(330, 120, 840, 112, "", stroke=BLUE))
    b.append(text(340, 134, "予備の受信（EC2）　いつも自宅とは別に受信している", 12, True, anchor="start", color="#3d5f8f"))
    for k, (lab, dash) in enumerate((("東京：地震・津波\n（いつも稼働）", None), ("東京：気象・火山\n（待機→起動）", "5 3"),
                                     ("大阪：気象・火山\n（いつも稼働）", None), ("大阪：地震・津波\n（待機→起動）", "5 3"))):
        b.append(ibox(345 + k * 205, 150, 190, 66, lab, "ec2", 12, stroke=BLUE, dash=dash))
    b.append(arrow([(750, 94), (750, 120)], BLUE))
    reg, tk, osk, tops = _regions(290, stack_tokyo=("バックアップ用", "配信10"), with_store=False,
                                  osaka_note="東京が権利を取っていれば送らない")
    reg = reg.replace(f'stroke="{GREEN}"', f'stroke="{BLUE}"').replace("url(#ag)", "url(#ab)")
    b.append(reg)
    b.append(_to_both(750, 232, tops, 262, BLUE, "自宅と同じく東京・大阪の両方へ送る"))
    b.append(arrow([(tk[0], tk[1]), (tk[0], 830), (575, 830)], BLUE))
    b.append(person(600, 800, "Discord"))
    b.append(_icon_legend(660, 893))
    b.append(_notes(915, ["① 予備は、自宅から届いた情報は送らず、自宅から届かなかった情報だけを数秒遅れで受付APIへ送る。",
                          "② 自宅は30秒ごとに状態を東京・大阪へ送る。異常が続くと、待機中の予備（点線）も起動して4台になる。",
                          "③ 自宅の正常な状態が5回続いたら（約2分半）、自動で起動した予備だけを止めて通常の流れへ戻す。"]))
    return svg(1200, 990, "".join(b))


def main_flow_aws_down():
    b = [text(600, 26, "AWSの東京・大阪が両方とも使えないとき（最後の手段）", 18, True)]
    b.append(box(300, 50, 600, 44, "DM-D.S.S様　または　気象庁XML", 15))
    b.append(group(300, 120, 600, 100, "自宅鯖"))
    b += [box(330, 156, 240, 46, "受信・XML解析", 13), box(630, 156, 240, 46, "Discord用データの生成", 13)]
    b += [arrow([(600, 94), (600, 120)]), arrow([(570, 179), (630, 179)])]
    b.append(aws_group(40, 280, 500, 130))
    b.append(ibox(70, 320, 200, 60, "東京の受付API\n（受け付けない）", "api", 12, faded=True, stroke=GREY, color=GREY))
    b.append(ibox(310, 320, 200, 60, "大阪の受付API\n（受け付けない）", "api", 12, faded=True, stroke=GREY, color=GREY))
    b.append(_cross(250, 300, 12) + _cross(490, 300, 12))
    b.append(arrow([(690, 202), (690, 250), (290, 250), (290, 280)], GREY, "5 3"))
    b.append(text(300, 240, "まずは送り直しを続ける", 12, anchor="start", color="#555"))
    b.append(box(640, 300, 520, 96, "重要な情報だけ、自宅からDiscordへ直接送る\n（緊急地震速報・震度速報・震源と震度の情報・\n津波・特別警報）", 13,
                 stroke=RED))
    b.append(arrow([(810, 202), (810, 300)], RED))
    b.append(arrow([(900, 396), (900, 450), (625, 450)], RED))
    b.append(person(600, 420, "Discord"))
    b.append(_icon_legend(660, 520))
    b.append(_notes(545, ["・AWSが受け取っていないと言い切れる失敗（接続できない・処理前に断られた）だけを数える。",
                          "　時間切れなど、受け取った可能性がある失敗は数えない（二重配信を避けるため）。",
                          "・東京・大阪の両方で、そういう失敗が2報以上・20秒以上続き、60秒送り直しても届かないときだけ直接送る。",
                          "　緊急地震速報は、障害を確認済みなら待たずに送る。",
                          "・直接送った情報は記録し、AWSが戻っても送り直さない。予備のEC2は直接送らない（二重配信になるため）。"]))
    return svg(1200, 680, "".join(b))



def main_flow_stages():
    rows = [
        ("0", "通常", "自宅 → 東京・大阪の受付API → 主担当がすぐに配信", "—", "基準", GREEN),
        ("1", "配信の起動に失敗", "保存しておいたデータから、同じリージョンで配信をやり直す", "すぐ", "＋やり直しの分", BLUE),
        ("2", "主担当のリージョンが止まる", "もう片方のリージョンが、権利が空いていれば代わりに配信", "3秒後", "＋約3秒", BLUE),
        ("3", "自宅から情報が届かない\n（通常モード）", "いつも稼働している予備のEC2が、届かなかった情報だけAWS経由で配信", "3秒後", "＋約3秒", BLUE),
        ("4", "自宅の異常を検知\n（スタンバイモード）", "待機中の予備のEC2も自動で起動し、4台で受信する", "異常の検知後\n（最大1分）", "＋約3秒", BLUE),
        ("5", "自宅の異常が3分続く\n（バックアップモード）", "予備のEC2が自宅を待たずに、AWS経由で配信", "3分後", "＋ほぼなし", BLUE),
        ("6", "AWSの東京・大阪が両方使えない", "重要な情報だけ、自宅からDiscordへ直接送る", "20秒の確認＋\n60秒の送り直し後", "＋約20〜80秒", RED),
        ("7", "自動の仕組みが広い範囲で止まる", "管理者が手動で配信する", "管理者の判断", "管理者次第", "#555"),
    ]
    b = [text(670, 26, "バックアップ配信への切り替えの順番", 18, True)]
    b.append(text(70, 62, "段階", 12, True) + text(300, 62, "起きたこと", 12, True)
             + text(690, 62, "配信のしかた", 12, True) + text(1065, 62, "切り替わるまで", 12, True)
             + text(1215, 56, "配信までの時間\n（通常との差）", 12, True))
    y0, h = 78, 74
    for i, (n, cond, how, wait, plus, col) in enumerate(rows):
        y = y0 + i * h
        indent = i * 8
        b.append(f'<rect x="{40 + indent}" y="{y}" width="{1250 - indent}" height="{h - 12}" rx="6" fill="#fff" '
                 f'stroke="{col}" stroke-width="1.6"/>')
        b.append(f'<circle cx="{70 + indent}" cy="{y + (h - 12) / 2}" r="17" fill="{col}"/>'
                 + text(70 + indent, y + (h - 12) / 2, n, 16, True, color="#fff"))
        b.append(text(300, y + (h - 12) / 2, cond, 13, True))
        b.append(text(690, y + (h - 12) / 2, how, 13))
        b.append(text(1065, y + (h - 12) / 2, wait, 12, color="#3d5f8f" if col != RED else RED))
        b.append(f'<line x1="1145" y1="{y + 10}" x2="1145" y2="{y + h - 22}" stroke="#ddd"/>')
        b.append(text(1215, y + (h - 12) / 2, plus, 13, True, color=GREEN if col == GREEN else (RED if col == RED else "#3d5f8f")))
        if i < len(rows) - 1:
            b.append(arrow([(70 + indent, y + h - 12), (70 + indent + 8, y + h)], "#000"))
    yb = y0 + len(rows) * h + 10
    b.append(text(670, yb + 4, "下へ行くほど、起きることはまれで、配信までの時間は長くなる。どの段階でも「配信する権利」は1つだけなので、二重配信にはならない。",
                  12, color="#555"))
    b.append(text(670, yb + 48, "配信までの時間：通常は自宅で受信してから最初の配信先まで約0.5秒（中央値）。予備のEC2から配信した実例では約3.6秒だった。", 12, color="#555"))
    b.append(text(670, yb + 26, "※段階6（自宅からの直接送信）だけは権利を使えないため、AWSが受け取っていないと言い切れるときだけ、重要な情報に限って送る。", 12, color="#555"))
    return svg(1340, yb + 72, "".join(b))


def main_flow_modes():
    """予備 EC2 の自動切り替え（通常・スタンバイ・バックアップ・復旧確認中）"""
    b = [text(600, 26, "予備のEC2の自動切り替え（通常 → スタンバイ → バックアップ）", 18, True)]
    modes = [
        (40, GREEN, "通常モード", "自宅が受信してAWSへ送る\n\nいつも稼働しているEC2 2台も受信し、\n自宅から届かなかった情報だけ\n3秒待ってから送る"),
        (470, BLUE, "スタンバイモード", "待機中のEC2 2台を自動で起動\n\n4台で受信し、\n自宅から届かなかった情報を送る"),
        (900, RED, "バックアップモード", "4台とも自宅を待たずに\nAWS経由で配信する"),
    ]
    for x, col, name, body in modes:
        b.append(f'<rect x="{x}" y="70" width="260" height="190" rx="8" fill="#fff" stroke="{col}" stroke-width="2"/>')
        b.append(f'<rect x="{x}" y="70" width="260" height="34" rx="8" fill="{col}"/>'
                 f'<rect x="{x}" y="92" width="260" height="12" fill="{col}"/>')
        b.append(text(x + 130, 87, name, 15, True, color="#fff"))
        b.append(text(x + 130, 180, body, 12))
        b.append(icon(x + 228, 112, "ec2", 22))
    b.append(arrow([(300, 165), (466, 165)], "#000", width=1.6))
    b.append(text(385, 120, "自宅の異常を検知\n（状態の報告が1分届かない・\n配信経路の異常）", 11))
    b.append(arrow([(730, 165), (896, 165)], "#000", width=1.6))
    b.append(text(815, 130, "異常が3分続く", 11))
    # 復旧確認中
    b.append(f'<rect x="420" y="350" width="360" height="100" rx="8" fill="#f4f8fc" stroke="{BLUE}" stroke-width="1.6" stroke-dasharray="5 3"/>')
    b.append(text(600, 372, "復旧確認中", 15, True, color="#3d5f8f"))
    b.append(text(600, 412, "自宅は正常に戻ったが、すぐには戻さない\n予備のEC2は動かしたまま様子を見る", 12))
    b.append(arrow([(600, 260), (600, 346)], GREEN, width=1.6))
    b.append(arrow([(1030, 260), (1030, 400), (784, 400)], GREEN, width=1.6))
    b.append(text(660, 300, "自宅が正常に戻る", 11, anchor="start", color=GREEN))
    b.append(text(1040, 330, "自宅が正常に戻る", 11, anchor="start", color=GREEN))
    b.append(arrow([(420, 400), (170, 400), (170, 264)], GREEN, width=1.6))
    b.append(text(180, 305, "正常な状態が2分以上続く\n→ 自動で起動したEC2だけ止める", 11, anchor="start", color=GREEN))
    b.append(_notes(495, [
        "・自宅は30秒ごとに状態を東京・大阪へ送り、東京・大阪の両方が1分ごとに確認して切り替える（片方が止まっても、もう片方が切り替える）。",
        "・復旧確認中にまた異常になったら、スタンバイ・バックアップへ戻る。何度も切り替わらないよう、すぐには通常へ戻さない。",
        "・いつも稼働しているEC2（東京：地震・津波、大阪：気象・火山）と、管理者が手動で起動したEC2は自動では止めない。",
        "・計画メンテナンス中は、自動では切り替えない。",
    ]))
    return svg(1200, 600, "".join(b))


# ---------- 2 枠目（積層灯） ----------
def sub_control():
    b = [text(500, 30, "今の積層灯の制御の構成", 18, True)]
    b.append(box(40, 80, 220, 56, "DPI-Bot\n（受信・配信監視）", 14))
    b.append(box(40, 170, 220, 56, "Web管理画面", 14))
    b.append(group(320, 65, 260, 170, "PC"))
    b.append(box(340, 115, 220, 70, "Pythonサーバー\n（色と点滅を決める）", 14))
    b += [arrow([(260, 108), (300, 108), (300, 135), (340, 135)]), arrow([(260, 198), (300, 198), (300, 165), (340, 165)])]
    b.append(arrow([(450, 235), (450, 290)]))
    b.append(text(462, 262, "USB", 12, anchor="start"))
    b.append(box(340, 290, 220, 56, "Arduino UNO R3", 14))
    b.append(arrow([(450, 346), (450, 400)]))
    b.append(text(462, 373, "GPIO出力", 12, anchor="start"))
    b.append(box(340, 400, 220, 56, "8chリレー", 14))
    b.append(box(40, 400, 220, 56, "DC24V電源", 14, stroke=RED))
    b.append(arrow([(260, 428), (340, 428)], RED))
    b.append(arrow([(560, 428), (700, 428), (700, 300), (725, 300)], RED))
    b.append(text(630, 414, "各色の信号", 12))
    b.append(tower(780, 110, {"赤": "on", "黄": "on", "緑": "on", "青": "on", "白": "on"}, 1.3))
    for i, name in enumerate(("赤", "黄", "緑", "青", "白（追加）")):
        b.append(text(835, 110 + i * 36.4 + 17, name, 13, anchor="start"))
    b.append(text(780, 435, "PATLITE LR6（中古）", 13, True))
    b.append(box(40, 490, 520, 40, "リレー：赤・黄・緑・青・白・ブザー・確認ボタンのLED・停止ボタンのLED", 12, fill="#f7f7f7"))
    return svg(1000, 560, "".join(b))


def sub_future():
    b = [text(500, 30, "これからやりたい構成（PCなしで動かす）", 18, True)]
    b.append(box(40, 80, 220, 60, "DPI-Bot\n配信監視システム", 14))
    b.append(box(380, 80, 240, 60, "Arduino UNO R4 WiFi", 15, bold=True, stroke=GREEN))
    b.append(arrow([(260, 110), (380, 110)]))
    b.append(text(320, 96, "Wi-Fi", 12, color="#3a6e1c"))
    b.append(box(380, 200, 240, 56, "リレー → MOSFET\n（カチカチ音をなくす）", 13))
    b.append(arrow([(500, 140), (500, 200)]))
    b.append(arrow([(620, 228), (740, 228)]))
    b.append(tower(800, 90, {"緑": "on"}, 1.1))
    b.append(text(800, 300, "PATLITE積層灯", 13, True))
    b.append(box(40, 200, 220, 56, "PC（USBで中継）", 14, fill="#f2f2f2", color="#666", dash="4 3"))
    b.append(text(150, 282, "↑ これがいらなくなる", 13, True, color=RED))
    return svg(1000, 380, "".join(b))


SUB_COLOR_CASES = [("緊急地震速報\n（警報）", {"白": "flash", "赤": "flash"}, "白＋赤・点滅", False),
                   ("大津波警報", {"白": "flash", "赤": "flash"}, "白＋赤・点滅", False),
                   ("津波警報", {"白": "flash", "黄": "flash"}, "白＋黄・点滅", False),
                   ("震度6弱以上", {"白": "on", "赤": "on"}, "白＋赤・点灯", False),
                   ("自宅の配信の\n重大な障害", {"赤": "flash"}, "赤・点滅→点灯", True),
                   ("AWSのバックアップ\nで配信中", {"赤": "flash", "青": "flash"}, "赤＋青・点滅→点灯", True)]


def sub_colors(frame=None):
    """frame=None は静止画（点滅は左右の線）。frame=(番号, 点灯に変わる番号) は GIF の 1 コマ（点滅は実際に消える）。"""
    b = [text(600, 30, "積層灯の光り方（白＝防災情報、赤・黄・青＝システムの状態）", 18, True)]
    for i, (name, on, how, settles) in enumerate(SUB_COLOR_CASES):
        cx = 100 + i * 200
        if frame is not None:
            k, settle_at = frame
            lit = k % 2 == 0 or (settles and k >= settle_at)
            on = {color: "on" for color, mode in on.items() if mode == "on" or lit}
        b.append(tower(cx, 75, on, 1.0))
        b.append(text(cx, 290, name, 14, True))
        b.append(text(cx, 330, how, 13, color="#444"))
    if frame is None:
        b.append(''.join(f'<line x1="{430}" y1="{367 + d * 0.5}" x2="{440}" y2="{367 + d}" stroke="#e53935" stroke-width="2.4" '
                         f'stroke-linecap="round"/>' for d in (-7, 0, 7))
                 + text(450, 367, "左右の線＝点滅", 12, anchor="start"))
        b.append(text(640, 367, "正常なときは全部消灯（ランプの並びはイメージです）", 12, anchor="start"))
    else:
        b.append(text(600, 367, "正常なときは全部消灯（ランプの並びと点滅の速さはイメージです）", 12))
    return svg(1200, 395, "".join(b))


# GIF：1 コマ 0.4 秒。12 コマ目から「点滅→点灯」の 2 つが点灯に変わり、20 コマで最初に戻る
GIF_FRAMES, GIF_SETTLE_AT, GIF_FRAME_MS = 20, 12, 400


def render_sub_colors_gif(workdir: Path) -> Path:
    from PIL import Image   # GIF を作るときだけ使う
    frames = []
    for k in range(GIF_FRAMES):
        name = f"sub_colors_f{k:02d}"
        svg_text = sub_colors((k, GIF_SETTLE_AT))
        png = render(name, svg_text, workdir, out=workdir / f"{name}.png", scale=1)
        frames.append(Image.open(png).convert("RGB"))
    palette = frames[0].quantize(colors=96, method=Image.Quantize.MEDIANCUT)
    gif = OUT / "advent2026_sub_colors.gif"
    images = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]
    images[0].save(gif, save_all=True, append_images=images[1:], duration=GIF_FRAME_MS, loop=0, optimize=True, disposal=1)
    return gif


def sub_cost():
    # 新品の純正で作った場合 = LR6-402LJBW-RYGB 新品 23,562（PATLITE SHOP） + 白ユニット 3,273 + 電源・リレー・降圧 4,500 + 小物 1,000〜3,500
    b = [text(500, 30, "市販のLAN対応積層灯・新品の純正で自作・今回の自作", 18, True)]
    base, top, full = 360, 110, 153780
    bars = ((210, 153780, "153,780円", "（市販・税込の一例）", "#bdbdbd", "PATLITE NHV6-4-RYGB"),
            (500, 33500, "約33,500円", "（新品の純正で自作）", BLUE, "新品のPATLITE＋Arduino"),
            (790, 19000, "約19,000円", "（今回の自作）", GREEN, "中古のPATLITE＋Arduino"))
    for x, val, price, note, col, name in bars:
        h = (base - top) * val / full
        b.append(f'<rect x="{x - 70}" y="{base - h}" width="140" height="{h}" fill="{col}"/>')
        b.append(text(x, base - h - 34, price, 15, True) + text(x, base - h - 14, note, 12, True))
        b.append(text(x, base + 18, name, 13))
    b.append(f'<line x1="90" y1="{base}" x2="910" y2="{base}" stroke="#000"/>')
    b.append(box(560, 120, 330, 50, "市販品との差は約13万5,000円（約88％安い）", 14, True, fill="#fff8e1", stroke="#ffb020"))
    b.append(text(500, base + 44, "※新品の純正は、積層灯（PATLITE公式で税込23,562円・記事を書いた時点）に、今回と同じ部品を足した目安（約32,300〜34,800円）", 11, color="#555"))
    b.append(text(500, base + 62, "※機能が完全に同じではありません（音声合成などは自作にはありません）", 11, color="#555"))
    return svg(1000, 440, "".join(b))


FIGURES = {
    "main_architecture": main_architecture, "main_dedup": main_dedup, "main_latency": main_latency,
    "main_image_lambda": main_image_lambda,
    "main_flow_normal": main_flow_normal, "main_flow_home_down": main_flow_home_down,
    "main_flow_region_down": main_flow_region_down, "main_flow_aws_down": main_flow_aws_down,
    "main_flow_stages": main_flow_stages,
    "main_flow_modes": main_flow_modes,
    "sub_control": sub_control, "sub_future": sub_future, "sub_colors": sub_colors, "sub_cost": sub_cost,
}


def render(name: str, svg_text: str, workdir: Path, out: Path | None = None, scale: int = 2) -> Path:
    w, h = (int(v) for v in re.search(r'width="(\d+)" height="(\d+)"', svg_text).groups())
    html = workdir / f"{name}.html"
    html.write_text(f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0;background:#fff}}</style>{svg_text}',
                    encoding="utf-8")
    png = out or OUT / f"advent2026_{name}.png"
    subprocess.run([EDGE, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--force-device-scale-factor={scale}",
                    f"--user-data-dir={workdir / 'profile'}", f"--window-size={w},{h}", f"--screenshot={png}",
                    html.as_uri()], check=True, timeout=90, capture_output=True)
    return png


def main(names: list[str]) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for name in names or [*FIGURES, "sub_colors_gif"]:
            if name == "sub_colors_gif":
                print(render_sub_colors_gif(Path(tmp)).relative_to(ROOT))
                continue
            print(render(name, FIGURES[name](), Path(tmp)).relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
