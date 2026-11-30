/*
 * 레이어 효과(외곽선·색 덮기·바깥 광선·그림자·그레이디언트 덮기)가 든 SNS 샘플 PSD를 만들어요.
 *
 *   npm run sample:effects   →  samples/sample-effects.psd (+ .preview.png)
 *
 * 포토샵처럼, 글자 레이어 픽셀에는 효과 없이 '글자 색'만 그리고, 합성 이미지(미리보기)에는 효과까지 그려요.
 * 일부러 넣은 경우 (배경은 중간 밝기 하늘색이라 흰 글자만으로는 대비가 모자라요):
 *   - 제목: 흰 글자 + 검은 외곽선 6px            → 외곽선 덕분에 읽혀요 (통과)
 *   - 일시: 글자 색은 진회색인데 '색 덮기'로 흰색   → 실제로는 밝은 배경 위 흰 글자 (실패)
 *   - 장소: 흰 글자 + 검은 바깥 광선 14px         → 후광 덕분에 읽혀요 (통과)
 *   - 가격: 흰 글자 + 그림자만                     → 그림자는 한쪽에만 있어 대비로 치지 않아요 (실패 + 안내)
 *   - 문의: 흰 글자 + 외곽선 1px                   → 너무 얇아요 (실패)
 *   - 예매: 흰 글자 + 꺼 둔 외곽선                  → 꺼 둔 효과는 없는 것 (실패)
 *   - LIVE: 그레이디언트 덮기(흰색→옅은 하늘색)     → 색을 바꿀 수 없어 배경 띠로 고쳐요
 * 다른 샘플과 정답 파일은 건드리지 않아요.
 */
const fs = require("fs");
const path = require("path");
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const agPsd = require("ag-psd");

// 맑은 고딕이 있으면 그걸, 없으면(리눅스) Noto Sans CJK 를 써요
const FONTS = [
  { file: "C:/Windows/Fonts/malgunbd.ttf", family: "Malgun Gothic Bold", ps: "MalgunGothicBold" },
  { file: "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", family: "Noto Sans CJK KR", ps: "NotoSansCJKkr-Bold" }
];
const FONT = FONTS.find((f) => fs.existsSync(f.file));
if (!FONT) throw new Error("글꼴을 찾지 못했어요: " + FONTS.map((f) => f.file).join(", "));
GlobalFonts.registerFromPath(FONT.file, FONT.family);

const PPI = 72;
const W = 1080, H = 1350; // 인스타그램 4:5

const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };
const rgba = (hex, a) => { const c = hexToRgb(hex); return `rgba(${c.r},${c.g},${c.b},${a})`; };
const px = (v) => ({ units: "Pixels", value: v });

function drawArtwork(ctx) {
  // 중간 밝기 하늘색 (흰 글자와 대비 약 2:1)
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#7FA9D6");
  g.addColorStop(1, "#8DB3DA");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 일시·LIVE 뒤는 밝은 띠 (진회색 글자는 잘 보이지만 흰 글자는 안 보여요)
  ctx.fillStyle = "#E4EEF8";
  ctx.fillRect(0, 300, W, 150);
  ctx.fillRect(0, 1150, W, 170);
}

