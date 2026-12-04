// 검사 엔진(B)이 목적에 따라 다르게 판정하고 고치는 방법을 제안하는지 확인합니다.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const agPsd = require("ag-psd");
const E = require("../engine/engine.js");
const P = require("../engine/policies.js");
const C = require("../engine/color.js");
const R = require("../engine/roles.js");
const PS = require("../plugin/lib/purpose-store.js");
const { extractFromPsd } = require("../src/psd-extract.js");
const { applyFixes, WRITE_OPTIONS } = require("../src/psd-apply.js");

agPsd.initializeCanvas(
  () => {
    throw new Error("no canvas");
  },
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
);

const file = path.join(__dirname, "..", "samples", "sample-poster.psd");
const psd = agPsd.readPsd(fs.readFileSync(file), { useImageData: true });
const fresh = () => extractFromPsd(psd, { fileName: "sample-poster.psd" });
const find = (r, id, check) => r.results.find((x) => x.layerId === id && x.check === check);

// 샘플 레이어: 2 제목 · 4 영문 부제 · 5 그림 위 일정 · 6 일시 · 8 장소 · 9 가격 · 10 접근성 · 11 후원

test("역할 분류: 제목·일시·장소·가격·접근성", () => {
  const roles = R.classify(fresh().layers);
  assert.equal(roles[2].role, "title");
  assert.equal(roles[6].role, "date");
  assert.equal(roles[8].role, "place");
  assert.equal(roles[9].role, "price");
  assert.equal(roles[10].role, "access");
  assert.equal(roles[11].role, "other");
});

test("날짜를 소리 내어 읽는 문장으로 바꾼다", () => {
  assert.equal(R.speakDate("11.8(토) 19:30"), "11월 8일 토요일 저녁 7시 30분");
  assert.equal(R.speakDate("3.2(월) 14:00"), "3월 2일 월요일 오후 2시");
});

test("목적 추천: 제목과 같은 그룹은 예술, 공연 정보는 정보 → 문서는 복합", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" });
  assert.equal(r.document.purposeSuggested, "mixed");
  assert.equal(find(r, 2, "size").purpose, "art");
  assert.equal(find(r, 4, "size").purpose, "art");
  assert.equal(find(r, 6, "size").purpose, "info");
  assert.equal(find(r, 6, "size").purposeSource, "suggested");
});

test("정보 글자 대비 실패: 같은 색상에서 밝기만 바꾼 추천색으로 4.5:1을 넘긴다", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" });
  const c = find(r, 6, "contrast");
  assert.equal(c.status, "fail");
  assert.equal(c.fix.type, "color");
  assert.ok(c.fix.passes && c.fix.contrastAfter >= 4.5);
  const before = C.rgbToOklch(C.hexToRgb("#8A8478")), after = C.rgbToOklch(C.hexToRgb(c.fix.value));
  assert.ok(Math.abs(before.h - after.h) < 0.15, "색상(hue)은 거의 그대로");
  assert.ok(after.L < before.L, "밝은 배경이라 더 어둡게");
});

test("복합 목적: 그림 위 정보 글자는 '충돌'과 대체텍스트를 제안하고, 배경 띠로 그림을 가리지 않는다", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" });
  const c = find(r, 5, "contrast");
  assert.equal(c.status, "conflict");
  assert.equal(c.fix.passes, false);
  assert.notEqual(c.fix.type, "backplate");
  assert.match(c.alternative.draft, /봄의 제전/);
  assert.match(c.alternative.draft, /11월 8일 토요일 저녁 7시 30분/);
  assert.equal(r.summary.alternativeRecommended, true);
});

test("예술 요소는 기준 미달이어도 '실패' 대신 '참고'", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" });
  const sub = r.results.filter((x) => x.layerId === 4);
  assert.ok(sub.every((x) => x.status === "advisory" || x.status === "pass"));
  assert.equal(find(r, 4, "size").fix, null, "예술 글자는 크기 수정 제안 없음");
});

test("문서 전체가 예술이면 '모두 적용' 없음, 실패 없음", () => {
  const d = fresh();
  d.document.purpose = "art";
  const r = E.checkDocument(d, { medium: "wall" });
  assert.equal(r.summary.applyAllAllowed, false);
  assert.ok(r.results.filter((x) => x.layerId != null).every((x) => x.status !== "fail" && x.status !== "conflict"));
});

