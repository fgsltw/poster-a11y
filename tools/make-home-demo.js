/*
 * 홈 화면의 '이렇게 고쳐져요' 비교 그림을 만들어요.
 *
 *   npm run home-demo   →  web/home/{before,after}.jpg (보통 눈), web/home/{before,after}-low.jpg (저시력 눈)
 *                          web/home/{before,after}-cvd.jpg (적색맹 눈)
 *
 * 샘플 포스터를 검사하고, 엔진이 '모두 적용'에 넣는 수정을 적용한 뒤,
 * 시력 0.3인 사람이 휴대폰 화면(35cm)으로 본 모습(흐림)으로 바꿔 저장해요.
 * 수정은 앱의 '자동으로 모두 고치기'와 같아요: 추천 크기로 키우면 겹치는 글자는 겹치지 않는 최대 크기(maxFitPt)까지만 키워요.
 * 저시력·색각이상·보통 눈: 대표 샘플 'NOKEY(노키)'(sample-noki.psd, 팀 포스터 이미지에서 만든 PSD)를 써요.
 *   - 적색맹: Machado 외(2009) 모델로 바꿔요
 * 샘플 PSD(6MB)를 홈에서 바로 읽으면 느려서, 작은 JPG로 미리 만들어 둬요.
 * 샘플 PSD나 엔진 기준이 바뀌면 다시 돌려 주세요.
 *
 * 다른 PSD로 만들 때 (12/4, 큰 PSD는 저장소에 넣지 않아요 — 만든 JPG만 넣어요):
 *   node tools/make-home-demo.js --main 11.psd --archive car=11.psd --archive fish=14.psd ...
 *   --main-name car → web/home/car-before.jpg … (그림 이름에 포스터 이름을 붙여, 브라우저에 남은 예전 그림과 섞이지 않게)
 *   --main 만 주면 홈 그림만, --archive 만 주면 사례 모음 그림만 만들어요 (둘 다 없으면 예전처럼 샘플로 둘 다)
 *   12/4 지금 그림을 만든 명령 (B 요청: 홈 = 11.psd, 사례 = 7·노키·11·14·15):
 *     node tools/make-home-demo.js --main 11.psd --main-name car --archive digital=7.psd --archive noki=samples/sample-noki.psd \
 *       --archive car=11.psd --archive fish=14.psd --archive light=15.psd
 *   PSD 파일 이름은 팀 드라이브의 테스트 포스터 번호예요. 아무 옵션 없이 돌리면 노키 샘플로 덮어써요
 *   --medium wall: 벽 포스터(2m, 인쇄 크기) 기준으로 검사·흐림을 만들어요 (기본은 휴대폰 sns)
 *   12/11 홈 그림 = 대표 예시 '달의 정원' (첫 화면 예시 버튼과 같은 벽 포스터 기준):
 *     node tools/make-home-demo.js --main sample-garden.psd --main-name garden --medium wall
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
let ENV = { medium: "sns", distanceM: SNS.distanceM, lighting: "normal", viewer: VIEWER, colorVision: true };
const SAMPLE = "sample-noki.psd"; // 대표 샘플 'NOKEY(노키)' (팀 포스터, tools/make-noki-psd.js)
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
  const file = path.isAbsolute(name) || fs.existsSync(name) ? name : path.join(ROOT, "samples", name);
  const psd = agPsd.readPsd(fs.readFileSync(file), { useImageData: true });
  const doc = extractFromPsd(psd, { fileName: path.basename(file) });
  const info = PurposeStore.empty();
  info.document = "info";
  PurposeStore.applyToDocument(doc, info);
  return { psd, doc };
}

// 예시 포스터 하나를 '자동으로 모두 고치기'로 고치고, 같은 원본·고친 뒤를 세 가지 눈으로 봐요
function main(sample, prefix) {
  prefix = prefix || "";
  const { psd, doc } = loadInfo(sample);
  const check = Engine.checkDocument(doc, ENV);
  const fixes = autoFixes(check, doc);
  const fixed = applyFixes(psd, fixes, { renderText }).psd;
  fs.mkdirSync(OUT, { recursive: true });
  // 흐림은 '휴대폰 화면 위 크기' 기준: 이미지 폭이 화면 폭(6.5cm)에 꽉 차게 보일 때의 ppi
  //   벽 포스터(--medium wall)는 인쇄 크기 그대로 (문서 ppi)
  const ppi = ENV.medium === "sns" ? psd.width / (SNS.screenWidthMm / 25.4) : doc.document.ppi;
  const save = (img, name, fn) => {
    const small = Simulate.downscale(img, WIDTH).image;
    saveJpg(fn ? fn(small, img.width / small.width) : small, path.join(OUT, name));
  };
  // 보통 눈
  save(psd.imageData, prefix + "before.jpg");
  save(fixed.imageData, prefix + "after.jpg");
  // 저시력: 흐림은 원래 해상도 기준으로 계산하고, 저장할 때만 작게 줄여요
  const SIM = { acuity: Engine.DEFAULT_POLICIES.viewers[VIEWER].acuity, distanceM: ENV.distanceM, ppi, maxWidth: WIDTH };
  saveJpg(Simulate.simulate(psd.imageData, SIM).image, path.join(OUT, prefix + "before-low.jpg"));
  saveJpg(Simulate.simulate(fixed.imageData, SIM).image, path.join(OUT, prefix + "after-low.jpg"));
  // 적색맹 (Machado 외 2009)
  const cvd = (img) => Simulate.applyColorVision(img, "protan");
  save(psd.imageData, prefix + "before-cvd.jpg", cvd);
  save(fixed.imageData, prefix + "after-cvd.jpg", cvd);
  const counts = check.summary.counts;
  console.log(`홈 비교 그림 → ${path.relative(ROOT, OUT)} (${path.basename(sample)}, 수정 ${fixes.length}개: ${fixes.map((f) => f.type).join(", ")} · 고칠 곳 ${counts.fail + counts.conflict + counts.warn}개)`);
}

// 사례 모음(archive.html) 그림: 샘플마다 원본·고친 뒤 (보통 눈, 앱 기본 기준 = 휴대폰 화면)
//   web/archive/{이름}-{before,after}.jpg
function archive(list) {
  const dir = path.join(ROOT, "web", "archive");
  fs.mkdirSync(dir, { recursive: true });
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

// --main <psd>, --archive 이름=<psd> (여러 번)
const args = process.argv.slice(2), mainArg = [], archiveArg = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--main") mainArg.push(args[++i]);
  else if (args[i] === "--main-name") mainArg.prefix = args[++i] + "-";
  else if (args[i] === "--medium") { const m = args[++i], e = Engine.DEFAULT_POLICIES.environments[m]; ENV = { medium: m, distanceM: e.distanceM, lighting: "normal", viewer: VIEWER, colorVision: true }; }
  else if (args[i] === "--archive") { const v = args[++i], k = v.indexOf("="); archiveArg.push([v.slice(0, k), v.slice(k + 1)]); }
}
if (!mainArg.length && !archiveArg.length) {
  main(SAMPLE);
  archive([["noki", "sample-noki.psd"], ["record", "sample-record.psd"], ["showcase", "sample-showcase.psd"]]);
} else {
  if (mainArg.length) main(mainArg[0], mainArg.prefix);
  if (archiveArg.length) archive(archiveArg);
}
