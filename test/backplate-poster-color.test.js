// 포스터 색으로 배경 띠 (12/3): 포스터에서 많이 쓴 색(document.palette)의 색상은 두고 밝기만 바꿔 띠 색을 만들어요
//   짙은 검정 띠를 반투명으로 깔면 밝은 배경 위에서 탁한 회색으로 보여서요 (1.psd 제목)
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
const PC = P.contrast.backplate.posterColors;
// 글자색 수정이 먼저 통과하지 않게 글자 밝기를 못 바꾸게 해요 (띠만 보려고)
const BASE = (() => { const q = JSON.parse(JSON.stringify(P)); q.purposes.info.fix.maxLightnessShift = 0; return q; })();

// 그림 위 일정(5)을 흰 글자 + 밝은 배경으로, 포스터 색은 palette로
function poster(palette) {
  const d = extractFromPsd(psd, { fileName: "sample-poster.psd" });
  d.document.purpose = "info";
  d.document.palette = palette;
  const l = d.layers.find((x) => x.id === 5);
  l.color = "#FFFFFF";
  l.colorRuns = null;
  l.opacity = 1;
  l.effects = null;
  l.background = { samples: ["#F4F2EC", "#E6E1D8", "#D9D4CA"], stats: { luminanceStdDev: 0.05 } };
  return d;
}
const plateOf = (d, p) => E.checkDocument(d, { medium: "wall" }, p || BASE).results.find((x) => x.layerId === 5 && x.check === "contrast").fix;
const BEIGE = { color: "#EEEBE4", share: 0.84 }, BLUE = { color: "#8398D3", share: 0.05 }, PURPLE = { color: "#814F82", share: 0.045 };

test("포스터에 쓴 색의 색상으로 짙은 띠를 만들어요 (1.psd: 파란 도형 → 남색 띠)", () => {
  const f = plateOf(poster([BEIGE, BLUE, PURPLE]));
  assert.equal(f.type, "backplate");
  assert.equal(f.passes, true);
  assert.equal(f.fromColor, "#8398D3");
  const plate = C.rgbToOklch(C.hexToRgb(f.color)), src = C.rgbToOklch(C.hexToRgb(BLUE.color));
  assert.ok(Math.abs(plate.L - PC.darkL) < 0.02, "밝기는 짙은 띠 밝기로");
  const dh = Math.abs(Math.atan2(Math.sin(plate.h - src.h), Math.cos(plate.h - src.h)));
  assert.ok(dh < 0.15, "색상은 포스터 색 그대로");
  assert.equal(E.colorName(f.color), "남색");
});

test("같은 진하기로 통과하면 많이 쓴 색이 먼저예요", () => {
  assert.equal(plateOf(poster([BEIGE, PURPLE, BLUE])).fromColor, "#814F82");
  assert.equal(plateOf(poster([BEIGE, BLUE, PURPLE])).fromColor, "#8398D3");
});

test("채도가 낮은 배경색(흰색·회색)만 있으면 기본 띠(흰색·짙은색)를 써요", () => {
  const f = plateOf(poster([BEIGE, { color: "#808080", share: 0.1 }]));
  assert.equal(f.fromColor, undefined);
  assert.ok(P.contrast.backplate.colors.includes(f.color));
});

test("palette가 없으면(옛 데이터) 기본 띠를 써요", () => {
  const f = plateOf(poster(null));
  assert.equal(f.fromColor, undefined);
  assert.ok(P.contrast.backplate.colors.includes(f.color));
});

test("포스터 색 띠로 기준을 못 넘으면 기본 띠로 찾아요", () => {
  const p = JSON.parse(JSON.stringify(BASE));
  p.contrast.backplate.posterColors.darkL = 0.7; // 포스터 색 띠를 너무 밝게 → 흰 글자가 안 보여요
  p.contrast.backplate.posterColors.lightL = 0.75;
  const f = plateOf(poster([BEIGE, BLUE]), p);
  assert.equal(f.passes, true);
  assert.equal(f.fromColor, undefined);
  assert.equal(f.color, "#1B1A22");
});

test("고른 포스터 색 띠로 실제로 기준(+ 여유)을 넘어요", () => {
  const d = poster([BEIGE, BLUE, PURPLE]);
  const r = E.checkDocument(d, { medium: "wall" }, BASE).results.find((x) => x.layerId === 5 && x.check === "contrast");
  const l = d.layers.find((x) => x.id === 5);
  const actual = Math.min(...l.background.samples.map((bg) => C.contrast([255, 255, 255], C.blendStored(C.hexToRgb(r.fix.color), C.hexToRgb(bg), r.fix.opacity))));
  assert.ok(actual >= r.detail.target * P.contrast.fixMargin - 1e-9, String(actual));
  assert.ok(Math.abs(actual - r.fix.contrastAfter) < 0.006);
});

test("짙은 글자에는 포스터 색의 밝은 띠를 만들어요", () => {
  const d = poster([BEIGE, BLUE]);
  const l = d.layers.find((x) => x.id === 5);
  l.color = "#2A2A2A";
  l.background = { samples: ["#3A3F55", "#4A4F66", "#2F3446"], stats: { luminanceStdDev: 0.05 } };
  const f = plateOf(d);
  assert.equal(f.passes, true);
  assert.equal(f.fromColor, "#8398D3");
  assert.ok(Math.abs(C.rgbToOklch(C.hexToRgb(f.color)).L - PC.lightL) < 0.02);
});

test("toApplyFixes는 띠 색을 그대로 넘겨요", () => {
  const d = poster([BEIGE, BLUE]);
  const r = E.checkDocument(d, { medium: "wall" }, BASE);
  const fix = r.results.find((x) => x.layerId === 5 && x.check === "contrast").fix;
  const f = E.toApplyFixes(r).find((x) => x.layerId === 5 && x.type === "backplate");
  assert.equal(f.color, fix.color);
});
