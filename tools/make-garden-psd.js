/*
 * 대표 예시 '달의 정원' PSD를 만들어요. (A3 벽 포스터 29.7×42cm, 150ppi)
 *
 *   npm run sample:garden   →  samples/sample-garden.psd (+ .preview.png)
 *
 * 사용자가 직접 만든 디자인(12/11)을 그대로 옮겼어요: 연한 세이지 바탕 · 점으로 찍은 초록 구슬 셋 ·
 * 세로로 쓴 제목 · 구슬을 따라 휘어진 글 · 흩어진 정보(왼쪽 날짜, 오른쪽 아래 시간·장소).
 * 길잡이의 8가지 기준이 모두 '고치기 전 → 고친 뒤'로 드러나게 몇 군데만 바꿨어요:
 *
 *   1. 글자 크기   오른쪽 아래 정보 글자(시간·관람료·장소·접근성)가 2m 거리에서 작아요 → 고치면 1.5배쯤 커져요
 *                 17pt 로 두어 '큰 글자'(18pt)보다 작아요. 그래서 대비 기준이 7:1 이라 고치면 꽤 진해져요
 *   2. 대비       세이지 바탕 위 연한 초록 글자예요 → 진하게
 *   3. 굵기       가는 글꼴(Noto Sans KR Light)이에요 → 굵게
 *   4. 간격       시간 세 줄이 줄 간격 1.15배로 붙어 있어요 / 구슬 위 인용문은 자간 -60 → 넓게
 *   5. 색각이상   '다섯번째 정지우 작가 개인전'을 산호빛 빨강으로 초록 구슬 위에 썼어요. 적색맹 눈엔 구슬에 묻혀요
 *                 → 고치면 흰색 (원래 디자인의 색이에요). '개관'(초록)·'휴관'(빨강)이 색으로만 달라요 → 굵게·밑줄
 *   6. 헷갈리는 글자  날짜 2022.07.12 의 점과 1, Open 10am 의 0·o, 번째·선별하였습니다의 ㅂ·ㅎ·ㅐ·ㅕ
 *   7. 대체텍스트   제목·일시·장소·가격·접근성이 있어서 초안이 잘 나와요. 그림(점 구슬)은 말로 더해요
 *   8. 큰 글씨 안내문  같은 정보로 A4 한 장을 만들어요
 * 휘어진 글: 그림은 원호를 따라 직접 그리고, 포토샵에서도 휘게 텍스트 뒤틀기(arc)를 걸어 뒀어요 (모양은 '확인 필요')
 * 글꼴 (Windows 기본): Noto Sans KR (Light·Regular)
 * 그림·글자 자리는 1654×2339 기준 좌표로 적고, 그릴 때 K 배로 늘려요
 */
const fs = require("fs");
const path = require("path");
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const agPsd = require("ag-psd");

const FONT_DIR = "C:/Windows/Fonts";
GlobalFonts.registerFromPath(path.join(FONT_DIR, "NotoSansKR-VF.ttf"), "Noto Sans KR");

const PPI = 150;
const PW = Math.round((297 / 25.4) * PPI); // A3 가로 297mm → 1754
const PH = Math.round((420 / 25.4) * PPI); // A3 세로 420mm → 2480
const W = 1654, H = 2339; // 그림·글자 자리를 적는 기준 크기
const K = PW / W;

const SAGE = "#DCE4BF";
const DOT = [76, 122, 67]; // 구슬 점 색 #4C7A43
// 구슬: 가운데(x,y), 반지름(rx,ry), 점이 빽빽한 쪽(dir, 라디안), 빽빽함이 바뀌는 구간(lo~hi)
const ORBS = [
  { x: 300, y: 450, rx: 418, ry: 418, dir: 0, lo: 0.12, hi: 0.8 },     // 위 왼쪽: 오른쪽이 진해요 (제목 자리는 옅게)
  { x: 1320, y: 1200, rx: 440, ry: 440, dir: 2.0, lo: -0.75, hi: -0.2, solid: true }, // 가운데 오른쪽: 아래쪽이 꽉 차요 (부제 자리)
  { x: 508, y: 2040, rx: 480, ry: 150, dir: 2.8, lo: -0.45, hi: 0.5 }   // 아래 왼쪽 납작한 구슬
];

