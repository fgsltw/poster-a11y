// 대표 예시 '달의 정원' (12/10~11): 사용자가 만든 디자인을 tools/make-garden-psd.js 로 옮긴 A3 포스터.
//   첫 화면 '예시 포스터로 해보기'가 이 파일을 열어요
//   정보가 흩어진 실제 포스터 배치(세로 제목, 휘어진 글)에서도 길잡이 8가지 기준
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

test("sample-garden.psd: 3MB 이하, A3 150ppi, 글자 레이어 8개", () => {
  assert.ok(fs.statSync(file).size < 3 * 1e6);
  assert.equal(d.document.ppi, 150);
  assert.equal(d.layers.length, 8);
});

test("1~3. 흩어진 정보 글자는 작고·흐리고·가늘어요 (역할은 제대로: 일시·장소·가격·접근성)", () => {
  const roles = { 날짜: "date", 시간: "date", 장소: "place", 관람료: "price", "접근성 안내": "access" };
  for (const [name, role] of Object.entries(roles)) {
    assert.equal(of(name, "size").role, role, name);
    for (const c of ["size", "contrast", "weight"]) assert.ok(bad(of(name, c)), name + " " + c);
  }
  // 키워도 다른 글자와 겹치지 않아요
  assert.ok(!r.results.some((x) => x.check === "layout" && bad(x)));
});

test("4. 간격: 시간 세 줄(줄 간격)과 휘어진 인용문(자간)", () => {
  assert.match(of("시간", "spacing").metric, /줄 간격/);
  assert.ok(bad(of("시간", "spacing")));
  assert.match(of("인용문", "spacing").metric, /자간/);
  assert.ok(bad(of("인용문", "spacing")));
});

test("5. 색각이상: 초록 구슬 위 산호빛 부제는 적색맹 눈에 묻히고, 고치면 흰색으로 기준을 넘어요", () => {
  const red = C.hexToRgb(d.layers.find((l) => l.name === "부제").color), orb = C.hexToRgb("#4C7A43");
  assert.ok(C.deltaE(red, orb) > 0.2, "보통 눈에는 초록 위 빨강이 또렷해요 (색 거리, OKLab)");
  assert.ok(C.deltaE(C.simulateCvd(red, "protan"), C.simulateCvd(orb, "protan")) < 0.02, "적색맹 눈에는 색도 거의 같아요");
  assert.ok(C.contrast(C.simulateCvd(red, "protan"), C.simulateCvd(orb, "protan")) < 1.1, "적색맹 눈에는 구슬과 거의 같아요");
  const fix = of("부제", "contrast").fix;
  assert.equal(fix.type, "color");
  assert.ok(fix.passes, "흰 부제는 대비 기준을 넘어요 (부제 자리는 구슬이 꽉 차 있어요)");
  assert.ok(C.contrast(C.hexToRgb(fix.value), C.hexToRgb("#FFFFFF")) < 1.2, "고친 색은 흰색에 가까워요");
  // 세로 제목도 진한 초록으로 고쳐져요 (배경 띠 없이)
  assert.equal(of("제목", "contrast").fix.type, "color");
  assert.ok(bad(of("시간", "colorOnly")), "개관·휴관이 색으로만 달라요");
  const types = new Set(E.toApplyFixes(r).map((f) => f.type));
  for (const t of ["color", "size", "weight", "spacing", "emphasis"]) assert.ok(types.has(t), t);
});

test("6. 헷갈리기 쉬운 글자: 길잡이 규칙 6가지가 모두 이 포스터에 있어요", () => {
  const all = d.layers.map((l) => l.text.normalize("NFD")).join("\n");
  for (const rule of P.confusable) assert.ok(new RegExp(rule.re).test(all), rule.label);
});

test("7·8. 대체텍스트 초안·큰 글씨 안내문에 제목·일시·장소·가격·접근성이 다 들어가요", () => {
  const alt = r.altTextDraft;
  for (const w of ["달의 정원", "7월 12일부터 8월 31일까지", "칸비갤러리 서희관", "관람료 무료", "음성 해설"]) assert.ok(alt.includes(w), w);
  const roles = new Set(Object.values(R.classify(d.layers, P.labelLayout)).map((x) => x.role));
  for (const role of ["title", "date", "place", "price", "access"]) assert.ok(roles.has(role), role);
});
