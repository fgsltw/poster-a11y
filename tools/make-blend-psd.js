/*
 * 혼합 모드(곱하기·스크린·오버레이) 글자가 든 SNS 샘플 PSD를 만들어요.
 *
 *   npm run sample:blend   →  samples/sample-blend.psd (+ .preview.png)
 *
 * 포토샵처럼, 글자 레이어 픽셀에는 '표준' 색을 그리고 합성 이미지(미리보기)에는 혼합 모드로 섞은 모습을 그려요.
 * 일부러 넣은 경우 (위는 밝은 회색 띠, 아래는 파란 띠):
 *   - 제목: 파란 띠 위 흰 글자, 표준                → 통과 (비교용)
 *   - 일시: 밝은 띠 위 진회색 글자 + 스크린          → 거의 안 보여요 (표준이면 잘 보여요)
 *   - 장소: 파란 띠 위 흰 글자 + 곱하기              → 아예 안 보여요 (흰색 × 배경 = 배경)
 *   - 가격: 밝은 띠 위 검은 글자 + 곱하기            → 검은색 그대로라 통과
 *   - 부제: 파란 띠 위 흰 글자 + 스크린              → 흰색 그대로라 통과
 *   - 문의: 파란 띠 위 노란 글자 + 오버레이          → 배경과 섞여 흐려져요
 * 다른 샘플과 정답 파일은 건드리지 않아요.
 */
const fs = require("fs");
const path = require("path");
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const agPsd = require("ag-psd");

const FONTS = [
  { file: "C:/Windows/Fonts/malgunbd.ttf", family: "Malgun Gothic Bold", ps: "MalgunGothicBold" },
  { file: "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", family: "Noto Sans CJK KR", ps: "NotoSansCJKkr-Bold" }
];
const FONT = FONTS.find((f) => fs.existsSync(f.file));
if (!FONT) throw new Error("글꼴을 찾지 못했어요: " + FONTS.map((f) => f.file).join(", "));
GlobalFonts.registerFromPath(FONT.file, FONT.family);

const PPI = 72, W = 1080, H = 1350, SPLIT = 640;
const LIGHT = "#E0E0E0", BLUE = "#3A5A8C";
const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };

const TEXTS = [
  { name: "일시", text: "12.6(토) 저녁 7시", color: "#333333", size: 72, x: 90, y: 260, mode: "screen" },
  { name: "가격", text: "입장 15,000원", color: "#000000", size: 56, x: 90, y: 420, mode: "multiply" },
  { name: "제목", text: "블렌드 나이트", color: "#FFFFFF", size: 110, x: 90, y: 820, mode: "normal" },
  { name: "장소", text: "라운지 바 지하 1층", color: "#FFFFFF", size: 60, x: 90, y: 960, mode: "multiply" },
  { name: "부제", text: "LIVE DJ SET", color: "#FFFFFF", size: 60, x: 90, y: 1090, mode: "screen" },
  { name: "문의", text: "문의 010-0000-0000", color: "#FFC107", size: 44, x: 90, y: 1220, mode: "overlay" }
];
const CANVAS_OP = { normal: "source-over", multiply: "multiply", screen: "screen", overlay: "overlay" };
const fontOf = (t) => `${t.size}px "${FONT.family}"`;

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

function main() {
  const out = path.join(__dirname, "..", "samples");
  const comp = createCanvas(W, H), cctx = comp.getContext("2d");
  cctx.fillStyle = LIGHT; cctx.fillRect(0, 0, W, SPLIT);
  cctx.fillStyle = BLUE; cctx.fillRect(0, SPLIT, W, H - SPLIT);
  const bg = cctx.getImageData(0, 0, W, H);
  const children = [{ id: 1, name: "배경", left: 0, top: 0, right: W, bottom: H, imageData: { width: W, height: H, data: new Uint8ClampedArray(bg.data) } }];
  let id = 2;
  for (const t of TEXTS) {
    const r = renderLayer(t);
    cctx.save();
    cctx.globalCompositeOperation = CANVAS_OP[t.mode];
    cctx.font = fontOf(t);
    cctx.fillStyle = t.color;
    cctx.fillText(t.text, t.x, t.y);
    cctx.restore();
    children.push({
      id: id++, name: t.name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, opacity: 1, blendMode: t.mode, imageData: r.imageData,
      text: { text: t.text, transform: [1, 0, 0, 1, t.x, t.y], style: { font: { name: FONT.ps }, fontSize: t.size, fillColor: hexToRgb(t.color), fauxBold: false } }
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
  fs.writeFileSync(path.join(out, "sample-blend.psd"), buf);
  fs.writeFileSync(path.join(out, "sample-blend.preview.png"), comp.toBuffer("image/png"));
  console.log(`sample-blend.psd: ${W}x${H}px, 글꼴 ${FONT.family}, 텍스트 레이어 ${TEXTS.length}개, ${(buf.length / 1024 / 1024).toFixed(1)}MB`);
}

main();