test("문서 전체가 정보 전달이면 그림 위 글자에 배경 띠를 제안해서 통과시킨다", () => {
  const d = fresh();
  d.document.purpose = "info";
  const c = find(E.checkDocument(d, { medium: "wall" }), 5, "contrast");
  assert.equal(c.status, "fail");
  assert.equal(c.fix.type, "backplate");
  assert.ok(c.fix.passes);
});

test("어두운 조명이면 정보 글자의 대비 기준이 7:1로 올라간다", () => {
  const r = E.checkDocument(fresh(), { medium: "wall", lighting: "dim" });
  assert.equal(find(r, 9, "contrast").detail.target, 7);
  assert.equal(find(r, 9, "contrast").status, "fail"); // 보통 조명에선 통과(5.1:1)
  assert.equal(find(r, 2, "contrast").detail.target, 3, "예술 글자는 그대로");
});

test("관람 거리: 벽 포스터(2m)보다 전단(40cm)에서 크기 통과가 많다", () => {
  const wall = E.checkDocument(fresh(), { medium: "wall" }).results.filter((x) => x.check === "size" && x.status === "pass").length;
  const flyer = E.checkDocument(fresh(), { medium: "flyer" }).results.filter((x) => x.check === "size" && x.status === "pass").length;
  assert.ok(flyer > wall, `${wall} → ${flyer}`);
  const s = find(E.checkDocument(fresh(), { medium: "wall", distanceM: 2 }), 6, "size");
  assert.ok(s.detail.recommendedPt > 13.9);
});

test("SNS는 휴대폰 화면에 보이는 크기로 계산한다", () => {
  const r = E.checkDocument(fresh(), { medium: "sns" });
  const s = find(r, 6, "size");
  // 1754px 를 65mm 화면에 → 29px 글자 × 0.8 ≈ 0.86mm
  assert.ok(Math.abs(s.detail.glyphMm - 29 * 0.8 * (65 / 1754)) < 0.05, String(s.detail.glyphMm));
});

test("핵심 정보가 없으면 위계 검사에서 '누락'으로 알려준다", () => {
  const d = fresh();
  d.layers = d.layers.filter((l) => !/극장|층/.test(l.text));
  const miss = E.checkDocument(d, { medium: "wall" }).results.find((x) => x.check === "hierarchy" && x.detail.missingRole === "place");
  assert.equal(miss.status, "fail");
});

test("디자이너가 PSD에 저장한 목적이 추천보다 우선한다", () => {
  const withPurpose = PS.writeToPsd(agPsd.readPsd(fs.readFileSync(file), { useImageData: true }), { document: "mixed", layers: { 11: "art" } });
  const d = extractFromPsd(withPurpose, { fileName: "a.psd" });
  const r = E.checkDocument(d, { medium: "wall" });
  assert.equal(find(r, 11, "size").purpose, "art");
  assert.equal(find(r, 11, "size").status, "advisory");
});

test("정책 파일만 바꿔도 판정이 바뀐다", () => {
  const loose = JSON.parse(JSON.stringify(P));
  loose.size.passArcmin = 4;
  loose.size.warnArcmin = 3;
  loose.size.secondaryPassArcmin = 3;
  const r = E.checkDocument(fresh(), { medium: "wall" }, loose);
  assert.ok(r.results.filter((x) => x.check === "size").every((x) => x.status === "pass"));
});

test("검사 → 수정 목록 → A의 수정 적용 → 다시 검사하면 대비 실패가 사라진다", () => {
  const r = E.checkDocument(fresh(), { medium: "flyer" });
  const fixes = E.toApplyFixes(r);
  assert.ok(fixes.length > 0);
  assert.ok(fixes.every((f) => f.layerId !== 4), "예술 '참고'는 기본으로 넣지 않아요");
  assert.ok(fixes.every((f) => !(f.layerId === 5 && f.type === "color")), "기준을 못 넘는 수정은 넣지 않아요");

  const applied = applyFixes(psd, fixes);
  assert.equal(applied.skipped.length, 0);
  const back = agPsd.readPsd(agPsd.writePsdBuffer(applied.psd, WRITE_OPTIONS), { useImageData: true });
  const again = E.checkDocument(extractFromPsd(back, { fileName: "after.psd" }), { medium: "flyer" });
  for (const id of [6, 11]) assert.equal(find(again, id, "contrast").status, "pass", `레이어 ${id}`);
  assert.equal(find(again, 11, "size").status, "pass");
});

// 같은 이미지를 다른 해상도(ppi)로 저장한 것처럼 바꿔요. 픽셀은 그대로, 인쇄 크기(sizePt)만 달라져요.
function withPpi(d, ppi) {
  d.document.ppi = ppi;
  d.layers.forEach((l) => (l.sizePt = Math.round(((l.sizePx * 72) / ppi) * 10) / 10));
  return d;
}

