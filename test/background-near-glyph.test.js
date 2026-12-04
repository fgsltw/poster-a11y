// 배경은 글자 가까이만 재요 (12/4, 11.psd)
//   'AUG.31 ──── SEP.22'처럼 글자 상자 안에 글자와 떨어진 흰 선이 있으면, 예전엔 그 선까지 배경으로 재서
//   빨간 바탕의 흰 글자가 대비 1:1로 나왔어요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const LD = require("../plugin/lib/layer-data.js");

// 120×20 빨간 바탕. 글자는 왼쪽(0~19)·오른쪽(100~119) 덩어리, 가운데(45~74)에 흰 선
const W = 120, H = 20;
function images() {
  const comp = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H, components: 4, originX: 0, originY: 0 };
  const mask = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H, components: 4, originX: 0, originY: 0 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const glyph = (x < 20 || x >= 100) && y >= 4 && y < 16;
    const line = x >= 45 && x < 75 && y >= 9 && y < 11;
    const c = glyph || line ? [255, 255, 255] : [219, 4, 4];
    comp.data.set([...c, 255], i);
    if (glyph) mask.data.set([255, 255, 255, 255], i);
  }
  return { comp, mask };
}
const box = { left: 0, top: 0, right: W, bottom: H };

test("nearGlyphPx 없이는 글자에서 먼 흰 선도 배경으로 재요 (예전 방식)", () => {
  const { comp, mask } = images();
  const bg = LD.summarizeBackground(comp, mask, box, { compositeHasText: true });
  assert.equal(bg.stats.lightestColor, "#FFFFFF");
});

test("nearGlyphPx 를 주면 글자 가까이만 재서 흰 선이 빠져요", () => {
  const { comp, mask } = images();
  const bg = LD.summarizeBackground(comp, mask, box, { compositeHasText: true, nearGlyphPx: 10 });
  assert.equal(bg.stats.lightestColor, "#DB0404");
  assert.equal(bg.stats.darkestColor, "#DB0404");
  // 글자 둘레(1px 빼는 띠 + 10px) 안의 바탕만 세요: 왼쪽 x 21~30, 오른쪽 x 89~98, 위아래 글자 줄과 그 위아래
  assert.ok(bg.sampleCount > 0 && bg.sampleCount < W * H / 2, String(bg.sampleCount));
});

test("글자 바로 옆 선은 여전히 배경이에요", () => {
  const { comp, mask } = images();
  const bg = LD.summarizeBackground(comp, mask, box, { compositeHasText: true, nearGlyphPx: 30 });
  assert.equal(bg.stats.lightestColor, "#FFFFFF");
});

test("글자 모양(textMask)이 없으면 nearGlyphPx 는 쓰지 않아요 (포토샵 플러그인: 글자를 숨기고 상자 전체를 재요)", () => {
  const { comp } = images();
  const bg = LD.summarizeBackground(comp, null, box, { compositeHasText: false, nearGlyphPx: 10 });
  assert.equal(bg.sampleCount, W * H);
});

test("기준값: 글자 크기의 0.25em, 최소 4px", () => {
  assert.equal(LD.NEAR_GLYPH_EM, 0.25);
  assert.equal(LD.NEAR_GLYPH_MIN_PX, 4);
});
