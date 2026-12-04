// 위아래로 붙은 같은 역할의 줄은 한 묶음으로 같은 배율로 키워요 (12/4, 15.psd 일시 '7PM -' + '10PM')
//   예전엔 줄마다 따로 계산해서 '10PM'만 194.5pt로 커지고 '7PM -'는 176.6pt 그대로였어요 (한 문구 안에서 아랫줄이 더 커짐)
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/engine.js");

// 15.psd와 같은 숫자 (글상자: 기준점이 왼쪽 위라 아래로 커져요)
function line(id, text, top, left, right) {
  return {
    id, name: text, text, kind: "paragraph", visible: true, opacity: 1, fillOpacity: 1, blendMode: "normal",
    sizePt: 176.6, sizePx: 176.6, sizeMm: 62.3, color: "#FFFFFF", colorRuns: ["#FFFFFF"],
    font: { postScriptName: "BebasNeue-Regular", family: "Bebas Neue", style: "Regular", weightGuess: "regular" },
    bounds: { left, top, right, bottom: top + 126, width: right - left, height: 126 }, origin: { x: left - 96, y: top + 2 },
    background: { method: "psd-composite-minus-text-mask", sampleCount: 100, samples: ["#000000"], stats: { meanColor: "#000000", darkestColor: "#000000", lightestColor: "#000000", luminanceMin: 0, luminanceMax: 0, luminanceMean: 0, luminanceStdDev: 0 } },
    purpose: "info", purposeSource: "designer"
  };
}
function poster() {
  const title = Object.assign(line(1, "빛의 형태", 400, 300, 2600), { sizePt: 400, sizePx: 400, bounds: { left: 300, top: 400, right: 2600, bottom: 800, width: 2300, height: 400 }, origin: { x: 300, y: 400 } });
  return { schemaVersion: "0.9", document: { widthPx: 3300, heightPx: 5100, ppi: 72, purpose: "info" },
    layers: [title, line(19, "7PM -", 3722, 2597, 2913), line(20, "10PM", 3885, 2540, 2833)] };
}
const env = { medium: "sns", viewer: "low" };
const size = (r, id) => r.results.find((x) => x.layerId === id && x.check === "size");

test("붙은 일시 두 줄은 겹치지 않는 최대 크기가 같아요", () => {
  const r = E.checkDocument(poster(), env);
  const a = size(r, 19), b = size(r, 20);
  assert.ok(a.fix.maxFitPt > 176.6, "윗줄도 키울 수 있어요: " + a.fix.maxFitPt);
  assert.equal(a.fix.maxFitPt, b.fix.maxFitPt);
  assert.deepEqual(a.fix.groupWith, [20]);
  assert.deepEqual(b.fix.groupWith, [19]);
});

test("묶음 안 줄 사이는 닿지만 않게 (글자 크기 × 0.1 이상 남겨요)", () => {
  const r = E.checkDocument(poster(), env);
  const f = size(r, 19).fix.maxFitPt / 176.6;
  const upperBottom = 3724 + (3848 - 3724) * f; // 기준점(왼쪽 위)에서 아래로 커져요
  const lowerTop = 3887 + (3885 - 3887) * f;
  assert.ok(lowerTop - upperBottom >= 0.1 * 176.6 * f - 1, String(lowerTop - upperBottom));
});

test("역할이 다르면 묶지 않아요", () => {
  const d = poster();
  d.layers[2].text = d.layers[2].name = "서울시립대"; // 장소처럼
  const r = E.checkDocument(d, env);
  assert.equal(size(r, 19).fix.groupWith, undefined);
});

test("멀리 떨어진 같은 역할 줄은 묶지 않아요", () => {
  const d = poster();
  d.layers[2].bounds = Object.assign({}, d.layers[2].bounds, { top: 4400, bottom: 4526 });
  d.layers[2].origin = { x: d.layers[2].origin.x, y: 4402 };
  const r = E.checkDocument(d, env);
  assert.equal(size(r, 19).fix.groupWith, undefined);
});

// '글자 묶음이 너무 붙어 있어요'는 한 문구를 나눈 같은 역할 줄끼리는 띄우지 않아요 (12/4, 15.psd)
const crowded = (r) => r.results.filter((x) => x.check === "hierarchy" && x.detail && x.detail.crowdedWith != null && x.status !== "pass");

test("같은 묶음 두 줄(일시 '7PM -' + '10PM')은 '붙어 있음'을 띄우지 않아요", () => {
  assert.equal(crowded(E.checkDocument(poster(), env)).length, 0);
});

test("역할이 다른 두 줄이 붙어 있으면 지금처럼 알려요", () => {
  const d = poster();
  d.layers[2].text = d.layers[2].name = "서울시립대"; // 장소처럼
  const c = crowded(E.checkDocument(d, env));
  assert.equal(c.length, 1);
  assert.equal(c[0].layerId, 20);
});