test("SNS는 '큰 글자'를 휴대폰 화면에 보이는 크기로 판단한다 (ppi와 상관없음)", () => {
  // 장소(44px)는 인쇄로는 21pt라 큰 글자지만, 휴대폰 화면(390px 너비)에서는 약 7pt예요
  const sns = find(E.checkDocument(fresh(), { medium: "sns" }), 8, "contrast");
  assert.equal(sns.detail.sizeBasis, "screen");
  assert.equal(sns.detail.large, false);
  assert.equal(sns.detail.target, 4.5);
  assert.ok(Math.abs(sns.detail.shownPt - (44 * (390 / 1754) * 3) / 4) < 0.1, String(sns.detail.shownPt));

  // 같은 이미지를 72ppi·300ppi로 저장해도 SNS 판정은 같아요
  for (const ppi of [72, 300]) {
    const r = find(E.checkDocument(withPpi(fresh(), ppi), { medium: "sns" }), 8, "contrast");
    assert.equal(r.detail.large, false, `${ppi}ppi`);
    assert.equal(r.detail.target, 4.5, `${ppi}ppi`);
  }

  // 아주 큰 제목(220px)은 휴대폰에서도 큰 글자예요
  assert.equal(find(E.checkDocument(fresh(), { medium: "sns" }), 2, "contrast").detail.large, true);
});

test("벽 포스터·전단은 지금처럼 인쇄 크기로 '큰 글자'를 판단한다", () => {
  for (const medium of ["wall", "flyer"]) {
    const c = find(E.checkDocument(fresh(), { medium }), 8, "contrast");
    assert.equal(c.detail.sizeBasis, "print", medium);
    assert.equal(c.detail.large, true, medium); // 44px ÷ 150ppi = 21pt
    assert.equal(c.detail.target, 3, medium);
  }
});

test("얇은 글꼴의 '충분히 큰 글자'도 SNS는 화면에 보이는 크기로 판단한다", () => {
  const d = fresh();
  d.layers.find((l) => l.id === 8).font.weightGuess = "light";
  d.layers.forEach((l) => { if (l.id === 8) l.sizePt = 40; }); // 인쇄로는 36pt 넘음
  const wall = E.checkDocument(JSON.parse(JSON.stringify(d)), { medium: "wall" }).results.find((x) => x.layerId === 8 && x.check === "weight");
  const sns = E.checkDocument(JSON.parse(JSON.stringify(d)), { medium: "sns" }).results.find((x) => x.layerId === 8 && x.check === "weight");
  assert.equal(wall.status, "pass");
  assert.notEqual(sns.status, "pass");
  assert.match(sns.metric, /화면에 보이는 크기/);
});

// 색·배경 띠를 거의 못 바꾸게 해서 '고쳐도 기준을 못 넘는' 상황을 만들어요
function weakFixPolicy() {
  const p = JSON.parse(JSON.stringify(P));
  p.purposes.info.fix.maxLightnessShift = 0.01;
  p.purposes.info.fix.backplateMaxOpacity = 0.01;
  return p;
}

test("충돌은 그림 위 정보 글자일 때만: 단색 배경 위 글자는 못 고쳐도 '실패'", () => {
  const r = E.checkDocument(fresh(), { medium: "wall" }, weakFixPolicy());
  assert.equal(r.document.purpose, "mixed");
  const date = find(r, 6, "contrast"); // 일시: 단색 배경
  assert.equal(date.detail.complexity, "simple");
  assert.equal(date.fix.passes, false);
  assert.equal(date.status, "fail");
  assert.doesNotMatch(date.message, /그림|예술 이미지/);
  assert.match(date.message, /배경 띠만으로는/);

  const overArt = find(r, 5, "contrast"); // 그림 위 일정: 복잡한 그림 배경
  assert.equal(overArt.status, "conflict");
  assert.match(overArt.message, /정보 글자가 그림 위/);
  assert.ok(overArt.alternative);
});

test("고쳐도 기준을 못 넘으면 '이 색으로 바꾸면 기준을 넘어요'라고 하지 않는다", () => {
  const d = fresh();
  d.document.purpose = "info";
  const c = find(E.checkDocument(d, { medium: "wall", lighting: "dim" }), 5, "contrast");
  assert.equal(c.status, "fail");
  assert.equal(c.fix.passes, false);
  assert.doesNotMatch(c.message, /기준을 넘어요/);
});

