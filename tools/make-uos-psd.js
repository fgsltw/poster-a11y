/*
 * 8가지 검사를 한 장에서 모두 보여주는 시연용 PSD를 만들어요. (A1 세로, 75ppi)
 * 주제: 서울시립대 '가을밤 음악회' (가상의 행사예요. 학교 로고·엠블럼은 넣지 않아요)
 *
 *   npm run sample:uos   →  samples/sample-uos.psd (+ .preview.png)
 *
 * 일부러 넣은 문제 (안내서 guide.html 순서):
 *   1. 글자 크기      : 신청 코드·문의 줄과 안내 3줄이 아주 작아요
 *   2. 대비           : 일시가 크림 바탕 위 연한 베이지, 안내 3줄도 흐려요
 *   3. 글자 굵기      : 영문 부제가 얇은 글꼴(Malgun Gothic Semilight)
 *   4. 줄·글자 간격   : 출연진 6줄이 줄 간격 0.78배, 자간 -0.08em
 *   5. 색과 색각이상  : '마감'(빨강)과 '신청 가능'(초록)이 색만 달라요
 *   6. 헷갈리는 글자  : 장소 '1l0호', 신청 코드 'Il1O0', 날짜 점(11.8)
 *   7. 대체텍스트     : 노을 진 은행나무길 그림 + 정보가 많아요
 *   8. 큰 글씨 안내문 : 일시·장소·우천·신청 정보가 흩어져 있어요
 * 다른 샘플과 정답 파일은 건드리지 않아요.
 */
const fs = require("fs");
const path = require("path");
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const agPsd = require("ag-psd");

const FONT_DIR = "C:/Windows/Fonts";
GlobalFonts.registerFromPath(path.join(FONT_DIR, "malgun.ttf"), "Malgun Gothic");
GlobalFonts.registerFromPath(path.join(FONT_DIR, "malgunbd.ttf"), "Malgun Gothic Bold");
GlobalFonts.registerFromPath(path.join(FONT_DIR, "malgunsl.ttf"), "Malgun Gothic Semilight");

const PPI = 75;
const W = Math.round((594 / 25.4) * PPI); // A1 가로 594mm
const H = Math.round((841 / 25.4) * PPI); // A1 세로 841mm
const SKY = 1180; // 노을 그림이 끝나는 높이 (아래는 크림 바탕)
const CREAM = "#FBF3E4";

const FONTS = {
  regular: { css: "Malgun Gothic", ps: "MalgunGothic" },
  bold: { css: "Malgun Gothic Bold", ps: "MalgunGothicBold" },
  light: { css: "Malgun Gothic Semilight", ps: "MalgunGothic-Semilight" }
};