// 같은 값이면 늘 같은 그림 (Math.random 대신)
let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- 그림
// 바탕과 점 구슬을 실제 크기(PW×PH) 픽셀에 바로 찍어요: 2×2 칸마다 '빽빽함' 확률로 점을 찍어 스티플처럼 보여요
function drawArtwork(img) {
  const d = img.data, s = parseInt(SAGE.slice(1), 16);
  const sr = (s >> 16) & 255, sg = (s >> 8) & 255, sb = s & 255;
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const i = (y * PW + x) * 4;
    d[i] = sr; d[i + 1] = sg; d[i + 2] = sb; d[i + 3] = 255;
  }
  const B = 1;
  for (const o of ORBS) {
    const cx = o.x * K, cy = o.y * K, rx = o.rx * K, ry = o.ry * K;
    const ux = Math.cos(o.dir), uy = Math.sin(o.dir);
    for (let by = Math.max(0, Math.floor(cy - ry)); by < Math.min(PH, cy + ry); by += B) {
      for (let bx = Math.max(0, Math.floor(cx - rx)); bx < Math.min(PW, cx + rx); bx += B) {
        const nx = (bx - cx) / rx, ny = (by - cy) / ry, rr = nx * nx + ny * ny;
        if (rr > 1) continue;
        // 빽빽한 쪽으로 갈수록 점이 많아지고, 가장자리 가까이 둥근 맛을 살려요
        let p = smooth(o.lo, o.hi, nx * ux + ny * uy);
        if (o.solid) p = p >= 0.999 ? 1 : p * 0.97;
        else { p = p * (0.55 + 0.45 * Math.sqrt(1 - rr)) + 0.18 * smooth(0.9, 1, rr) * p; p = Math.min(0.97, p * 1.15); }
        if (rand() > p) continue;
        const size = rand() < 0.2 ? 2 : 1;
        for (let yy = by; yy < Math.min(PH, by + size); yy++) for (let xx = bx; xx < Math.min(PW, bx + size); xx++) {
          const i = (yy * PW + xx) * 4;
          d[i] = DOT[0]; d[i + 1] = DOT[1]; d[i + 2] = DOT[2];
        }
      }
    }
  }
}

// ---------------------------------------------------------------- 글자
// lines(여러 줄), runs(한 줄 안에서 색만 다른 구간), weight, tracking(1/1000em), leading(px)
// align: left(기본)·center·right — x 는 왼쪽 끝·가운데·오른쪽 끝 (포토샵 문단 정렬과 같아요)
// arc: { cx, cy, r, start } 이면 원호를 따라 휘어 써요 (start: 첫 글자 각도, 시계 방향으로 나가요)
const FAMILY = "Noto Sans KR";
const PS = { 300: "NotoSansKR-Light", 400: "NotoSansKR-Regular", 500: "NotoSansKR-Medium" };
const INFO = "#8FAE80"; // 연한 초록: 세이지 바탕 위 대비 약 2:1
const RED = "#E8553F";  // 산호빛 빨강: 초록 구슬과 보통 눈엔 구별되지만 적색맹 눈엔 같아요
// 정보 글자: 34×K = 36px = 17.3pt (큰 글자 18pt 보다 작아서 대비 기준이 7:1 이에요)
const info = (o) => Object.assign({ weight: 300, px: 34, align: "right", x: 1500 }, o);
const TEXTS = [
  // 세로 제목 (한 글자씩 네 줄)
  { name: "제목", lines: [[{ text: "달의 정원", color: "#86AA75" }]], weight: 300, px: 150, vertical: { pitch: 1.4, space: 0.35 }, x: 180, y: 200 },
  // 위 오른쪽 구슬 위 인용문: 원호를 따라, 자간 -60
  { name: "인용문", lines: [[{ text: "“제주도에서 2년간 거주하며 그린 작품들을 선별하였습니다.”", color: "#7DA26C" }]], weight: 400, px: 30, tracking: -60, arc: { cx: 700, cy: 1160, r: 900, start: -1.5 } },
  // 가운데 구슬 위 부제: 원호를 따라, 산호빛 빨강
  { name: "부제", lines: [[{ text: "다섯번째 정지우 작가 개인전", color: RED }]], weight: 400, px: 48, arc: { cx: 1290, cy: 1780, r: 430, start: -2.3 } },
  // 왼쪽 날짜
  { name: "날짜", lines: [[{ text: "2022.07.12 – 8.31", color: INFO }]], weight: 300, px: 58, x: 180, y: 1800 },
  // 오른쪽 아래: 시간 세 줄(줄 간격 1.15배) · 관람료 · 장소 · 접근성
  info({ name: "시간", lines: [[{ text: "화요일 – 일요일 ", color: INFO }, { text: "개관", color: "#3E9A5E" }], [{ text: "Open 10am – 5pm", color: INFO }], [{ text: "월요일 ", color: INFO }, { text: "휴관", color: "#D9483A" }]], leading: 39, y: 1790 }),
  info({ name: "관람료", lines: [[{ text: "관람료 무료", color: INFO }]], y: 1990 }),
  info({ name: "장소", lines: [[{ text: "칸비갤러리 서희관", color: INFO }]], y: 2070 }),
  info({ name: "접근성 안내", lines: [[{ text: "휠체어 출입 가능  ·  음성 해설", color: INFO }]], y: 2150 })
];

