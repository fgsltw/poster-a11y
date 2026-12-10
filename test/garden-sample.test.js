// 대표 예시 '달의 정원' (12/10~11): tools/make-garden-psd.js 로 그린 A3 포스터. 첫 화면 '예시 포스터로 해보기'가 이 파일을 열어요
//   정보가 한곳에 모이지 않고 흩어진 실제 포스터 배치에서도 길잡이 8가지 기준
//   (크기·대비·굵기·간격·색각이상·헷갈리는 글자·대체텍스트·큰 글씨 안내문)이 모두 드러나는지 확인해요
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

test("sample-garden.psd: 13MB 이하, A3 150ppi, 글자 레이어 13개", () => {
  assert.ok(fs.statSync(file).size < 13 * 1e6);
  assert.equal(d.document.ppi, 150);
  assert.equal(d.layers.length, 13);
});

test("1~3. 흩어진 정보 글자는 작고·흐리고·가늘어요 (역할은 제대로: 일시·장소·가격·접근성)", () => {
  const roles = { 시간: "date", 장소: "place", 입장료: "price", 회차: "price", "접근성 안내": "access" };
  for (const [name, role] of Object.entries(roles)) {
    assert.equal(of(name, "size").role, role, name);
    for (const c of ["size", "contrast"]) assert.ok(bad(of(name, c)), name + " " + c);
  }
  for (const name of ["시간", "장소", "입장료", "접근성 안내"]) assert.ok(bad(of(name, "weight")), name + " weight");
  // 큰 날짜는 잘 보여요 (모든 글자가 문제인 건 아니에요)
  assert.equal(of("날짜", "size").status, "pass");
  assert.equal(of("날짜", "contrast").status, "pass");
  // 키워도 다른 글자와 겹치지 않아요
  assert.ok(!r.results.some((x) => x.check === "layout" && bad(x)));
});

test("4. 간격: 소개 글(줄 간격·자간)과 제목(두 줄이 붙음)", () => {
  assert.ok(bad(of("소개", "spacing")));
  assert.match(of("소개", "spacing").metric, /줄 간격.*자간/);
  assert.ok(bad(of("제목", "spacing")));
});

test("5. 색각이상: 초록 구슬 위 산호빛 제목은 적색맹 눈에 묻히고, 고치면 흰색으로 기준을 넘어요", () => {
  const red = C.hexToRgb(d.layers.find((l) => l.name === "제목").color), globe = C.hexToRgb("#44704A");
  assert.ok(C.contrast(red, globe) > 1.5, "보통 눈에는 초록 위 빨강이 보여요");
  assert.ok(C.contrast(C.simulateCvd(red, "protan"), C.simulateCvd(globe, "protan")) < 1.2, "적색맹 눈에는 구슬과 거의 같아요");
  const fix = of("제목", "contrast").fix;
  assert.equal(fix.type, "color");
  assert.ok(fix.passes, "흰 제목은 대비 기준을 넘어요 (뒤에 밝은 빛을 두지 않았어요)");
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
  for (const w of ["달의 정원", "7월 1일부터 8월 31일까지", "별빛 화원 온실", "15,000원", "수어 해설"]) assert.ok(alt.includes(w), w);
  const roles = new Set(Object.values(R.classify(d.layers, P.labelLayout)).map((x) => x.role));
  for (const role of ["title", "date", "place", "price", "access"]) assert.ok(roles.has(role), role);
});
