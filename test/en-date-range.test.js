// 영어 날짜 기간과 'VS' 제목 (12/9, 시연용 예시 PSD에서 대체텍스트 초안이 잘못 읽은 경우)
const test = require("node:test");
const assert = require("node:assert");
const R = require("../engine/roles.js");

test("일-일 달 순서의 기간을 '부터 … 까지'로 읽어요 (축구 포스터 '21-22 JULY')", () => {
  assert.equal(R.speakDate("21-22 JULY"), "7월 21일부터 22일까지");
  assert.equal(R.speakDate("21 - 22 July 2026"), "2026년 7월 21일부터 22일까지");
  assert.equal(R.speakDate("JULY 21-22"), "7월 21일부터 22일까지");
});

test("달 이름이 붙은 두 날짜를 연도로 잘못 읽지 않아요 (자동차 포스터 'AUG.31 … SEP.22')", () => {
  // 사이에 선만 그려 두고 공백으로 띄우면 기간인지 알 수 없어서 두 날짜로 읽어요
  assert.equal(R.speakDate("AUG.31                          SEP.22"), "8월 31일, 9월 22일");
  assert.equal(R.speakDate("AUG.31 – SEP.22"), "8월 31일부터 9월 22일까지");
  assert.equal(R.speakDate("Aug 31 - Sep 22, 2026"), "2026년 8월 31일부터 9월 22일까지");
  assert.equal(R.speakDate("Nov 8 ~ Nov 10"), "11월 8일부터 11월 10일까지");
});

test("기존 영어 날짜 읽기는 그대로예요", () => {
  assert.equal(R.speakDate("22nd*Jan23"), "2023년 1월 22일");
  assert.equal(R.speakDate("22-Jan-2023"), "2023년 1월 22일");
  assert.equal(R.speakDate("8 November 2026"), "2026년 11월 8일");
  assert.equal(R.speakDate("22 Jan 19:30"), "1월 22일 저녁 7시 30분");
  assert.equal(R.speakDate("Jan 5 7-9pm"), "1월 5일 7-9pm"); // 시각 범위는 날짜 기간이 아니에요
});

const T = (id, text, sizePt, top) => ({ id, kind: "text", text, sizePt, visible: true, bounds: { top, left: 0, bottom: top + 50, right: 500 } });

test("가장 큰 글자가 'VS'여도 제목은 그다음 큰 글자예요", () => {
  const layers = [T(8, "FOOTBALL MATCH", 417.4, 300), T(9, "VS", 437.8, 1800), T(10, "21-22 JULY", 179.2, 3700)];
  const roles = R.classify(layers);
  assert.equal(roles[8].role, "title");
  assert.notEqual(roles[9].role, "title");
  for (const w of ["vs.", "V", "×", "&", "대"]) {
    const r = R.classify([T(1, "SEOUL", 300, 0), T(2, w, 400, 100)]);
    assert.equal(r[1].role, "title", w);
  }
});

test("잇는 말만 있는 포스터면 그 글자를 제목으로 둬요", () => {
  const roles = R.classify([T(1, "VS", 400, 0)]);
  assert.equal(roles[1].role, "title");
});
