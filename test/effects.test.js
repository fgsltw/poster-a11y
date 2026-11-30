// 레이어 효과(외곽선·색 덮기·바깥 광선·그림자·그레이디언트 덮기)를 대비에 반영 (v0.6)
//   npm test   (샘플: npm run sample:effects)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const LD = require("../plugin/lib/layer-data.js");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const A = require("../src/psd-apply.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const FILE = path.join(__dirname, "..", "samples", "sample-effects.psd");
const read = () => agPsd.readPsd(fs.readFileSync(FILE), { useImageData: true });
const data = (psd) => extractFromPsd(psd || read(), { fileName: "sample-effects.psd" });
const byName = (d, name) => d.layers.find((l) => l.name === name);
const contrastOf = (r, d, name) => r.results.find((x) => x.layerId === byName(d, name).id && x.check === "contrast");
const hex = (c) => LD.toHex(c.r, c.g, c.b);

test("데이터: 켜진 효과만 정리하고 schemaVersion 0.6", () => {
  const d = data();
  assert.equal(d.schemaVersion, "0.6");
  assert.deepEqual(byName(d, "제목").effects.stroke, { color: "#111111", sizePx: 6, position: "outside", opacity: 1, blendMode: "normal" });
  assert.equal(byName(d, "일시").effects.fillColor, "#FFFFFF");
  assert.equal(byName(d, "장소").effects.outerGlow.sizePx, 14);
  assert.equal(byName(d, "가격").effects.dropShadow.distancePx, 5);
  assert.deepEqual(byName(d, "LIVE").effects.gradientColors, ["#FFFFFF", "#D6E8FA"]);
  assert.equal(byName(d, "예매").effects, null, "꺼 둔 외곽선은 없는 것");
});

test("데이터: 효과 띠만큼 더 빼고 넓혀서 '진짜 배경'을 재요 (외곽선이 배경에 섞이지 않게)", () => {
  const t = byName(data(), "제목");
  assert.equal(t.background.method, "psd-composite-minus-text-and-effects");
  assert.equal(t.background.effectRingPx, 6);
  assert.ok(t.background.stats.luminanceStdDev < 0.01, "검은 외곽선이 섞이면 배경이 얼룩져 보여요");
});

test("normalizeEffects: 크기 조절·외곽선 위치·모두 끄기", () => {
  const toHex = hex;
  const st = (position) => ({ scale: 2, stroke: [{ enabled: true, size: { units: "Pixels", value: 4 }, position, fillType: "color", color: { r: 0, g: 0, b: 0 }, opacity: 1 }] });
  assert.equal(LD.normalizeEffects(st("outside"), toHex).ringPx, 8);
  assert.equal(LD.normalizeEffects(st("center"), toHex).ringPx, 4);
  assert.equal(LD.normalizeEffects(st("inside"), toHex).ringPx, 0);
  assert.equal(LD.normalizeEffects(Object.assign(st("outside"), { disabled: true }), toHex), null);
  const grad = LD.normalizeEffects({ stroke: [{ enabled: true, size: { units: "Pixels", value: 3 }, fillType: "gradient" }] }, toHex);
  assert.equal(grad.stroke.color, null);
  assert.deepEqual(LD.normalizeEffects({ bevel: { enabled: true } }, toHex).other, ["bevel"]);
});

test("대비: 외곽선·바깥 광선은 반영, 색 덮기는 그 색으로, 그림자·얇은 외곽선은 치지 않아요", () => {
  const d = data();
  const r = E.checkDocument(d, { medium: "sns" });
  const title = contrastOf(r, d, "제목");
  assert.equal(title.status, "pass");
  assert.equal(title.detail.effects.basis, "outline");
  assert.match(title.metric, /외곽선 반영/);
  const place = contrastOf(r, d, "장소");
  assert.equal(place.status, "pass");
  assert.equal(place.detail.effects.basis, "glow");
  const date = contrastOf(r, d, "일시");
  assert.notEqual(date.status, "pass", "글자 색(#222)은 잘 보이지만 색 덮기(흰색) 때문에 실제로는 안 보여요");
  assert.match(date.metric, /색 덮기 색으로/);
  const price = contrastOf(r, d, "가격");
  assert.notEqual(price.status, "pass");
  assert.match(price.detail.note, /그림자는/);
  const contact = contrastOf(r, d, "문의");
  assert.notEqual(contact.status, "pass");
  assert.equal(contact.detail.effects.outline, "thin");
  assert.match(contact.detail.note, /너무 얇거나/);
});

test("대비: 그레이디언트 덮기는 색을 못 바꿔서 배경 띠로", () => {
  const d = data();
  const live = contrastOf(E.checkDocument(d, { medium: "sns" }), d, "LIVE");
  assert.equal(live.detail.effects.fill, "gradientOverlay");
  assert.equal(live.fix.type, "backplate");
  assert.match(live.detail.note, /그레이디언트 덮기는/);
});

test("색각이상 대비도 광선을 반영해요 (흰 글자 + 검은 광선에 '주의'가 뜨지 않게)", () => {
  const d = data();
  const r = E.checkDocument(d, { medium: "sns" });
  assert.equal(r.results.filter((x) => x.layerId === byName(d, "장소").id && x.check === "cvd").length, 0);
});

test("기준 값은 policies 한 곳에서 (외곽선 최소 굵기를 1px로 내리면 '문의'도 반영)", () => {
  const pol = JSON.parse(JSON.stringify(P));
  pol.contrast.effects.outlineMinEm = 0;
  pol.contrast.effects.outlineMinPx = 1;
  const d = data();
  const c = contrastOf(E.checkDocument(d, { medium: "sns" }, pol), d, "문의");
  assert.equal(c.detail.effects.outline, "counted");
});

test("수정 적용: 색 덮기가 있으면 덮는 색도 바꾸고, 다시 검사하면 통과", () => {
  const psd = read();
  const d = data(psd);
  const r = E.checkDocument(d, { medium: "sns" });
  const fixes = E.toApplyFixes(r).filter((f) => f.layerId === byName(d, "일시").id && f.type === "color");
  assert.equal(fixes.length, 1);
  const out = A.applyFixes(psd, fixes);
  const layer = out.psd.children.find((c) => c.name === "일시");
  assert.equal(hex(layer.effects.solidFill[0].color).toUpperCase(), fixes[0].value.toUpperCase());
  assert.match(out.applied[0].message, /색 덮기/);
  const d2 = data(agPsd.readPsd(agPsd.writePsdBuffer(out.psd, A.WRITE_OPTIONS), { useImageData: true }));
  assert.equal(contrastOf(E.checkDocument(d2, { medium: "sns" }), d2, "일시").status, "pass");
  // 원본 객체는 그대로
  assert.equal(hex(psd.children.find((c) => c.name === "일시").effects.solidFill[0].color), "#FFFFFF");
});

test("색 덮기가 글자 구간 색을 다 가리면 '색으로만 구분'을 묻지 않아요", () => {
  const d = data();
  const l = byName(d, "일시");
  l.styleRuns = [
    { text: "4.12", color: "#222222", sizePx: 60 },
    { text: "(토)", color: "#C62828", sizePx: 60 }
  ];
  const r = E.checkDocument(d, { medium: "sns" });
  assert.equal(r.results.filter((x) => x.layerId === l.id && x.check === "colorOnly").length, 0);
});
