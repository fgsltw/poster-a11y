// 글자를 감싼 버튼·띠 (12/4, 데이터 v0.8 background.container, 3.psd '예매하기' 알약 버튼)
//   데이터: LD.findContainer가 글자 뒤 단색이 어디까지 이어지는지 재서 버튼 테두리를 찾아요
//   엔진: 키울 때 그 안에 여백을 두고 들어가는 만큼만 키우고, 모자라면 '버튼을 가로 ○% 키운 뒤 …'라고 알려요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const LD = require("../plugin/lib/layer-data.js");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");

// ---------------------------------------------------------------- 데이터: 버튼 찾기
const W = 600, H = 400;
function canvas(bg) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([bg[0], bg[1], bg[2], 255], i * 4);
  return { data, width: W, height: H, components: 4, originX: 0, originY: 0 };
}
function rect(c, l, t, r, b, color) {
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) c.data.set([color[0], color[1], color[2], 255], (y * W + x) * 4);
}
// 알약: 양 끝이 반원인 사각형
function pill(c, l, t, r, b, color) {
  const rad = (b - t) / 2, cy = t + rad;
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    const cx = x < l + rad ? l + rad : x > r - rad ? r - rad : x;
    if ((x - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad) c.data.set([color[0], color[1], color[2], 255], (y * W + x) * 4);
  }
}
const RED = [255, 90, 79], DARK = [28, 29, 35];
const solidBg = (hex) => ({ stats: { meanColor: hex, luminanceStdDev: 0 } });
const TEXT = { left: 220, top: 288, right: 380, bottom: 300 }; // 버튼 안 글자 상자

test("데이터: 알약 버튼 안 글자는 버튼 테두리를 찾아요", () => {
  const c = canvas(DARK);
  pill(c, 180, 270, 420, 318, RED);
  const box = LD.findContainer(c, TEXT, solidBg("#FF5A4F"), W, H);
  assert.ok(box);
  assert.ok(Math.abs(box.left - 180) <= 2 && Math.abs(box.right - 420) <= 2, JSON.stringify(box));
  assert.ok(Math.abs(box.top - 270) <= 2 && Math.abs(box.bottom - 318) <= 2, JSON.stringify(box));
  assert.equal(box.color, "#FF5A4F");
});

test("데이터: 포스터 가장자리까지 이어지는 바탕색은 버튼이 아니에요", () => {
  const c = canvas(DARK);
  assert.equal(LD.findContainer(c, TEXT, solidBg("#1C1D23"), W, H), null);
});

test("데이터: 글자 뒤가 단색이 아니면(그림 위) 찾지 않아요", () => {
  const c = canvas(DARK);
  pill(c, 180, 270, 420, 318, RED);
  assert.equal(LD.findContainer(c, TEXT, { stats: { meanColor: "#FF5A4F", luminanceStdDev: 0.2 } }, W, H), null);
});

test("데이터: 경계가 줄마다 다르면(다른 글자·그림에 부딪힘) 버튼이 아니에요", () => {
  const c = canvas(DARK);
  rect(c, 150, 200, 450, 330, RED);
  // 위쪽에 다른 글자처럼 띄엄띄엄 다른 색이 있어서, 줄마다 다른 높이에서 멈춰요 (3.psd '시립아트홀' 위 일시 줄)
  rect(c, 255, 240, 265, 250, DARK);
  assert.equal(LD.findContainer(c, TEXT, solidBg("#FF5A4F"), W, H), null);
});

test("데이터: 포스터의 25%보다 넓은 단색은 버튼이 아니에요", () => {
  const c = canvas(DARK);
  rect(c, 20, 20, 580, 380, RED);
  assert.equal(LD.findContainer(c, TEXT, solidBg("#FF5A4F"), W, H), null);
});

test("데이터: 형식 v0.8 이상 (v0.9: 그림 레이어 bounds)", () => {
  assert.equal(LD.SCHEMA_VERSION, "0.9");
});