const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };
const fontOf = (t) => `${t.weight} ${t.px}px "${FAMILY}"`;

// 다 그린 캔버스에서 글자 부분만 잘라 레이어로 만들어요
function trim(c, offX, offY, t) {
  const ctx = c.getContext("2d"), cw = c.width, ch = c.height;
  const img = ctx.getImageData(0, 0, cw, ch);
  let minX = cw, minY = ch, maxX = -1, maxY = -1;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (img.data[(y * cw + x) * 4 + 3] > 0) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const tw = maxX - minX + 1, th = maxY - minY + 1;
  const trimmed = ctx.getImageData(minX, minY, tw, th);
  const left = Math.round(offX + minX), top = Math.round(offY + minY);
  const canvas = createCanvas(tw, th); canvas.getContext("2d").putImageData(trimmed, 0, 0);
  const text = t.lines.map((runs) => runs.map((r) => r.text).join("")).join("\r");
  return { imageData: { width: tw, height: th, data: new Uint8ClampedArray(trimmed.data) }, left, top, right: left + tw, bottom: top + th, canvas, text };
}

function renderText(t0) {
  const t = Object.assign({}, t0, { px: t0.px * K, x: t0.x * K, y: t0.y * K, leading: t0.leading && t0.leading * K });
  const track = ((t.tracking || 0) / 1000) * t.px;
  const leading = t.leading || Math.round(t.px * 1.2);
  const probe = createCanvas(10, 10).getContext("2d");
  probe.font = fontOf(t);
  const widthOf = (s) => [...s].reduce((w, ch) => w + probe.measureText(ch).width + track, 0);
  const lineW = t.lines.map((runs) => runs.reduce((w, r) => w + (track ? widthOf(r.text) : probe.measureText(r.text).width), 0));
  const maxW = Math.max(...lineW);
  const pad = Math.ceil(t.px * 0.5);
  const cw = Math.ceil(maxW) + pad * 2, ch = Math.ceil(t.px * 1.4 + leading * (t.lines.length - 1)) + pad * 2;
  const c = createCanvas(cw, ch), ctx = c.getContext("2d");
  ctx.font = fontOf(t); ctx.textBaseline = "alphabetic";
  const ox = pad + (t.align === "center" ? maxW / 2 : t.align === "right" ? maxW : 0), oy = pad + Math.ceil(t.px * 1.1);
  t.lines.forEach((runs, li) => {
    let x = ox - (t.align === "center" ? lineW[li] / 2 : t.align === "right" ? lineW[li] : 0);
    for (const r of runs) {
      ctx.fillStyle = r.color;
      if (track) for (const chh of r.text) { ctx.fillText(chh, x, oy + li * leading); x += ctx.measureText(chh).width + track; }
      else { ctx.fillText(r.text, x, oy + li * leading); x += ctx.measureText(r.text).width; }
    }
  });
  return trim(c, t.x - ox, t.y - oy, t0);
}

// 세로쓰기: 한 글자씩 아래로 (pitch: 글자 사이 간격 em, space: 띄어쓰기 em). x,y 는 첫 글자의 왼쪽 위
function renderVertical(t0) {
  const px = t0.px * K, v = t0.vertical;
  const c = createCanvas(PW, PH), ctx = c.getContext("2d");
  ctx.font = fontOf(Object.assign({}, t0, { px })); ctx.textBaseline = "top"; ctx.textAlign = "center";
  let y = t0.y * K;
  ctx.fillStyle = t0.lines[0][0].color;
  for (const chh of t0.lines[0][0].text) {
    if (chh === " ") { y += px * v.space; continue; }
    ctx.fillText(chh, t0.x * K + px / 2, y); y += px * v.pitch;
  }
  return trim(c, 0, 0, t0);
}

