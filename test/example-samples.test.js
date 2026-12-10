// '샘플로 해보기'에 무작위로 쓰는 예시 포스터 (12/4): tools/make-small-psd.js 로 줄인 PSD
//   원본(7·14·15.psd, 27~96MB)은 저장소에 넣지 않아요. 줄여도 글자 레이어·검사 결과가 원본과 거의 같아야 해요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const { extractFromPsd } = require("../src/psd-extract.js");
const E = require("../engine/engine.js");

agPsd.initializeCanvas(() => { throw new Error("no canvas"); }, (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }));
const read = (name) => extractFromPsd(agPsd.readPsd(fs.readFileSync(path.join(__dirname, "..", "samples", name)), { useImageData: true }), { fileName: name });
const env = { medium: "sns", viewer: "low" };

// 원본에서 잰 값 (12/4): 글자 레이어 수, 겹치지 않는 최대 크기
const CASES = [
  { file: "sample-digital.psd", layers: 5, sizeMb: 5, fit: { "163, Seoulsiripdae-ro,": 192 } },
  { file: "sample-fish.psd", layers: 2, sizeMb: 5, rasterText: true },
  { file: "sample-light.psd", layers: 4, sizeMb: 8, rasterText: true, fit: { "7PM -": 198.5, "10PM": 198.5 } }
];

for (const c of CASES) {
  test(`${c.file}: 작게 줄였고(${c.sizeMb}MB 이하), 글자 레이어 ${c.layers}개`, () => {
    assert.ok(fs.statSync(path.join(__dirname, "..", "samples", c.file)).size < c.sizeMb * 1e6);
    const d = read(c.file);
    assert.equal(d.layers.length, c.layers);
    assert.ok(d.document.heightPx <= 2000);
    const r = E.checkDocument(d, env);
    if (c.rasterText) assert.ok(r.results.some((x) => x.check === "rasterText"), "그림으로 된 글자도 알려요");
    for (const [start, pt] of Object.entries(c.fit || {})) {
      const x = r.results.find((y) => y.check === "size" && (y.text || "").startsWith(start));
      assert.equal(x.fix.maxFitPt, pt, start);
    }
  });
}

// 대표 예시 포스터 (12/10): 받은 포스터 15개 중 3.psd 'ECHOES IN MOTION'을 tools/make-echoes-psd.js 로 다듬고 줄인 것.
//   첫 화면 '예시 포스터로 해보기'가 이 파일을 열어요
test("sample-echoes.psd: 대표 예시 — 16MB 이하(2000px), 글자 레이어 8개, 글자 7개에 문제, 문제·고치는 방법 여러 가지", () => {
  const file = path.join(__dirname, "..", "samples", "sample-echoes.psd");
  assert.ok(fs.statSync(file).size < 16 * 1e6);
  const d = read("sample-echoes.psd");
  assert.equal(d.layers.length, 8);
  assert.ok(d.document.heightPx <= 2000);
  const r = E.checkDocument(d, { medium: "wall", viewer: "low" });
  const bad = r.results.filter((x) => x.status === "fail" || x.status === "warn");
  assert.equal(new Set(bad.filter((x) => x.layerId != null).map((x) => x.layerId)).size, 7);
  for (const c of ["contrast", "size", "weight", "hierarchy"]) assert.ok(bad.some((x) => x.check === c), c);
  // 고치는 방법도 여러 가지 (색·크기·굵기·배경 띠)
  const types = new Set(E.toApplyFixes(r).map((f) => f.type));
  for (const t of ["color", "size", "weight", "backplate"]) assert.ok(types.has(t), t);
  // 다듬은 정보 글자: 원본처럼 배경과 거의 같은 색(1.1:1)이 아니라 '어둡지만 보이는' 정도 (고치면 또렷해지는 차이가 보이게)
  for (const name of ["일시", "장소"]) {
    const id = d.layers.find((l) => l.name === name).id;
    const x = r.results.find((y) => y.check === "contrast" && y.layerId === id);
    const ratio = parseFloat(/대비 ([\d.]+):1/.exec(x.metric)[1]);
    assert.ok(ratio >= 1.8 && ratio < 4.5, name + " " + ratio);
  }
  // 제목은 짙은 빨강: 적색맹 눈으로 보면 파란 띠 위에서 사라져요 (보통 눈에는 보여요)
  const C = require("../engine/color.js");
  const red = C.hexToRgb(d.layers.find((l) => l.name === "제목").color), blue = C.hexToRgb("#2E3C96");
  assert.ok(C.contrast(red, blue) > 1.5, "보통 눈에는 파란 띠 위 빨강이 보여요");
  assert.ok(C.contrast(C.simulateCvd(red, "protan"), C.simulateCvd(blue, "protan")) < 1.2, "적색맹 눈에는 사라져요");
});