// ---------------------------------------------------------------- 엔진: 버튼 안에서만 키우기
// 3.psd '예매하기' 버튼과 같은 숫자 (1754×2480, 150ppi, 12.5pt, 가운데 정렬 기준점)
function posterWithButton(container) {
  const btn = {
    id: 19, name: "예매", text: "예매하기  R 50,000  S 35,000", visible: true, sizePt: 12.5, sizePx: 26,
    color: "#FFF1EC", font: { name: "Pretendard-Regular", weightGuess: "regular" },
    bounds: { left: 1245, top: 2282, right: 1575, bottom: 2306, width: 330, height: 24 }, origin: { x: 1410, y: 2302 },
    background: { samples: ["#FF5A4F"], stats: { meanColor: "#FF5A4F", luminanceStdDev: 0, luminanceMin: 0.29, luminanceMax: 0.29 }, container }
  };
  const title = { id: 10, name: "제목", text: "ECHOES IN MOTION", visible: true, sizePt: 110, sizePx: 229, color: "#FFE3DC",
    font: { name: "Pretendard-Bold", weightGuess: "bold" }, bounds: { left: 170, top: 1606, right: 1097, bottom: 2213 }, origin: { x: 170, y: 2213 },
    background: { samples: ["#1C1D23"], stats: { meanColor: "#1C1D23", luminanceStdDev: 0 } } };
  return { schemaVersion: "0.8", document: { widthPx: 1754, heightPx: 2480, ppi: 150, purpose: "info" }, layers: [title, btn] };
}
const BUTTON = { left: 1182, top: 2250, right: 1639, bottom: 2330, color: "#FF5A4F" };
const sizeOf = (r) => r.results.find((x) => x.layerId === 19 && x.check === "size");

test("엔진: 버튼 안에 들어가는 만큼만 키워요 (3.psd: 12.5 → 15pt, 예전엔 18.5pt로 넘쳤어요)", () => {
  const s = sizeOf(E.checkDocument(posterWithButton(BUTTON), { medium: "sns" }));
  assert.equal(s.fix.capped, true);
  assert.equal(s.fix.cappedBy, "container");
  assert.equal(s.fix.valuePt, 15);
  // 키운 글자 상자가 버튼 안에 들어가요
  const f = s.fix.valuePt / 12.5, o = { x: 1410, y: 2302 };
  assert.ok(o.x + (1245 - o.x) * f >= BUTTON.left && o.x + (1575 - o.x) * f <= BUTTON.right);
  assert.ok(o.y + (2282 - o.y) * f >= BUTTON.top && o.y + (2306 - o.y) * f <= BUTTON.bottom);
});

test("엔진: 모자라면 버튼을 얼마나 키워야 하는지 알려요", () => {
  const s = sizeOf(E.checkDocument(posterWithButton(BUTTON), { medium: "sns" }));
  const g = s.detail.growCap;
  assert.equal(g.targetPt, 18.5, "버튼이 없었다면 배율 상한(1.5배)까지");
  assert.equal(g.containerGrow.width, 20);
  assert.equal(g.containerGrow.height, 0);
  assert.match(s.message, /버튼·띠 안에서는 15pt까지/);
  assert.match(s.message, /18.5pt로 키우려면 버튼·띠를 가로 20% 키운 뒤/);
  assert.doesNotMatch(s.message, /세로/);
});

test("엔진: 상한까지 키운 버튼 글자는 '모두 고치기'·[이렇게 고칠게요]에 들어가요", () => {
  const r = E.checkDocument(posterWithButton(BUTTON), { medium: "sns" });
  assert.equal(E.isDefaultFix(sizeOf(r)), true);
  assert.equal(E.toApplyFixes(r).find((f) => f.layerId === 19 && f.type === "size").valuePt, 15);
});

test("엔진: 버튼에 여유가 없으면 수정 없이 버튼을 키우라고만 알려요", () => {
  // 글자에 딱 맞는 버튼
  const tight = { left: 1240, top: 2278, right: 1580, bottom: 2310, color: "#FF5A4F" };
  const s = sizeOf(E.checkDocument(posterWithButton(tight), { medium: "sns" }));
  assert.equal(s.fix, null);
  assert.match(s.message, /더 키울 자리가 없어요/);
  assert.match(s.message, /버튼·띠를 가로 \d+%(, 세로 \d+%)? 키운 뒤/);
});

test("엔진: 버튼 정보가 없으면(옛 데이터) 예전처럼 배율·크기 순서 상한만", () => {
  const s = sizeOf(E.checkDocument(posterWithButton(undefined), { medium: "sns" }));
  assert.notEqual(s.fix.cappedBy, "container");
  assert.equal(s.fix.valuePt, 18.5);
});

test("엔진: 원래 여백이 정책 여백보다 좁으면 원래 여백까지만 요구해요", () => {
  // 좌우 여백 10px뿐인 버튼(정책 여백 = 높이 80 × 0.35 = 28px보다 좁음) → 10px 여백으로 계산해서 키울 자리가 없어요
  const narrow = { left: 1235, top: 2250, right: 1585, bottom: 2330, color: "#FF5A4F" };
  const s = sizeOf(E.checkDocument(posterWithButton(narrow), { medium: "sns" }));
  assert.equal(s.fix, null, "원래 여백만큼은 지키니 더 키울 자리가 없어요");
  assert.ok(s.detail.growCap.containerGrow.width > 0);
});
