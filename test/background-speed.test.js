// 큰 그림자가 있는 큰 글자도 배경을 빨리 재요 (12/4, 7.psd)
//   예전엔 글자 둘레를 뺄 때 픽셀마다 주변 (2×dilate+1)²칸을 다시 봐서, 그림자 거리 81 + 크기 115px인 제목
//   (dilate 197px, 영역 460만 픽셀)에서 계산이 끝나지 않았어요. 이제 넓힌 판을 한 번에 만들어요. 결과는 같아요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const LD = require("../plugin/lib/layer-data.js");

function image(w, h, fill) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const [r, g, b, a] = fill(i % w, Math.floor(i / w));
    data.set([r, g, b, a], i * 4);
  }
  return { data, width: w, height: h, components: 4, originX: 0, originY: 0 };
}
// 예전 방식 그대로 (픽셀마다 주변 칸을 다 봐요) — 작은 그림에서 결과 비교용
function bruteForce(comp, mask, bounds, dilate) {
  const px = [];
  let excluded = 0;
  for (let y = bounds.top; y < bounds.bottom; y++) for (let x = bounds.left; x < bounds.right; x++) {
    let text = false;
    for (let dy = -dilate; dy <= dilate && !text; dy++) for (let dx = -dilate; dx <= dilate; dx++) {
      const mx = x + dx - mask.originX, my = y + dy - mask.originY;
      if (mx < 0 || my < 0 || mx >= mask.width || my >= mask.height) continue;
      if (mask.data[(my * mask.width + mx) * 4 + 3] > 0) { text = true; break; }
    }
    if (text) { excluded++; continue; }
    px.push(x + "," + y);
  }
  return { n: px.length, excluded };
}

test("넓힌 판으로 빼는 글자 둘레가 예전(픽셀마다 확인)과 같아요", () => {
  const W = 120, H = 80;
  const comp = image(W, H, (x, y) => [(x * 7) % 256, (y * 5) % 256, 100, 255]);
  // 글자 모양: 띄엄띄엄 점과 막대
  const mask = image(60, 30, (x, y) => ((x % 9 === 0 && y % 4 === 0) || (y === 15 && x > 20 && x < 40) ? [0, 0, 0, 255] : [0, 0, 0, 0]));
  mask.originX = 30; mask.originY = 25;
  for (const dilate of [0, 1, 3, 12]) {
    const bounds = { left: 20, top: 15, right: 100, bottom: 65 };
    const got = LD.summarizeBackground(comp, mask, bounds, { compositeHasText: true, maskDilatePx: dilate });
    const want = bruteForce(comp, mask, bounds, dilate);
    assert.equal(got.sampleCount, want.n, `dilate ${dilate}`);
    assert.equal(got.excludedTextPixels, want.excluded, `dilate ${dilate}`);
  }
});

test("7.psd처럼 큰 그림자(dilate 197px)와 큰 영역(300만 픽셀)도 몇 초 안에 끝나요", () => {
  const W = 2400, H = 1300;
  const comp = image(W, H, (x, y) => (y > 650 ? [255, 241, 194, 255] : [0, 0, 0, 255]));
  const mask = image(2000, 900, (x, y) => (x % 40 < 20 && y % 60 < 40 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  mask.originX = 200; mask.originY = 200;
  const t = Date.now();
  const bg = LD.summarizeBackground(comp, mask, { left: 0, top: 0, right: W, bottom: H }, { compositeHasText: true, maskDilatePx: 197 });
  const ms = Date.now() - t;
  assert.ok(ms < 5000, `${ms}ms`);
  assert.ok(bg.sampleCount > 0 && bg.excludedTextPixels > 0);
  assert.equal(bg.sampleCount + bg.excludedTextPixels, W * H);
});
