// 줄 간격을 넓히거나 글자를 키울 때 아래 그림과 부딪히지 않게 (12/4, 14.psd)
//   'Open Daily / 9am-10pm'(2줄, 줄 간격 0.93배) 바로 아래에 '6/1-8/31 · 월요일 휴관'이 그림(래스터) 레이어로 있어요.
//   예전엔 그림 레이어 자리를 몰라서 줄 간격 1.5배·크기 1.5배를 그대로 넣었고, 고친 모습에서 두 글자가 겹쳤어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/engine.js");

// 14.psd와 같은 숫자 (3300×5100, 72ppi)
function poster(withArtBounds) {
  const hours = {
    id: 6, name: "Open Daily", text: "Open Daily\n9am-10pm", kind: "point", visible: true, opacity: 1, fillOpacity: 1, blendMode: "normal",
    sizePt: 96, sizePx: 96, sizeMm: 33.9, color: "#BD1C13", colorRuns: ["#BD1C13"],
    font: { postScriptName: "Courier", family: "Courier", style: "Regular", weightGuess: "regular" },
    bounds: { left: 367, top: 4013, right: 886, bottom: 4182, width: 519, height: 169 }, origin: { x: 369.1, y: 4017.8 },
    spacing: { lineCount: 2, lineHeightRatio: 0.93, autoLeading: false, letterSpacingEm: 0 },
    background: { method: "psd-composite-minus-text-mask", sampleCount: 100, samples: ["#EAE6DA"], stats: { meanColor: "#EAE6DA", darkestColor: "#EAE6DA", lightestColor: "#EAE6DA", luminanceMin: 0.78, luminanceMax: 0.78, luminanceMean: 0.78, luminanceStdDev: 0 } },
    purpose: "info", purposeSource: "designer"
  };
  const art = [
    { id: 22, name: "Layer 0", areaShare: 1, bounds: { left: 0, top: 0, right: 3300, bottom: 5100 } },
    { id: 5, name: "Raster 4", areaShare: 0.005, bounds: { left: 369, top: 4243, right: 794, bottom: 4458 } }
  ];
  if (!withArtBounds) art.forEach((a) => delete a.bounds);
  return { schemaVersion: "0.9", document: { widthPx: 3300, heightPx: 5100, ppi: 72, purpose: "info", artLayers: art }, layers: [hours] };
}
const find = (r, check) => r.results.find((x) => x.layerId === 6 && x.check === check);

test("그림 레이어 자리를 모르면(0.8 데이터) 예전처럼 1.5배로 넓혀요", () => {
  const sp = find(E.checkDocument(poster(false), { medium: "sns" }), "spacing");
  assert.equal(sp.fix.lineHeight, 1.5);
  assert.equal(sp.fix.cappedBy, undefined);
});

test("아래 그림과 부딪히지 않는 만큼만 줄 간격을 넓혀요", () => {
  const sp = find(E.checkDocument(poster(true), { medium: "sns" }), "spacing");
  assert.ok(sp.fix && sp.fix.lineHeight > 0.93 && sp.fix.lineHeight < 1.5, JSON.stringify(sp.fix));
  assert.equal(sp.fix.cappedBy, "layout");
  assert.equal(sp.fix.wantLineHeight, 1.5);
  assert.deepEqual(sp.detail.layout.blockedByArt, [5]);
  assert.match(sp.detail.note, /그림 레이어 'Raster 4'/);
  assert.ok(E.isDefaultFix(sp), "줄인 값은 기본으로 넣어요");
  // 넓힌 뒤에도 그림 위쪽과 글자 크기 × 0.3 이상 떨어져요
  const grow = (sp.fix.lineHeight - 0.93) * 96;
  assert.ok(4243 - (4182 + grow) >= 96 * 0.3, String(grow));
});

test("넓힐 자리가 거의 없으면 줄 간격 수정을 빼요", () => {
  const d = poster(true);
  d.document.artLayers[1].bounds.top = 4215; // 33px 아래
  const sp = find(E.checkDocument(d, { medium: "sns" }), "spacing");
  assert.equal(sp.fix, null);
  assert.equal(sp.detail.layout.noRoom, true);
  assert.match(sp.detail.note, /넓힐 자리가 없어서/);
});

test("글자 크기를 키우면 그림과 겹칠 때도 알려 주고 기본으로 빼요", () => {
  const r = E.checkDocument(poster(true), { medium: "sns" });
  const size = find(r, "size"), layout = find(r, "layout");
  assert.ok(size.fix && size.fix.layoutWarning, "크기 수정에 겹침 경고");
  assert.match(layout.metric, /그림 레이어 'Raster 4'/);
  assert.deepEqual(layout.detail.artIds, [5]);
  assert.equal(E.isDefaultFix(size), false);
});

test("배경처럼 넓은 그림과 원래부터 겹쳐 있던 그림은 따지지 않아요", () => {
  const d = poster(true);
  d.document.artLayers[1].bounds = { left: 300, top: 4000, right: 900, bottom: 4300 }; // 글자 밑 장식
  const sp = find(E.checkDocument(d, { medium: "sns" }), "spacing");
  assert.equal(sp.fix.lineHeight, 1.5);
});

test("원래부터 겹쳐 있던 글자는 줄 간격을 막지 않아요 (11.psd 'VINTAGE…' 상자 안의 '20 99')", () => {
  const d = poster(false);
  const big = Object.assign({}, d.layers[0], { id: 7, name: "제목", text: "VINTAGE", spacing: null, bounds: { left: 200, top: 3900, right: 1200, bottom: 4300, width: 1000, height: 400 }, origin: { x: 200, y: 4300 } });
  d.layers.push(big);
  const sp = find(E.checkDocument(d, { medium: "sns" }), "spacing");
  assert.equal(sp.fix.lineHeight, 1.5);
});