test("일시·장소가 작을 때: 예술 글자는 '참고', 정보 글자는 '주의'", () => {
  const hier = (r, id) => r.results.find((x) => x.layerId === id && x.check === "hierarchy");
  // 일시(6)는 글자 중 작은 편이에요. 전단(40cm)에서는 글자 크기 검사는 통과해서 정보 계층 항목으로 알려요
  const art = fresh();
  art.document.purpose = "art";
  const a = hier(E.checkDocument(art, { medium: "flyer" }), 6);
  assert.equal(a.detail.smallerThanMedian, true);
  assert.equal(a.status, "advisory");
  assert.equal(a.purpose, "art");

  const info = fresh();
  info.document.purpose = "info";
  const i = hier(E.checkDocument(info, { medium: "flyer" }), 6);
  assert.equal(i.status, "warn");
  assert.equal(i.purpose, "info");

  // 복합 문서에서 디자이너가 일시 글자만 예술로 정하면 그 글자도 '참고'
  const mixed = fresh();
  mixed.document.purpose = "mixed";
  const date = mixed.layers.find((l) => l.id === 6);
  date.purpose = "art";
  date.purposeSource = "layer";
  const m = hier(E.checkDocument(mixed, { medium: "flyer" }), 6);
  assert.equal(m.status, "advisory");
  assert.equal(m.purposeSource, "layer");
});
// 글자 크기 검사가 이미 '작다'고 알리면 정보 계층 '장소가 작아요'는 따로 안 띄워요 (12/4, 5.psd: 크기를 두 번 정하게 됐어요)
test("일시·장소가 작다는 건 글자 크기 항목 하나에서 알려요 (중복 없음)", () => {
  const d = fresh();
  d.document.purpose = "info";
  const r = E.checkDocument(d, { medium: "sns" });
  const size = r.results.find((x) => x.layerId === 6 && x.check === "size");
  const hier = r.results.find((x) => x.layerId === 6 && x.check === "hierarchy");
  assert.notEqual(size.status, "pass");
  assert.equal(hier.status, "pass");
  assert.equal(hier.detail.coveredBySize, true);
  assert.equal(size.detail.keyInfoSmall, "date");
  assert.match(size.message, /일시 정보라서 다른 글자보다 눈에 잘 띄어야 해요/);
});


test("핵심 정보를 예술로 정하면: 문서 전체가 예술이면 알림 하나로 묶는다", () => {
  const d = fresh();
  d.document.purpose = "art";
  const r = E.checkDocument(d, { medium: "sns" });
  const notes = r.results.filter((x) => x.check === "keyInfoAsArt");
  assert.equal(notes.length, 1);
  const n = notes[0];
  assert.equal(n.layerId, null);
  assert.equal(n.status, "advisory");
  assert.deepEqual(n.detail.roles, ["date", "place", "price", "access"]);
  assert.deepEqual([...n.detail.layerIds].sort((a, b) => a - b), [5, 6, 8, 9, 10]);
  assert.equal(n.message, P.purposes.art.messages.keyInfoAsArt);
  assert.match(n.alternative.draft, /봄의 제전/);
  assert.equal(r.summary.alternativeRecommended, true);
});

test("핵심 정보를 예술로 정하면: 복합 문서에서 그 글자만 알림, 정보 전달 문서에는 없음", () => {
  const mixed = fresh();
  mixed.document.purpose = "mixed";
  const date = mixed.layers.find((l) => l.id === 6);
  date.purpose = "art";
  date.purposeSource = "layer";
  const r = E.checkDocument(mixed, { medium: "sns" });
  const notes = r.results.filter((x) => x.check === "keyInfoAsArt");
  assert.equal(notes.length, 1);
  assert.equal(notes[0].layerId, 6);
  assert.equal(notes[0].detail.role, "date");
  assert.match(notes[0].metric, /^일시 정보/);
  assert.equal(r.summary.alternativeRecommended, true);

  const info = fresh();
  info.document.purpose = "info";
  assert.equal(E.checkDocument(info, { medium: "sns" }).results.filter((x) => x.check === "keyInfoAsArt").length, 0);
});

