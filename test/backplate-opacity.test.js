// 배경 띠 진하기 (12/3): 기준(+ 여유)을 넘는 가장 옅은 띠를 골라요
//   늘 최대(정보 0.9)로 깔면 뒤 그림이 다 가려져 분위기가 깨져요 (1.psd 제목: 필요 3.3:1인데 0.9 띠는 13.2:1)
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const C = require("../engine/color.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const psd = agPsd.readPsd(fs.readFileSync(path.join(__dirname, "..", "samples", "sample-poster.psd")), { useImageData: true });
const fresh = () => extractFromPsd(psd, { fileName: "sample-poster.psd" });
const B = P.contrast.backplate;
// 글자색 수정이 먼저 통과하지 않게 글자 밝기를 못 바꾸게 해요 (띠만 보려고)
const BASE = (() => { const q = JSON.parse(JSON.stringify(P)); q.purposes.info.fix.maxLightnessShift = 0; q.purposes.art.fix.maxLightnessShift = 0; return q; })();
const clone = () => JSON.parse(JSON.stringify(BASE));

// 그림 위 일정(5)을 흰 글자 + 밝은 배경으로: 짙은 띠가 필요해요
function whiteOnLight() {
  const d = fresh();
  d.document.purpose = "info";
  const l = d.layers.find((x) => x.id === 5);
  l.color = "#FFFFFF";
  l.colorRuns = null;
  l.opacity = 1;
  l.effects = null;
  l.background = { samples: ["#F4F2EC", "#E6E1D8", "#D9D4CA"], stats: { luminanceStdDev: 0.05 } };
  return d;
}
const plateOf = (d, p) => E.checkDocument(d, { medium: "wall" }, p || BASE).results.find((x) => x.layerId === 5 && x.check === "contrast");
// 그 띠를 깔았을 때 실제 대비 (가장 나쁜 배경)
const actual = (d, fix) => {
  const l = d.layers.find((x) => x.id === 5);
  return Math.min(...l.background.samples.map((bg) => C.contrast(C.hexToRgb(l.color), C.blendStored(C.hexToRgb(fix.color), C.hexToRgb(bg), fix.opacity))));
};

test("기준을 넘는 가장 옅은 띠를 골라요 (최대 진하기보다 옅게)", () => {
  const d = whiteOnLight();
  const r = plateOf(d);
  assert.equal(r.fix.type, "backplate");
  assert.equal(r.fix.passes, true);
  assert.ok(r.fix.opacity < P.purposes.info.fix.backplateMaxOpacity, String(r.fix.opacity));
  assert.ok(r.fix.opacity >= B.minOpacity);
  const goal = r.detail.target * P.contrast.fixMargin;
  assert.ok(actual(d, r.fix) >= goal - 1e-9, "고른 띠로 여유까지 넘어요");
  // 한 단계 옅은 띠로는 못 넘어요 (그래서 이 진하기가 가장 옅은 값)
  const lighter = Math.round((r.fix.opacity - B.opacityStep) * 100) / 100;
  if (lighter >= B.minOpacity) assert.ok(actual(d, Object.assign({}, r.fix, { opacity: lighter })) < goal);
});

test("고른 진하기는 minOpacity부터 opacityStep 간격이에요", () => {
  const r = plateOf(whiteOnLight());
  const k = (r.fix.opacity - B.minOpacity) / B.opacityStep;
  assert.ok(Math.abs(k - Math.round(k)) < 1e-6, String(r.fix.opacity));
});

test("아주 옅어도 되면 minOpacity보다 옅게는 깔지 않아요", () => {
  const d = whiteOnLight();
  const p = clone();
  p.contrast.backplate.minOpacity = 0.6;
  assert.equal(plateOf(d, p).fix.opacity, 0.6);
});

test("어떤 띠로도 못 넘으면 예전처럼 최대 진하기에서 가장 나은 띠", () => {
  const d = whiteOnLight();
  const p = clone();
  p.purposes.info.fix.backplateMaxOpacity = 0.2; // 너무 옅게만 허락
  p.contrast.backplate.minOpacity = 0.1;
  const r = plateOf(d, p);
  assert.notEqual(r.fix && r.fix.type === "backplate" && r.fix.passes, true);
});

test("minOpacity·opacityStep이 없으면 예전처럼 최대 진하기로 깔아요", () => {
  const d = whiteOnLight();
  const p = clone();
  p.contrast.backplate = { colors: B.colors, paddingMm: B.paddingMm };
  assert.equal(plateOf(d, p).fix.opacity, P.purposes.info.fix.backplateMaxOpacity);
});

test("예술 글자는 그 목적의 최대(0.45)를 넘지 않아요", () => {
  const d = whiteOnLight();
  d.document.purpose = "art";
  const r = plateOf(d);
  if (r.fix && r.fix.type === "backplate") assert.ok(r.fix.opacity <= P.purposes.art.fix.backplateMaxOpacity);
});
