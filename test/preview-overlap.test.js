// 자동 수정이 없는 글자(예술 글자)의 참고 그림도 다른 글자와 겹치지 않는 만큼만 (12/4)
//   정보 글자의 '겹치지 않는 최대 크기'와 같은 기준. 원래부터 겹쳐 있던 글자는 디자인 그대로라 따지지 않아요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/engine.js");

const L = (id, text, sizePt, bounds, origin) => ({ id, name: text, text, visible: true, sizePt, sizePx: sizePt, color: "#333333",
  font: { name: "Inter-Regular", weightGuess: "regular" }, bounds, origin,
  background: { samples: ["#EEEEEE"], stats: { meanColor: "#EEEEEE", luminanceStdDev: 0 } } });
// 1080×1350 예술 포스터: 큰 제목, 일시(20pt, 아래쪽), 설명 글(14pt)과 같은 줄 오른쪽에 'Free entry'(12pt)
//   설명 글은 왼쪽 기준점에서 오른쪽으로 커져요. gap = 설명 글 끝과 'Free entry' 사이
function poster(gap) {
  return { schemaVersion: "0.8", document: { widthPx: 1080, heightPx: 1350, ppi: 72, purpose: "art" }, layers: [
    L(1, "BIG TITLE", 120, { left: 100, top: 200, right: 900, bottom: 320 }, { x: 100, y: 320 }),
    L(2, "NOV 06 - DEC 20, 2027", 20, { left: 100, top: 1180, right: 400, bottom: 1200 }, { x: 100, y: 1200 }),
    L(3, "Twenty artists on lines and circles.", 14, { left: 100, top: 1000, right: 400, bottom: 1012 }, { x: 100, y: 1010 }),
    L(4, "Free entry", 12, { left: 400 + gap, top: 1000, right: 500 + gap, bottom: 1011 }, { x: 400 + gap, y: 1010 })
  ] };
}
const sizeOf = (r, id) => r.results.find((x) => x.layerId === id && x.check === "size");

test("설명 글을 키운 참고 그림이 옆 글자와 겹치지 않게 줄여요", () => {
  const r = E.checkDocument(poster(30), { medium: "sns" });
  const s = sizeOf(r, 3);
  assert.equal(s.fix, null, "예술 글자라 자동 수정은 없어요");
  assert.equal(s.detail.previewCappedBy, "layout");
  assert.ok(s.detail.previewPt > 14 && s.detail.previewPt < s.detail.previewLayout.wantPt, JSON.stringify(s.detail.previewLayout));
  assert.deepEqual(s.detail.previewLayout.blockedBy, [4]);
  assert.match(s.detail.previewLayout.note, /Free entry/);
});

test("붙어 있어 키울 자리가 없으면 previewNoRoom", () => {
  const s = sizeOf(E.checkDocument(poster(4), { medium: "sns" }), 3);
  assert.equal(s.detail.previewNoRoom, true);
  assert.equal(s.detail.previewPt, 14);
});

test("멀리 떨어져 있으면 상한 크기 그대로", () => {
  const s = sizeOf(E.checkDocument(poster(300), { medium: "sns" }), 3);
  assert.notEqual(s.detail.previewCappedBy, "layout");
  assert.equal(s.detail.previewLayout, undefined);
});

test("원래부터 겹쳐 있던 글자는 따지지 않아요 (5.psd 설명 글과 세로 제목)", () => {
  const d = poster(300);
  // 설명 글이 제목 상자를 가로질러 있게
  d.layers[2].bounds = { left: 100, top: 300, right: 400, bottom: 312 };
  d.layers[2].origin = { x: 100, y: 310 };
  const s = sizeOf(E.checkDocument(d, { medium: "sns" }), 3);
  assert.notEqual(s.detail.previewCappedBy, "layout");
  assert.ok(s.detail.previewPt > 14);
});
