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
  assert.ok(t.endsWith(A.moodPlaceholder), "분위기 칸은 맨 뒤");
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
  const filled = r.altTextDraft.replace(A.moodPlaceholder, "붉은 무대 위 무용수 실루엣, 강렬한 느낌.");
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
