// 대체텍스트 기준 (11/30 팀 기본안): 순서·꼭 넣을 정보·분위기 칸·날짜 말로 읽기 + 확인(참고)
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
const A = P.altText;
const keys = (v) => v.issues.map((i) => i.key);

test("초안: 무엇인지 → 제목 → 일시 → 장소 → 가격·예매 → 접근성 → 분위기 칸, 날짜는 말로", () => {
  const d = load("sample-poster.psd");
  const r = E.checkDocument(d, { medium: "sns" });
  const t = r.altTextDraft;
  const at = (s) => t.indexOf(s);
  assert.ok(t.startsWith("공연 포스터. 봄의 제전."), t);
  assert.ok(at("11월 8일 토요일 저녁 7시 30분") > at("봄의 제전"));
  assert.ok(at("예술의전당") > at("11월 8일"));
  assert.ok(at("70,000원") > at("예술의전당"));
  assert.ok(at("음성해설") > at("70,000원"));
  assert.ok(/\[분위기: [^\]]+\]$/.test(t), "분위기 칸은 맨 뒤");
});

test("초안: 포스터의 이름표('장소 ·')는 빼요", () => {
  const r = E.checkDocument(load("sample-color.psd"), { medium: "sns" });
  assert.match(r.altTextDraft, /\. 한강 노들섬 야외무대\./);
  assert.doesNotMatch(r.altTextDraft, /장소,/);
});

test("무엇인지: 포스터 글자로 공연·전시·축제·강연·상영을 골라요. 없으면 '행사'", () => {
  const L = (...texts) => texts.map((text, i) => ({ id: i + 1, text, visible: true }));
  assert.equal(R.posterKind(L("모네 특별전", "전시 기간 3.1~5.31"), A), "전시");
  assert.equal(R.posterKind(L("봄의 제전", "발레 공연"), A), "공연");
  assert.equal(R.posterKind(L("디자인 세미나", "Talk"), A), "강연");
  assert.equal(R.posterKind(L("노키"), A), "행사");
  assert.equal(R.posterKind(L("Liverpool"), A), "행사", "영어 낱말은 단어로만 ('live'가 Liverpool 안에서 잡히지 않게)");
});

test("확인: 초안 그대로면 분위기 칸만 알려요", () => {
  const d = load("sample-poster.psd");
  const r = E.checkDocument(d, { medium: "sns" });
  assert.deepEqual(keys(E.checkAltText(r.altTextDraft, d, r)), ["mood"]);
  const filled = r.altTextDraft.replace(/\[분위기:[^\]]*\]/, "아이보리색과 보라색 배경에 무용수 실루엣, 차분한 느낌.");
  assert.deepEqual(keys(E.checkAltText(filled, d, r)), []);
});

test("확인: 빠진 정보·순서·군더더기·숫자 날짜·이상한 글자를 알려요", () => {
  const d = load("sample-color.psd");
  const r = E.checkDocument(d, { medium: "sns" });
  const check = (t) => E.checkAltText(t, d, r);
  const missing = check("여름밤 재즈 페스티벌. 입장료 30,000원.");
  assert.deepEqual(missing.issues.filter((i) => i.key === "missing").map((i) => i.role), ["date", "place"]);
  assert.match(missing.issues[0].message, /7월 19일 토요일/, "예시는 말로 읽는 모양으로");
  assert.deepEqual(keys(check("공연 포스터. 7월 19일 토요일. 여름밤 재즈 페스티벌. 한강 노들섬 야외무대.")), ["order"]);
  const v = check("이미지입니다. 여름밤 재즈 페스티벌. 7.19(토) 매진. 한강 노들섬 야외무대.");
  assert.deepEqual(keys(v), ["redundant", "unspoken"]);
  assert.match(v.issues[1].message, /“7월 19일 토요일 매진”/);
  assert.deepEqual(keys(check("공연 포스터. 여름밤 재즈 페스티벌. 7월 19일 토요일. 한강 노들섬 야외무대. 𝓙𝓪𝔃𝔃 느낌.")), ["odd"]);
});

test("확인: 길이는 숫자로만 알려요 (기준 숫자는 당사자 테스트 뒤에)", () => {
  const d = load("sample-poster.psd");
  const r = E.checkDocument(d, { medium: "sns" });
  const v = E.checkAltText("공연 포스터. 봄의 제전. 11월 8일 토요일 저녁 7시 30분. 예술의전당.", d, r);
  assert.equal(v.count, 43);
  assert.match(v.lengthNote, /43자/);
  assert.ok(!keys(v).includes("length"));
});

