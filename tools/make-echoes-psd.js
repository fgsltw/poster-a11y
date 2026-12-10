/*
 * 대표 예시 포스터 'ECHOES IN MOTION' 만들기 (12/10)
 *
 *   node tools/make-echoes-psd.js 3.psd samples/sample-echoes.psd
 *
 * 원본(받은 포스터 3.psd, 34MB, A3 150ppi)은 저장소에 넣지 않아요. 원본 파일은 바꾸지 않아요.
 * 예시로 보여 주기 좋게 원본을 조금 다듬은 뒤 tools/make-small-psd.js 와 같은 방법으로 줄여요.
 *   - 작은 정보 글자(일시·장소·장르·출연·안내)를 실제 A3 포스터에서 쓸 만한 크기로 키워요 (원본은 1cm도 안 되게 작아서 비현실적이었어요)
 *   - 큰 제목을 조금 줄여요 (230 → 205px). 고친 뒤 커진 정보 글자가 MOTION 과 붙지 않게
 *   - 출연은 한글 제목 아래 왼쪽으로, 장소는 일시와 조금 띄워서 옮겨요 (고칠 때 글자를 키울 자리가 생겨요. 맨 아래 안내 줄은 혼자 남아요)
 *   - 높이 2000px 로 줄여요 (1500px 에서는 고친 뒤 커진 글자가 흐렸어요)
 *   - 그 글자 색을 '어둡지만 보이는' 색으로 바꿔요 (원본은 배경과 거의 같아서 아예 안 보였어요).
 *     그래도 저시력 기준(7:1)에는 한참 모자라서, 고치면 확 또렷해지는 차이가 보여요
 *   - 제목을 짙은 빨강(#C81E1E)으로 바꿔요. 보통 눈에는 파란 띠 위 빨강이 또렷하지만, 적색맹 눈에는 빨강이 어두워져서
 *     파란 띠 위 글자가 사라지고 나머지도 어둡게 묻혀요 (12/10 사용자 요청: 색맹인 사람이 처음엔 못 보다가 고치면 보이게).
 *     고치면 밝은 색이 되어 누구 눈에나 또렷해요
 * 다듬기는 우리 수정 적용 코드(src/psd-apply.js)로 해요: 크기는 글자 기준점을 중심으로 늘리고, 색은 글자 모양 그대로 칠해요.
 */
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const { applyFixes, WRITE_OPTIONS } = require("../src/psd-apply.js");
const { extractFromPsd } = require("../src/psd-extract.js");
const { shrinkPsd } = require("./make-small-psd.js");

// 레이어 이름 → 다듬기 (크기는 원본 150ppi 기준 px, 색은 #RRGGBB)
const EDITS = {
  "장르": { px: 34, color: "#7E7C88" },
  "일시": { color: "#6274C4" }, // 길어서 키우면 제목(MOTION) 자리까지 넘어가요. 색만
  "장소": { px: 36, color: "#6274C4" },
  "출연": { px: 24, color: "#7A7884" }, // 한글 제목 아래 왼쪽으로 옮겨요 (MOVES)
  "안내": { px: 28, color: "#6A6874" },
  // 230 → 205: 고칠 때 오른쪽 정보 글자가 커져도 MOTION 과 붙지 않게
  // 색은 짙은 빨강: 보통 눈에는 파란 띠 위 빨강이 또렷하지만, 적색맹 눈에는 빨강이 어두워져 파란 띠 위에서 사라져요 (대비 1.0:1)
  "제목": { px: 205, color: "#C81E1E" }
};
// 레이어 이름 → 옮기기 [가로, 세로](px, 원본 기준). 고칠 때 글자를 키울 자리가 있게
//   출연: 한글 제목 아래 왼쪽 (오른쪽 끝 1640 → 774, 글자 왼쪽이 안내와 같은 151쯤). 맨 아래 안내 줄은 혼자 남아 오른쪽으로 1.5배까지 커질 수 있어요
//   장소: 일시와 사이를 띄워요 · 한글 제목: 작아진 제목을 따라 올려요 (원래처럼 바짝 붙어 있게)
const MOVES = { "출연": [-866, 100], "장소": [0, 36], "한글 제목": [0, -46] };
// 2000px: 1500px 에서는 고친 뒤 커진 글자가 흐렸어요 (12/10)
const HEIGHT = 2000;

function moveLayer(layers, name, dx, dy) {
  for (const l of layers || []) {
    if (l.children) { if (moveLayer(l.children, name, dx, dy)) return true; continue; }
    if (l.name !== name) continue;
    l.left += dx; l.right += dx; l.top += dy; l.bottom += dy;
    if (l.text && Array.isArray(l.text.transform)) { l.text.transform[4] += dx; l.text.transform[5] += dy; }
    return true;
  }
  return false;
}

function main() {
  const [input, output] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!input || !output) { console.error("사용법: node tools/make-echoes-psd.js 3.psd samples/sample-echoes.psd"); process.exit(1); }
  if (path.resolve(input) === path.resolve(output)) { console.error("원본 파일을 덮어쓸 수 없어요."); process.exit(1); }

  const psd = agPsd.readPsd(fs.readFileSync(input), { useImageData: true });
  for (const [name, [dx, dy]] of Object.entries(MOVES)) if (!moveLayer(psd.children, name, dx, dy)) throw new Error("이 레이어가 없어요: " + name);
  const data = extractFromPsd(psd, { fileName: path.basename(input) });
  const ppi = data.document.ppi;
  const fixes = [];
  for (const l of data.layers) {
    const e = EDITS[l.name];
    if (!e) continue;
    if (e.px) fixes.push({ layerId: l.id, type: "size", valuePt: (e.px * 72) / ppi });
    if (e.color) fixes.push({ layerId: l.id, type: "color", value: e.color });
  }
  const missing = Object.keys(EDITS).filter((n) => !data.layers.some((l) => l.name === n));
  if (missing.length) throw new Error("이 레이어가 없어요: " + missing.join(", ") + " (3.psd 가 맞는지 확인해 주세요)");

  const r = applyFixes(psd, fixes);
  if (r.skipped.length) throw new Error("적용 못 한 다듬기: " + JSON.stringify(r.skipped));
  r.applied.forEach((a) => console.log("  ✓ " + (a.message || JSON.stringify(a))));
  r.warnings.forEach((w) => console.log("  ⚠ " + w));

  const k = shrinkPsd(r.psd, HEIGHT);
  const buf = agPsd.writePsdBuffer(r.psd, Object.assign({}, WRITE_OPTIONS, { compress: true }));
  fs.writeFileSync(output, buf);
  console.log(`${output}: ${r.psd.width}×${r.psd.height} (×${k.toFixed(3)}), ${(buf.length / 1e6).toFixed(1)}MB`);
}

main();