function drawArtwork(ctx) {
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);
  // 노을 하늘: 주황 → 연노랑
  const g = ctx.createLinearGradient(0, 0, 0, SKY);
  g.addColorStop(0, "#F08A4B"); g.addColorStop(0.55, "#F9C784"); g.addColorStop(1, "#FDE9C4");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, SKY);
  // 길: 가운데로 좁아지는 길
  ctx.fillStyle = "#E8D2AE";
  ctx.beginPath(); ctx.moveTo(W * 0.44, 640); ctx.lineTo(W * 0.56, 640); ctx.lineTo(W * 0.86, SKY); ctx.lineTo(W * 0.14, SKY); ctx.closePath(); ctx.fill();
  // 양쪽 은행나무: 줄기 + 노란 잎 덩어리 (멀수록 작게)
  let seed = 11;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  for (let i = 0; i < 6; i++) {
    const t = i / 5, y = 660 + t * 480, s = 0.45 + t * 0.9;
    for (const side of [-1, 1]) {
      const x = W / 2 + side * (W * 0.1 + t * W * 0.33);
      ctx.fillStyle = "#6B4A2B";
      ctx.fillRect(x - 6 * s, y - 120 * s, 12 * s, 120 * s);
      for (let k = 0; k < 7; k++) {
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = rand() > 0.5 ? "#F2B705" : "#F7D046";
        ctx.beginPath();
        ctx.arc(x + (rand() - 0.5) * 110 * s, y - 150 * s + (rand() - 0.5) * 80 * s, (34 + rand() * 30) * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  // 바닥에 떨어진 잎
  for (let i = 0; i < 60; i++) {
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = "#F2B705";
    ctx.beginPath(); ctx.arc(W * 0.18 + rand() * W * 0.64, SKY - 10 - rand() * 120, 5 + rand() * 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// lines: 줄마다 runs [{ text, color }]. leading(px)·tracking(1/1000em)을 주면 자동 줄 간격·자간 대신 써요
const TEXTS = [
  { name: "제목", weight: "bold", px: 170, x: 110, y: 330, lines: [[{ text: "시립 가을밤 음악회", color: "#3B2412" }]] },
  // 3. 얇은 글꼴 + 2. 노을 위 연한 글자
  { name: "영문 부제", weight: "light", px: 34, x: 116, y: 420, lines: [[{ text: "Autumn Night Concert at UOS", color: "#FFF1D6" }]] },
  // 2. 크림 바탕 위 연한 베이지 + 6. 날짜 점
  { name: "일시", weight: "bold", px: 64, x: 110, y: 1330, lines: [[{ text: "11.8(토) 단 하루 · 저녁 6시 30분", color: "#D4C4A6" }]] },
  // 6. 1 · l · 0 이 섞인 호수
  { name: "장소", weight: "bold", px: 48, x: 110, y: 1430, lines: [[{ text: "대강당 앞 잔디광장 (비 오면 대강당 1l0호)", color: "#4A3726" }]] },
  // 4. 줄 간격 0.78배 + 자간 -0.08em (큰 글자는 0.8배보다 좁아야 걸려요: policies spacing.lineHeightLargeMin)
  { name: "출연진", weight: "regular", px: 36, x: 110, y: 1560, leading: 28, tracking: -80, lines: [
    [{ text: "1부  어쿠스틱 밴드 ‘은행잎’", color: "#4A3726" }],
    [{ text: "2부  재즈 동아리 ‘블루노트’", color: "#4A3726" }],
    [{ text: "3부  국악 동아리 ‘여울’", color: "#4A3726" }],
    [{ text: "4부  아카펠라 ‘하모니’", color: "#4A3726" }],
    [{ text: "5부  초청 공연", color: "#4A3726" }],
    [{ text: "6부  다 함께 부르는 노래", color: "#4A3726" }]
  ] },
  // 5. 색만 다른 강조
  { name: "신청 현황", weight: "regular", px: 42, x: 110, y: 1860, lines: [[
    { text: "앞자리 ", color: "#4A3726" }, { text: "마감", color: "#D9534F" }, { text: " · 뒷자리 ", color: "#4A3726" }, { text: "신청 가능", color: "#5CB85C" }
  ]] },
  // 1. 아주 작은 글자 + 6. Il1O0
  { name: "신청 코드", weight: "regular", px: 20, x: 110, y: 2250, lines: [[{ text: "신청 코드 Il1O0-UOS · 문의 02-0000-0000", color: "#8A7A66" }]] },
  // 1. 작은 글자 + 2. 흐린 글자 (여러 줄)
  { name: "안내", weight: "regular", px: 22, x: 110, y: 2320, leading: 30, lines: [
    [{ text: "음식물을 가져와도 돼요", color: "#C2B297" }],
    [{ text: "돗자리를 가져오세요", color: "#C2B297" }],
    [{ text: "비가 오면 장소가 바뀌어요", color: "#C2B297" }]
  ] },
  { name: "주최", weight: "regular", px: 26, x: 1180, y: 2400, lines: [[{ text: "주최 ○○ 동아리연합회", color: "#6E5D49" }]] }
];

const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };

// 자간이 있으면 한 글자씩 그려요 (tracking 1/1000em)
function drawRun(ctx, text, x, y, trackPx) {
  if (!trackPx) { ctx.fillText(text, x, y); return x + ctx.measureText(text).width; }
  for (const ch of text) { ctx.fillText(ch, x, y); x += ctx.measureText(ch).width + trackPx; }
  return x;
}

function renderText(t) {
  const font = `${t.px}px "${FONTS[t.weight].css}"`;
  const lineH = t.leading || Math.round(t.px * 1.2);
  const trackPx = t.tracking ? (t.tracking / 1000) * t.px : 0;
  const probe = createCanvas(10, 10).getContext("2d");
  probe.font = font;
  const widest = Math.max(...t.lines.map((runs) => drawRun(probe, runs.map((r) => r.text).join(""), 0, -9999, trackPx)));
  const pad = Math.ceil(t.px * 0.5);
  const cw = Math.ceil(widest) + pad * 2, ch = Math.ceil(t.px * 0.6) + lineH * (t.lines.length - 1) + Math.ceil(t.px * 1.2) + pad * 2;
  const c = createCanvas(cw, ch), ctx = c.getContext("2d");
  ctx.font = font; ctx.textBaseline = "alphabetic";
  const ox = pad, oy = pad + Math.ceil(t.px * 1.1);
  t.lines.forEach((runs, i) => {
    let x = ox;
    for (const r of runs) { ctx.fillStyle = r.color; x = drawRun(ctx, r.text, x, oy + i * lineH, trackPx); }
  });
  const img = ctx.getImageData(0, 0, cw, ch);
  let minX = cw, minY = ch, maxX = -1, maxY = -1;
  for (let y = 0; y < ch; y++) for (let xx = 0; xx < cw; xx++) if (img.data[(y * cw + xx) * 4 + 3] > 0) {
    minX = Math.min(minX, xx); maxX = Math.max(maxX, xx); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const tw = maxX - minX + 1, th = maxY - minY + 1;
  const trimmed = ctx.getImageData(minX, minY, tw, th);
  const left = t.x + (minX - ox), top = t.y + (minY - oy);
  const canvas = createCanvas(tw, th); canvas.getContext("2d").putImageData(trimmed, 0, 0);
  const runs = [];
  t.lines.forEach((line, i) => line.forEach((r, k) => runs.push({ text: r.text + (i < t.lines.length - 1 && k === line.length - 1 ? "\r" : ""), color: r.color })));
  return { imageData: { width: tw, height: th, data: new Uint8ClampedArray(trimmed.data) }, left, top, right: left + tw, bottom: top + th, canvas, text: runs.map((r) => r.text).join(""), runs };
}

function main() {
  const out = path.join(__dirname, "..", "samples");
  const comp = createCanvas(W, H), cctx = comp.getContext("2d");
  drawArtwork(cctx);
  const bg = cctx.getImageData(0, 0, W, H);
  const children = [{ id: 1, name: "배경 (노을 진 캠퍼스 은행나무길)", left: 0, top: 0, right: W, bottom: H, imageData: { width: W, height: H, data: new Uint8ClampedArray(bg.data) } }];
  let id = 2;
  for (const t of TEXTS) {
    const r = renderText(t);
    cctx.drawImage(r.canvas, r.left, r.top);
    const style = (hex) => {
      const s = { font: { name: FONTS[t.weight].ps }, fontSize: t.px, fillColor: hexToRgb(hex), fauxBold: false };
      if (t.leading) { s.autoLeading = false; s.leading = t.leading; }
      if (t.tracking) s.tracking = t.tracking;
      return s;
    };
    children.push({
      id: id++, name: t.name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, opacity: 1, imageData: r.imageData,
      text: {
        text: r.text,
        transform: [1, 0, 0, 1, t.x, t.y],
        style: style(r.runs[0].color),
        styleRuns: r.runs.length > 1 ? r.runs.map((x) => ({ length: x.text.length, style: style(x.color) })) : undefined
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
  fs.writeFileSync(path.join(out, "sample-uos.psd"), buf);
  fs.writeFileSync(path.join(out, "sample-uos.preview.png"), comp.toBuffer("image/png"));
  console.log(`sample-uos.psd: ${W}x${H}px, ${PPI}ppi (A1), 텍스트 레이어 ${TEXTS.length}개, ${(buf.length / 1024 / 1024).toFixed(1)}MB`);
}

main();
