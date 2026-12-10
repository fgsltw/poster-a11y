// 오른쪽 칸 여는 버튼 이름 (12/10 사용자 요청): '자세히 보기'는 무엇을 자세히 보는지 몰라서 '수정 과정 펼치기' → 더 짧게 '과정 보기'로
//   보기 줄 버튼과 말풍선 링크가 같은 이름이어야 해요. 열려 있을 땐 '과정 닫기'
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8");

test("보기 줄 버튼은 '과정 보기'로 시작해요", () => {
  assert.match(html, /id="detailToggle"[^>]*>과정 보기</);
});

test("말풍선 링크도 같은 이름이에요", () => {
  assert.match(html, /data-g="detail"[^>]*>과정 보기</);
});

test("열고 닫을 때 '과정 닫기' / '과정 보기'로 바뀌어요", () => {
  assert.match(html, /on \? "과정 닫기" : "과정 보기"/);
});

test("'자세히 보기' / '자세히 닫기' 버튼 문구는 남아 있지 않아요", () => {
  assert.doesNotMatch(html, />자세히 보기<|"자세히 보기"|"자세히 닫기"|수정 과정 펼치기|수정 과정 접기/);
});
