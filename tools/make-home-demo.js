/*
 * 홈 화면의 '이렇게 고쳐져요' 비교 그림을 만들어요.
 *
 *   npm run home-demo   →  web/home/{before,after}.jpg (보통 눈), web/home/{before,after}-low.jpg (저시력 눈)
 *                          web/home/{before,after}-cvd.jpg (적색맹 눈), web/home/{before,after}-field.jpg (시야 10°)
 *
 * 샘플 포스터를 검사하고, 엔진이 '모두 적용'에 넣는 수정을 적용한 뒤,
 * 시력 0.3인 사람이 휴대폰 화면(35cm)으로 본 모습(흐림)으로 바꿔 저장해요.
 * 수정은 앱의 '자동으로 모두 고치기'와 같아요: 추천 크기로 키우면 겹치는 글자는 겹치지 않는 최대 크기(maxFitPt)까지만 키워요.
 * 저시력·색각이상·보통 눈: 대표 샘플 '노키'(sample-noki.psd, 팀 포스터)를 써요.
 *   - 적색맹: Machado 외(2009) 모델로 바꿔요
 * 좁은 시야: 핵심 정보가 흩어진 색 샘플(sample-color.psd)을 써요. (예시 포스터는 정보가 한곳에 모여 있어 고칠 게 없어요)
 *   - 2m에서 한 번에 보이는 원(지름 = 2·거리·tan10°) 밖을 어둡게 해요.
 *     원본은 가장 큰 핵심 정보 묶음을, 고친 뒤는 새로 넣은 '핵심 정보 띠'를 보고 있을 때예요
 * 샘플 PSD(8MB)를 홈에서 바로 읽으면 느려서, 작은 JPG로 미리 만들어 둬요.
 * 샘플 PSD나 엔진 기준이 바뀌면 다시 돌려 주세요.
 */
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const { applyFixes } = require("../src/psd-apply.js");
const { extractFromPsd } = require("../src/psd-extract.js");
const PurposeStore = require("../plugin/lib/purpose-store.js");
const Engine = require("../engine/engine.js");
const Simulate = require("../src/simulate.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("캔버스가 필요한 기능은 쓰지 않아요 (useImageData 사용)");
  },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
);

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "web", "home");
// 대표 샘플은 SNS 이미지 — 휴대폰 화면(너비 6.5cm)을 35cm에서 보는 저시력(0.3) 사람 기준 (앱의 기본 설정과 같아요)
const VIEWER = "low";
const SNS = Engine.DEFAULT_POLICIES.environments.sns;
const ENV = { medium: "sns", distanceM: SNS.distanceM, lighting: "normal", viewer: VIEWER, field: "narrow", colorVision: true };
// 좁은 시야 예시(색 샘플)는 벽 포스터 2m 기준 (휴대폰 화면은 한눈에 다 보여서 시야 문제가 없어요)
const FIELD_ENV = { medium: "wall", distanceM: 2, lighting: "normal", viewer: VIEWER, field: "narrow" };
const SAMPLE = "sample-noki.psd"; // 대표 샘플 '노키' (팀 포스터, tools/make-noki-psd.js)
const WIDTH = 720; // 홈 화면에 쓰기 충분한 크기

function saveJpg(img, file) {
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext("2d");
  const d = ctx.createImageData(img.width, img.height);
  d.data.set(img.data);
  ctx.putImageData(d, 0, 0);
  fs.writeFileSync(file, c.toBuffer("image/jpeg", 82));
}

// 핵심 정보 띠 미리보기 글자 (웹의 renderStripText 와 같은 방식)
let fontReady = false;
function renderText(text, px, color, fontName) {
  if (!fontReady) {
    try { GlobalFonts.registerFromPath("C:/Windows/Fonts/malgunbd.ttf", "DemoBold"); } catch (e) { /* 없으면 기본 글꼴 */ }
    fontReady = true;
  }
  const lines = String(text).split(/\r?\n|\r/), font = `${px}px "DemoBold", "Malgun Gothic", sans-serif`;
  const m = createCanvas(10, 10).getContext("2d");
  m.font = font;
  const w = Math.ceil(Math.max(...lines.map((t) => m.measureText(t).width))) + 2, lh = Math.round(px * 1.35);
  const c = createCanvas(w, lh * lines.length), g = c.getContext("2d");
  g.font = font; g.fillStyle = color; g.textBaseline = "alphabetic";
  lines.forEach((t, i) => g.fillText(t, 0, Math.round(px * 1.05) + lh * i));
  const d = g.getImageData(0, 0, c.width, c.height);
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
}

// 원(cx, cy, r) 밖을 어둡게 — 웹 마무리 화면의 '좁은 시야' 보기와 같은 방식
function tunnel(img, cx, cy, r) {
  const d = img.data;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const t = Math.min(1, Math.max(0, (Math.hypot(x - cx, y - cy) - r) / (r * 0.25)));
    if (!t) continue;
    const i = (y * img.width + x) * 4, keep = 1 - t * 0.92;
    d[i] *= keep; d[i + 1] *= keep; d[i + 2] *= keep;
  }
  return img;
}

