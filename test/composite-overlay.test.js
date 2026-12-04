// 미리보기 합성에 '색상 오버레이'(Color Overlay) 반영 (12/4, 7.psd)
//   7.psd 배경 레이어는 픽셀이 흰색이고 검정 색상 오버레이로 검게 보여요. 합성이 오버레이를 빼먹어서
//   말풍선 미리보기·고친 모습이 흰 바탕이 됐어요 (흰 글자가 안 보임)
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { compositePsd } = require("../src/psd-apply.js");

function layer(name, color, overlay) {
  const W = 20, H = 10, data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([color[0], color[1], color[2], 255], i * 4);
  const l = { name, left: 0, top: 0, right: W, bottom: H, opacity: 1, blendMode: "normal", imageData: { width: W, height: H, data } };
  if (overlay) l.effects = { solidFill: [Object.assign({ enabled: true, present: true, blendMode: "normal", color: { r: 0, g: 0, b: 0 }, opacity: 1 }, overlay)] };
  return l;
}
const psdOf = (l) => ({ width: 20, height: 10, children: [l] });
const px = (r) => Array.from(r.imageData.data.slice(0, 3));

test("흰 레이어 + 검정 색상 오버레이 → 검게 합성해요", () => {
  const r = compositePsd(psdOf(layer("Layer 0", [255, 255, 255], {})));
  assert.deepEqual(px(r), [0, 0, 0]);
  assert.equal(r.warnings.length, 0, "반영했으니 경고 없음");
});

test("오버레이 불투명도만큼 섞어요 (50%면 회색)", () => {
  const r = compositePsd(psdOf(layer("Layer 0", [255, 255, 255], { opacity: 0.5 })));
  px(r).forEach((v) => assert.ok(Math.abs(v - 128) <= 1, String(v)));
});

test("꺼진 오버레이는 반영하지 않아요", () => {
  assert.deepEqual(px(compositePsd(psdOf(layer("Layer 0", [255, 255, 255], { enabled: false })))), [255, 255, 255]);
  const l = layer("Layer 0", [255, 255, 255], {});
  l.effects.disabled = true;
  assert.deepEqual(px(compositePsd(psdOf(l))), [255, 255, 255]);
});

test("반영 못 하는 효과(그림자 등)만 경고해요", () => {
  const l = layer("제목", [255, 255, 255], { enabled: false });
  l.effects.dropShadow = [{ enabled: true, present: true }];
  const r = compositePsd(psdOf(l));
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /그림자/);
});
