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
