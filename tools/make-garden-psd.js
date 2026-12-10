/*
 * 대표 예시 '밤의 온실' PSD를 만들어요. (A3 벽 포스터 29.7×42cm, 150ppi)
 *
 *   npm run sample:garden   →  samples/sample-garden.psd (+ .preview.png)
 *
 * 길잡이의 8가지 기준이 모두 '고치기 전 → 고친 뒤'로 크게 드러나게 만든 예시예요 (12/10 사용자 요청).
 *   1. 글자 크기   정보 글자(일시·장소·회차·티켓·접근성)가 2m 거리에서 너무 작아요 → 고치면 1.5배쯤 커져요 (오른쪽에 자리가 있어요)
 *                 17pt 로 두어 '큰 글자'(18pt)보다 작아요. 그래서 대비 기준이 7:1 이라 고치면 훨씬 밝아져요.
 *                 A3·150ppi 인 까닭: 17pt 가 포스터 폭에 비해 너무 작아 보이지 않게 (A2 에서는 같은 17pt 가 너무 작았어요, 12/10)
 *   2. 대비       정보 글자가 어두운 초록 위 짙은 회녹색이에요 → 밝게
 *   3. 굵기       정보 글자가 가는 글꼴(Light)이에요 → 굵게
 *   4. 간격       소개 글이 줄 간격 1.08배·자간 -70 으로 빽빽해요 → 1.5배·0 / 제목도 두 줄이 닿을 만큼 붙어 있어요
 *   5. 색각이상   제목은 주홍, 뒤는 초록 잎이에요. 보통 눈엔 또렷한데 적색맹·녹색맹 눈엔 잎에 묻혀요 → 밝게
 *                 회차의 '매진'(빨강)·'예매 가능'(초록)은 색으로만 달라요 → 굵게·밑줄
 *   6. 헷갈리는 글자  날짜 '2027. 7. 1'의 점과 1, 장소의 ㅂ·ㅎ(별빛 화원) → 참고로 알려요
 *   7. 대체텍스트   제목·일시·장소·가격·접근성이 다 있어서 초안이 잘 나와요. 그림(유리 온실·잎·꽃)은 말로 더해요
 *   8. 큰 글씨 안내문  같은 정보로 A4 한 장을 만들어요
 * 그림은 글자 뒤를 비워 둬서, 고친 뒤 배경 띠 없이 깔끔해요.
 * 글꼴 (Windows 기본): 제목 한컴 훈민정음 가로쓰기 · 영문 장식 Kunstler Script · 부제·이름표·정보 Noto Serif KR (정보는 가는 Light) · 머리글·소개·주최 Noto Sans KR
 * 그림·글자 자리는 A2(1654×2339) 기준 좌표로 적고, 그릴 때 K 배로 늘려요
 */
const fs = require("fs");
const path = require("path");
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const agPsd = require("ag-psd");

const FONT_DIR = "C:/Windows/Fonts";
GlobalFonts.registerFromPath(path.join(FONT_DIR, "NotoSansKR-VF.ttf"), "Noto Sans KR");
GlobalFonts.registerFromPath(path.join(FONT_DIR, "NotoSerifKR-VF.ttf"), "Noto Serif KR");
GlobalFonts.registerFromPath(path.join(FONT_DIR, "HancomHoonminjeongeumH.ttf"), "Hancom Hoonminjeongeum");
GlobalFonts.registerFromPath(path.join(FONT_DIR, "KUNSTLER.TTF"), "Kunstler Script");

const PPI = 150;
const PW = Math.round((297 / 25.4) * PPI); // A3 가로 297mm → 1754
const PH = Math.round((420 / 25.4) * PPI); // A3 세로 420mm → 2480
const W = 1654, H = 2339; // 그림·글자 자리를 적는 기준 크기
const K = PW / W;
const BG_TOP = "#0D241C", BG_BOTTOM = "#0A1B15";

