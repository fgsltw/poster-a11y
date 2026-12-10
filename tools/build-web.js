/*
 * 브라우저 페이지를 인터넷에 올릴 수 있는 폴더(dist-web/)로 묶어요.
 *
 *   npm run build:web   →  dist-web/ (index.html, js 파일들, 샘플 PSD)
 *
 * 그다음 Vercel 같은 정적 호스팅에 dist-web 폴더만 올리면 돼요.
 * PSD 파일은 방문자의 브라우저 안에서만 처리되고, 서버로 올라가지 않아요.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "dist-web");

// 페이지가 쓰는 파일: [원래 위치, 배포 폴더 안 위치]
const FILES = [
  ["node_modules/ag-psd/dist/bundle.js", "vendor/ag-psd.js"],
  ["plugin/lib/layer-data.js", "lib/layer-data.js"],
  ["plugin/lib/purpose-store.js", "lib/purpose-store.js"],
  ["src/psd-extract.js", "lib/psd-extract.js"],
  ["src/pdf-extract.js", "lib/pdf-extract.js"],
  ["web/vendor/pdfjs-3.11.174.min.js", "vendor/pdfjs-3.11.174.min.js"],
  ["web/vendor/pdfjs-3.11.174.worker.min.js", "vendor/pdfjs-3.11.174.worker.min.js"],
  ["web/vendor/pdfjs-LICENSE.txt", "vendor/pdfjs-LICENSE.txt"],
  ["src/psd-apply.js", "lib/psd-apply.js"],
  ["src/simulate.js", "lib/simulate.js"],
  ["src/large-print.js", "lib/large-print.js"],
  ["engine/policies.js", "engine/policies.js"],
  ["engine/color.js", "engine/color.js"],
  ["engine/roles.js", "engine/roles.js"],
  ["engine/engine.js", "engine/engine.js"],
  ["samples/sample-noki.psd", "samples/sample-noki.psd"],
  // 예시 포스터로 해보기: 대표 포스터 하나 (12/10). 전에 무작위로 쓰던 digital·fish·light 는 배포에서 빼요 (저장소·테스트에는 남아요)
  ["samples/sample-garden.psd", "samples/sample-garden.psd"],
  ["samples/sample-noki.pdf", "samples/sample-noki.pdf"],
  ["samples/sample-poster.psd", "samples/sample-poster.psd"],
  ["samples/sample-poster-cmyk.psd", "samples/sample-poster-cmyk.psd"],
  ["samples/sample-color.psd", "samples/sample-color.psd"],
  ["samples/sample-uos.psd", "samples/sample-uos.psd"],
  ["web/home/garden-before.jpg", "home/garden-before.jpg"],
  ["web/home/garden-after.jpg", "home/garden-after.jpg"],
  ["web/home/garden-before-low.jpg", "home/garden-before-low.jpg"],
  ["web/home/garden-after-low.jpg", "home/garden-after-low.jpg"],
  ["web/home/garden-before-cvd.jpg", "home/garden-before-cvd.jpg"],
  ["web/home/garden-after-cvd.jpg", "home/garden-after-cvd.jpg"],
  ["web/pages.css", "pages.css"],
  ["web/reveal.js", "reveal.js"],
  ["web/archive/digital-before.jpg", "archive/digital-before.jpg"],
  ["web/archive/digital-after.jpg", "archive/digital-after.jpg"],
  ["web/archive/noki-before.jpg", "archive/noki-before.jpg"],
  ["web/archive/noki-after.jpg", "archive/noki-after.jpg"],
  ["web/archive/car-before.jpg", "archive/car-before.jpg"],
  ["web/archive/car-after.jpg", "archive/car-after.jpg"],
  ["web/archive/fish-before.jpg", "archive/fish-before.jpg"],
  ["web/archive/fish-after.jpg", "archive/fish-after.jpg"],
  ["web/archive/light-before.jpg", "archive/light-before.jpg"],
  ["web/archive/light-after.jpg", "archive/light-after.jpg"],
  ["web/about/scene.jpg", "about/scene.jpg"]
];

const PAGES = ["index.html", "dev.html", "guide.html", "archive.html", "about.html"];

// 페이지 안의 경로 바꾸기: [원래 문자열, 바꿀 문자열]
const REWRITES = [
  ['src="../node_modules/ag-psd/dist/bundle.js"', 'src="./vendor/ag-psd.js"'],
  ['src="../plugin/lib/layer-data.js"', 'src="./lib/layer-data.js"'],
  ['src="../plugin/lib/purpose-store.js"', 'src="./lib/purpose-store.js"'],
  ['src="../src/psd-extract.js"', 'src="./lib/psd-extract.js"'],
  ['src="../src/pdf-extract.js"', 'src="./lib/pdf-extract.js"'],
  ['src="../src/psd-apply.js"', 'src="./lib/psd-apply.js"'],
  ['src="../src/simulate.js"', 'src="./lib/simulate.js"'],
  ['src="../src/large-print.js"', 'src="./lib/large-print.js"'],
  ['src="../engine/', 'src="./engine/'],
  ['const SAMPLE_BASE = "../samples/";', 'const SAMPLE_BASE = "./samples/";']
];

function main() {
  // 예전 결과를 지우되, Vercel 연결 정보(.vercel)는 남겨서 같은 주소로 다시 배포되게 해요
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (f !== ".vercel") fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
  for (const [from, to] of FILES) {
    const src = path.join(ROOT, from);
    if (!fs.existsSync(src)) throw new Error(`파일이 없어요: ${from} (npm install / npm run sample 을 먼저 해 주세요)`);
    fs.mkdirSync(path.dirname(path.join(OUT, to)), { recursive: true });
    fs.copyFileSync(src, path.join(OUT, to));
  }

  // index.html = 클리어 뷰(사용자 화면), dev.html = 개발자 도구
  const used = new Set();
  for (const page of PAGES) {
    let html = fs.readFileSync(path.join(ROOT, "web", page), "utf8");
    for (const [a, b] of REWRITES) {
      if (!html.includes(a)) continue; // 페이지마다 쓰는 스크립트가 달라요
      used.add(a);
      html = html.split(a).join(b);
    }
    const leftover = html.match(/src="\.\.\/[^"]+"/g);
    if (leftover) throw new Error(page + " 에 바꾸지 않은 경로가 남아 있어요: " + leftover.join(", "));
    fs.writeFileSync(path.join(OUT, page), html);
  }
  const unused = REWRITES.filter(([a]) => !used.has(a)).map(([a]) => a);
  if (unused.length) throw new Error("어느 페이지에서도 찾지 못한 경로예요. REWRITES 를 고쳐 주세요: " + unused.join(", "));

  // 호스팅 설정(큰 PSD 캐시 등)은 저장소 맨 위 vercel.json 에 있어요.
  //   배포 폴더에는 넣지 않아요 (넣으면 사이트에서 /vercel.json 으로 그대로 보여요)

  let total = 0;
  (function size(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.isDirectory()) size(p);
      else total += st.size;
    }
  })(OUT);
  console.log(`dist-web/ 준비 완료 (${(total / 1024 / 1024).toFixed(1)}MB)`);
}

main();
