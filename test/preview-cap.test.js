// 자동 수정이 없는 글자(예술 글자)의 '키우면 어떤지' 참고 그림도 상한 안에서 (12/4, 5.psd)
//   예전엔 화면이 상한 없는 추천 크기로 그려서 분위기(16 → 32pt)와 가장자리 여백을 무시했어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");

// 5.psd와 같은 숫자 (1080×1350, 72ppi, 세로로 세운 글자)
function poster(purpose) {
  const L = (id, text, sizePt, bounds, origin) => ({ id, name: text, text, visible: true, sizePt, sizePx: sizePt, color: "#3A3A3A",
    font: { name: "Inter-Regular", weightGuess: "regular" }, bounds, origin,
    background: { samples: ["#E8E4DC"], stats: { meanColor: "#E8E4DC", luminanceStdDev: 0 } } });
  return { schemaVersion: "0.8", document: { widthPx: 1080, heightPx: 1350, ppi: 72, purpose }, layers: [
    L(5, "ART EXHIBITION", 106, { left: 346, top: 314, right: 421, bottom: 1289 }, { x: 420, y: 1290 }),
    L(4, "CONTEMPORARY", 106, { left: 226, top: 284, right: 301, bottom: 1286 }, { x: 300, y: 1290 }),
    L(8, "NOV 06 - DEC 20, 2027", 20, { left: 996, top: 1077, right: 1013, bottom: 1289 }, { x: 1010, y: 1290 }),
    L(9, "SIRIP MUSEUM OF ART  ANNEX HALL", 16, { left: 1029, top: 1024, right: 1040, bottom: 1289 }, { x: 1040, y: 1290 }),
    L(10, "Twenty artists on lines, circles and the space between them.", 14, { left: 120, top: 1190, right: 533, bottom: 1203 }, { x: 120, y: 1200 })
  ] };
}
const sizeOf = (r, id) => r.results.find((x) => x.layerId === id && x.check === "size");

test("예술 글자: 자동 수정은 없지만 참고 그림 크기(previewPt)는 상한 안이에요", () => {
  const r = E.checkDocument(poster("art"), { medium: "sns" });
  for (const id of [8, 9, 10]) {
    const s = sizeOf(r, id), l = poster("art").layers.find((x) => x.id === id);
    assert.equal(s.fix, null, `${id} 자동 수정 없음`);
    assert.ok(s.detail.previewPt < s.detail.recommendedPt, `${id}: ${s.detail.previewPt} < ${s.detail.recommendedPt}`);
    assert.ok(s.detail.previewPt <= l.sizePt * P.size.growCap.maxScale, `${id} 배율 상한`);
    assert.ok(s.detail.previewCappedBy);
  }
});

test("예술 글자 참고 그림도 정보 글자 수정과 같은 크기예요", () => {
  const art = E.checkDocument(poster("art"), { medium: "sns" }), info = E.checkDocument(poster("info"), { medium: "sns" });
  for (const id of [8, 9]) assert.equal(sizeOf(art, id).detail.previewPt, sizeOf(info, id).fix.valuePt, String(id));
});

test("참고 그림도 가장자리 여백 안이에요", () => {
  const d = poster("art");
  const r = E.checkDocument(d, { medium: "sns" });
  const m = E.safeMarginPx(d);
  for (const id of [8, 9, 10]) {
    const l = d.layers.find((x) => x.id === id), f = sizeOf(r, id).detail.previewPt / l.sizePt, o = l.origin, b = l.bounds;
    const box = { left: o.x + (b.left - o.x) * f, top: o.y + (b.top - o.y) * f, right: o.x + (b.right - o.x) * f, bottom: o.y + (b.bottom - o.y) * f };
    assert.ok(box.right <= Math.max(1080 - m, b.right) + 0.5 && box.top >= Math.min(m, b.top) - 0.5 && box.left >= Math.min(m, b.left) - 0.5, `${id} ${JSON.stringify(box)}`);
  }
});

test("5.psd 장소: '글씨가 작아요' 하나에서만 크기를 정해요 (정보 계층 '장소가 작아요'는 안 띄워요)", () => {
  for (const purpose of ["art", "info"]) {
    const r = E.checkDocument(poster(purpose), { medium: "sns" });
    const h = r.results.find((x) => x.layerId === 9 && x.check === "hierarchy" && x.detail.role);
    assert.equal(h.status, "pass", purpose);
    assert.equal(h.detail.coveredBySize, true);
    assert.match(sizeOf(r, 9).message, /장소 정보라서/);
  }
});