// 같은 값이면 늘 같은 그림 (Math.random 대신)
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- 그림
function glow(ctx, x, y, r, rgb, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// 몬스테라 잎: (x, y) 줄기 끝에서 angle 방향으로 길이 L. 갈라진 틈은 뒤가 비쳐 보여요
function leaf(ctx, x, y, L, angle, color, opts = {}) {
  const s = Math.ceil(L * 1.3);
  const c = createCanvas(s * 2, s * 2), g = c.getContext("2d");
  g.translate(s, s);
  const w = L * (opts.wide || 0.48);
  // 잎 모양 (위쪽이 끝)
  const shape = () => {
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-w * 1.15, -L * 0.05, -w * 1.05, -L * 0.8, 0, -L);
    g.bezierCurveTo(w * 1.05, -L * 0.8, w * 1.15, -L * 0.05, 0, 0);
    g.closePath();
  };
  shape();
  const grad = g.createLinearGradient(-w, 0, w, -L);
  grad.addColorStop(0, opts.dark || shade(color, -0.25));
  grad.addColorStop(0.55, color);
  grad.addColorStop(1, opts.light || shade(color, 0.12));
  g.fillStyle = grad; g.fill();
  // 잎맥 (잎 안쪽만)
  g.save(); shape(); g.clip();
  g.strokeStyle = shade(color, opts.vein || 0.14); g.globalAlpha = 0.7; g.lineWidth = Math.max(2, L * 0.009); g.lineCap = "round";
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L * 0.97); g.stroke();
  const n = opts.slits == null ? 6 : opts.slits;
  g.lineWidth = Math.max(1.2, L * 0.004);
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1), yy = -L * (0.12 + t * 0.78);
    for (const side of [-1, 1]) {
      g.beginPath(); g.moveTo(0, yy); g.quadraticCurveTo(side * w * 0.5, yy - L * 0.05, side * w * 0.95, yy - L * 0.12); g.stroke();
    }
  }
  g.globalAlpha = 1;
  g.restore();
  // 갈라진 틈 (뒤가 보여요)
  if (n) {
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    for (let i = 1; i <= n; i += 1) {
      const t = (i - 0.3 + rand() * 0.3) / (n + 0.6), yy = -L * (0.16 + t * 0.72);
      for (const side of [-1, 1]) {
        if (opts.sparse && (i + (side > 0 ? 1 : 0)) % 2) continue;
        const x0 = side * w * (0.3 + rand() * 0.15), x1 = side * w * 1.4, lift = L * (0.13 + rand() * 0.04), gap = L * (0.03 + rand() * 0.02);
        g.beginPath();
        g.moveTo(x0, yy - L * 0.04);
        g.quadraticCurveTo((x0 + x1) / 2, yy - lift * 0.55 - gap * 0.2, x1, yy - lift - gap);
        g.lineTo(x1, yy - lift + gap);
        g.quadraticCurveTo((x0 + x1) / 2, yy - lift * 0.55 + gap * 0.6, x0, yy - L * 0.04 + 1);
        g.closePath(); g.fill();
      }
    }
    g.globalCompositeOperation = "source-over";
  }
  ctx.save();
  ctx.translate(x, y); ctx.rotate(angle);
  ctx.globalAlpha = opts.alpha || 1;
  if (opts.blur) ctx.filter = `blur(${opts.blur}px)`;
  ctx.drawImage(c, -s, -s);
  ctx.filter = "none";
  ctx.restore();
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

