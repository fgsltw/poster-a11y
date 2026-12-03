// 키우기 상한 (size.growCap, 12/3): 기준을 맞추느라 포스터의 짜임·분위기를 깨지 않게
//   ① 배율: 원래 크기의 maxScale(1.5)배, 부가 정보는 secondaryMaxScale(1.25)배까지
//   ② 크기 순서: 원래 확실히 더 컸던 글자(tierRatio 1.2배 이상)의 keepBelowRatio(0.95)배까지
//   ③ 상한에 걸리면 억지로 맞추지 않고, 대체텍스트·큰 글씨 안내문으로 함께 주라고 알려요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const psd = agPsd.readPsd(fs.readFileSync(path.join(__dirname, "..", "samples", "sample-poster.psd")), { useImageData: true });
const fresh = () => extractFromPsd(psd, { fileName: "sample-poster.psd" });
const G = P.size.growCap;
const docOf = (sizes) => ({ layers: sizes.map((s, i) => ({ id: i + 1, text: "글자" + (i + 1), sizePt: s })) });

test("배율 상한: 더 큰 글자가 멀리 있으면 원래 크기의 1.5배까지", () => {
  const d = docOf([10, 100]);
  const cap = E.growCapOf(d.layers[0], d, P, false);
  assert.equal(cap.by, "scale");
  assert.equal(cap.pt, 10 * G.maxScale);
});

test("부가 정보는 더 적게(1.25배) 키워요", () => {
  const d = docOf([8, 100]);
  assert.equal(E.growCapOf(d.layers[0], d, P, true).pt, 10); // 8 × 1.25
});

test("크기 순서 상한: 원래 확실히 더 컸던 글자보다 작게 남겨요", () => {
  const d = docOf([10, 13, 100]);
  const cap = E.growCapOf(d.layers[0], d, P, false);
  assert.equal(cap.by, "rank");
  assert.equal(cap.pt, 12); // 13 × 0.95 = 12.35 → 12
  assert.equal(cap.name, "글자2");
});

test("비슷한 크기(1.2배 미만)끼리는 한 층으로 봐서 순서를 따지지 않아요", () => {
  const d = docOf([10, 11, 100]);
  assert.equal(E.growCapOf(d.layers[0], d, P, false).by, "scale");
});

test("숨긴 글자·빈 글자는 크기 순서에 넣지 않아요", () => {
  const d = docOf([10, 13, 100]);
  d.layers[1].visible = false;
  assert.equal(E.growCapOf(d.layers[0], d, P, false).by, "scale");
});

test("샘플: 모든 크기 수정이 배율·크기 순서 상한 안이에요", () => {
  const d = fresh();
  const r = E.checkDocument(d, { medium: "wall" });
  const sizes = r.results.filter((x) => x.check === "size" && x.fix);
  assert.ok(sizes.length > 0);
  for (const x of sizes) {
    const l = d.layers.find((y) => y.id === x.layerId);
    assert.ok(x.fix.valuePt <= l.sizePt * G.maxScale + 1e-9, `${l.name} ${l.sizePt} → ${x.fix.valuePt}`);
    for (const o of d.layers) {
      if (o.id === l.id || o.visible === false || !o.text || !o.text.trim() || o.sizePt < l.sizePt * G.tierRatio) continue;
      assert.ok(x.fix.valuePt < o.sizePt, `${l.name}이(가) ${o.name}보다 커지지 않아요`);
    }
  }
});

test("상한에 걸리면: 상한까지만 키우고, 기준에 못 미친다고 알리고, 대체 정보를 권해요", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" });
  const capped = r.results.filter((x) => x.check === "size" && x.fix && x.fix.capped);
  assert.ok(capped.length > 0);
  for (const x of capped) {
    assert.equal(x.fix.passes, false);
    assert.ok(x.fix.valuePt < x.fix.wantPt);
    assert.equal(x.detail.growCap.wantPt, x.detail.recommendedPt);
    assert.match(x.message, /분위기를 지키려고 .*pt까지만 키웠어요/);
    assert.match(x.message, /대체텍스트나 큰 글씨 안내문/);
  }
});

test("상한까지 키운 수정은 기준에 못 미쳐도 '모두 추가'에 들어가요", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" });
  const x = r.results.find((y) => y.check === "size" && y.fix && y.fix.capped && y.status !== "advisory" && !y.fix.layoutWarning);
  assert.ok(x);
  const f = E.toApplyFixes(r).find((y) => y.layerId === x.layerId && y.type === "size");
  assert.ok(f);
  assert.equal(f.valuePt, x.fix.valuePt);
});

test("더 키울 자리가 없으면 수정 없이 대체 정보만 권해요", () => {
  const tight = JSON.parse(JSON.stringify(P));
  tight.size.growCap.keepBelowRatio = 0.8; // 원래 1.2배 큰 글자의 0.8배 = 원래 크기보다 작아요
  const d = fresh();
  // 일시(6) 바로 위 크기에 '확실히 더 큰' 글자가 하나 있게
  const six = d.layers.find((l) => l.id === 6);
  d.layers.find((l) => l.id === 8).sizePt = six.sizePt * 1.2;
  const x = E.checkDocument(d, { medium: "wall" }, tight).results.find((y) => y.layerId === 6 && y.check === "size");
  assert.equal(x.fix, null);
  assert.match(x.message, /크기 순서를 지키면서는 더 키우기 어려워요/);
});

test("상한을 끄면(growCap 없음) 예전처럼 추천 크기 그대로예요", () => {
  const off = JSON.parse(JSON.stringify(P));
  off.size.growCap = null;
  const r = E.checkDocument(fresh(), { medium: "wall" }, off);
  for (const x of r.results.filter((y) => y.check === "size" && y.fix)) assert.equal(x.fix.valuePt, x.detail.recommendedPt);
});