test("핵심 정보를 예술로 정하면: 날짜가 가장 큰 글자라 제목이 된 경우도 알린다", () => {
  const d = fresh();
  d.layers.find((l) => l.id === 2).text = "11.8 토요일"; // 가장 큰 글자를 날짜로
  const r = E.checkDocument(d, { medium: "sns" });
  const n = r.results.find((x) => x.check === "keyInfoAsArt" && x.layerId === 2);
  assert.ok(n, "제목 자리의 날짜도 알려야 해요");
  assert.equal(n.role, "title");
  assert.equal(n.detail.role, "date");
  assert.equal(n.detail.asTitle, true);
  assert.match(n.metric, /가장 큰 글자라 제목으로/);
});

test("핵심 정보 알림 대상은 정책 파일에서 바꿀 수 있다", () => {
  const p = JSON.parse(JSON.stringify(P));
  p.keyInfoAsArt.roles = ["place"];
  const d = fresh();
  d.document.purpose = "art";
  const notes = E.checkDocument(d, { medium: "sns" }, p).results.filter((x) => x.check === "keyInfoAsArt");
  assert.equal(notes.length, 1);
  assert.equal(notes[0].layerId, 8);
  assert.equal(notes[0].detail.role, "place");
});

test("추천색은 반올림한 #RRGGBB 그대로 다시 검사해도 기준을 넘는다", () => {
  // 기준선(4.5:1)에 딱 붙는 경우가 많이 나오도록 무작위 글자색·배경을 많이 시험해요 (고정 난수)
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const randRgb = () => [rnd() * 255, rnd() * 255, rnd() * 255].map(Math.round);
  let checked = 0;
  for (let t = 0; t < 2000; t++) {
    const bgs = [randRgb()];
    if (t % 2) bgs.push(randRgb());
    const text = C.rgbToHex(randRgb());
    const alpha = t % 5 === 0 ? 0.6 + rnd() * 0.4 : 1;
    const target = t % 3 === 0 ? 7 : 4.5;
    const r = C.findAccessibleColor(text, bgs.map(C.luminance), target, { alpha, bgRgbs: alpha < 1 ? bgs : null });
    if (!r || !r.passes) continue;
    checked++;
    const fg = C.hexToRgb(r.hex);
    const actual = Math.min(...bgs.map((bg) => C.contrast(alpha < 1 ? C.blend(fg, bg, alpha) : fg, bg)));
    assert.ok(actual >= target, `${text} → ${r.hex}: 약속 ${r.contrast.toFixed(3)}, 실제 ${actual.toFixed(3)} < ${target}`);
    assert.ok(Math.abs(actual - r.contrast) < 1e-9, "알려준 대비가 실제 색의 대비와 같아야 해요");
  }
  assert.ok(checked > 500, String(checked));
});

test("배경 띠도 PSD에 실제로 들어가는 색(불투명도 0~255 단계, 정수 색)으로 다시 검사해도 기준을 넘는다", () => {
  // 고치기 전에는 기준선 근처에서 '통과'라고 한 띠가 다시 검사하면 0.01쯤 모자란 경우가 있었어요 (고정 난수)
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const randRgb = () => [rnd() * 255, rnd() * 255, rnd() * 255].map(Math.round);
  const stored = (plate, bg, op) => {
    const a = Math.round(op * 255) / 255;
    return plate.map((p, i) => Math.round(p * a + bg[i] * (1 - a)));
  };
  const base = fresh();
  let checked = 0;
  for (let t = 0; t < 1500; t++) {
    const d = JSON.parse(JSON.stringify(base));
    d.document.purpose = t % 2 ? "info" : "art";
    const l = d.layers.find((x) => x.id === 5);
    const bgs = [randRgb(), randRgb()];
    l.color = C.rgbToHex(randRgb());
    l.colorRuns = null;
    l.opacity = 1;
    l.background = { samples: bgs.map(C.rgbToHex), stats: { luminanceStdDev: 0 } };
    const res = find(E.checkDocument(d, { medium: "wall", viewer: t % 3 ? "general" : "low" }), 5, "contrast");
    if (!res.fix || res.fix.type !== "backplate") continue;
    checked++;
    const fg = C.hexToRgb(l.color), plate = C.hexToRgb(res.fix.color);
    const actual = Math.min(...bgs.map((bg) => C.contrast(fg, stored(plate, bg, res.fix.opacity))));
    assert.ok(actual >= res.detail.target, `${l.color} 띠 ${res.fix.color} ${res.fix.opacity}: 실제 ${actual.toFixed(3)} < ${res.detail.target}`);
    assert.ok(Math.abs(actual - res.fix.contrastAfter) < 0.006, "알려준 대비가 실제 띠 대비와 같아야 해요");
  }
  assert.ok(checked > 200, String(checked));
});

