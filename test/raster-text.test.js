// 그림으로 된 글자 알리기 (12/4, 14.psd '동대문구 거주자에 한해 무료 입장'이 그림 레이어)
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const LD = require("../plugin/lib/layer-data.js");
const E = require("../engine/engine.js");

function canvas(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
function fill(img, x0, y0, x1, y1) { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data[(y * img.width + x) * 4 + 3] = 255; }
// 'ㅁ' 같은 속 빈 글자 (테두리 3px) — 글자처럼 획 사이가 비어 있어요
function glyph(img, x, y, w, h) { fill(img, x, y, x + w, y + 3); fill(img, x, y + h - 3, x + w, y + h); fill(img, x, y, x + 3, y + h); fill(img, x + w - 3, y, x + w, y + h); }

test("속 빈 글자 모양이 한 줄로 늘어서면 '글자 같음'", () => {
  const img = canvas(300, 40);
  for (let i = 0; i < 8; i++) glyph(img, 5 + i * 35, 5, 25 + (i % 3) * 3, 30);
  const r = LD.detectTextLike(img);
  assert.ok(r, "찾아야 해요");
  assert.equal(r.lines, 1);
  assert.equal(r.lineHeightPx, 30);
});

test("두 줄도 줄 수를 세요", () => {
  const img = canvas(300, 100);
  for (let i = 0; i < 6; i++) { glyph(img, 5 + i * 40, 5, 28, 30); glyph(img, 5 + i * 40, 55, 28, 30); }
  assert.equal(LD.detectTextLike(img).lines, 2);
});

test("꽉 찬 네모를 늘어놓은 무늬는 글자가 아니에요", () => {
  const img = canvas(300, 40);
  for (let i = 0; i < 8; i++) fill(img, 5 + i * 35, 5, 30 + i * 35, 35);
  assert.equal(LD.detectTextLike(img), null);
});

test("한 덩어리 그림(물결·물고기)은 글자가 아니에요", () => {
  const img = canvas(300, 60);
  for (let x = 0; x < 300; x++) { const y = 30 + Math.round(10 * Math.sin(x / 15)); fill(img, x, y, x + 1, y + 4); }
  assert.equal(LD.detectTextLike(img), null);
});

test("투명한 곳이 거의 없는 그림(사진)은 보지 않아요", () => {
  const img = canvas(200, 40);
  fill(img, 0, 0, 200, 40);
  assert.equal(LD.detectTextLike(img), null);
});

function doc(purpose, arts) {
  return { schemaVersion: "0.9", document: { widthPx: 1000, heightPx: 1400, ppi: 72, purpose, artLayers: arts }, layers: [] };
}
const arts = [
  { id: 20, name: "Raster 19", areaShare: 0.01, bounds: { left: 10, top: 10, right: 500, bottom: 40 }, textLike: { lines: 1, lineHeightPx: 30 } },
  { id: 22, name: "Layer 0", areaShare: 1, bounds: { left: 0, top: 0, right: 1000, bottom: 1400 } }
];

test("엔진: 그림으로 된 글자가 있으면 포스터 전체 항목으로 알려요 (정보 전달 → 주의)", () => {
  const x = E.checkDocument(doc("info", arts), { medium: "sns" }).results.find((r) => r.check === "rasterText");
  assert.ok(x);
  assert.equal(x.layerId, null);
  assert.equal(x.status, "warn");
  assert.match(x.metric, /그림으로 된 글자 1곳 \('Raster 19'\)/);
  assert.match(x.message, /글자 레이어로 두면/);
  assert.deepEqual(x.detail.arts.map((a) => a.id), [20]);
});

test("엔진: 표현 중심 포스터는 참고, 없으면 항목이 없어요", () => {
  assert.equal(E.checkDocument(doc("art", arts), { medium: "sns" }).results.find((r) => r.check === "rasterText").status, "advisory");
  assert.equal(E.checkDocument(doc("info", [arts[1]]), { medium: "sns" }).results.find((r) => r.check === "rasterText"), undefined);
});

test("그림으로 된 글자가 있으면 '일시 정보가 없어요'라고 단정하지 않아요 (9.psd 일시·장소가 그림)", () => {
  const miss = (d) => E.checkDocument(d, { medium: "sns" }).results.filter((r) => r.detail && r.detail.missingRole);
  const withRaster = miss(doc("info", arts));
  assert.ok(withRaster.length > 0);
  withRaster.forEach((x) => {
    assert.equal(x.status, "warn");
    assert.equal(x.detail.maybeInRaster, true);
    assert.match(x.metric, /글자 레이어에서 찾지 못했어요/);
    assert.match(x.message, /그림으로 된 글자 안에 있다면/);
  });
  // 그림 글자가 없으면 예전처럼
  miss(doc("info", [arts[1]])).forEach((x) => { assert.equal(x.status, "fail"); assert.equal(x.detail.maybeInRaster, undefined); });
});
