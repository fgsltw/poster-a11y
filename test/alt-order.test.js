// 대체텍스트 초안: 날짜는 이른 것부터, 끝에 남은 쉼표는 빼요 (12/8, 7.psd)
const test = require("node:test");
const assert = require("node:assert");
const R = require("../engine/roles.js");

function draft(layers, roles) {
  return R.altTextDraft(layers, roles, { usage: "info" });
}
const L = (id, text, top) => ({ id, kind: "text", text, visible: true, bounds: { top, left: 0, bottom: top + 20, right: 100 } });

test("날짜 레이어가 늦은 날짜부터 쌓여 있어도 이른 날짜부터 읽어요", () => {
  const layers = [L(1, "10.15", 200), L(2, "10.09", 100), L(3, "제목", 0)];
  const roles = { 1: { role: "date" }, 2: { role: "date" }, 3: { role: "title" } };
  const t = draft(layers, roles);
  assert.ok(t.indexOf("10월 9일") < t.indexOf("10월 15일"), t);
});

test("시간만 있으면 이른 시간부터 읽어요 (7PM, 10PM)", () => {
  const layers = [L(1, "10PM", 0), L(2, "7PM -", 30), L(3, "Oct 16", 60)];
  const roles = { 1: { role: "date" }, 2: { role: "date" }, 3: { role: "date" } };
  const t = draft(layers, roles);
  assert.ok(t.indexOf("7PM") < t.indexOf("10PM"), t);
  assert.doesNotMatch(t, /-\./);
});

test("주소 끝 쉼표가 ',.'로 남지 않아요", () => {
  const layers = [L(1, "163, Seoulsiripdae-ro, Dongdaemun-gu, ", 0)];
  const t = draft(layers, { 1: { role: "place" } });
  assert.doesNotMatch(t, /,\s*\./);
  assert.match(t, /Dongdaemun-gu\./);
});