test("날짜를 소리 내어 읽기: 연도·기간·밤 시간·영어 날짜", () => {
  const cases = {
    "2026.11.8(일) 오후 3시": "2026년 11월 8일 일요일 오후 3시",
    "2026-11-08 19:00": "2026년 11월 8일 저녁 7시",
    "11/8(토) 22:00": "11월 8일 토요일 밤 10시",
    "12.24 00:30": "12월 24일 밤 12시 30분",
    "04:30 출발": "새벽 4시 30분 출발",
    "11.8(토)~11.10(월)": "11월 8일 토요일부터 11월 10일 월요일까지",
    "11.8 - 11.10": "11월 8일부터 11월 10일까지",
    "11.8~10": "11월 8일부터 10일까지",
    "19:30~21:00": "저녁 7시 30분부터 밤 9시까지",
    "Nov 8, 2026": "2026년 11월 8일",
    "7:30pm~9:00pm": "저녁 7시 30분부터 밤 9시까지",
    "1.5km 걷기": "1.5km 걷기",
    "할인 2.5%": "할인 2.5%"
  };
  for (const [from, want] of Object.entries(cases)) assert.equal(R.speakDate(from), want, from);
});

test("역할 알아보기: 제목에 든 '홀·무대·센터'는 장소가 아니고, 숫자 단위는 날짜가 아니다", () => {
  const roles = (t) => R.matchRoles(t);
  for (const t of ["홀로 서는 밤", "무대 위의 삶", "모두를 위한 무대", "센터 포워드의 하루"]) assert.ok(!roles(t).includes("place"), t);
  for (const t of ["IBK챔버홀", "롯데콘서트홀 2층", "아트센터 나비", "서울숲 야외무대", "세종문화회관 대극장"]) assert.ok(roles(t).includes("place"), t);
  for (const t of ["1.5km 걷기", "할인 2.5%", "13.40 버스"]) assert.ok(!roles(t).includes("date"), t);
  for (const t of ["2026.11.8", "2026-11-08", "Nov 8", "11/8", "11.8(토)"]) assert.ok(roles(t).includes("date"), t);
});

// 도로명 주소도 장소예요 (12/4, 7.psd '163, Seoulsiripdae-ro, Dongdaemun-gu')
test("역할 알아보기: 한글·영문 도로명 주소는 장소, 숫자 세는 말은 아니다", () => {
  const roles = (t) => R.matchRoles(t);
  for (const t of ["163, Seoulsiripdae-ro, Dongdaemun-gu, ", "Sejong-daero 175", "Teheran-ro 427", "Yeonmujang-gil 12, Seongdong-gu", "Jung-gu",
    "서울시 종로구 세종대로 175", "성수동 연무장길 12", "서울시립대로 163"]) assert.ok(roles(t).includes("place"), t);
  for (const t of ["처음으로 2027년", "새로 3곳", "새로 10가지 작품", "그 길로 2개", "무대로 3시", "Pro-gamer", "well-known", "Ko-ro", "Euro 2027"])
    assert.ok(!roles(t).includes("place"), t);
});

test("제목이 '무대 위의 삶'이어도 장소를 예술로 정했다는 알림이 나오지 않는다", () => {
  const d = fresh();
  d.layers.find((l) => l.id === 2).text = "무대 위의 삶";
  const r = E.checkDocument(d, { medium: "sns" });
  assert.equal(r.results.filter((x) => x.check === "keyInfoAsArt" && x.layerId === 2).length, 0);
});

test("문구·배경 띠·목적 추천 비율은 정책 파일에서 바꾼다 (엔진 코드에 직접 쓰지 않음)", () => {
  const p = JSON.parse(JSON.stringify(P));
  p.messages.conflict = "충돌 문구 바꿈";
  p.messages.missingRole = "{role} 없음";
  p.contrast.backplate = { colors: ["#000000"], paddingMm: 3 };
  const r = E.checkDocument(fresh(), { medium: "wall" }, p);
  assert.equal(find(r, 5, "contrast").message, "충돌 문구 바꿈");

  const noPlace = fresh();
  noPlace.layers = noPlace.layers.filter((l) => !/극장|층/.test(l.text));
  const miss = E.checkDocument(noPlace, { medium: "wall" }, p).results.find((x) => x.detail && x.detail.missingRole === "place");
  assert.equal(miss.message, "장소 없음");

  const info = fresh();
  info.document.purpose = "info";
  const plate = find(E.checkDocument(info, { medium: "wall" }, p), 5, "contrast").fix;
  assert.equal(plate.type, "backplate");
  assert.equal(plate.color, "#000000");
  assert.equal(plate.paddingMm, 3);

  // 목적 추천 비율: 0으로 하면 제목 그룹 밖의 모든 '그 외' 글자가 예술로 추천돼요
  p.purposeSuggestion.artSizeRatio = 0;
  assert.equal(find(E.checkDocument(fresh(), { medium: "wall" }, p), 11, "size").purpose, "art");
  assert.equal(find(E.checkDocument(fresh(), { medium: "wall" }), 11, "size").purpose, "info");
});

