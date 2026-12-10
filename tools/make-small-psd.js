/*
 * 큰 PSD를 작은 샘플 PSD로 줄여요 (12/4, '샘플로 해보기'에 예시 포스터를 쓰려고)
 *
 *   node tools/make-small-psd.js 원본.psd samples/sample-이름.psd [--height 2000]
 *
 * - 모든 레이어 픽셀·마스크·합성 이미지를 같은 비율로 줄여요 (넓이 평균)
 * - 글자 레이어는 글자 그대로 남겨요: 변환(transform)만 같은 비율로 줄여서 글자 크기(px)가 함께 줄어요
 * - 해상도(ppi)도 같은 비율로 줄여서 mm·pt 크기는 원본과 같아요 (검사 결과가 원본과 같게)
 * - 레이어 효과의 px 값(그림자 거리·크기, 외곽선 두께 등)도 같은 비율로
 * - 벡터 모양·고급 개체(스마트 오브젝트)는 픽셀만 남기고 빼요 (웹 검사는 픽셀만 써요. 포토샵에서 열면 일반 레이어예요)
 * 원본 파일은 바꾸지 않아요.
 */
const fs = require("fs");
const agPsd = require("ag-psd");
const { WRITE_OPTIONS } = require("../src/psd-apply.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("캔버스가 필요한 기능은 쓰지 않아요 (useImageData 사용)");
  },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
);

// 넓이 평균으로 줄이기 (알파를 곱해서 평균 → 투명한 가장자리가 검게 번지지 않아요)
function shrink(img, W, H) {
  W = Math.max(1, W); H = Math.max(1, H);
  const sx = img.width / W, sy = img.height / H;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1 && yy < img.height; yy++) {
        for (let xx = x0; xx < x1 && xx < img.width; xx++) {
          const i = (yy * img.width + xx) * 4, al = img.data[i + 3];
          r += img.data[i] * al; g += img.data[i + 1] * al; b += img.data[i + 2] * al; a += al; n++;
        }
      }
      const o = (y * W + x) * 4;
      if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = n ? a / n : 0;
    }
  }
  return { width: W, height: H, data: out };
}

// 효과 안의 { units: "Pixels", value } 를 모두 k배
function scalePixels(o, k) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) { o.forEach((x) => scalePixels(x, k)); return; }
  if (o.units === "Pixels" && typeof o.value === "number") { o.value *= k; return; }
  Object.keys(o).forEach((key) => scalePixels(o[key], k));
}

function scaleBox(o, k) {
  ["left", "top", "right", "bottom"].forEach((s) => { if (typeof o[s] === "number") o[s] = Math.round(o[s] * k); });
}

function scaleLayer(l, k) {
  const w0 = (l.right || 0) - (l.left || 0), h0 = (l.bottom || 0) - (l.top || 0);
  scaleBox(l, k);
  if (l.imageData && w0 > 0 && h0 > 0) {
    l.imageData = shrink(l.imageData, l.right - l.left, l.bottom - l.top);
    // 줄이고 나서 0칸이 되면 1칸은 남겨요
    if (l.right - l.left < 1) l.right = l.left + 1;
    if (l.bottom - l.top < 1) l.bottom = l.top + 1;
  }
  if (l.mask) {
    const mw = (l.mask.right || 0) - (l.mask.left || 0), mh = (l.mask.bottom || 0) - (l.mask.top || 0);
    scaleBox(l.mask, k);
    if (l.mask.imageData && mw > 0 && mh > 0) l.mask.imageData = shrink(l.mask.imageData, Math.max(1, l.mask.right - l.mask.left), Math.max(1, l.mask.bottom - l.mask.top));
  }
  if (l.text && Array.isArray(l.text.transform)) l.text.transform = l.text.transform.map((v) => v * k);
  if (l.effects) scalePixels(l.effects, k);
  // 벡터 모양·고급 개체는 픽셀만 남겨요
  ["vectorMask", "vectorOrigination", "vectorFill", "vectorStroke", "placedLayer", "realMask"].forEach((key) => delete l[key]);
  (l.children || []).forEach((c) => scaleLayer(c, k));
}

function main() {
  const args = process.argv.slice(2);
  const files = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--height"));
  const hIdx = args.indexOf("--height");
  const target = hIdx >= 0 ? +args[hIdx + 1] : 2000;
  const [input, output] = files;
  if (!input || !output) { console.error("사용법: node tools/make-small-psd.js 원본.psd 결과.psd [--height 2000]"); process.exit(1); }

  const psd = agPsd.readPsd(fs.readFileSync(input), { useImageData: true });
  const k = shrinkPsd(psd, target);
  const W = psd.width, H = psd.height;
  const res = psd.imageResources && psd.imageResources.resolutionInfo;
  const buf = agPsd.writePsdBuffer(psd, Object.assign({}, WRITE_OPTIONS, { compress: true }));
  fs.writeFileSync(output, buf);
  console.log(`${input} → ${output}: ${W}×${H} (×${k.toFixed(3)}), ${res ? res.horizontalResolution.toFixed(1) + "ppi, " : ""}${(buf.length / 1e6).toFixed(1)}MB`);
}

// 읽어 둔 PSD 를 높이 target(px) 이하로 줄여요 (그 자리에서 바꿔요). 줄인 비율을 돌려줘요
//   tools/make-echoes-psd.js 도 이 함수를 써요
function shrinkPsd(psd, target) {
  const k = Math.min(1, target / psd.height);
  const W = Math.round(psd.width * k), H = Math.round(psd.height * k);
  (psd.children || []).forEach((l) => scaleLayer(l, k));
  if (psd.imageData) psd.imageData = shrink(psd.imageData, W, H);
  psd.width = W; psd.height = H;
  const res = psd.imageResources && psd.imageResources.resolutionInfo;
  if (res) { res.horizontalResolution *= k; res.verticalResolution *= k; }
  delete psd.linkedFiles; delete psd.filterMask;
  if (psd.imageResources) delete psd.imageResources.thumbnail;
  return k;
}

if (require.main === module) main();
module.exports = { shrinkPsd };