// effects: ag-psd 형식 / draw: 합성 이미지에 효과를 그리는 방법
const TEXTS = [
  {
    name: "제목", text: "봄밤 콘서트", color: "#FFFFFF", size: 120, x: 90, y: 230,
    effects: { stroke: [{ enabled: true, present: true, showInDialog: true, size: px(6), position: "outside", fillType: "color", blendMode: "normal", opacity: 1, color: hexToRgb("#111111") }] },
    draw: { stroke: { color: "#111111", width: 6 } }
  },
  {
    name: "일시", text: "4.12(토) 저녁 7:30", color: "#222222", size: 60, x: 90, y: 400,
    effects: { solidFill: [{ enabled: true, present: true, showInDialog: true, blendMode: "normal", opacity: 1, color: hexToRgb("#FFFFFF") }] },
    draw: { fill: "#FFFFFF" }
  },
  {
    name: "장소", text: "아트홀 2층 대극장", color: "#FFFFFF", size: 60, x: 90, y: 620,
    effects: { outerGlow: { enabled: true, present: true, showInDialog: true, size: px(14), blendMode: "normal", opacity: 0.9, color: hexToRgb("#000000") } },
    draw: { glow: { color: "#000000", size: 14, opacity: 0.9 } }
  },
  {
    name: "가격", text: "전석 20,000원", color: "#FFFFFF", size: 56, x: 90, y: 780,
    effects: { dropShadow: [{ enabled: true, present: true, showInDialog: true, blendMode: "multiply", color: hexToRgb("#000000"), opacity: 0.75, angle: 120, distance: px(5), size: px(6), useGlobalLight: false }] },
    draw: { shadow: { color: "#000000", opacity: 0.75, distance: 5, size: 6, angle: 120 } }
  },
  {
    name: "문의", text: "문의 02-123-4567", color: "#FFFFFF", size: 40, x: 90, y: 920,
    effects: { stroke: [{ enabled: true, present: true, showInDialog: true, size: px(1), position: "outside", fillType: "color", blendMode: "normal", opacity: 1, color: hexToRgb("#111111") }] },
    draw: { stroke: { color: "#111111", width: 1 } }
  },
  {
    name: "예매", text: "예매 ticket.example.kr", color: "#FFFFFF", size: 40, x: 90, y: 1040,
    effects: { stroke: [{ enabled: false, present: true, showInDialog: true, size: px(6), position: "outside", fillType: "color", blendMode: "normal", opacity: 1, color: hexToRgb("#111111") }] },
    draw: {}
  },
  {
    name: "LIVE", text: "LIVE · 전 좌석 지정석", color: "#FFFFFF", size: 64, x: 90, y: 1260,
    effects: {
      gradientOverlay: [{
        enabled: true, present: true, showInDialog: true, blendMode: "normal", opacity: 1, align: true, scale: 1, reverse: false, dither: false, type: "linear", angle: 90,
        gradient: {
          name: "흰색-하늘", type: "solid", smoothness: 4096,
          colorStops: [{ color: hexToRgb("#FFFFFF"), location: 0, midpoint: 50 }, { color: hexToRgb("#D6E8FA"), location: 4096, midpoint: 50 }],
          opacityStops: [{ opacity: 1, location: 0, midpoint: 50 }, { opacity: 1, location: 4096, midpoint: 50 }]
        }
      }]
    },
    draw: { gradient: ["#FFFFFF", "#D6E8FA"] }
  }
];

const fontOf = (t) => `${t.size}px "${FONT.family}"`;

// 글자 레이어 픽셀: 효과 없이 글자 색만 (포토샵이 레이어에 저장하는 모습)
function renderLayer(t) {
  const probe = createCanvas(10, 10).getContext("2d");
  probe.font = fontOf(t);
  const pad = Math.ceil(t.size * 0.5);
  const cw = Math.ceil(probe.measureText(t.text).width) + pad * 2, ch = Math.ceil(t.size * 1.6) + pad * 2;
  const c = createCanvas(cw, ch), ctx = c.getContext("2d");
  ctx.font = fontOf(t);
  const ox = pad, oy = pad + Math.ceil(t.size * 1.1);
  ctx.fillStyle = t.color;
  ctx.fillText(t.text, ox, oy);
  const img = ctx.getImageData(0, 0, cw, ch);
  let minX = cw, minY = ch, maxX = -1, maxY = -1;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (img.data[(y * cw + x) * 4 + 3] > 0) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const tw = maxX - minX + 1, th = maxY - minY + 1;
  const trimmed = ctx.getImageData(minX, minY, tw, th);
  const left = t.x + (minX - ox), top = t.y + (minY - oy);
  return { imageData: { width: tw, height: th, data: new Uint8ClampedArray(trimmed.data) }, left, top, right: left + tw, bottom: top + th };
}