// 원호를 따라 한 글자씩 돌려 써요 (각 글자의 아래가 원의 가운데를 봐요)
function renderArc(t0) {
  const a = t0.arc, px = t0.px * K, R = a.r * K, cx = a.cx * K, cy = a.cy * K;
  const track = ((t0.tracking || 0) / 1000) * px;
  const c = createCanvas(PW, PH), ctx = c.getContext("2d");
  ctx.font = fontOf(Object.assign({}, t0, { px })); ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
  let ang = a.start;
  for (const r of t0.lines[0]) {
    ctx.fillStyle = r.color;
    for (const chh of r.text) {
      const w = ctx.measureText(chh).width;
      ang += (w / 2) / R;
      ctx.save(); ctx.translate(cx + R * Math.cos(ang), cy + R * Math.sin(ang)); ctx.rotate(ang + Math.PI / 2);
      ctx.fillText(chh, 0, 0); ctx.restore();
      ang += (w / 2 + track) / R;
    }
  }
  const r = trim(c, 0, 0, t0);
  r.origin = [cx + R * Math.cos(a.start), cy + R * Math.sin(a.start)];
  r.sweep = ang - a.start;
  return r;
}

function main() {
  const out = path.join(__dirname, "..", "samples");
  const comp = createCanvas(PW, PH), cctx = comp.getContext("2d");
  const bg = cctx.createImageData(PW, PH);
  drawArtwork(bg);
  cctx.putImageData(bg, 0, 0);
  const children = [{ id: 1, name: "배경", left: 0, top: 0, right: PW, bottom: PH, imageData: { width: PW, height: PH, data: new Uint8ClampedArray(bg.data) } }];
  let id = 2;
  for (const t of TEXTS) {
    const r = t.arc ? renderArc(t) : t.vertical ? renderVertical(t) : renderText(t);
    cctx.drawImage(r.canvas, r.left, r.top);
    const style = (hex) => {
      const s = { font: { name: PS[t.weight] }, fontSize: t.px * K, fillColor: hexToRgb(hex), fauxBold: false };
      if (t.tracking) s.tracking = t.tracking;
      if (t.vertical) s.tracking = Math.round((t.vertical.pitch - 1) * 1000); // 세로쓰기 글자 간격
      if (t.leading) { s.leading = t.leading * K; s.autoLeading = false; }
      return s;
    };
    // 색 구간: 줄을 이은 글 기준 (줄바꿈 \r 도 한 글자)
    const runs = [];
    t.lines.forEach((line, li) => {
      line.forEach((x, k) => runs.push({ length: x.text.length + (li < t.lines.length - 1 && k === line.length - 1 ? 1 : 0), style: style(x.color) }));
    });
    const multiColor = new Set(runs.map((x) => JSON.stringify(x.style.fillColor))).size > 1;
    const text = {
      text: r.text,
      transform: t.arc ? [1, 0, 0, 1, r.origin[0], r.origin[1]] : [1, 0, 0, 1, t.x * K, t.y * K],
      style: style(t.lines[0][0].color),
      styleRuns: multiColor ? runs : undefined
    };
    if (t.align && t.align !== "left") text.paragraphStyle = { justification: t.align };
    if (t.vertical) text.orientation = "vertical"; // 포토샵 세로 문자 (모양은 '확인 필요')
    // 포토샵에서도 휘어 보이게: 텍스트 뒤틀기 '부채꼴(arc)' — 휜 정도는 그린 원호에 맞춰 어림했어요
    if (t.arc) text.warp = { style: "arc", value: Math.round(Math.min(100, (r.sweep / Math.PI) * 100)), perspective: 0, perspectiveOther: 0, rotate: "horizontal" };
    children.push({ id: id++, name: t.name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, opacity: 1, imageData: r.imageData, text });
  }
  const compData = cctx.getImageData(0, 0, PW, PH);
  const psd = {
    colorMode: 3, width: PW, height: PH,
    imageResources: { resolutionInfo: { horizontalResolution: PPI, horizontalResolutionUnit: "PPI", widthUnit: "Centimeters", verticalResolution: PPI, verticalResolutionUnit: "PPI", heightUnit: "Centimeters" } },
    imageData: { width: PW, height: PH, data: new Uint8ClampedArray(compData.data) },
    children
  };
  const buf = agPsd.writePsdBuffer(psd, { invalidateTextLayers: true, compress: true });
  fs.writeFileSync(path.join(out, "sample-garden.psd"), buf);
  fs.writeFileSync(path.join(out, "sample-garden.preview.png"), comp.toBuffer("image/png"));
  console.log(`sample-garden.psd: ${PW}x${PH}px, ${PPI}ppi (A3), 글자 레이어 ${TEXTS.length}개, ${(buf.length / 1024 / 1024).toFixed(1)}MB`);
}

main();
