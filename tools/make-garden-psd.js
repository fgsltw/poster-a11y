/*
 * 대표 예시 '달의 정원' PSD를 만들어요. (A3 벽 포스터 29.7×42cm, 150ppi)
 *
 *   npm run sample:garden   →  samples/sample-garden.psd (+ .preview.png)
 *
 * 길잡이의 8가지 기준이 모두 '고치기 전 → 고친 뒤'로 크게 드러나게 만든 예시예요 (12/10~11 사용자 요청).
 * 실제 전시·행사 포스터처럼 정보가 한곳에 모여 있지 않고 흩어져 있어요:
 *   위 왼쪽 머리글 · 위 가운데 부제 · 위 오른쪽 소개 글 · 가운데 달과 제목 · 아래 왼쪽 시간·입장료·회차 · 아래 오른쪽 큰 날짜와 장소 · 맨 아래 접근성·주최
 *
 *   1. 글자 크기   시간·입장료·회차·장소·접근성 글자가 2m 거리에서 작아요 → 고치면 1.5배쯤 커져요 (둘레에 자리를 비워 뒀어요)
 *                 17pt 로 두어 '큰 글자'(18pt)보다 작아요. 그래서 대비 기준이 7:1 이라 고치면 훨씬 밝아져요
 *   2. 대비       깊은 초록 밤하늘 위 흐린 회녹색 글자예요 → 밝게
 *   3. 굵기       정보 글자가 가는 글꼴(Noto Serif KR Light)이에요 → 굵게
 *   4. 간격       소개 글이 줄 간격 1.08배·자간 -70 으로 빽빽해요 → 1.5배·0 / 제목 두 줄도 붙어 있어요
 *   5. 색각이상   제목은 산호빛 빨강, 뒤는 보랏빛 달이에요. 보통 눈엔 보이는데 적색맹 눈엔 달에 묻혀요 → 밝게
 *                 '매진'(빨강)·'예매 가능'(초록)은 색으로만 달라요 → 굵게·밑줄
 *   6. 헷갈리는 글자  날짜 07.01 의 점과 1, 6.10 OPEN 의 0·O, 별빛 화원의 ㅂ·ㅎ, ㅐ·ㅔ, ㅕ → 참고로 알려요
 *   7. 대체텍스트   제목·일시·장소·가격·접근성이 다 있어서 초안이 잘 나와요. 그림(초록 구슬·별·물결선·잎)은 말로 더해요
 * 색 (12/11): 깊은 초록 밤 · 산호빛 제목 · 크림·금빛 별과 선. 보라를 섞으면 빨강·초록과 어울리지 않아 뺐어요
 *   8. 큰 글씨 안내문  같은 정보로 A4 한 장을 만들어요
 * 글꼴 (Windows 기본): 제목 한컴 훈민정음 가로쓰기 · 영문 장식 Kunstler Script · 부제·날짜·정보 Noto Serif KR · 소개·주최 Noto Sans KR
 * 그림·글자 자리는 1654×2339 기준 좌표로 적고, 그릴 때 K 배로 늘려요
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
const MOON = { x: 830, y: 1150, r: 480 };

// 같은 값이면 늘 같은 그림 (Math.random 대신)
let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- 그림
function glow(ctx, x, y, r, rgb, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// 네 갈래 반짝이 별
function sparkle(ctx, x, y, r, a = 1) {
  glow(ctx, x, y, r * 1.6, "255,236,200", 0.26 * a);
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = `rgba(255,248,232,${a})`;
  const k = r * 0.12;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(k, -k, r, 0);
  ctx.quadraticCurveTo(k, k, 0, r);
  ctx.quadraticCurveTo(-k, k, -r, 0);
  ctx.quadraticCurveTo(-k, -k, 0, -r);
  ctx.fill();
  ctx.restore();
}

// 물결선 묶음: 가는 선 n 개가 조금씩 어긋나며 흘러요
function waves(ctx, { y0, amp, len, n, gap, phase, tilt, alpha }) {
  ctx.lineWidth = 1.3;
  for (let i = 0; i < n; i++) {
    ctx.strokeStyle = `rgba(205,232,212,${alpha * (0.45 + 0.55 * Math.sin((i / n) * Math.PI))})`;
    ctx.beginPath();
    for (let x = -60; x <= W + 60; x += 8) {
      const t = x / len + phase + i * 0.045;
      const y = y0 + i * gap + Math.sin(t * Math.PI * 2) * amp * (0.7 + 0.3 * Math.sin(i * 0.3)) + Math.sin(t * 3.1 + i * 0.1) * amp * 0.25 + (x - W / 2) * tilt;
      if (x === -60) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

// 달: 짙은 초록 정원 구슬 + 고운 점 무늬 (빛을 받는 왼쪽 위가 촘촘해요)
//   초록인 까닭: 산호빛 빨강 제목이 적색맹 눈에는 초록과 같은 올리브색이 되어 묻혀요 (보라 위에서는 파랑 위 올리브로 보여 묻히지 않았어요)
//   짙은 까닭: 고친 흰 제목이 대비 기준(큰 글자 4.5:1)을 넘을 수 있게
function moon(ctx) {
  const { x, y, r } = MOON;
  glow(ctx, x, y, r * 1.45, "110,170,140", 0.16);
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, "#44704A"); g.addColorStop(0.6, "#365E40"); g.addColorStop(1, "#2C4E3A");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  // 점 무늬
  for (let i = 0; i < 26000; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    const lit = 1 - Math.hypot(px - (x - r * 0.4), py - (y - r * 0.45)) / (r * 2); // 빛 쪽일수록 1
    if (rand() > lit * lit * 1.1) continue;
    ctx.fillStyle = `rgba(225,245,230,${0.1 + 0.18 * lit})`;
    ctx.fillRect(px, py, 1.6, 1.6);
  }
  // 테두리 빛
  ctx.strokeStyle = "rgba(200,235,215,0.3)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
}

// 선으로만 그린 잎: 바깥선 + 가운데 잎맥 + 옆 잎맥
function leafLine(ctx, x, y, L, angle, alpha = 0.32) {
  const w = L * 0.36;
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.strokeStyle = `rgba(226,205,150,${alpha})`; ctx.lineWidth = 2; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-w * 1.2, -L * 0.15, -w * 0.9, -L * 0.8, 0, -L);
  ctx.bezierCurveTo(w * 0.9, -L * 0.8, w * 1.2, -L * 0.15, 0, 0);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, L * 0.12); ctx.lineTo(0, -L * 0.96); ctx.stroke();
  ctx.lineWidth = 1.3;
  for (let i = 1; i <= 6; i++) {
    const yy = -L * (0.1 + i * 0.12);
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, yy); ctx.quadraticCurveTo(side * w * 0.45, yy - L * 0.04, side * w * 0.8, yy - L * 0.13); ctx.stroke(); }
  }
  ctx.restore();
}

function drawArtwork(ctx) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#173A30"); bg.addColorStop(0.5, "#112B24"); bg.addColorStop(1, "#0A1B17");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  glow(ctx, MOON.x, MOON.y, 1100, "70,130,100", 0.16);

  // 달 뒤로 흐르는 물결선
  waves(ctx, { y0: 760, amp: 120, len: 900, n: 34, gap: 7, phase: 0.1, tilt: 0.12, alpha: 0.2 });
  waves(ctx, { y0: 1430, amp: 150, len: 1100, n: 30, gap: 8, phase: 0.55, tilt: -0.1, alpha: 0.18 });
  moon(ctx);
  // 구슬 둘레 잎 (글자 자리는 비워요)
  leafLine(ctx, 330, 700, 300, -0.75);
  leafLine(ctx, 280, 760, 220, -1.35, 0.24);
  leafLine(ctx, 1330, 880, 320, 0.7);
  leafLine(ctx, 1380, 930, 230, 1.3, 0.24);
  // 달 앞을 지나는 물결선 (가늘게)
  waves(ctx, { y0: 1080, amp: 90, len: 760, n: 18, gap: 6, phase: 0.8, tilt: -0.05, alpha: 0.07 });

  // 가운데 십자 빛줄기 (두 줄 제목 사이)
  const cx = 980, cy = 1480; // 제목 아래 (제목 뒤에 밝은 빛이 있으면 흰 글자로도 대비가 모자라요)
  const line = (x0, y0, x1, y1) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,0.95)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = g; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  };
  line(cx - 150, cy, cx + 150, cy);
  line(cx, cy - 150, cx, cy + 150);
  glow(ctx, cx, cy, 60, "255,255,255", 0.4);

  // 반짝이 별 (글자 자리는 비워요)
  sparkle(ctx, 250, 470, 86);
  sparkle(ctx, 1400, 640, 46);
  sparkle(ctx, 1490, 1500, 70);
  sparkle(ctx, 960, 1720, 34, 0.9);
  sparkle(ctx, 640, 470, 22, 0.8);
  for (let i = 0; i < 70; i++) {
    const sx = rand() * W, sy = rand() * H;
    if (Math.hypot(sx - MOON.x, sy - MOON.y) < MOON.r + 20 || sy > 1640) continue; // 아래 정보 글자 자리는 비워요
    ctx.fillStyle = `rgba(255,244,222,${0.25 + rand() * 0.45})`;
    ctx.beginPath(); ctx.arc(sx, sy, 1 + rand() * 2.2, 0, Math.PI * 2); ctx.fill();
  }
}

// ---------------------------------------------------------------- 글자
// lines(여러 줄), runs(한 줄 안에서 색만 다른 구간), family, weight, tracking(1/1000em), leading(px)
// align: left(기본)·center·right — x 는 왼쪽 끝·가운데·오른쪽 끝 (포토샵 문단 정렬과 같아요)
const FONTS = {
  sans: { family: "Noto Sans KR", ps: { 300: "NotoSansKR-Light", 400: "NotoSansKR-Regular", 500: "NotoSansKR-Medium", 700: "NotoSansKR-Bold" } },
  serif: { family: "Noto Serif KR", ps: { 300: "NotoSerifKR-Light", 500: "NotoSerifKR-Medium", 600: "NotoSerifKR-SemiBold", 700: "NotoSerifKR-Bold", 900: "NotoSerifKR-Black" } },
  hoon: { family: "Hancom Hoonminjeongeum", ps: { 400: "HancomHoonminjeongeumH" } },
  script: { family: "Kunstler Script", ps: { 400: "KunstlerScript" } }
};
const INFO = "#5F7E70"; // 흐린 회녹색: 밤하늘 위 대비 약 3:1
const WHITE = "#F8F3E6"; // 따뜻한 크림
// 정보 글자: 34×K = 36px = 17.3pt (큰 글자 18pt 보다 작아서 대비 기준이 7:1 이에요)
const info = (o) => Object.assign({ family: "serif", weight: 300, px: 34 }, o);
const TEXTS = [
  { name: "머리글", lines: [[{ text: "2027 시립 식물원", color: "#A9C2B4" }], [{ text: "야간 개장 특별전", color: "#A9C2B4" }]], family: "serif", weight: 500, px: 32, leading: 50, x: 118, y: 150 },
  // 위 가운데 부제 (네 줄, 가운데 정렬)
  {
    name: "부제",
    lines: [[{ text: "밤에만", color: WHITE }], [{ text: "피어나는", color: WHITE }], [{ text: "꽃들의", color: WHITE }], [{ text: "정원으로", color: WHITE }]],
    family: "serif", weight: 700, px: 62, leading: 84, x: 827, y: 160, align: "center"
  },
  // 위 오른쪽 빽빽한 소개 글 (줄 간격 1.08배, 자간 -70)
  {
    name: "소개",
    lines: [
      [{ text: "해가 지면 유리 온실에", color: "#7E9A8C" }],
      [{ text: "하나둘 불이 켜져요.", color: "#7E9A8C" }],
      [{ text: "낮에는 볼 수 없던", color: "#7E9A8C" }],
      [{ text: "밤의 꽃들이 깨어나고,", color: "#7E9A8C" }],
      [{ text: "랜턴을 든 채 조용히", color: "#7E9A8C" }],
      [{ text: "숲 사이를 걸어요.", color: "#7E9A8C" }]
    ],
    family: "sans", weight: 400, px: 26, leading: 28, tracking: -70, x: 1536, y: 150, align: "right"
  },
  // 제목: 산호빛 빨강, 두 줄이 대각선으로 (줄 간격 0.77배 — 큰 글자 기준 0.8배 아래)
  { name: "제목", lines: [[{ text: "달의", color: "#E8553F" }], [{ text: "　　정원", color: "#E8553F" }]], family: "hoon", weight: 400, px: 330, leading: 254, x: 170, y: 1030 },
  { name: "영문 장식", lines: [[{ text: "Moon Garden", color: "#F4ECDD" }]], family: "script", weight: 400, px: 130, x: 190, y: 1560 },
  // 아래 왼쪽: 시간·입장료·회차 세 줄만 (고쳐서 커졌을 때 글자가 너무 많아 보이지 않게, 12/11)
  info({ name: "시간", lines: [[{ text: "매일 저녁 7시 – 10시", color: INFO }]], x: 118, y: 1810 }),
  info({ name: "입장료", lines: [[{ text: "입장료 15,000원  ·  6.10 OPEN", color: INFO }]], x: 118, y: 1920 }),
  info({ name: "회차", lines: [[{ text: "7월 ", color: INFO }, { text: "매진", color: "#D9483A" }, { text: "  ·  8월 ", color: INFO }, { text: "예매 가능", color: "#3E9A5E" }]], x: 118, y: 2030 }),
  // 아래 오른쪽: 큰 날짜(잘 보여요)와 장소
  { name: "연도", lines: [[{ text: "2027", color: "#E2CB93" }]], family: "serif", weight: 600, px: 40, x: 1536, y: 1680, align: "right" },
  { name: "날짜", lines: [[{ text: "07.01", color: WHITE }], [{ text: "– 08.31", color: WHITE }]] /* 줄표가 있어야 대체텍스트가 '~부터 ~까지'로 읽어요 */, family: "serif", weight: 700, px: 150, leading: 160, x: 1536, y: 1820, align: "right" },
  info({ name: "장소", lines: [[{ text: "시립 식물원 별빛 화원 온실", color: INFO }], [{ text: "마곡동로 161", color: INFO }]], leading: 52, x: 1536, y: 2050, align: "right" }),
  // 맨 아래: 접근성 · 주최
  info({ name: "접근성 안내", lines: [[{ text: "휠체어 경로  ·  수어 해설 (토 20:00)  ·  점자 안내도", color: INFO }]], x: 118, y: 2215 }),
  { name: "주최", lines: [[{ text: "주최 시립 식물원   후원 ○○구   문의 02-1234-5678", color: "#557064" }]], family: "sans", weight: 400, px: 22, x: 118, y: 2295 }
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
  const maxW = Math.max(...lineW);
  const pad = Math.ceil(t.px * 0.5);
  const cw = Math.ceil(maxW) + pad * 2, ch = Math.ceil(t.px * 1.4 + leading * (t.lines.length - 1)) + pad * 2;
  const c = createCanvas(cw, ch), ctx = c.getContext("2d");
  ctx.font = font; ctx.textBaseline = "alphabetic";
  // 기준점(ox): 왼쪽 정렬은 글 왼쪽 끝, 가운데는 가운데, 오른쪽은 오른쪽 끝
  const ox = pad + (t.align === "center" ? maxW / 2 : t.align === "right" ? maxW : 0), oy = pad + Math.ceil(t.px * 1.1);
  t.lines.forEach((runs, li) => {
    let x = ox - (t.align === "center" ? lineW[li] / 2 : t.align === "right" ? lineW[li] : 0);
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
  const left = Math.round(t.x + (minX - ox)), top = Math.round(t.y + (minY - oy));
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
    const text = {
      text: r.text,
      transform: [1, 0, 0, 1, t.x * K, t.y * K],
      style: style(t.lines[0][0].color),
      styleRuns: multiColor ? runs : undefined
    };
    if (t.align && t.align !== "left") text.paragraphStyle = { justification: t.align };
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