// 합성 이미지: 효과까지 그려요 (포토샵 모습에 가깝게 어림)
function drawWithEffects(ctx, t) {
  const d = t.draw;
  ctx.save();
  ctx.font = fontOf(t);
  ctx.textBaseline = "alphabetic";
  if (d.shadow) {
    const rad = ((180 - d.shadow.angle) * Math.PI) / 180;
    ctx.save();
    ctx.shadowColor = rgba(d.shadow.color, d.shadow.opacity);
    ctx.shadowBlur = d.shadow.size;
    ctx.shadowOffsetX = Math.cos(rad) * d.shadow.distance;
    ctx.shadowOffsetY = Math.sin(rad) * d.shadow.distance;
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
    ctx.restore();
  }
  if (d.glow) {
    ctx.save();
    ctx.shadowColor = rgba(d.glow.color, d.glow.opacity);
    ctx.shadowBlur = d.glow.size;
    ctx.fillStyle = t.color;
    for (let i = 0; i < 4; i++) ctx.fillText(t.text, t.x, t.y); // 여러 번 겹쳐 짙게
    ctx.restore();
  }
  if (d.stroke) {
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineWidth = d.stroke.width * 2; // 바깥 외곽선: 안쪽 절반은 글자가 덮어요
    ctx.strokeStyle = d.stroke.color;
    ctx.strokeText(t.text, t.x, t.y);
    ctx.restore();
  }
  if (d.gradient) {
    const g = ctx.createLinearGradient(0, t.y - t.size, 0, t.y);
    g.addColorStop(0, d.gradient[0]);
    g.addColorStop(1, d.gradient[1]);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = d.fill || t.color;
  }
  ctx.fillText(t.text, t.x, t.y);
  ctx.restore();
}

function main() {
  const out = path.join(__dirname, "..", "samples");
  const comp = createCanvas(W, H), cctx = comp.getContext("2d");
  drawArtwork(cctx);
  const bg = cctx.getImageData(0, 0, W, H);
  const children = [{ id: 1, name: "배경", left: 0, top: 0, right: W, bottom: H, imageData: { width: W, height: H, data: new Uint8ClampedArray(bg.data) } }];
  let id = 2;
  for (const t of TEXTS) {
    const r = renderLayer(t);
    drawWithEffects(cctx, t);
    children.push({
      id: id++, name: t.name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, opacity: 1, imageData: r.imageData,
      effects: Object.assign({ scale: 1 }, t.effects),
      text: {
        text: t.text,
        transform: [1, 0, 0, 1, t.x, t.y],
        style: { font: { name: FONT.ps }, fontSize: t.size, fillColor: hexToRgb(t.color), fauxBold: false }
      }
    });
  }
  const compData = cctx.getImageData(0, 0, W, H);
  const psd = {
    colorMode: 3, width: W, height: H,
    imageResources: { resolutionInfo: { horizontalResolution: PPI, horizontalResolutionUnit: "PPI", widthUnit: "Centimeters", verticalResolution: PPI, verticalResolutionUnit: "PPI", heightUnit: "Centimeters" } },
    imageData: { width: W, height: H, data: new Uint8ClampedArray(compData.data) },
    children
  };
  const buf = agPsd.writePsdBuffer(psd, { invalidateTextLayers: true });
  fs.writeFileSync(path.join(out, "sample-effects.psd"), buf);
  fs.writeFileSync(path.join(out, "sample-effects.preview.png"), comp.toBuffer("image/png"));
  console.log(`sample-effects.psd: ${W}x${H}px, 글꼴 ${FONT.family}, 텍스트 레이어 ${TEXTS.length}개, ${(buf.length / 1024 / 1024).toFixed(1)}MB`);
}

main();