// 앱의 '자동으로 모두 고치기'(autoFixPlan)와 같은 수정 목록
function autoFixes(check, doc) {
  const fixes = Engine.toApplyFixes(check);
  const has = new Set(fixes.map((f) => f.layerId + ":" + f.type));
  check.results.forEach((r) => {
    if (r.check !== "size" || !r.fix || !r.fix.layoutWarning || r.status === "advisory" || r.status === "pass") return;
    const l = doc.layers.find((x) => x.id === r.layerId), fit = r.fix.maxFitPt;
    if (!l || !fit || fit <= (l.sizePt || 0) + 0.25 || has.has(r.layerId + ":size")) return;
    fixes.push({ layerId: r.layerId, type: "size", valuePt: fit, reason: r.metric + " (겹치지 않는 최대 크기)" });
  });
  return fixes;
}

function loadInfo(name) {
  const psd = agPsd.readPsd(fs.readFileSync(path.join(ROOT, "samples", name)), { useImageData: true });
  const doc = extractFromPsd(psd, { fileName: name });
  const info = PurposeStore.empty();
  info.document = "info";
  PurposeStore.applyToDocument(doc, info);
  return { psd, doc };
}

// 좁은 시야: 색 샘플로
function field() {
  const { psd, doc } = loadInfo("sample-color.psd");
  const check = Engine.checkDocument(doc, FIELD_ENV);
  const fixed = applyFixes(psd, autoFixes(check, doc), { renderText }).psd;
  const f = check.results.find((r) => r.check === "field");
  if (!f || !f.detail.viewPx || !f.fix) throw new Error("색 샘플에서 시야 문제·핵심 정보 띠를 찾지 못했어요");
  const r = f.detail.viewPx / 2;
  const big = f.detail.clusters.slice().sort((a, b) => b.ids.length - a.ids.length)[0].box;
  const sf = f.fix; // 띠의 위치·크기 (toApplyFixes 에는 크기가 없어요)
  const sw = sf.widthPx || 0, sh = sf.heightPx || 0;
  const save = (img, name, cx, cy) => {
    const small = Simulate.downscale(img, WIDTH).image, k = img.width / small.width;
    saveJpg(tunnel(small, cx / k, cy / k, r / k), path.join(OUT, name));
  };
  save(psd.imageData, "before-field.jpg", (big.left + big.right) / 2, (big.top + big.bottom) / 2);
  save(fixed.imageData, "after-field.jpg", sf.left + sw / 2, sf.top + sh / 2);
}

// 예시 포스터 하나를 '자동으로 모두 고치기'로 고치고, 같은 원본·고친 뒤를 네 가지 눈으로 봐요
function main() {
  const { psd, doc } = loadInfo(SAMPLE);
  const check = Engine.checkDocument(doc, ENV);
  const fixes = autoFixes(check, doc);
  const fixed = applyFixes(psd, fixes, { renderText }).psd;
  fs.mkdirSync(OUT, { recursive: true });
  // 흐림은 '휴대폰 화면 위 크기' 기준: 이미지 폭이 화면 폭(6.5cm)에 꽉 차게 보일 때의 ppi
  const ppi = psd.width / (SNS.screenWidthMm / 25.4);
  const save = (img, name, fn) => {
    const small = Simulate.downscale(img, WIDTH).image;
    saveJpg(fn ? fn(small, img.width / small.width) : small, path.join(OUT, name));
  };
  // 보통 눈
  save(psd.imageData, "before.jpg");
  save(fixed.imageData, "after.jpg");
  // 저시력: 흐림은 원래 해상도 기준으로 계산하고, 저장할 때만 작게 줄여요
  const SIM = { acuity: Engine.DEFAULT_POLICIES.viewers[VIEWER].acuity, distanceM: ENV.distanceM, ppi, maxWidth: WIDTH };
  saveJpg(Simulate.simulate(psd.imageData, SIM).image, path.join(OUT, "before-low.jpg"));
  saveJpg(Simulate.simulate(fixed.imageData, SIM).image, path.join(OUT, "after-low.jpg"));
  // 적색맹 (Machado 외 2009)
  const cvd = (img) => Simulate.applyColorVision(img, "protan");
  save(psd.imageData, "before-cvd.jpg", cvd);
  save(fixed.imageData, "after-cvd.jpg", cvd);
  field();
  const counts = check.summary.counts;
  console.log(`홈 비교 그림 → ${path.relative(ROOT, OUT)} (${SAMPLE}, 수정 ${fixes.length}개: ${fixes.map((f) => f.type).join(", ")} · 고칠 곳 ${counts.fail + counts.conflict + counts.warn}개)`);
}

// 사례 모음(archive.html) 그림: 샘플마다 원본·고친 뒤 (보통 눈, 앱 기본 기준 = 휴대폰 화면)
//   web/archive/{이름}-{before,after}.jpg
function archive() {
  const dir = path.join(ROOT, "web", "archive");
  fs.mkdirSync(dir, { recursive: true });
  const list = [["noki", "sample-noki.psd"], ["record", "sample-record.psd"], ["showcase", "sample-showcase.psd"]];
  for (const [name, file] of list) {
    const { psd, doc } = loadInfo(file);
    const check = Engine.checkDocument(doc, ENV);
    const fixes = autoFixes(check, doc);
    const fixed = applyFixes(psd, fixes, { renderText }).psd;
    saveJpg(Simulate.downscale(psd.imageData, 560).image, path.join(dir, name + "-before.jpg"));
    saveJpg(Simulate.downscale(fixed.imageData, 560).image, path.join(dir, name + "-after.jpg"));
    console.log(`사례 모음 그림: ${name} (수정 ${fixes.length}개)`);
  }
}

main();
archive();
