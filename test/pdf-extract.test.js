// PDF 읽기 (#95 → 12/1 PSD와 결과 맞추기): 줄 묶기·문단 합치기·조각별 글자색·글자 픽셀 상자
//   pdf.js·그림 그리기는 브라우저에서만 돼서, 그 뒤 단계(순수 함수)를 검사해요
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const X = require("../src/pdf-extract.js");

const f = (str, x, y, w, fh, eol = false, font = "a") => ({ str, x, y, w, fh, eol, font });

test("빈칸 조각은 줄 길이에 안 넣어요: 이름표와 떨어진 내용은 따로", () => {
  // pdf.js 는 '접근성'과 '문자통역' 사이 빈 곳을 폭 64짜리 ' ' 조각으로 채워요
  const lines = X.groupLines([f("접근성", 72, 116, 64, 21.5), f(" ", 136, 116, 64, 0), f("문자통역", 201, 119, 88, 22, true)]);
  assert.deepEqual(lines.map((l) => l.text), ["접근성", "문자통역"]);
  assert.equal(Math.round(lines[0].box.right), 136);
});

test("가까운 조각은 한 줄, 조각마다 글자 범위와 상자를 따로 남겨요", () => {
  const [l] = X.groupLines([f("무료", 201, 195, 60, 30), f(" ", 261, 195, 10, 0), f("· 신청 없이 누구나", 271, 195, 248, 30)]);
  assert.equal(l.text, "무료 · 신청 없이 누구나");
  assert.deepEqual(l.runs.map((r) => [r.start, r.length]), [[0, 2], [3, 11]]);
  assert.equal(Math.round(l.runs[0].box.right), 261); // 줄 상자를 넓혀도 첫 조각 상자는 그대로
});

test("바로 아래 같은 모양 줄은 한 문단 (줄 간격도 재요), 크기·위치가 다르면 따로", () => {
  const p = X.mergeParagraphs(X.groupLines([
    f("문자통역", 201, 100, 88, 22, true), f("큰 글씨 안내문", 201, 126, 147, 22, true),
    f("노키 NOKEY", 72, 170, 200, 16.5, true), // 더 작고 왼쪽
    f("12.3 (목)", 201, 300, 200, 30, true), f("서울시립대학교", 201, 383, 300, 30, true) // 2.8배 떨어짐
  ]));
  assert.deepEqual(p.map((x) => x.text), ["문자통역\n큰 글씨 안내문", "노키 NOKEY", "12.3 (목)", "서울시립대학교"]);
  assert.deepEqual(p[0].steps, [26]);
  assert.deepEqual(p[0].runs.map((r) => r.start), [0, 5]);
});

// 배경 (230,224,212) 위에 글자 두 덩어리: 빨강 '무료', 회색 '나머지'
function canvas(W, H, rects) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([230, 224, 212, 255], i * 4);
  for (const [x0, y0, x1, y1, c] of rects) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...c, 255], (y * W + x) * 4);
  return { width: W, height: H, data };
}

test("조각마다 글자색: 색이 다르면 styleRuns 로 나누고, 상자는 글자 픽셀 범위로", () => {
  const full = canvas(200, 60, [[20, 22, 50, 40, [192, 88, 58]], [70, 22, 150, 40, [111, 103, 92]]]);
  const bg = { width: 200, height: 60, data: new Uint8ClampedArray(full.data) };
  const [pa] = X.mergeParagraphs(X.groupLines([f("무료", 20, 38, 35, 20), f("· 신청 없이", 70, 38, 85, 20)]));
  const L = X.textLayer(full, bg, pa, 200, 60, []);
  assert.equal(L.text.text, "무료 · 신청 없이");
  assert.deepEqual(L.text.styleRuns.map((r) => [r.length, r.style.fillColor.r]), [[3, 192], [7, 111]]);
  assert.deepEqual(L.text.style.fillColor, { r: 111, g: 103, b: 92 }); // 대표색 = 긴 구간
  assert.deepEqual([L.left, L.top, L.right, L.bottom], [20, 22, 150, 40]); // 글꼴 상자(위로 17px)가 아니라 글자 픽셀
  assert.deepEqual(Array.from(bg.data.slice((30 * 200 + 25) * 4, (30 * 200 + 25) * 4 + 3)), [230, 224, 212]); // 배경 자리는 메움
});

test("한 색이면 styleRuns 없음, 옆 문단 글자는 상자가 겹쳐도 안 넣어요", () => {
  // 큰 제목(아래로 길게 내려온 글꼴 상자) 바로 밑에 부제
  const full = canvas(200, 120, [[10, 10, 150, 70, [42, 40, 36]], [10, 80, 120, 95, [42, 40, 36]]]);
  const bg = { width: 200, height: 120, data: new Uint8ClampedArray(full.data) };
  const paras = X.mergeParagraphs(X.groupLines([f("노키", 10, 70, 140, 70, true), f("문을 여는 흰 나비", 10, 95, 110, 17, true)]));
  const title = X.textLayer(full, bg, paras[0], 200, 120, X.cores(paras[1]));
  assert.equal(title.text.styleRuns.length, 0);
  assert.equal(title.bottom, 70); // 부제(80~95)는 빼요
});
