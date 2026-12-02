// 접근성 디자인 길잡이(web/guide.html)의 글자 크기 숫자가 검사 엔진 기준과 같은지 (12/2)
//   가이드에 '시력 1.0 → 1.0mm'(10′)라고 적혀 있었는데 엔진은 15′(1.5mm)로 판정했어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");

const html = fs.readFileSync(path.join(__dirname, "..", "web", "guide.html"), "utf8");
const D = P.environments.sns.distanceM;
const mm = (acuity, secondary) => E.mmForArcmin(E.sizeArcmin(acuity, secondary).pass, D);
// 가이드는 1mm 단위 아래 한 자리(10mm 넘으면 정수)로 적어요
const show = (v) => (v >= 10 ? String(Math.round(v)) : v.toFixed(1));

test("가이드 글자 크기 칩 = 엔진 통과 기준", () => {
  const chips = [...html.matchAll(/<span class="chip">([^<]*?)\s*→\s*([\d.]+)mm<\/span>/g)].map((m) => [m[1].trim(), m[2]]);
  const want = { "시력 1.0": show(mm(null)), "0.3": show(mm(0.3)), "0.2": show(mm(0.2)), "0.06": show(mm(0.06)), "부가 정보": show(mm(null, true)) };
  assert.deepEqual(Object.fromEntries(chips), want);
  assert.equal(want["시력 1.0"], "1.5");
});

test("가이드 첫 줄(시력 0.3 → 3.4mm)과 15′ 문구도 엔진과 같아요", () => {
  assert.match(html, new RegExp("시력 0\\.3인 사람이 편하게 읽으려면 글자 높이 약 " + show(mm(0.3)).replace(".", "\\.") + "mm"));
  assert.match(html, new RegExp(P.size.passArcmin + "′\\(35cm에서 약 " + show(mm(null)).replace(".", "\\.") + "mm\\)"));
  assert.match(html, new RegExp(P.size.secondaryPassArcmin + "′\\(약 " + show(mm(null, true)).replace(".", "\\.") + "mm\\)"));
});

test("sizeArcmin: 판정과 같은 기준 (일반 15′, 저시력 0.3은 33′)", () => {
  assert.deepEqual(E.sizeArcmin(null), { pass: 15, warn: 10, lowVision: 5 / 0.3 });
  assert.equal(Math.round(E.sizeArcmin(0.3).pass * 10) / 10, 33.3);
  assert.equal(E.sizeArcmin(null, true).pass, 10);
});
