// 대표 예시 '밤의 온실' (12/10): tools/make-garden-psd.js 로 그린 A2 포스터. 첫 화면 '예시 포스터로 해보기'가 이 파일을 열어요
//   길잡이 8가지 기준(크기·대비·굵기·간격·색각이상·헷갈리는 글자·대체텍스트·큰 글씨 안내문)이 모두 드러나는지 확인해요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const { extractFromPsd } = require("../src/psd-extract.js");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const R = require("../engine/roles.js");
const C = require("../engine/color.js");

agPsd.initializeCanvas(() => { throw new Error("no canvas"); }, (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }));
const file = path.join(__dirname, "..", "samples", "sample-garden.psd");
const d = extractFromPsd(agPsd.readPsd(fs.readFileSync(file), { useImageData: true }), { fileName: "sample-garden.psd" });
d.document.purpose = "info"; // 첫 화면 예시 버튼과 같게 (data-usage="info")
const r = E.checkDocument(d, { medium: "wall", viewer: "low" });
const of = (name, check) => r.results.find((x) => x.layerName === name && x.check === check);
const bad = (x) => x && (x.status === "fail" || x.status === "warn");

test("sample-garden.psd: 10MB 이하, A2 100ppi, 글자 레이어 15개", () => {
  assert.ok(fs.statSync(file).size < 10 * 1e6);
  assert.equal(d.document.ppi, 100);
  assert.equal(d.layers.length, 15);
});

test("1~3. 정보 글자는 작고·흐리고·가늘어요 (역할도 제대로: 일시·장소·가격·접근성)", () => {
  const roles = { 일시: "date", 장소: "place", 회차: "price", 티켓: "price", "접근성 안내": "access" };
  for (const [name, role] of Object.entries(roles)) {
    assert.equal(of(name, "size").role, role, name);
    for (const c of ["size", "contrast", "weight"]) assert.ok(bad(of(name, c)), name + " " + c);
  }
});

test("4. 간격: 소개 글(줄 간격·자간)과 제목(두 줄이 붙음)", () => {
  assert.ok(bad(of("소개", "spacing")));
  assert.match(of("소개", "spacing").metric, /줄 간격.*자간/);
  assert.ok(bad(of("제목", "spacing")));
});

test("5. 색각이상: 초록 잎 위 주홍 제목은 적색맹 눈에 묻히고, 매진·예매 가능은 색으로만 달라요", () => {
  const red = C.hexToRgb(d.layers.find((l) => l.name === "제목").color), leaf = C.hexToRgb("#2C6B47");
  assert.ok(C.contrast(red, leaf) > 1.5, "보통 눈에는 잎 위 주홍이 보여요");
  assert.ok(C.contrast(C.simulateCvd(red, "protan"), C.simulateCvd(leaf, "protan")) < 1.3, "적색맹 눈에는 잎과 거의 같아요 (잎 가운데 밝은 곳은 1.0:1)");
  assert.ok(bad(of("제목", "contrast")));
  assert.ok(bad(of("회차", "colorOnly")));
  const types = new Set(E.toApplyFixes(r).map((f) => f.type));
  for (const t of ["color", "size", "weight", "spacing", "emphasis"]) assert.ok(types.has(t), t);
});

test("6. 헷갈리기 쉬운 글자: 길잡이 규칙 6가지가 모두 이 포스터에 있어요", () => {
  const all = d.layers.map((l) => l.text.normalize("NFD")).join("\n");
  for (const rule of P.confusable) assert.ok(new RegExp(rule.re).test(all), rule.label);
});

test("7·8. 대체텍스트 초안·큰 글씨 안내문에 제목·일시·장소·가격·접근성이 다 들어가요", () => {
  const alt = r.altTextDraft;
  for (const w of ["밤의 온실", "2027년 7월 1일", "별빛 화원 온실", "15,000원", "수어 해설"]) assert.ok(alt.includes(w), w);
  const roles = new Set(Object.values(R.classify(d.layers, P.labelLayout)).map((x) => x.role));
  for (const role of ["title", "date", "place", "price", "access"]) assert.ok(roles.has(role), role);
});