// 밤에 피는 꽃: 꽃잎 여러 장 + 노란 가운데
function flower(ctx, x, y, r, rot, petals = 6, color = "#E8553F") {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  glow(ctx, 0, 0, r * 2.2, "255,120,80", 0.12);
  for (let i = 0; i < petals; i++) {
    ctx.save(); ctx.rotate((i / petals) * Math.PI * 2);
    const g = ctx.createLinearGradient(0, 0, 0, -r);
    g.addColorStop(0, shade(color, -0.35)); g.addColorStop(1, shade(color, 0.08));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, -r * 0.52, r * 0.26, r * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#F6C35B";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// 유리 온실: 아치 지붕 + 창살, 안에서 따뜻한 불빛
function greenhouse(ctx, cx, base, w, h) {
  const left = cx - w / 2, right = cx + w / 2, wallTop = base - h * 0.42, top = base - h;
  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(left, base); ctx.lineTo(left, wallTop);
    ctx.bezierCurveTo(left, top + h * 0.05, cx - w * 0.28, top, cx, top);
    ctx.bezierCurveTo(cx + w * 0.28, top, right, top + h * 0.05, right, wallTop);
    ctx.lineTo(right, base); ctx.closePath();
  };
  // 안쪽 불빛
  ctx.save(); outline(); ctx.clip();
  const g = ctx.createRadialGradient(cx, base - h * 0.35, 0, cx, base - h * 0.35, w * 0.75);
  g.addColorStop(0, "rgba(255,196,120,0.42)"); g.addColorStop(0.55, "rgba(230,150,80,0.16)"); g.addColorStop(1, "rgba(120,80,40,0.05)");
  ctx.fillStyle = g; ctx.fillRect(left, top, w, h);
  // 안쪽 나무 그림자
  for (let i = 0; i < 7; i++) leaf(ctx, left + w * (0.1 + i * 0.13), base, h * (0.32 + rand() * 0.18), (rand() - 0.5) * 1.1, "#1B3B2B", { slits: 0, alpha: 0.85 });
  ctx.restore();
  // 창살
  ctx.strokeStyle = "rgba(255,222,170,0.55)"; ctx.lineWidth = 3;
  outline(); ctx.stroke();
  ctx.lineWidth = 1.6; ctx.strokeStyle = "rgba(255,222,170,0.32)";
  ctx.save(); outline(); ctx.clip();
  for (let i = 1; i < 8; i++) { const x = left + (w * i) / 8; ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, top); ctx.stroke(); }
  for (let y = base - h * 0.14; y > top; y -= h * 0.14) { ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); }
  ctx.restore();
  // 바닥 빛 번짐
  glow(ctx, cx, base, w * 0.6, "255,190,110", 0.1);
}

function drawArtwork(ctx) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, BG_TOP); bg.addColorStop(1, BG_BOTTOM);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  glow(ctx, 1280, 760, 820, "60,120,80", 0.22); // 오른쪽 숲 빛
  glow(ctx, 1260, 420, 120, "255,236,200", 0.25); // 달 번짐
  ctx.fillStyle = "#F3E7CF"; ctx.beginPath(); ctx.arc(1260, 420, 46, 0, Math.PI * 2); ctx.fill();

  // 온실 (오른쪽)
  greenhouse(ctx, 1250, 1240, 620, 640);

  // 뒤쪽 잎 (어둡게)
  leaf(ctx, 1700, 1250, 700, -1.05, "#183D2C", { alpha: 0.9, blur: 6 });
  leaf(ctx, 1500, -60, 620, 2.7, "#1A4231", { alpha: 0.9, blur: 6 });
  leaf(ctx, 1080, -120, 420, 3.5, "#163828", { blur: 8, slits: 4 });

  // 제목 뒤 큰 잎 (초록: 주홍 제목과 밝기가 비슷해서 색각이상 눈엔 섞여요)
  leaf(ctx, 160, 1060, 980, 0.52, "#2C6B47", { wide: 0.5, slits: 5, sparse: true, vein: 0.1 });
  leaf(ctx, -80, 300, 520, 1.9, "#1D4A33", { slits: 4, blur: 4 });

  // 오른쪽 앞 잎
  leaf(ctx, 1700, 520, 640, -1.55, "#2F7349", { slits: 6 });
  leaf(ctx, 1740, 1360, 520, -0.7, "#285F40", { slits: 5 });
  // 아래 오른쪽 끝 어두운 풀 (글자가 커질 자리는 비워요)
  leaf(ctx, 1720, H + 60, 560, -0.45, "#183F2D", { slits: 4, blur: 3 });
  leaf(ctx, 1560, H + 80, 420, 0.15, "#143426", { slits: 3, blur: 5, alpha: 0.9 });

  // 꽃
  flower(ctx, 1010, 1150, 56, 0.3, 6);
  flower(ctx, 1475, 1190, 44, 1.1, 6, "#D9483A");
  flower(ctx, 1555, 760, 62, 0.6, 7);
  flower(ctx, 1170, 400, 38, 0.2, 6, "#D9483A");
  flower(ctx, 1590, 1520, 40, 0.9, 6);

  // 반딧불·랜턴
  for (const [x, y, r] of [[980, 760, 6], [1060, 640, 4], [1380, 980, 5], [1530, 1040, 4], [1180, 560, 3], [1440, 300, 4], [1000, 980, 3], [1600, 960, 3], [870, 470, 3]]) {
    glow(ctx, x, y, r * 7, "255,214,130", 0.35);
    ctx.fillStyle = "#FFE7B0"; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  // 정보 위 가는 선
  ctx.fillStyle = "rgba(220,240,228,0.16)";
  ctx.fillRect(118, 1352, W - 236, 2);
}

