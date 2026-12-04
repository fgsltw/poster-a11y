// 대비 색 바꾸기: 밝은 글자는 밝게, 어두운 글자는 어둡게 (12/4, 9.psd)
//   베이지 바탕(#CCAA8A) 위 흰 제목(#FEFEFE)이 진한 회색(#3C3C3C)으로 뒤집혀 포스터 인상이 바뀌었어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../engine/color.js");
const E = require("../engine/engine.js");

function doc(textHex, bgHex) {
  return {
    schemaVersion: "0.9", document: { widthPx: 2480, heightPx: 3508, ppi: 300, purpose: "info" },
    layers: [{
      id: 3, name: "제목", text: "The Shape", kind: "point", visible: true, opacity: 1, fillOpacity: 1, blendMode: "normal",
      sizePt: 120, sizePx: 500, sizeMm: 42, color: textHex, colorRuns: [textHex],
      font: { postScriptName: "NotoSansKR-Bold", family: "Noto Sans KR", style: "Bold", weightGuess: "bold" },
      bounds: { left: 270, top: 7, right: 2400, bottom: 520, width: 2130, height: 513 }, origin: { x: 270, y: 500 },
      background: { method: "psd-composite-minus-text-mask", sampleCount: 2, samples: [bgHex, bgHex], stats: { meanColor: bgHex, darkestColor: bgHex, lightestColor: bgHex, luminanceMin: 0.4, luminanceMax: 0.4, luminanceMean: 0.4, luminanceStdDev: 0 } },
      purpose: "info", purposeSource: "designer"
    }]
  };
}
const contrast = (r) => r.results.find((x) => x.check === "contrast");

test("findAccessibleColor: onlyDirection 으로 한쪽만 찾아요", () => {
  const bg = [C.luminance(C.hexToRgb("#CCAA8A"))];
  assert.equal(C.findAccessibleColor("#FEFEFE", bg, 3, { onlyDirection: "lighter" }), null, "흰색은 더 밝아질 수 없어요");
  assert.equal(C.findAccessibleColor("#FEFEFE", bg, 3).direction, "darker", "방향을 안 정하면 예전처럼 어두운 쪽도 찾아요");
});

test("흰 글자는 진한 색으로 뒤집지 않아요 (큰 글자 → 외곽선, 12/4)", () => {
  const x = contrast(E.checkDocument(doc("#FEFEFE", "#CCAA8A"), { medium: "sns" }));
  assert.equal(x.status, "fail");
  assert.notEqual(x.fix.type, "color");
  assert.equal(x.fix.type, "outline");
  assert.ok(x.fix.passes);
});

test("작은 흰 글자는 외곽선 대신 받침", () => {
  const d = doc("#FEFEFE", "#CCAA8A");
  Object.assign(d.layers[0], { sizePt: 8, sizePx: 33, sizeMm: 2.8 });
  const x = contrast(E.checkDocument(d, { medium: "print", distanceM: 0.4 }));
  assert.equal(x.fix.type, "backplate");
});

test("어두운 글자는 더 어둡게 (예전과 같아요)", () => {
  const x = contrast(E.checkDocument(doc("#8A6A50", "#CCAA8A"), { medium: "sns" }));
  assert.equal(x.fix.type, "color");
  assert.ok(C.luminance(C.hexToRgb(x.fix.value)) < C.luminance(C.hexToRgb("#8A6A50")), x.fix.value);
});

test("밝은 색 글자는 더 밝게 (어두운 바탕 위)", () => {
  const x = contrast(E.checkDocument(doc("#504068", "#202030"), { medium: "sns" }));
  assert.equal(x.fix.type, "color");
  assert.ok(C.luminance(C.hexToRgb(x.fix.value)) > C.luminance(C.hexToRgb("#504068")), x.fix.value);
});
