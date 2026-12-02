// 색각이상 시연용 샘플 (samples/sample-color.psd)
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const C = require("../engine/color.js");
const PurposeStore = require("../plugin/lib/purpose-store.js");
const { extractFromPsd } = require("../src/psd-extract.js");
const { applyFixes } = require("../src/psd-apply.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const file = path.join(__dirname, "..", "samples", "sample-color.psd");
const read = () => agPsd.readPsd(fs.readFileSync(file), { useImageData: true });
const check = (env) => {
  const doc = extractFromPsd(read(), { fileName: "sample-color.psd" });
  const info = PurposeStore.empty();
  info.document = "info";
  PurposeStore.applyToDocument(doc, info);
  return E.checkDocument(doc, env);
};
const named = (r, name) => r.results.filter((x) => x.layerName === name);

test("색만 다른 강조(매진·예매 가능)를 찾고, 모양으로 구분하는 수정을 줘요", () => {
  const r = check({ medium: "wall", viewer: "low" });
  const x = named(r, "일시").find((y) => y.check === "colorOnly");
  assert.equal(x.status, "warn");
  assert.ok(x.detail.lostFor.includes("deutan"));
  assert.equal(x.fix.type, "emphasis");
  assert.equal(x.fix.runs[0].from, "#C62828", "짧은 쪽 '매진'");
  assert.equal(x.fix.passes, true);
});

test("검은 띠 위 빨간 글자: 보통 눈은 통과, 색각이상 대비 수정이 있어요", () => {
  const r = check({ medium: "wall", viewer: "low" });
  assert.equal(named(r, "우천 안내").find((y) => y.check === "contrast").status, "pass");
  const x = named(r, "우천 안내").find((y) => y.check === "cvd");
  assert.equal(x.status, "warn");
  assert.equal(x.fix.passes, true);
});

test("강조 수정을 넣은 PSD: '매진' 구간만 굵게·밑줄, 다른 구간은 그대로", () => {
  const r = check({ medium: "wall", viewer: "low" });
  const x = named(r, "일시").find((y) => y.check === "colorOnly");
  const fix = E.toApplyFixes({ results: [x] })[0];
  assert.equal(fix.type, "emphasis");
  const out = applyFixes(read(), [fix]);
  assert.equal(out.applied.length, 1, JSON.stringify(out.skipped));
  const after = extractFromPsd(out.psd, { fileName: "x.psd" }).layers.find((l) => l.name === "일시");
  const emph = after.styleRuns.filter((s) => s.bold && s.underline);
  assert.equal(emph.length, 1);
  assert.equal(emph[0].text.trim(), "매진");
  if (fix.runs[0].value) assert.equal(emph[0].color.toUpperCase(), fix.runs[0].value.toUpperCase());
  assert.ok(after.styleRuns.filter((s) => !s.bold).length >= 2, "나머지는 그대로");
});

test("같은 글자에 글자색 수정과 강조 수정이 함께 있어도 둘 다 들어가요 (강조를 먼저 처리)", () => {
  const psd = read();
  const layer = psd.children.find((l) => l.name === "일시");
  // 강조할 구간(#C62828)과 다른 구간 색을 함께 바꾸는 글자색 수정
  const fixes = [
    { layerId: layer.id, type: "color", runs: [{ from: "#222222", value: "#111111" }, { from: "#C62828", value: "#B71C1C" }, { from: "#2E7D32", value: "#1B5E20" }] },
    { layerId: layer.id, type: "emphasis", runs: [{ from: "#C62828", bold: true, underline: true }] }
  ];
  const r = applyFixes(psd, fixes);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.applied.length, 2);
  const out = r.psd.children.find((l) => l.name === "일시");
  assert.ok(out.text.styleRuns.some((x) => x.style.fauxBold && x.style.underline), "매진 구간이 굵게·밑줄");
});