// ---------------------------------------------------------------- 글자
// lines(여러 줄), runs(한 줄 안에서 색만 다른 구간), family(sans·serif), weight, tracking(1/1000em), leading(px)
const FONTS = {
  sans: { family: "Noto Sans KR", ps: { 300: "NotoSansKR-Light", 400: "NotoSansKR-Regular", 500: "NotoSansKR-Medium", 700: "NotoSansKR-Bold" } },
  serif: { family: "Noto Serif KR", ps: { 300: "NotoSerifKR-Light", 500: "NotoSerifKR-Medium", 600: "NotoSerifKR-SemiBold", 700: "NotoSerifKR-Bold", 900: "NotoSerifKR-Black" } },
  hoon: { family: "Hancom Hoonminjeongeum", ps: { 400: "HancomHoonminjeongeumH" } },
  script: { family: "Kunstler Script", ps: { 400: "KunstlerScript" } }
};
const LABEL = "#E2B45E", VALUE = "#4F6E60", DIM = "#4A675A"; // 이름표는 호박색 (빨강이면 색각이상 눈에 어두워져 이름표마다 경고가 나와요)
const ROW_X = 118, VALUE_X = 236; // 이름표와 가까워야 (policies.labelLayout.sideGap) 값 글자가 그 역할(장소 등)을 받아요
const row = (name, label, y, value) => [
  { name: name + " 이름표", lines: [[{ text: label, color: LABEL }]], family: "serif", weight: 700, px: 30, x: ROW_X, y },
  Object.assign({ name, family: "serif", weight: 300, px: 34, x: VALUE_X, y }, value) // 34×K = 36px = 17.3pt: 큰 글자(18pt)보다 작아서 대비 기준이 7:1 이에요
];
const TEXTS = [
  { name: "머리글", lines: [[{ text: "SEOUL CITY BOTANIC GARDEN  ·  NIGHT OPENING 2027", color: DIM }]], family: "sans", weight: 300, px: 26, x: 118, y: 170, tracking: 260 },
  // 두 줄이 거의 닿아요 (줄 간격 0.77배, 큰 글자 기준 0.8배)
  { name: "제목", lines: [[{ text: "밤의", color: "#E8553F" }], [{ text: "온실", color: "#E8553F" }]], family: "hoon", weight: 400, px: 330, leading: 254, x: 96, y: 640 },
  // 영문 장식 손글씨: 제목 위에 비스듬히 걸쳐요
  { name: "영문 장식", lines: [[{ text: "Night Greenhouse", color: "#F7F0E0" }]], family: "script", weight: 400, px: 150, x: 330, y: 292 },
  { name: "부제", lines: [[{ text: "꽃이 피는 밤, 유리 온실 산책", color: "#D7E6DC" }]], family: "serif", weight: 600, px: 50, x: 118, y: 1020 },
  // 빽빽한 소개 글 (줄 간격 1.08배, 자간 -70)
  {
    name: "소개",
    lines: [
      [{ text: "해가 지면 유리 온실에 하나둘 불이 켜져요.", color: "#6F8C7E" }],
      [{ text: "낮에는 볼 수 없던 밤에 피는 꽃들이 천천히 깨어나고,", color: "#6F8C7E" }],
      [{ text: "랜턴을 든 채 열대 숲 사이를 조용히 걸을 수 있어요.", color: "#6F8C7E" }]
    ],
    family: "sans", weight: 400, px: 28, leading: 30, tracking: -70, x: 118, y: 1110
  },
  ...row("일시", "일시", 1470, { lines: [[{ text: "2027. 7. 1 — 8. 31  ·  매일 19:00 – 22:00 (월요일 휴관)", color: VALUE }]] }),
  ...row("장소", "장소", 1590, { lines: [[{ text: "시립 식물원 별빛 화원 온실  ·  마곡나루역 3번 출구", color: VALUE }]] }),
  ...row("회차", "회차", 1710, { lines: [[{ text: "7월 ", color: VALUE }, { text: "매진", color: "#D9483A" }, { text: "  ·  8월 ", color: VALUE }, { text: "예매 가능", color: "#3E9A5E" }]] }),
  ...row("티켓", "티켓", 1830, { lines: [[{ text: "성인 15,000원  ·  어린이 9,000원", color: VALUE }], [{ text: "예매 ○○티켓 (6.1 오후 2시 오픈)", color: VALUE }]], leading: 52 }),
  ...row("접근성 안내", "접근성", 2010, { lines: [[{ text: "휠체어 경로  ·  수어 해설 (토 20:00)  ·  점자 안내도", color: VALUE }]] }),
  { name: "주최", lines: [[{ text: "주최 시립 식물원   후원 ○○구   문의 02-1234-5678", color: "#4A675A" }]], family: "sans", weight: 400, px: 24, x: 118, y: 2235 }
];

