// 기본으로 넣는 수정 (Engine.isDefaultFix, 12/4): toApplyFixes와 화면의 [이렇게 고칠게요]가 같은 규칙을 써요
//   1.psd: 오른쪽 [이렇게 고칠게요]가 '참고'인 후원 글자의 크기 수정까지 넣어서, 중요하지 않은 글자가 크게 바뀌었어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const psd = agPsd.readPsd(fs.readFileSync(path.join(__dirname, "..", "samples", "sample-poster.psd")), { useImageData: true });
const fresh = () => extractFromPsd(psd, { fileName: "sample-poster.psd" });
const check = () => E.checkDocument(fresh(), { medium: "wall" });

test("'참고'(주최·후원 같은 부가 정보)의 수정은 기본으로 넣지 않아요", () => {
  const r = check();
  const s11 = r.results.find((x) => x.layerId === 11 && x.check === "size");
  assert.equal(s11.status, "advisory");
  assert.ok(s11.fix);
  assert.equal(E.isDefaultFix(s11), false);
  assert.equal(E.isDefaultFix(s11, { includeAdvisory: true }), true, "하나씩 넣을 때는 돼요");
});

test("[이렇게 고칠게요]처럼 한 글자의 기본 수정만 모으면 '참고' 크기 수정은 빠져요", () => {
  const r = check();
  const quick = r.results.filter((x) => x.layerId === 11 && E.isDefaultFix(x));
  assert.ok(!quick.some((x) => x.check === "size"));
});

test("toApplyFixes 기본값과 isDefaultFix가 같은 수정을 골라요", () => {
  const r = check();
  const a = E.toApplyFixes(r).map((f) => f.layerId + ":" + f.type).sort();
  const seen = new Set(), b = [];
  r.results.filter((x) => E.isDefaultFix(x)).forEach((x) => {
    const k = x.layerId + ":" + x.fix.type;
    if (!seen.has(k)) { seen.add(k); b.push(k); }
  });
  assert.deepEqual(a, b.sort());
});

test("분위기를 지키는 만큼 키운 크기(capped)는 기준에 못 미쳐도 기본으로 넣어요", () => {
  const r = check();
  const x = r.results.find((y) => y.check === "size" && y.fix && y.fix.capped && y.status !== "advisory" && !y.fix.layoutWarning);
  assert.ok(x);
  assert.equal(E.isDefaultFix(x), true);
});

test("기준을 못 넘는 그 밖의 수정, 겹치는 크기 수정, 통과한 결과는 기본으로 넣지 않아요", () => {
  const base = { layerId: 1, status: "fail", check: "contrast" };
  assert.equal(E.isDefaultFix(Object.assign({}, base, { fix: { type: "color", passes: false } })), false);
  assert.equal(E.isDefaultFix(Object.assign({}, base, { fix: { type: "size", passes: true, layoutWarning: "겹쳐요" } })), false);
  assert.equal(E.isDefaultFix(Object.assign({}, base, { status: "pass", fix: { type: "color", passes: true } })), false);
  assert.equal(E.isDefaultFix(Object.assign({}, base, { layerId: null, fix: { type: "color", passes: true } })), false);
  assert.equal(E.isDefaultFix(Object.assign({}, base, { fix: { type: "color", passes: true } })), true);
});
