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
layers = json.load(open(os.path.join(SP, "noki-text.json"), encoding="utf-8"))
doc = pymupdf.open()
page = doc.new_page(width=1080, height=1350)
page.insert_image(page.rect, filename=os.path.join(SP, "noki-bg.png"))
page.insert_font(fontname="mg", fontfile=FONTS["regular"])
page.insert_font(fontname="mgb", fontfile=FONTS["bold"])
font = {"mg": pymupdf.Font(fontfile=FONTS["regular"]), "mgb": pymupdf.Font(fontfile=FONTS["bold"])}

def rgb(c):
    return (c["r"] / 255, c["g"] / 255, c["b"] / 255)

for l in layers:
    name = "mgb" if ("Bold" in l["font"] or "Black" in l["font"]) else "mg"
    lines = l["text"].split("\r")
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
    lead = size * 1.15
    for i, line in enumerate(lines):
        page.insert_text((l["x"], y + i * lead), line, fontname=name, fontsize=size, color=rgb(l["color"]))

doc.subset_fonts()
doc.save(OUT, garbage=4, deflate=True)
print("pdf", os.path.getsize(OUT) // 1024, "KB")
