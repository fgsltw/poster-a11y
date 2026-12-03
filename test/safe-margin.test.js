// 포스터 가장자리 여백 (12/4, 4.psd): 키운 글자가 가장자리에서 짧은 변 × edgeMarginRatio(4%) 안쪽에 남게
//   4.psd '장소' 글자: 1.5배(22.5pt)로 키우면 오른쪽 끝 3px까지 가서, 인쇄·휴대폰에서 읽기 어려웠어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");

// 4.psd와 같은 숫자 (1080×1350, 72ppi)
function poster(placeBounds, origin) {
  const title = { id: 5, name: "제목", text: "MODERN ART EXHIBIT", visible: true, sizePt: 250, sizePx: 250, color: "#24315E",
    font: { name: "Anton-Regular", weightGuess: "regular" }, bounds: { left: 43, top: 33, right: 808, bottom: 700 }, origin: { x: 40, y: 250 },
    background: { samples: ["#E2A23B"], stats: { meanColor: "#E2A23B", luminanceStdDev: 0 } } };
  const place = { id: 10, name: "장소", text: "SIRIP MUSEUM OF ART 3F GALLERY  |  SIRIP-RO 1", visible: true, sizePt: 15, sizePx: 15, color: "#24315E",
    font: { name: "Oswald-Regular", weightGuess: "regular" }, bounds: placeBounds, origin,
    background: { samples: ["#E2A23B"], stats: { meanColor: "#E2A23B", luminanceStdDev: 0 } } };
  return { schemaVersion: "0.8", document: { widthPx: 1080, heightPx: 1350, ppi: 72, purpose: "info" }, layers: [title, place] };
}
const PLACE = { left: 690, top: 833, right: 948, bottom: 848 };
const sizeOf = (r) => r.results.find((x) => x.layerId === 10 && x.check === "size");

test("가장자리 여백 = 짧은 변의 4% (1080px → 43px)", () => {
  assert.equal(Math.round(E.safeMarginPx(poster(PLACE, { x: 690, y: 845 }))), 43);
});

test("4.psd: 장소 글자는 가장자리 여백 안에서만 키워요 (15 → 20pt, 예전 22.5pt는 오른쪽 끝 3px)", () => {
  const d = poster(PLACE, { x: 690, y: 845 });
  const s = sizeOf(E.checkDocument(d, { medium: "sns" }));
  assert.equal(s.fix.cappedBy, "edge");
  assert.equal(s.fix.valuePt, 20);
  const right = 690 + (948 - 690) * (s.fix.valuePt / 15);
  assert.ok(right <= 1080 - E.safeMarginPx(d) + 0.5, String(right));
  assert.match(s.message, /가장자리에 너무 붙지 않게 20pt까지만/);
  assert.match(s.message, /22.5pt로 키우려면 글자를 안쪽으로 옮긴 뒤/);
  assert.equal(E.isDefaultFix(s), true, "상한까지 키운 수정은 기본으로 들어가요");
});

test("원래 가장자리에 붙어 있던 글자는 그쪽으로 더 키우지 않고, 옮기라고 알려요", () => {
  // 오른쪽 끝에서 20px (여백 43px보다 가까움)
  const d = poster({ left: 802, top: 833, right: 1060, bottom: 848 }, { x: 802, y: 845 });
  const s = sizeOf(E.checkDocument(d, { medium: "sns" }));
  assert.equal(s.fix, null);
  assert.match(s.message, /가장자리에 붙어 있어서 더 키울 자리가 없어요/);
  assert.match(s.message, /안쪽으로 옮긴 뒤/);
});

test("가장자리에서 충분히 떨어진 글자는 가장자리 여백에 걸리지 않아요", () => {
  const d = poster({ left: 300, top: 833, right: 558, bottom: 848 }, { x: 300, y: 845 });
  assert.notEqual(sizeOf(E.checkDocument(d, { medium: "sns" })).fix.cappedBy, "edge");
});

test("edgeMarginRatio를 끄면 예전처럼 배율 상한만", () => {
  const p = JSON.parse(JSON.stringify(P));
  delete p.size.growCap.edgeMarginRatio;
  const s = sizeOf(E.checkDocument(poster(PLACE, { x: 690, y: 845 }), { medium: "sns" }, p));
  assert.equal(s.fix.valuePt, 22.5);
});