test("시간: 앞에 '저녁'이 쓰여 있으면 살려요 ('저녁 오전 7시'가 되지 않게)", () => {
  assert.equal(R.speakDate("4.12(토) 저녁 7:30"), "4월 12일 토요일 저녁 7시 30분");
  assert.equal(R.speakDate("오후 2:00"), "오후 2시");
  assert.equal(R.speakDate("19:30"), "저녁 7시 30분");
});

// ---------------------------------------------------------------- 분위기 초안: 색으로 (v0.7 document.palette)
test("데이터 v0.7: 포스터에서 많이 쓴 색(palette)과 그림 레이어(artLayers)", () => {
  const d = load("sample-effects.psd");
  assert.ok(Number(d.schemaVersion) >= 0.7);
  const p = d.document.palette;
  assert.ok(p.length >= 2 && p[0].share > p[1].share);
  assert.ok(Math.abs(p.reduce((a, c) => a + c.share, 0) - 1) < 0.05, "비율을 더하면 거의 1");
  assert.equal(d.document.artLayers[0].name, "배경");
});

test("분위기 초안: 배경색·글자색·색 느낌을 넣고, 확인하라고 괄호로 감싸요", () => {
  const draftOf = (name) => E.checkDocument(load(name), { medium: "sns" }).altTextDraft;
  assert.match(draftOf("sample-effects.psd"), /\[분위기: 하늘색·흰색 배경에 흰색 글자, 밝고 시원한 색 — 확인하고 다듬은 뒤 괄호를 지워 주세요\]$/);
  assert.match(draftOf("sample-butterfly.psd"), /\[분위기: 아이보리색 배경에 검은색 글자, 밝은 무채색 위주 — /);
  assert.match(draftOf("sample-poster.psd"), /\[분위기: 아이보리색·탁한 보라색 배경에 /);
});

test("분위기 초안: 그림 내용을 알려 주는 레이어 이름만 힌트로 ('Layer 3 copy', '배경 아트워크'는 빼요)", () => {
  const d = load("sample-poster.psd");
  d.document.artLayers = [
    { name: "배경 아트워크", areaShare: 1 },
    { name: "벚꽃 일러스트", areaShare: 0.5 },
    { name: "Layer 3 copy", areaShare: 0.4 },
    { name: "무용수 실루엣", areaShare: 0.2 },
    { name: "Rectangle 2", areaShare: 0.1 }
  ];
  assert.match(E.checkDocument(d, { medium: "sns" }).altTextDraft, /그림 레이어: 벚꽃 일러스트, 무용수 실루엣 — /);
});

test("분위기 초안: 색을 못 읽으면(합성 이미지 없음·플러그인) 빈 칸", () => {
  const d = load("sample-poster.psd");
  d.document.palette = null;
  assert.ok(E.checkDocument(d, { medium: "sns" }).altTextDraft.endsWith(A.moodPlaceholder));
});

test("색 이름: 흰·회·검정, 아이보리, 갈색, 하늘색·남색, 연한·짙은·탁한", () => {
  const name = (hex) => {
    const d = load("sample-poster.psd");
    d.document.palette = [{ color: hex, share: 1 }];
    d.layers.forEach((l) => (l.visible = false));
    return /\[분위기: (.+?) 배경/.exec(E.checkDocument(d, { medium: "sns" }).altTextDraft)[1];
  };
  assert.equal(name("#FFFFFF"), "흰색");
  assert.equal(name("#9E9E9E"), "회색");
  assert.equal(name("#000000"), "검은색");
  assert.equal(name("#E7E1D5"), "아이보리색");
  assert.equal(name("#795548"), "갈색");
  assert.equal(name("#85ADD7"), "하늘색");
  assert.equal(name("#1E88E5"), "파란색");
  assert.equal(name("#312D50"), "남색");
  assert.equal(name("#B70C1A"), "빨간색");
  assert.equal(name("#F48FB1"), "분홍색");
  assert.equal(name("#FFD54F"), "연한 노란색");
  assert.equal(name("#4CAF50"), "초록색");
  assert.equal(name("#614C67"), "탁한 보라색");
});
