/*
 * 대표 샘플 'NOKEY(노키)' PSD를 만들어요. (세로 포스터, 원본 1414×2000을 폭 1080으로 줄여서 1080×1528)
 *
 *   npm run sample:noki   →  samples/sample-noki.psd (+ .preview.png)
 *
 * 원본: samples/nokey-poster.webp — 팀이 만든 포스터 이미지예요. 글자가 그림에 박혀 있어서 그대로는 검사할 글자가 없어요.
 * 그래서 글자 묶음마다 (12/4)
 *   1. 글자 자리를 찾아요: 정한 상자 안에서 글자색에 가까운 픽셀 (남색 글자 / 세로 분홍 글자)
 *   2. 배경 레이어: 그 자리를 둘레 색으로 채워요 (바깥에서 안쪽으로 한 겹씩, 그다음 부드럽게)
 *   3. 글자 레이어: 글자색 한 가지 + 투명도. 투명도는 '원본 = 배경 + α × (글자색 − 배경)'에서 구해요 (가장자리도 자연스럽게)
 *   4. 텍스트 정보: 글, 글자색, 크기(같은 글을 Noto Sans KR로 그렸을 때 첫 줄 높이가 같아지는 크기), 글꼴 이름
 * 이렇게 하면 포토샵에서 연 것처럼 검사·자동 수정이 돼요 (수정 미리보기는 글자 레이어 픽셀을 바꿔서 보여줘요).
 * 글꼴 이름: 영문 글꼴은 원본을 알 수 없어서 넓은 슬랩 세리프(외곽선)로 적었어요. 한글은 Noto Sans KR.
 */
const fs = require("fs");
const path = require("path");
const { createCanvas, loadImage, GlobalFonts } = require("@napi-rs/canvas");
const agPsd = require("ag-psd");

agPsd.initializeCanvas(
  () => { throw new Error("캔버스 대신 imageData를 써요"); },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
);
GlobalFonts.registerFromPath("C:/Windows/Fonts/NotoSansKR-VF.ttf", "Noto Sans KR");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "samples", "nokey-poster.webp");

// 남색 글자 (진하고 파란 기운) / 세로 분홍 글자 (밝은 분홍, 나비 몸 위)
const INDIGO = (r, g, b) => r < 130 && g < 110 && b > 110 && (r + g + b) / 3 < 120;
const PINK = (r, g, b) => r > 195 && r - g > 24 && b > 185;

// 글자 묶음: 이름 — 글 (' / ' 는 줄바꿈), 찾을 상자 [x0, y0, x1, y1] (원본 1414×2000 좌표), 글꼴, 첫 줄 잉크를 잴 때 쓸 굵기
const LAYERS = [
  { name: "제목", text: "NOKEY", box: [300, 205, 1120, 335], pick: INDIGO, font: "WideSlab-Outline", weight: 400 },
  { name: "영문 한 줄", text: "We’ll be the key to every / knock", box: [225, 378, 1190, 458], pick: INDIGO, font: "WideSlab-Regular", weight: 400, tracking: 600 },
  { name: "세로 문구", text: "두드리면, 열리게", box: [688, 690, 750, 1200], pick: PINK, font: "NotoSansKR-Light", weight: 300, vertical: true },
  { name: "소개", text: "저시력인을 위한 포스터 디자인 도구 클리어뷰", box: [190, 1835, 820, 1885], pick: INDIGO, font: "NotoSansKR-Regular", weight: 400, tracking: 60 },
  { name: "팀 이름 풀이", text: "NOKEY = KNOCK + KEY", box: [22, 1920, 655, 1970], pick: INDIGO, font: "WideSlab-Regular", weight: 400, tracking: 100 },
  { name: "장소", text: "서울시립대학교", box: [676, 1920, 888, 1970], pick: INDIGO, font: "NotoSansKR-Regular", weight: 400 },
  { name: "일시", text: "2026.12.11 (금)", box: [890, 1920, 1205, 1970], pick: INDIGO, font: "WideSlab-Regular", weight: 400 }
];
const WIDTH = 1080;
const GROW = 2; // 글자 둘레를 이만큼 더 지워요 (흐린 가장자리까지)

const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();

// 같은 글을 Noto Sans KR 100px로 그렸을 때 한 줄 잉크 높이
function inkH(line, weight) {
  const c = createCanvas(10, 10).getContext("2d");
  c.font = `${weight} 100px "Noto Sans KR"`;
  const m = c.measureText(line);
  return { h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, asc: m.actualBoundingBoxAscent };
}

