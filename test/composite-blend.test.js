// 미리보기 합성에 레이어 혼합 모드 반영 (12/4, 11.psd)
//   11.psd 맨 위에 '스크린' 모드 검은 질감 레이어가 포스터 전체를 덮어요. 합성이 '표준'으로만 섞어서
//   고친 모습·항목 미리보기가 새까맣게 나왔어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { compositePsd } = require("../src/psd-apply.js");

function layer(name, color, blendMode, alpha) {
  const W = 4, H = 4, data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([color[0], color[1], color[2], alpha == null ? 255 : alpha], i * 4);
  return { name, left: 0, top: 0, right: W, bottom: H, opacity: 1, blendMode: blendMode || "normal", imageData: { width: W, height: H, data } };
}
const run = (...ls) => compositePsd({ width: 4, height: 4, children: ls });
const px = (r) => Array.from(r.imageData.data.slice(0, 3));
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= 1, `${a} vs ${b}`));

test("스크린: 검은 레이어는 아래 색을 그대로 둬요", () => {
  const r = run(layer("바탕", [219, 4, 4]), layer("질감", [0, 0, 0], "screen"));
  near(px(r), [219, 4, 4]);
  assert.equal(r.warnings.length, 0, "반영했으니 경고 없음");
});

test("스크린: 1 - (1-아래)(1-위)", () => {
  near(px(run(layer("바탕", [128, 0, 255]), layer("위", [128, 128, 128], "screen"))), [192, 128, 255]);
});

test("곱하기: 흰 레이어는 그대로, 회색은 어둡게", () => {
  near(px(run(layer("바탕", [200, 100, 50]), layer("위", [255, 255, 255], "multiply"))), [200, 100, 50]);
  near(px(run(layer("바탕", [200, 100, 50]), layer("위", [128, 128, 128], "multiply"))), [100, 50, 25]);
});

test("오버레이: 아래가 어두우면 곱하기, 밝으면 스크린처럼", () => {
  near(px(run(layer("바탕", [64, 192, 128]), layer("위", [128, 128, 128], "overlay"))), [64, 192, 128]);
});

test("반투명 레이어는 섞은 색과 아래 색을 불투명도만큼 섞어요", () => {
  near(px(run(layer("바탕", [200, 100, 50]), layer("위", [0, 0, 0], "multiply", 128))), [100, 50, 25]);
});

test("아래가 비어 있으면 레이어 색 그대로예요", () => {
  near(px(run(layer("위", [10, 20, 30], "multiply"))), [10, 20, 30]);
});

test("색조·광도 같은 모드는 표준으로 근사하고 알려요", () => {
  const r = run(layer("바탕", [200, 100, 50]), layer("위", [0, 0, 255], "hue"));
  near(px(r), [0, 0, 255]);
  assert.match(r.warnings[0], /hue/);
});
