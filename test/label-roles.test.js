// 이름표 + 내용 배치 (12/1): "접근성 | 문자통역" 처럼 이름표 옆 글자에 그 역할을 줘요. 접근성 낱말 보강.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const R = require("../engine/roles.js");
const { extractFromPsd } = require("../src/psd-extract.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const load = (name) => extractFromPsd(agPsd.readPsd(fs.readFileSync(path.join(__dirname, "..", "samples", name)), { useImageData: true }), { fileName: name });
const L = (id, text, left, top, right, bottom, sizePt = 12) => ({ id, text, visible: true, sizePt, bounds: { left, top, right, bottom } });
const TITLE = L(1, "봄 음악회", 0, 0, 800, 200, 100);

test("이름표 낱말: 짧은 이름표만 알아봐요", () => {
  assert.equal(R.labelRoleOf("접근성"), "access");
  assert.equal(R.labelRoleOf("일시 :"), "date");
  assert.equal(R.labelRoleOf("Venue"), "place");
  assert.equal(R.labelRoleOf("참가"), "price");
  assert.equal(R.labelRoleOf("회차"), "date");
  assert.equal(R.labelRoleOf("접근성 도구를 소개해요"), null);
  assert.equal(R.labelRoleOf("장소 · 한강 노들섬"), null); // 이름표와 내용이 한 글자에 있으면 내용 규칙이 맡아요
});

test("같은 줄 오른쪽 글자에 이름표의 역할을 줘요", () => {
  const c = R.classify([TITLE, L(2, "접근성", 70, 1000, 125, 1020), L(3, "안내 책자 제공", 200, 997, 400, 1025)], P.labelLayout);
  assert.equal(c[3].role, "access");
  assert.equal(c[3].labeledBy, 2);
  assert.equal(c[2].labelFor, 3);
});

test("바로 아래 글자도 이름표의 내용으로 봐요", () => {
  const c = R.classify([TITLE, L(2, "편의 서비스", 70, 1000, 180, 1020), L(3, "안내 책자 제공", 72, 1030, 300, 1055)], P.labelLayout);
  assert.equal(c[3].role, "access");
});

test("멀리 떨어진 글자, 이미 역할이 있는 글자는 그대로예요", () => {
  const far = R.classify([TITLE, L(2, "접근성", 70, 1000, 125, 1020), L(3, "안내 책자 제공", 600, 1000, 800, 1020)], P.labelLayout);
  assert.equal(far[3].role, "other"); // 이름표 높이 20px × 6 = 120px보다 멀어요
  const has = R.classify([TITLE, L(2, "접근성", 70, 1000, 125, 1020), L(3, "12.3 (목) 오후 2시", 200, 997, 400, 1025)], P.labelLayout);
  assert.equal(has[3].role, "date"); // 내용이 먼저예요
  const none = R.classify([TITLE, L(2, "접근성", 70, 1000, 125, 1020), L(3, "안내 책자 제공", 200, 997, 400, 1025)]);
  assert.equal(none[3].role, "other"); // 기준값을 안 주면 짝짓기를 안 해요
});

test("접근성 낱말: 문자통역·큰 글씨·음성 안내", () => {
  for (const t of ["문자통역", "문자 통역 제공", "큰 글씨 안내문", "음성 안내 제공", "안내견 동반 가능"]) assert.ok(R.matchRoles(t).includes("access"), t);
  assert.ok(!R.matchRoles("저시력 접근성 도구를 처음 선보여요").includes("access")); // 행사 소개 문장은 아니에요
});

test("날짜 말로 읽기: 띄어 쓴 요일과 '—' 기간", () => {
  assert.equal(R.speakDate("12.20 토 — 12.21 일 · 오후 6시"), "12월 20일 토요일부터 12월 21일 일요일까지 · 오후 6시");
  assert.equal(R.speakDate("11.8 일정 안내"), "11월 8일 일정 안내"); // '일정'의 '일'은 요일이 아니에요
});

test("흰 나비(옛 노키 샘플): 접근성 이름표 옆 '문자통역 / 큰 글씨 안내문'이 대체텍스트 초안에 들어가요", () => {
  const d = load("sample-butterfly.psd");
  const r = E.checkDocument(d, { medium: "sns" });
  assert.match(r.altTextDraft, /무료, 신청 없이 누구나\. 문자통역, 큰 글씨 안내문\. \[분위기:/);
  const c = R.classify(d.layers, P.labelLayout);
  assert.equal(c[13].role, "access");
  assert.equal(c[5].role, "other"); // '저시력 접근성 도구' 소개 문장
});

test("레코드: 기간이 '부터 … 까지'로 읽혀요", () => {
  const r = E.checkDocument(load("sample-record.psd"), { medium: "sns" });
  assert.match(r.altTextDraft, /12월 20일 토요일부터 12월 21일 일요일까지, 오후 6시/);
});

// 이름표 낱말만 있는 글자는 이름표예요 (12/3, 1.psd): 'Venue'가 장소 규칙(venue)에 걸려 '장소'가 되던 문제
test("이름표 낱말만 있는 글자는 장소·일시가 아니라 이름표예요 (Venue·Dates·장소 모두 같게)", () => {
  const layers = [TITLE,
    L(2, "Dates", 100, 1000, 160, 1015), L(3, "2027. 1. 15 - 3. 28", 100, 1040, 380, 1064, 16),
    L(4, "Venue", 800, 1000, 860, 1015), L(5, "시립현대미술관 3층 제5전시실", 800, 1040, 1200, 1070, 16),
    L(6, "장소", 100, 1200, 140, 1215)];
  const c = R.classify(layers, P.labelLayout);
  for (const id of [2, 4, 6]) {
    assert.equal(c[id].role, "other", `${layers.find((l) => l.id === id).text}`);
    assert.deepEqual(c[id].matches, []);
  }
  assert.equal(c[4].labelRole, "place");
  assert.equal(c[2].labelRole, "date");
  assert.equal(c[3].role, "date");
  assert.equal(c[5].role, "place");
});

test("'Venue: 노들섬'처럼 내용이 붙어 있으면 그대로 장소예요", () => {
  const c = R.classify([TITLE, L(2, "Venue: 노들섬", 100, 1000, 300, 1020)], P.labelLayout);
  assert.equal(c[2].role, "place");
});

test("이름표는 '장소가 작아요' 대상이 아니고, 대체텍스트에도 넣지 않아요", () => {
  const doc = load("sample-poster.psd");
  const place = doc.layers.find((l) => R.classify(doc.layers, P.labelLayout)[l.id].role === "place");
  const b = place.bounds;
  // 장소 글자 위에 아주 작은 'Venue' 이름표
  doc.layers.push({ id: 900, name: "Venue", text: "Venue", visible: true, sizePt: 6, sizePx: 25, color: place.color, font: place.font,
    bounds: { left: b.left, top: b.top - 40, right: b.left + 60, bottom: b.top - 25 }, background: place.background });
  const r = E.checkDocument(doc, { medium: "wall" });
  assert.equal(r.roles[900], "other");
  assert.ok(!r.results.some((x) => x.layerId === 900 && x.check === "hierarchy" && x.detail && x.detail.role), "'장소가 작아요'에 안 나와요");
  assert.doesNotMatch(r.altTextDraft, /Venue/);
});

// 감각 자극 경고 (12/10): 점멸·섬광 조명, 연기 효과, 큰 소리는 빛·소리에 예민한 사람이 미리 알아야 하는 접근성 정보예요
//   ('부가 정보'로 보면 크기·굵기가 '참고'로만 나와서 자동으로 고쳐지지 않았어요. 대표 예시 ECHOES 의 맨 아래 안내)
test("점멸 조명·연기 효과·큰 소리 경고는 접근성 정보예요", () => {
  for (const t of ["강한 점멸 조명과 연기 효과가 있습니다  |  만 12세 이상  |  공연 시간 70분", "공연 중 큰 소리가 납니다", "섬광 효과 주의",
    "This show contains flashing lights", "Strobe lighting and haze effects are used", "点滅する照明があります"]) {
    assert.deepEqual(R.matchRoles(t), ["access"], t);
  }
  // 비슷한 낱말이어도 경고가 아니면 그대로
  for (const t of ["연기자 모집", "만 12세 이상", "CAST 시립대 무용과, 연극과 졸업생 3인"]) assert.deepEqual(R.matchRoles(t), [], t);
  assert.ok(!R.matchRoles("Haze Gallery 2F").includes("access"));
});
