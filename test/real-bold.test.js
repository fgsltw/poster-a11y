// 굵게 수정은 같은 글꼴의 진짜 굵은 글꼴로 (12/4, 4.psd Oswald-Light)
//   가짜 굵게는 획 둘레를 똑같이 덧그려서 폭 좁은 글꼴·작은 글씨는 번져 보일 수 있어요.
//   그 글꼴이 있을 때만 바꾸고, 없거나 모르면 가짜 굵게 + 안내
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const { extractFromPsd } = require("../src/psd-extract.js");
const { applyFixes, findLayer } = require("../src/psd-apply.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);
const psd = agPsd.readPsd(fs.readFileSync(path.join(__dirname, "..", "samples", "sample-poster.psd")), { useImageData: true });

test("글꼴 이름에서 같은 글꼴의 Regular를 찾아요", () => {
  const h = (n) => E.heavierFontOf({ postScriptName: n });
  assert.equal(h("Oswald-Light").postScriptName, "Oswald-Regular");
  assert.equal(h("Oswald-Light").family, "Oswald");
  assert.equal(h("Oswald-LightItalic").postScriptName, "Oswald-Italic");
  assert.equal(h("IBMPlexSansKR-ExtraLight").postScriptName, "IBMPlexSansKR-Regular");
  assert.equal(h("IBMPlexSansKR-ExtraLight").family, "IBM Plex Sans KR");
  assert.equal(h("NotoSansKR-Light").family, "Noto Sans KR");
  assert.equal(h("Pretendard-Thin").fromWeight, 100);
  assert.equal(h("Anton-Regular"), null, "얇은 굵기 낱말이 없으면 없어요");
});

// 샘플 일시(6) 글자를 얇은 글꼴로
function thin() {
  const d = extractFromPsd(psd, { fileName: "sample-poster.psd" });
  const l = d.layers.find((x) => x.id === 6);
  l.font = Object.assign({}, l.font, { weightGuess: "light", name: "Oswald-Light", postScriptName: "Oswald-Light" });
  return d;
}
const weightOf = (r) => r.results.find((x) => x.layerId === 6 && x.check === "weight");

test("그 글꼴이 있으면 진짜 굵은 글꼴로 바꿔요", () => {
  const asked = [];
  const r = E.checkDocument(thin(), { medium: "wall", fontAvailable: (h) => { asked.push(h.postScriptName); return true; } });
  const w = weightOf(r);
  assert.deepEqual(asked, ["Oswald-Regular"]);
  assert.equal(w.fix.postScriptName, "Oswald-Regular");
  assert.equal(w.fix.fauxBold, false);
  assert.doesNotMatch(w.message, /가짜 굵게/);
  const f = E.toApplyFixes(r).find((x) => x.layerId === 6 && x.type === "weight");
  assert.equal(f.postScriptName, "Oswald-Regular");
  assert.equal(f.fauxBold, undefined);
});

test("그 글꼴이 없거나 모르면 가짜 굵게 + '번져 보일 수 있어요' 안내", () => {
  for (const fontAvailable of [() => false, undefined]) {
    const w = weightOf(E.checkDocument(thin(), { medium: "wall", fontAvailable }));
    assert.equal(w.fix.fauxBold, true);
    assert.equal(w.fix.postScriptName, undefined);
    assert.match(w.message, /가짜 굵게\(Faux Bold\)라 작은 글씨에서는 번져 보일 수 있어요/);
    assert.match(w.message, /‘Oswald-Regular’ 글꼴이 있으면/);
  }
});

test("PSD에 적용: 진짜 굵은 글꼴은 글꼴 이름을 바꾸고 가짜 굵게는 켜지 않아요", () => {
  const out = applyFixes(psd, [{ layerId: 6, type: "weight", postScriptName: "Oswald-Regular", family: "Oswald", cssFamilies: ["Oswald"], weight: "regular" }]);
  assert.equal(out.skipped.length, 0, JSON.stringify(out.skipped));
  const t = findLayer(out.psd.children, 6).layer.text;
  assert.equal(t.style.font.name, "Oswald-Regular");
  assert.notEqual(t.style.fauxBold, true);
  assert.match(out.applied[0].message, /^굵기 → Oswald/);
});

test("PSD에 적용: 가짜 굵게는 예전처럼 + 번짐 안내", () => {
  const out = applyFixes(psd, [{ layerId: 6, type: "weight", fauxBold: true }]);
  assert.equal(findLayer(out.psd.children, 6).layer.text.style.fauxBold, true);
  assert.match(out.applied[0].message, /번져 보일 수 있어요/);
});