// 모르는 자리(hole=1)를 둘레 색으로 채워요: 바깥 겹부터 한 겹씩 이웃 평균 → 부드럽게 몇 번
function inpaint(img, W, H, hole) {
  const d = img, known = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) known[i] = hole[i] ? 0 : 1;
  let left = hole.reduce((a, b) => a + b, 0);
  while (left > 0) {
    const next = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (known[i]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (!known[j]) continue;
        r += d[j * 4]; g += d[j * 4 + 1]; b += d[j * 4 + 2]; n++;
      }
      if (n >= 2) next.push([i, r / n, g / n, b / n]);
    }
    if (!next.length) break;
    next.forEach(([i, r, g, b]) => { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; known[i] = 1; });
    left -= next.length;
  }
  // 채운 자리만 부드럽게 (줄무늬가 남지 않게)
  for (let pass = 0; pass < 12; pass++) {
    const cp = new Float32Array(d);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!hole[i]) continue;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += cp[((y + dy) * W + x + dx) * 4 + c];
        d[i * 4 + c] = s / 9;
      }
    }
  }
}

async function main() {
  const im = await loadImage(fs.readFileSync(SRC));
  // SNS 이미지 폭(1080)으로 줄여요: 파일이 가벼워지고 예전 샘플과 크기가 같아요. 상자는 원본 좌표로 적어 두고 같은 비율로 줄여요
  const k0 = WIDTH / im.width, W = WIDTH, H = Math.round(im.height * k0);
  LAYERS.forEach((L) => (L.box = L.box.map((v) => Math.round(v * k0))));
  const c0 = createCanvas(W, H), g0 = c0.getContext("2d");
  g0.imageSmoothingQuality = "high";
  g0.drawImage(im, 0, 0, W, H);
  const src = g0.getImageData(0, 0, W, H).data;

  // 1. 글자 자리 (묶음마다): 글자색에 가까운 픽셀
  const cores = LAYERS.map((L) => {
    const [x0, y0, x1, y1] = L.box, core = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      if (L.pick(src[i * 4], src[i * 4 + 1], src[i * 4 + 2])) core.push(i);
    }
    return core;
  });
  // 글자색: 가장 진한(분홍은 가장 짙은) 쪽 30% 픽셀의 가운데 값
  const colors = LAYERS.map((L, k) => {
    const score = (i) => L.pick === PINK ? -(src[i * 4] - src[i * 4 + 1]) : src[i * 4] + src[i * 4 + 1] + src[i * 4 + 2];
    const top = cores[k].slice().sort((a, b) => score(a) - score(b)).slice(0, Math.max(1, Math.round(cores[k].length * 0.3)));
    const med = (ch) => { const v = top.map((i) => src[i * 4 + ch]).sort((a, b) => a - b); return v[v.length >> 1]; };
    return { r: med(0), g: med(1), b: med(2) };
  });
  // 원본 = 배경 + α × (글자색 − 배경) 에서 α
  const alphaAt = (i, bg, t) => {
    let num = 0, den = 0;
    const tv = [t.r, t.g, t.b];
    for (let ch = 0; ch < 3; ch++) { const bv = bg[i * 4 + ch]; num += (src[i * 4 + ch] - bv) * (tv[ch] - bv); den += (tv[ch] - bv) ** 2; }
    return den > 0 ? Math.max(0, Math.min(1, num / den)) : 0;
  };

  // 1-2. 글자색으로 못 찾은 얇은 획(노랑 바탕 위 '=' 같은): 남색 글자 상자는 통째로 둘레 색으로 채운 그림과 비교해 찾아요
  //   (세로 분홍 글자는 나비 몸 위라 상자 전체를 채우면 무늬까지 글자로 잡혀서 빼요)
  {
    const boxHole = new Uint8Array(W * H);
    LAYERS.forEach((L) => { if (L.pick !== INDIGO) return; const [x0, y0, x1, y1] = L.box; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) boxHole[y * W + x] = 1; });
    const flat = new Float32Array(src);
    inpaint(flat, W, H, boxHole);
    LAYERS.forEach((L, k) => {
      if (L.pick !== INDIGO) return;
      const [x0, y0, x1, y1] = L.box, have = new Set(cores[k]);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        if (!have.has(i) && alphaAt(i, flat, colors[k]) > 0.3) { cores[k].push(i); have.add(i); }
      }
    });
  }
  // 2. 배경: 글자 자리(+둘레)를 둘레 색으로. 한 번 지운 배경을 기준으로 남은 흐린 가장자리를 다시 찾아 두 번 더
  let hole, owner, bg;
  for (let round = 0; round < 3; round++) {
    hole = new Uint8Array(W * H); owner = new Int16Array(W * H).fill(-1);
    LAYERS.forEach((L, k) => {
      const [x0, y0, x1, y1] = L.box;
      cores[k].forEach((i) => {
        const x = i % W, y = (i / W) | 0;
        for (let dy = -GROW; dy <= GROW; dy++) for (let dx = -GROW; dx <= GROW; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < x0 - GROW || yy < y0 - GROW || xx >= x1 + GROW || yy >= y1 + GROW) continue;
          const j = yy * W + xx; hole[j] = 1; owner[j] = k;
        }
      });
    });
    bg = new Float32Array(src);
    inpaint(bg, W, H, hole);
    if (round === 2) break;
    LAYERS.forEach((L, k) => {
      const [x0, y0, x1, y1] = L.box, have = new Set(cores[k]);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        if (!have.has(i) && alphaAt(i, bg, colors[k]) > 0.22) { cores[k].push(i); have.add(i); }
      }
    });
  }
  const bgData = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H * 4; i++) bgData[i] = Math.round(bg[i]);

  // 3. 글자 레이어: 글자색 한 가지 + 투명도
  const layers = LAYERS.map((L, k) => {
    const t = colors[k];
    let l = W, tp = H, r = 0, bt = 0;
    const alpha = new Map();
    for (let i = 0; i < W * H; i++) {
      if (owner[i] !== k) continue;
      const a = alphaAt(i, bg, t);
      if (a < 0.06) continue;
      alpha.set(i, a);
      const x = i % W, y = (i / W) | 0;
      l = Math.min(l, x); tp = Math.min(tp, y); r = Math.max(r, x + 1); bt = Math.max(bt, y + 1);
    }
    const lw = r - l, lh = bt - tp, data = new Uint8ClampedArray(lw * lh * 4);
    alpha.forEach((a, i) => {
      const x = (i % W) - l, y = ((i / W) | 0) - tp, j = (y * lw + x) * 4;
      data[j] = t.r; data[j + 1] = t.g; data[j + 2] = t.b; data[j + 3] = Math.round(a * 255);
    });
    // 첫 줄 높이 (여러 줄이면 맨 위 줄 잉크만)
    const rows = [];
    for (let y = 0; y < lh; y++) { let on = false; for (let x = 0; x < lw && !on; x++) on = data[(y * lw + x) * 4 + 3] > 60; rows.push(on); }
    let y0 = rows.indexOf(true), y1 = y0;
    for (let y = y0, gap = 0; y < lh; y++) { if (rows[y]) { y1 = y; gap = 0; } else if (++gap > 4) break; }
    const lines = L.text.split(" / ");
    let px;
    if (L.vertical) px = lw / 0.92; // 세로쓰기: 한 글자 폭 ≈ 글자 크기의 0.92
    else { const m = inkH(lines[0], L.weight); px = ((y1 - y0 + 1) / m.h) * 100; }
    px = Math.round(px * 10) / 10;
    const m = inkH(lines[0], L.weight);
    const style = { font: { name: L.font }, fontSize: px, fillColor: t, fauxBold: false };
    if (L.tracking) style.tracking = L.tracking;
    if (lines.length > 1) { style.leading = Math.round(px * 1.2 * 10) / 10; style.autoLeading = false; }
    const text = { text: lines.join("\r"), transform: [1, 0, 0, 1, l, Math.round(tp + y0 + (m.asc / 100) * px)], style };
    if (L.vertical) text.orientation = "vertical";
    return { name: `${L.name} — ${L.text}`, left: l, top: tp, right: r, bottom: bt, imageData: { width: lw, height: lh, data }, text, color: hex(t), px };
  });

  // 4. PSD: 배경(1) + 글자 레이어 (2~). 합친 그림은 원본 그대로
  const psd = {
    width: W, height: H,
    imageData: { width: W, height: H, data: new Uint8ClampedArray(src) },
    children: [{ id: 1, name: "배경", left: 0, top: 0, right: W, bottom: H, imageData: { width: W, height: H, data: bgData } }]
      .concat(layers.map((x, k) => ({ id: k + 2, name: x.name, left: x.left, top: x.top, right: x.right, bottom: x.bottom, imageData: x.imageData, text: x.text })))
  };
  const out = path.join(ROOT, "samples");
  const buf = agPsd.writePsdBuffer(psd, { invalidateTextLayers: false, compress: true });
  fs.writeFileSync(path.join(out, "sample-noki.psd"), buf);
  const c = createCanvas(W, H), g = c.getContext("2d");
  const d = g.createImageData(W, H); d.data.set(src); g.putImageData(d, 0, 0);
  fs.writeFileSync(path.join(out, "sample-noki.preview.png"), c.toBuffer("image/png"));
  layers.forEach((x) => console.log(`  ${x.name}  ${x.color}  ${x.px}px  [${x.left},${x.top} ${x.right - x.left}×${x.bottom - x.top}]`));
  console.log(`sample-noki.psd: ${W}x${H}px, 텍스트 레이어 ${layers.length}개, ${(buf.length / 1024 / 1024).toFixed(1)}MB`);
  if (process.argv[2]) { // 확인용: 글자를 지운 배경 그림
    const cb = createCanvas(W, H), gb = cb.getContext("2d"), db = gb.createImageData(W, H);
    db.data.set(bgData); gb.putImageData(db, 0, 0);
    fs.writeFileSync(process.argv[2], cb.toBuffer("image/png"));
  }
}

main();
