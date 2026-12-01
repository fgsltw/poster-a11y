// 혼합 모드(곱하기·스크린·오버레이 등) 글자: 실제로 보이는 색으로 대비를 재요 (11/30)
//   npm test   (샘플: npm run sample:blend)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const C = require("../engine/color.js");
const E = require("../engine/engine.js");
const A = require("../src/psd-apply.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const FILE = path.join(__dirname, "..", "samples", "sample-blend.psd");
const read = () => agPsd.readPsd(fs.readFileSync(FILE), { useImageData: true });
const data = (psd) => extractFromPsd(psd || read(), { fileName: "sample-blend.psd" });
const of = (r, d, name, check = "contrast") => r.results.find((x) => x.layerId === d.layers.find((l) => l.name === name).id && x.check === check);
const hex = (rgb) => C.rgbToHex(rgb.map(Math.round));

test("계산식: 곱하기·스크린·오버레이·광도 (W3C Compositing and Blending)", () => {
  const h = C.hexToRgb;
  assert.equal(hex(C.blendModeColor(h("#FFFFFF"), h("#3A5A8C"), "multiply")), "#3A5A8C", "흰색 × 배경 = 배경");
  assert.equal(hex(C.blendModeColor(h("#000000"), h("#E0E0E0"), "multiply")), "#000000");
  assert.equal(hex(C.blendModeColor(h("#333333"), h("#E0E0E0"), "screen")), "#E6E6E6");
  assert.equal(hex(C.blendModeColor(h("#FFFFFF"), h("#102040"), "screen")), "#FFFFFF");
  assert.equal(hex(C.blendModeColor(h("#808080"), h("#808080"), "overlay")), "#808080");
  assert.equal(hex(C.blendModeColor(h("#FFFFFF"), h("#000000"), "difference")), "#FFFFFF");
  assert.equal(C.blendModeColor(h("#FFFFFF"), h("#000000"), "알 수 없는 모드"), null);
  assert.equal(C.blendModeSupported("luminosity"), true);
});

test("대비: 안 보이는 혼합 모드 글자를 잡아요 (전에는 '통과')", () => {
  const d = data();
  const r = E.checkDocument(d, { medium: "sns" });
  const date = of(r, d, "일시"); // 밝은 띠 위 진회색 + 스크린
  assert.equal(date.status, "fail");
  assert.ok(date.detail.worst < 1.2, String(date.detail.worst));
  assert.match(date.metric, /혼합 모드 스크린 반영/);
  assert.equal(date.detail.blendMode, "screen");
  const place = of(r, d, "장소"); // 파란 띠 위 흰색 + 곱하기
  assert.equal(place.status, "fail");
  assert.ok(place.detail.worst < 1.1);
  // 섞여도 잘 보이는 경우는 통과
  assert.equal(of(r, d, "가격").status, "pass"); // 검정 + 곱하기
  assert.equal(of(r, d, "부제").status, "pass"); // 흰색 + 스크린
  assert.equal(of(r, d, "제목").detail.blendMode, undefined, "표준은 그대로");
});

test("수정: 혼합 모드를 '표준'으로 바꾸고, 표준이면 잘 보이면 색은 그대로", () => {
  const d = data();
  const r = E.checkDocument(d, { medium: "sns" });
  const fix = of(r, d, "일시").fix;
  assert.equal(fix.blendMode, "normal");
  assert.equal(fix.colorUnchanged, true);
  assert.equal(fix.value.toUpperCase(), "#333333");
  assert.match(of(r, d, "일시").detail.note, /'표준'으로 바꿔요/);
  const contact = of(r, d, "문의").fix; // 오버레이 노란 글자: 표준으로 바꾸고 색도 조금
  assert.equal(contact.blendMode, "normal");
  assert.ok(!contact.colorUnchanged);
});

test("수정 적용 → 다시 검사하면 통과, 원본은 그대로", () => {
  const psd = read();
  const d = data(psd);
  const r = E.checkDocument(d, { medium: "sns" });
  const fixes = E.toApplyFixes(r);
  assert.ok(fixes.every((f) => f.type !== "color" || f.blendMode === "normal"));
  const out = A.applyFixes(psd, fixes);
  assert.ok(out.applied.some((a) => /혼합 모드 곱하기 → 표준/.test(a.message)));
  const d2 = data(agPsd.readPsd(agPsd.writePsdBuffer(out.psd, A.WRITE_OPTIONS), { useImageData: true }));
  const r2 = E.checkDocument(d2, { medium: "sns" });
  assert.equal(of(r2, d2, "일시").status, "pass");
  assert.equal(of(r2, d2, "장소").status, "pass");
  assert.equal(psd.children.find((c) => c.name === "장소").blendMode, "multiply");
});

test("계산식이 없는 모드는 예전처럼 '참고' 안내만", () => {
  const d = data();
  const l = d.layers.find((x) => x.name === "제목");
  l.blendMode = "linear height";
  const c = of(E.checkDocument(d, { medium: "sns" }), d, "제목");
  assert.match(c.detail.note, /혼합 모드\(linear height\) 때문에/);
  assert.equal(c.detail.blendMode, undefined);
});
