// 대표 샘플 'NOKEY(노키)' (samples/sample-noki.psd): 홈 비교 그림과 '샘플로 해보기'에 써요.
//   팀 포스터 이미지(samples/nokey-poster.webp)에서 글자를 떼어 내 텍스트 레이어로 만든 파일이에요 (tools/make-noki-psd.js, 12/4).
//   앱 기본 설정(SNS · 저시력 0.3 · 색각이상)으로 검사·자동 수정이 빠짐없이 돼야 해요.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const PurposeStore = require("../plugin/lib/purpose-store.js");
const { extractFromPsd } = require("../src/psd-extract.js");
const { applyFixes } = require("../src/psd-apply.js");

agPsd.initializeCanvas(() => { throw new Error("no canvas"); }, (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }));

const file = path.join(__dirname, "..", "samples", "sample-noki.psd");
const read = () => agPsd.readPsd(fs.readFileSync(file), { useImageData: true });
const ENV = { medium: "sns", viewer: "low", colorVision: true };
function check() {
  const doc = extractFromPsd(read(), { fileName: "sample-noki.psd" });
  const info = PurposeStore.empty();
  info.document = "info";
  PurposeStore.applyToDocument(doc, info);
  return { doc, r: E.checkDocument(doc, ENV) };
}

test("노키 샘플: 글자 레이어 7개를 글자로 읽고, 제목·날짜를 알아봐요 (장소는 학교 이름뿐이라 '장소 정보를 찾지 못했어요')", () => {
  const { doc, r } = check();
  assert.equal(doc.layers.filter((l) => l.text).length, 7);
  const roles = Object.values(r.roles);
  ["title", "date"].forEach((x) => assert.ok(roles.includes(x), x));
  assert.ok(r.results.some((x) => x.check === "hierarchy" && x.status === "fail" && /장소/.test(x.metric)));
  assert.match(r.altTextDraft, /^행사 포스터\. NOKEY\. 2026년 12월 11일 금요일\. \[분위기:/);
});

test("노키 샘플: 자동 수정이 모두 들어가고 (레이어를 못 찾는 수정 없음), 나비 위 분홍 세로 문구는 받침으로", () => {
  const { doc, r } = check();
  const fixes = E.toApplyFixes(r);
  assert.ok(fixes.length >= 6);
  const out = applyFixes(read(), fixes);
  assert.deepEqual(out.skipped, []);
  const vert = doc.layers.find((l) => l.text && /두드리면/.test(l.text));
  assert.ok(fixes.some((f) => f.layerId === vert.id && f.type === "backplate"));
});

test("노키 샘플: 글자를 뗀 배경 + 글자 레이어를 합치면 원본 그림과 같아요", () => {
  const psd = read();
  const W = psd.width, H = psd.height, src = psd.imageData.data, out = new Float32Array(psd.children[0].imageData.data);
  psd.children.slice(1).forEach((l) => {
    const d = l.imageData.data, w = l.imageData.width;
    for (let y = 0; y < l.imageData.height; y++) for (let x = 0; x < w; x++) {
      const a = d[(y * w + x) * 4 + 3] / 255, j = ((l.top + y) * W + l.left + x) * 4;
      for (let c = 0; c < 3; c++) out[j + c] = out[j + c] * (1 - a) + d[(y * w + x) * 4 + c] * a;
    }
  });
  let diff = 0;
  for (let i = 0; i < W * H * 4; i += 4) for (let c = 0; c < 3; c++) diff += Math.abs(out[i + c] - src[i + c]);
  assert.ok(diff / (W * H * 3) < 1.5, "평균 차이 " + (diff / (W * H * 3)).toFixed(2));
});
