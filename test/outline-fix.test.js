// 큰 글자 대비: 글자 둘레 외곽선 (12/4, 9.psd 흰 제목 'The Shape' — 색을 뒤집거나 큰 받침 상자를 까는 대신)
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/engine.js");
const { applyFixes, compositePsd } = require("../src/psd-apply.js");

function engineDoc(opts) {
  opts = opts || {};
  return {
    schemaVersion: "0.9", document: { widthPx: 2480, heightPx: 3508, ppi: 300, purpose: "info", palette: [{ color: "#CCAA8A", share: 0.6 }, { color: "#6B382E", share: 0.3 }] },
    layers: [{
      id: 3, name: "제목", text: "The Shape", kind: "point", visible: true, opacity: 1, fillOpacity: 1, blendMode: "normal",
      sizePt: 120, sizePx: 500, sizeMm: 42, color: "#FEFEFE", colorRuns: ["#FEFEFE"],
      font: { postScriptName: "NotoSansKR-Bold", family: "Noto Sans KR", style: "Bold", weightGuess: "bold" },
      bounds: { left: 270, top: 7, right: 2400, bottom: 520, width: 2130, height: 513 }, origin: { x: 270, y: 500 },
      effects: opts.effects,
      background: { method: "psd-composite-minus-text-mask", sampleCount: 2, samples: ["#CCAA8A", "#C8A684"], stats: { meanColor: "#CCAA8A", darkestColor: "#C8A684", lightestColor: "#CCAA8A", luminanceMin: 0.4, luminanceMax: 0.42, luminanceMean: 0.41, luminanceStdDev: 0.005 } },
      purpose: "info", purposeSource: "designer"
    }]
  };
}
const contrast = (r) => r.results.find((x) => x.check === "contrast");

test("엔진: 큰 흰 글자는 포스터의 짙은 색 외곽선 (글자색은 그대로)", () => {
  const x = contrast(E.checkDocument(engineDoc(), { medium: "sns" }));
  assert.equal(x.fix.type, "outline");
  assert.ok(x.fix.passes);
  assert.equal(x.fix.widthPx, 10); // 500px × 0.02
  assert.equal(x.fix.fromColor, "#CCAA8A");
  assert.ok(x.fix.contrastAfter >= 3);
  const f = E.toApplyFixes(E.checkDocument(engineDoc(), { medium: "sns" }))[0];
  assert.deepEqual([f.type, f.color, f.widthPx], ["outline", x.fix.color, 10]);
});

test("엔진: 이미 외곽선 효과가 있는 글자는 외곽선을 또 넣지 않아요", () => {
  const x = contrast(E.checkDocument(engineDoc({ effects: { stroke: { color: "#FFFFFF", sizePx: 2, position: "outside", opacity: 1 } } }), { medium: "sns" }));
  assert.ok(!x.fix || x.fix.type !== "outline", JSON.stringify(x.fix));
});

// ---- 적용 (psd-apply)
function psd() {
  const W = 40, H = 20, comp = new Uint8ClampedArray(W * H * 4);
  const bg = { name: "바탕", left: 0, top: 0, right: W, bottom: H, imageData: { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255).map((v, i) => (i % 4 === 3 ? 255 : [204, 170, 138][i % 4])) } };
  const g = new Uint8ClampedArray(10 * 10 * 4);
  for (let i = 0; i < 100; i++) g.set([254, 254, 254, 255], i * 4);
  const text = { id: 3, name: "제목", left: 15, top: 5, right: 25, bottom: 15, imageData: { width: 10, height: 10, data: g },
    text: { text: "A", transform: [1, 0, 0, 1, 15, 15], style: { fontSize: 10, fillColor: { r: 254, g: 254, b: 254 } } } };
  return { width: W, height: H, imageData: { width: W, height: H, data: comp }, children: [bg, text] };
}
const px = (img, x, y) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3));

test("적용: 레이어 효과 '획'(바깥·단색)을 넣고, 미리보기에 그려요", () => {
  const r = applyFixes(psd(), [{ layerId: 3, type: "outline", color: "#321C04", widthPx: 3 }]);
  assert.equal(r.skipped.length, 0, JSON.stringify(r.skipped));
  const st = r.psd.children[1].effects.stroke[0];
  assert.deepEqual([st.position, st.fillType, st.size.value, st.color.r, st.color.g, st.color.b], ["outside", "color", 3, 50, 28, 4]);
  assert.match(r.applied[0].message, /외곽선/);
  assert.ok(!r.warnings.some((w) => /획/.test(w)), "바깥 단색 획은 미리보기에 반영돼서 경고 없음");
  const img = r.psd.imageData;
  assert.deepEqual(px(img, 13, 10), [50, 28, 4], "글자 바로 밖은 외곽선 색");
  assert.deepEqual(px(img, 20, 10), [254, 254, 254], "글자는 그대로 흰색");
  assert.deepEqual(px(img, 5, 10), [204, 170, 138], "멀리는 바탕 그대로");
});

test("적용: 이미 켜진 획이 있으면 바꾸지 않아요", () => {
  const p = psd();
  p.children[1].effects = { stroke: [{ enabled: true, present: true, position: "outside", fillType: "color", size: { units: "Pixels", value: 2 }, color: { r: 0, g: 0, b: 0 } }] };
  const r = applyFixes(p, [{ layerId: 3, type: "outline", color: "#321C04", widthPx: 3 }]);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].reason, /이미 외곽선/);
});

test("미리보기: 안쪽 획은 지금처럼 '반영되지 않아요' 경고", () => {
  const p = psd();
  p.children[1].effects = { stroke: [{ enabled: true, present: true, position: "inside", fillType: "color", size: { units: "Pixels", value: 2 }, color: { r: 0, g: 0, b: 0 } }] };
  assert.ok(compositePsd(p).warnings.some((w) => /획/.test(w)));
});