const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };

function renderText(t0) {
  const t = Object.assign({}, t0, { px: t0.px * K, x: t0.x * K, y: t0.y * K, leading: t0.leading && t0.leading * K });
  const font = `${t.weight} ${t.px}px "${FONTS[t.family].family}"`;
  const track = ((t.tracking || 0) / 1000) * t.px;
  const leading = t.leading || Math.round(t.px * 1.2);
  const probe = createCanvas(10, 10).getContext("2d");
  probe.font = font;
  const widthOf = (s) => [...s].reduce((w, ch) => w + probe.measureText(ch).width + track, 0);
  const lineW = t.lines.map((runs) => runs.reduce((w, r) => w + (track ? widthOf(r.text) : probe.measureText(r.text).width), 0));
  const pad = Math.ceil(t.px * 0.5);
  const cw = Math.ceil(Math.max(...lineW)) + pad * 2, ch = Math.ceil(t.px * 1.4 + leading * (t.lines.length - 1)) + pad * 2;
  const c = createCanvas(cw, ch), ctx = c.getContext("2d");
  ctx.font = font; ctx.textBaseline = "alphabetic";
  const ox = pad, oy = pad + Math.ceil(t.px * 1.1);
  t.lines.forEach((runs, li) => {
    let x = ox;
    for (const r of runs) {
      ctx.fillStyle = r.color;
      if (track) for (const chh of r.text) { ctx.fillText(chh, x, oy + li * leading); x += ctx.measureText(chh).width + track; }
      else { ctx.fillText(r.text, x, oy + li * leading); x += ctx.measureText(r.text).width; }
    }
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
  const text = t.lines.map((runs) => runs.map((r) => r.text).join("")).join("\r");
  return { imageData: { width: tw, height: th, data: new Uint8ClampedArray(trimmed.data) }, left, top, right: left + tw, bottom: top + th, canvas, text };
}

function main() {
  const out = path.join(__dirname, "..", "samples");
  const comp = createCanvas(PW, PH), cctx = comp.getContext("2d");
  cctx.save(); cctx.scale(K, K); drawArtwork(cctx); cctx.restore();
  const bg = cctx.getImageData(0, 0, PW, PH);
  const children = [{ id: 1, name: "배경", left: 0, top: 0, right: PW, bottom: PH, imageData: { width: PW, height: PH, data: new Uint8ClampedArray(bg.data) } }];
  let id = 2;
  for (const t of TEXTS) {
    const r = renderText(t);
    cctx.drawImage(r.canvas, r.left, r.top);
    const style = (hex) => {
      const s = { font: { name: FONTS[t.family].ps[t.weight] }, fontSize: t.px * K, fillColor: hexToRgb(hex), fauxBold: false };
      if (t.tracking) s.tracking = t.tracking;
      if (t.leading) { s.leading = t.leading * K; s.autoLeading = false; }
      return s;
    };
    // 색 구간: 줄을 이은 글 기준 (줄바꿈 \r 도 한 글자)
    const runs = [];
    t.lines.forEach((line, li) => {
      line.forEach((x, k) => runs.push({ length: x.text.length + (li < t.lines.length - 1 && k === line.length - 1 ? 1 : 0), style: style(x.color) }));
    });
    const multiColor = new Set(runs.map((x) => JSON.stringify(x.style.fillColor))).size > 1;
    children.push({
      id: id++, name: t.name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, opacity: 1, imageData: r.imageData,
      text: {
        text: r.text,
        transform: [1, 0, 0, 1, t.x * K, t.y * K],
        style: style(t.lines[0][0].color),
        styleRuns: multiColor ? runs : undefined
      }
    });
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