test("엔진 코드에는 안내 문구를 직접 쓰지 않는다", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "engine", "engine.js"), "utf8");
  const hits = src.split("\n").filter((line) => /(message|notice|note)\s*[:=][^;]*"[^"]*[가-힣]/.test(line));
  assert.deepEqual(hits, [], "문구는 engine/policies.js의 messages에 두세요");
});

test("영어 소문자는 x-높이로 재요: 같은 크기라도 작게 보여서 더 키우라고 해요", () => {
  const P0 = P.size;
  const measure = (text) => {
    const d = fresh();
    const l = d.layers.find((x) => x.id === 9); // 가격 글자(36px)를 바꿔 써요
    l.text = text;
    return find(E.checkDocument(d, { medium: "sns" }), 9, "size");
  };
  const lower = measure("Tickets on sale now · free entry");
  const upper = measure("TICKETS ON SALE NOW · FREE ENTRY");
  const korean = measure("R석 70,000원 · S석 50,000원 · 예매 필수");
  const mixed = measure("예매는 홈페이지에서 · online");
  assert.equal(lower.detail.glyphRatio, P0.latinLowercaseHeightRatio);
  assert.equal(upper.detail.glyphRatio, P0.glyphHeightRatio);
  assert.equal(korean.detail.glyphRatio, P0.glyphHeightRatio);
  assert.equal(mixed.detail.glyphRatio, P0.glyphHeightRatio, "한글이 더 많으면 한글 기준");
  assert.ok(Math.abs(lower.detail.glyphMm / upper.detail.glyphMm - P0.latinLowercaseHeightRatio / P0.glyphHeightRatio) < 0.01);
  assert.ok(lower.detail.recommendedPt > upper.detail.recommendedPt, `${lower.detail.recommendedPt} > ${upper.detail.recommendedPt}`);
  assert.match(lower.metric, /영어 소문자 키/);
});

test("영어·중국어·일본어 포스터도 일시·장소·가격·접근성 정보를 알아본다", () => {
  const cases = {
    date: ["Sat, Nov 8 · 7:30 PM", "SATURDAY 8 NOVEMBER", "Doors 7pm", "11月8日(土) 19:30", "2026年11月8日", "11月8日 星期六", "周六 晚上7点半"],
    place: ["Seoul Arts Center, Opera Theater", "Lotte Concert Hall 3F", "Venue: Blue Square", "Museum of Modern Art", "東京文化会館 大ホール", "上海大剧院", "3階 ギャラリー"],
    price: ["Tickets $25 / Students $15", "Free entry", "KRW 70,000", "€20", "一般 3,000円", "票价 ¥180", "入場無料"],
    access: ["Audio description · Sign language", "Wheelchair accessible", "Captions available", "手話通訳あり", "車いす席", "口述影像 · 手语翻译", "无障碍座位"]
  };
  for (const [role, list] of Object.entries(cases)) for (const t of list) assert.ok(R.matchRoles(t).includes(role), `${role}: ${t}`);
  // 제목에 흔한 말은 장소·가격·접근성으로 보지 않아요
  for (const t of ["The Rite of Spring", "Free Spirit", "Stage Fright", "Hall of Fame", "Center of the World", "春の祭典", "中心思想"])
    assert.deepEqual(R.matchRoles(t).filter((r) => r !== "date"), [], t);
});

test("중국어·일본어 날짜도 소리 내어 읽기 좋게 바꾼다", () => {
  const cases = {
    "11月8日(土) 19:30": "11월 8일 토요일 저녁 7시 30분",
    "2026年11月8日": "2026년 11월 8일",
    "11月8日 星期六": "11월 8일 토요일",
    "周六 晚上7点半": "토요일 저녁 7시 30분",
    "土曜日 午後2時": "토요일 오후 2시",
    "Saturday 8 November 2026": "토요일 2026년 11월 8일"
  };
  for (const [from, want] of Object.entries(cases)) assert.equal(R.speakDate(from), want, from);
});

