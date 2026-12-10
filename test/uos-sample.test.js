// 8가지 검사 시연용 샘플 (samples/sample-uos.psd, npm run sample:uos)
//   한 장에서 안내서(guide.html)의 8가지가 모두 나와야 해요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const R = require("../engine/roles.js");
const LP = require("../src/large-print.js");
const PurposeStore = require("../plugin/lib/purpose-store.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const file = path.join(__dirname, "..", "samples", "sample-uos.psd");
const load = () => {
  const doc = extractFromPsd(agPsd.readPsd(fs.readFileSync(file), { useImageData: true }), { fileName: "sample-uos.psd" });
  const info = PurposeStore.empty();
  info.document = "info";
  PurposeStore.applyToDocument(doc, info);
  return doc;
};
const doc = load();
const r = E.checkDocument(doc, { medium: "wall", viewer: "low" });
const find = (name, check) => r.results.find((x) => x.layerName === name && x.check === check);

test("1. 글자 크기: 장소·일시는 작다고 알리고, 아주 작은 신청 코드도 찾아요", () => {
  assert.equal(find("장소", "size").status, "warn");
  assert.equal(find("일시", "size").status, "warn");
  assert.ok(find("신청 코드", "size"));
});

test("2. 대비: 크림 바탕 위 연한 일시·안내를 찾고 글자색 수정을 줘요", () => {
  for (const name of ["일시", "안내"]) {
    const x = find(name, "contrast");
    assert.equal(x.status, "fail", name);
    assert.equal(x.fix.type, "color", name);
  }
});

test("3. 글자 굵기: 영문 부제의 얇은 글꼴을 찾아요", () => {
  const x = find("영문 부제", "weight");
  assert.ok(x, "weight 결과");
  assert.equal(x.detail.weightGuess, "light");
  assert.ok(x.fix);
});

test("4. 간격: 출연진의 좁은 줄 간격과 자간을 함께 넓혀요", () => {
  const x = find("출연진", "spacing");
  assert.equal(x.status, "warn");
  assert.equal(x.fix.type, "spacing");
  assert.ok(x.fix.lineHeight > x.detail.lineHeightRatio);
  assert.ok(x.fix.letterSpacingEm > -0.05);
});

test("5. 색: '마감'과 '신청 가능'이 색만 달라요", () => {
  const x = find("신청 현황", "colorOnly");
  assert.equal(x.status, "warn");
  assert.equal(x.fix.type, "emphasis");
});

test("6. 헷갈리는 글자: 1·l·I, 0·O, 날짜 점이 포스터 글에 있어요", () => {
  const text = doc.layers.map((l) => l.text || "").join("\n").normalize("NFD");
  for (const id of ["one-el-i", "zero-o", "date-dot"]) {
    const rule = P.confusable.find((c) => c.id === id);
    assert.ok(new RegExp(rule.re).test(text), id);
  }
});

test("7. 대체텍스트: 초안에 제목과 일시가 들어가요", () => {
  assert.ok(r.altTextDraft.includes("시립 가을밤 음악회"), r.altTextDraft);
  assert.ok(/11월 8일/.test(r.altTextDraft), r.altTextDraft);
});

test("8. 큰 글씨 안내문: 초안에 일시·장소가 들어가요", () => {
  const s = LP.draftText(doc.layers, r.roles, R.speakDate);
  assert.ok(s.includes("시립 가을밤 음악회"), s);
  assert.ok(s.includes("대강당"), s);
});
