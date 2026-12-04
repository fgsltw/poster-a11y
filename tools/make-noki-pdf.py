"""
sample-noki.pdf 만들기 2단계: 노키 포스터를 글자가 살아 있는 PDF로 (인디자인·일러스트레이터·피그마에서 내보낸 PDF 대신 시험용)
    python tools/make-noki-pdf.py <1단계 폴더> samples/sample-noki.pdf
필요: PyMuPDF (pip install pymupdf), Windows 맑은 고딕. 글꼴은 쓴 글자만 넣어요 (subset)
"""
import json, os, sys
import pymupdf

SP = sys.argv[1]
OUT = sys.argv[2]
FONTS = {"regular": "C:/Windows/Fonts/malgun.ttf", "bold": "C:/Windows/Fonts/malgunbd.ttf"}
data = json.load(open(os.path.join(SP, "noki-text.json"), encoding="utf-8"))
layers = data["layers"]
doc = pymupdf.open()
page = doc.new_page(width=data["width"], height=data["height"])
page.insert_image(page.rect, filename=os.path.join(SP, "noki-bg.jpg"))
page.insert_font(fontname="mg", fontfile=FONTS["regular"])
if any("Bold" in l["font"] or "Black" in l["font"] for l in layers):  # 안 쓰는 글꼴을 넣으면 통째로 들어가서 파일이 커져요
    page.insert_font(fontname="mgb", fontfile=FONTS["bold"])
font = {"mg": pymupdf.Font(fontfile=FONTS["regular"]), "mgb": pymupdf.Font(fontfile=FONTS["bold"])}

def rgb(c):
    return (c["r"] / 255, c["g"] / 255, c["b"] / 255)

for l in layers:
    name = "mgb" if ("Bold" in l["font"] or "Black" in l["font"]) else "mg"
    lines = l["text"].replace("\r\n", "\n").replace("\r", "\n").split("\n")  # 포토샵 글은 \r, 다시 읽으면 \n
    size = l["size"]
    y = l["base"]
    runs = l.get("runs") or []
    if runs and len(lines) == 1:
        x, pos, txt = l["x"], 0, lines[0]
        for r in runs:
            piece = txt[pos:pos + r["length"]]
            pos += r["length"]
            page.insert_text((x, y), piece, fontname=name, fontsize=size, color=rgb(r["color"]))
            x += font[name].text_length(piece, fontsize=size)
        continue
    if l.get("vertical"):  # 세로쓰기: 한 글자씩 아래로 (쉼표·띄어쓰기도 한 칸)
        x = (l["left"] + l["right"]) / 2
        for i, ch in enumerate(lines[0]):
            if ch.strip():
                page.insert_text((x - font[name].text_length(ch, fontsize=size) / 2, l["top"] + size * 0.88 + i * size * 1.16), ch, fontname=name, fontsize=size, color=rgb(l["color"]))
        continue
    # 원래 글꼴(넓은 슬랩 세리프 · 자간)과 맑은 고딕은 폭이 달라요. 가장 긴 줄이 원래 자리 폭에 맞게 줄을 가로로 늘리거나 줄여요
    #   (글자를 하나씩 놓으면 PDF를 읽을 때 'N O K E Y'처럼 끊겨서, 줄을 통째로 늘려요). 여러 줄이면 줄마다 가운데에
    box_w = l["right"] - l["left"]
    widest = max(font[name].text_length(t, fontsize=size) for t in lines)
    sx = max(0.6, min(3.0, box_w / widest)) if widest else 1
    lead = size * 1.15
    for i, line in enumerate(lines):
        w = font[name].text_length(line, fontsize=size) * sx
        x = l["left"] if len(lines) == 1 else l["left"] + (box_w - w) / 2
        pt = pymupdf.Point(x, y + i * lead)
        # 끝에 빈칸: 같은 줄 바로 옆 글(장소 · 날짜)과 붙어 '서울시립대학교2026…'으로 읽히지 않게
        page.insert_text(pt, line + " ", fontname=name, fontsize=size, color=rgb(l["color"]), morph=(pt, pymupdf.Matrix(sx, 1)))

doc.subset_fonts()
doc.save(OUT, garbage=4, deflate=True)
print("pdf", os.path.getsize(OUT) // 1024, "KB")