test("영어 포스터: 역할을 알아봐서 일시·장소는 정보 전달로 추천하고, 대체텍스트에 넣는다", () => {
  const d = fresh();
  const texts = { 6: "Sat, Nov 8 · 7:30 PM", 8: "Seoul Arts Center, Opera Theater", 9: "Tickets $50 · Students $30", 10: "Audio description · Sign language · Wheelchair seats" };
  d.layers.forEach((l) => { if (texts[l.id]) l.text = texts[l.id]; });
  const r = E.checkDocument(d, { medium: "sns" });
  assert.deepEqual([6, 8, 9, 10].map((id) => r.roles[id]), ["date", "place", "price", "access"]);
  for (const id of [6, 8, 9, 10]) assert.equal(find(r, id, "size").purpose, "info");
  assert.ok(!r.results.some((x) => x.detail && x.detail.missingRole), "핵심 정보 누락이 없어야 해요");
  assert.match(r.altTextDraft, /11월 8일/);
  assert.match(r.altTextDraft, /Seoul Arts Center/);
});

// ---------------------------------------------------------------- 11/26 Pride 포스터: 같은 크기 글자가 여럿일 때 제목 고르기
test("가장 큰 글자가 여럿이면 날짜·숫자가 아닌 글자를 제목으로 (FOREVER PROUD · 01 · 06 · 10AM_08PM)", () => {
  const L = (id, text, top) => ({ id, text, sizePt: 156, visible: true, bounds: { left: 0, top, right: 100, bottom: top + 50 } });
  const layers = [L(1, "06", 3630), L(2, "forever\nproud", 149), L(3, "10am_08pm", 4342), L(4, "01", 3630),
    { id: 5, text: "Pride4ever.com", sizePt: 32, visible: true, bounds: { left: 0, top: 1326, right: 100, bottom: 1450 } }];
  const r = R.classify(layers);
  assert.equal(r[2].role, "title");
  assert.equal(r[1].role, "other");
  assert.equal(r[3].role, "date");
  // 글자가 있는 후보가 둘이면 글자가 많은 쪽, 같으면 위에 있는 쪽
  const two = R.classify([L(1, "ART", 500), L(2, "SPRING", 900)]);
  assert.equal(two[2].role, "title");
  const top = R.classify([L(1, "ABC", 900), L(2, "DEF", 100)]);
  assert.equal(top[2].role, "title");
  // 하나만 가장 크면 예전처럼 (날짜여도 제목)
  const one = R.classify([Object.assign(L(1, "11.8(토)", 0), { sizePt: 200 }), L(2, "봄 음악회", 100)]);
  assert.equal(one[1].role, "title");
});

test("제목–본문 비교에서 제목만큼 큰 숫자·날짜는 빼요", () => {
  const d = fresh();
  const t = d.layers.reduce((a, b) => ((b.sizePt || 0) > (a.sizePt || 0) ? b : a));
  // 제목과 같은 크기의 날짜 두 개를 더해요 (본문 중간값을 끌어올리던 경우)
  const extra = [900, 901].map((id, i) => Object.assign(JSON.parse(JSON.stringify(t)), { id, key: "x" + id, text: i ? "06" : "01", bounds: Object.assign({}, t.bounds, { top: t.bounds.top + 2000 + i, bottom: t.bounds.bottom + 2000 + i }) }));
  d.layers.push(...extra);
  const r = E.checkDocument(d, { medium: "flyer" });
  const h = r.results.find((x) => x.check === "hierarchy" && x.detail && x.detail.titleRatio != null);
  assert.equal(h.layerId, t.id, "글자가 있는 원래 제목");
  assert.ok(h.detail.titleRatio >= 1.5, String(h.detail.titleRatio));
});

test("maxScaleInside: 기준점을 중심으로 키울 때 포스터 밖으로 안 나가는 배율", () => {
  const doc = { document: { widthPx: 3508, heightPx: 4961 } };
  // Pride 포스터 '06': 가운데 정렬, 기준점 x 3067
  const l06 = { bounds: { left: 2761, top: 3630, right: 3383, bottom: 4080 }, origin: { x: 3067, y: 4071 } };
  const f = E.maxScaleInside(l06, doc, 0);
  assert.ok(Math.abs(f - (3508 - 3067) / (3383 - 3067)) < 1e-9);
  assert.ok(f < 1.5, "1.5배로 키우면 밖으로 나가요");
  assert.ok(E.maxScaleInside(l06, doc, 70) < f, "여백을 두면 더 작게");
});
