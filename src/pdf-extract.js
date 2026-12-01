/*
 * pdf-extract.js — PDF(·AI) 포스터를 'PSD처럼' 바꿔요. (브라우저 전용, pdf.js 필요)
 *
 * 11/30 인터뷰: 인디자인·일러스트레이터·피그마를 쓰는 사람도 PSD로 바꾸지 않고 검수받을 수 있게.
 *   세 프로그램 모두 PDF로 내보낼 수 있고, 일러스트레이터 .ai 파일은 보통 'PDF 호환'으로 저장돼 그대로 열려요.
 *
 * 어떻게:
 *   1. 첫 쪽을 그림으로 그려요 (긴 변 약 2200px) → 합성 이미지
 *   2. pdf.js 의 글자 정보(글·위치·크기·글꼴)를 줄 단위로 모으고, 바로 아래 이어지는 같은 모양 줄은 한 문단으로 합쳐요
 *      (빈칸 조각은 줄 길이에 넣지 않아요: '접근성 ……… 문자통역'이 한 줄로 붙지 않게)
 *   3. 문단마다: 둘레 픽셀로 배경색을, 조각마다 배경과 가장 다른 색으로 글자색을 재고(색이 다르면 구간을 나눠요),
 *      '배경과 얼마나 다른가'로 글자 모양(알파)을 만들어 글자 레이어로 써요. 레이어 상자는 실제 글자 픽셀 범위예요
 *   4. 배경 레이어는 글자 자리를 배경색으로 메워요 (고친 글자를 다시 그릴 때 원래 글자가 비치지 않게)
 *   돌려주는 값은 ag-psd 가 읽은 PSD와 같은 모양이라, 검사·고친 모습 미리보기를 그대로 써요.
 *
 * 한계 (화면에 알려요):
 *   - 글자를 윤곽선(아웃라인)으로 바꾼 PDF는 글자가 없어서 검사할 수 없어요
 *   - 한 조각 안에서 색이 바뀌는 강조는 한 색으로 읽어요 (프로그램이 색마다 조각을 나누면 따로 읽어요)
 *   - 자간·레이어 효과(외곽선·그림자)는 PDF에 정보가 없어서 검사하지 않아요. 굵기는 글꼴 이름으로만 짐작해요
 *
 * PSD와 비교 (12/1, sample-noki.pdf ↔ .psd): 글자 11개·대체텍스트 초안·대비·크기 판정이 같아요.
 *   남은 차이는 샘플 PDF를 맑은 고딕(보통·굵게)으로 만들어서 생긴 것(얇은 글꼴 경고 없음)과 두 줄 글의 줄 간격뿐이에요
 *   - 그림 위 글자는 배경을 메운 자리가 단색으로 보일 수 있어요 (미리보기 근사치)
 *   - 고친 파일은 원래 프로그램에서 직접 고쳐야 해요 (PDF를 고쳐 주지는 않아요)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PdfExtract = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MAX_SIDE = 2200;

  function lib() {
    var g = typeof self !== "undefined" ? self : this;
    if (!g.pdfjsLib) throw new Error("PDF를 읽는 도구(pdf.js)를 불러오지 못했어요.");
    return g.pdfjsLib;
  }
  function isPdf(bytes) {
    // '%PDF' 로 시작하면 PDF예요 (.ai 도 PDF 호환이면 이렇게 시작해요)
    var head = String.fromCharCode.apply(null, Array.prototype.slice.call(bytes, 0, 1024));
    return head.indexOf("%PDF") >= 0;
  }
  function med(a) { if (!a.length) return 0; a.sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }
  function dist(d, i, c) { var r = d[i] - c[0], g = d[i + 1] - c[1], b = d[i + 2] - c[2]; return Math.sqrt(r * r + g * g + b * b); }

  // 줄 둘레(바깥 2~4px)의 픽셀로 배경색
  function ringColor(img, box) {
    var W = img.width, H = img.height, d = img.data, R = [], G = [], B = [];
    for (var y = box.top - 4; y <= box.bottom + 4; y++) {
      if (y < 0 || y >= H) continue;
      for (var x = box.left - 4; x <= box.right + 4; x++) {
        if (x < 0 || x >= W) continue;
        var inside = x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 1 && y <= box.bottom + 1;
        if (inside) continue;
        var i = (y * W + x) * 4; R.push(d[i]); G.push(d[i + 1]); B.push(d[i + 2]);
      }
    }
    return [med(R), med(G), med(B)];
  }

  function newImage(w, h, data) {
    if (typeof ImageData !== "undefined") return data ? new ImageData(data, w, h) : new ImageData(w, h);
    return { width: w, height: h, data: data || new Uint8ClampedArray(w * h * 4) };
  }

  // 글자 조각 → 줄. 조각: { str, x, y(기준선), w, fh(글자 크기), asc, desc, eol, font, family } (그림 좌표, px)
  //   - 빈칸만 있는 조각은 줄 길이에 넣지 않아요: pdf.js 가 이름표와 내용 사이 빈 곳을 ' ' 한 조각으로 채워서
  //     '접근성 ……… 문자통역'이 한 줄로 붙고 상자가 넓어졌어요 (12/1, 노키 PDF)
  //   - 같은 줄: 기준선이 거의 같고, 사이가 글자 크기만큼보다 가깝고, 크기가 비슷할 때만
  //   - 조각마다 글자 범위(runs)를 남겨서 색만 다른 강조(빨간 '매진')를 따로 재요
  function groupLines(frags) {
    var lines = [], cur = null, gap = false;
    function flush() { if (cur && cur.text.trim()) lines.push(cur); cur = null; gap = false; }
    frags.forEach(function (it) {
      if (!it.str || !it.str.trim() || !it.fh) { if (cur && it.str) gap = true; if (it.eol) flush(); return; }
      var asc = it.asc || 0.85, desc = it.desc != null ? it.desc : -0.2, fh = it.fh;
      var box = { left: it.x, right: it.x + it.w, top: it.y - fh * asc, bottom: it.y - fh * desc };
      var join = cur && Math.abs(cur.baseline - it.y) < fh * 0.4 && it.x - cur.box.right < fh * 1.2 && Math.abs(cur.size - fh) < fh * 0.2;
      if (!join) {
        flush();
        cur = { text: "", box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom }, baseline: it.y, size: fh, font: it.font, family: it.family, runs: [] };
      } else {
        if ((gap || it.x - cur.box.right > fh * 0.18) && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += " ";
        cur.box.left = Math.min(cur.box.left, box.left); cur.box.right = Math.max(cur.box.right, box.right);
        cur.box.top = Math.min(cur.box.top, box.top); cur.box.bottom = Math.max(cur.box.bottom, box.bottom);
      }
      gap = false;
      cur.runs.push({ start: cur.text.length, length: it.str.length, box: box, baseline: it.y, size: fh });
      cur.text += it.str;
      if (it.eol) flush();
    });
    flush();
    return lines;
  }

  // 줄 → 문단: 바로 이어 나온 줄이 왼쪽 끝·크기·글꼴이 같고 바로 아래(기준선 사이가 글자 크기의 1.8배 안)면
  //   한 글자 레이어로 합쳐요 (포토샵에서 한 레이어에 여러 줄로 쓴 것처럼). 줄 간격도 이 사이로 재요
  function mergeParagraphs(lines) {
    var out = [];
    lines.forEach(function (ln) {
      var p = out[out.length - 1];
      var step = p ? ln.baseline - p.lastBaseline : 0;
      if (p && p.font === ln.font && Math.abs(p.size - ln.size) <= p.size * 0.1 && Math.abs(p.lastLeft - ln.box.left) <= p.size * 0.5 &&
          step > p.size * 0.8 && step <= p.size * 1.8) {
        var off = p.text.length + 1;
        p.text += "\n" + ln.text;
        ln.runs.forEach(function (r) { p.runs.push({ start: r.start + off, length: r.length, box: r.box, baseline: r.baseline, size: r.size }); });
        p.box.left = Math.min(p.box.left, ln.box.left); p.box.right = Math.max(p.box.right, ln.box.right);
        p.box.bottom = Math.max(p.box.bottom, ln.box.bottom);
        p.steps.push(step); p.lastBaseline = ln.baseline; p.lastLeft = ln.box.left;
        return;
      }
      out.push({ text: ln.text, box: { left: ln.box.left, right: ln.box.right, top: ln.box.top, bottom: ln.box.bottom }, baseline: ln.baseline,
        size: ln.size, font: ln.font, family: ln.family, runs: ln.runs.slice(), steps: [], lastBaseline: ln.baseline, lastLeft: ln.box.left });
    });
    return out;
  }

  // 상자 안에서 배경과 가장 다른 픽셀들(상위 25%)의 가운데 값 = 글자색. 배경과 거의 같으면 null
  function inkColor(img, b, back) {
    var W = img.width, d = img.data, far = 0, x, y, i, v;
    for (y = b.top; y < b.bottom; y++) for (x = b.left; x < b.right; x++) { v = dist(d, (y * W + x) * 4, back); if (v > far) far = v; }
    if (far < 24) return null;
    var R = [], G = [], B = [];
    for (y = b.top; y < b.bottom; y++) for (x = b.left; x < b.right; x++) {
      i = (y * W + x) * 4;
      if (dist(d, i, back) >= far * 0.75) { R.push(d[i]); G.push(d[i + 1]); B.push(d[i + 2]); }
    }
    return [med(R), med(G), med(B)];
  }

  function clip(box, W, H, pad) {
    return { left: Math.max(0, Math.floor(box.left) - pad), top: Math.max(0, Math.floor(box.top) - pad),
      right: Math.min(W, Math.ceil(box.right) + pad), bottom: Math.min(H, Math.ceil(box.bottom) + pad) };
  }

  // 문단 하나 → ag-psd 글자 레이어 모양. 배경(bg)의 글자 자리는 배경색으로 메워요
  //   - 조각마다 글자색을 재서, 색이 다르면 styleRuns 로 나눠요 (PSD처럼 '글자색 2가지'·'색만 다른 강조'를 검사)
  //   - 레이어 상자는 글꼴 상자가 아니라 실제 글자 픽셀 범위로 줄여요 (PSD 레이어 경계와 같게: 겹침·간격 검사)
  // 글자 몸통이 있는 띠 (기준선 위 0.9배 ~ 아래 0.15배). 글꼴 상자는 위아래로 넉넉해서 옆 줄 글자가 들어와요
  function cores(pa) {
    return pa.runs.map(function (r) {
      return { left: r.box.left, right: r.box.right, top: r.baseline - r.size * 0.9, bottom: r.baseline + r.size * 0.15, baseline: r.baseline };
    });
  }
  // 픽셀을 품은 띠 중 기준선이 가장 가까운 거리 (없으면 Infinity). 글자 몸통은 대부분 기준선 위라
  //   기준선 아래(내림 획 자리)는 4배로 쳐요: 큰 제목의 아래 여백과 부제 윗부분이 겹치면 부제 쪽으로
  function near(list, x, y) {
    var best = Infinity;
    for (var k = 0; k < list.length; k++) {
      var c = list[k];
      if (x >= c.left && x < c.right && y >= c.top && y < c.bottom) best = Math.min(best, y <= c.baseline ? c.baseline - y : (y - c.baseline) * 4);
    }
    return best;
  }

  // others: 다른 문단의 몸통 띠 — 상자가 겹쳐도 그 글자 픽셀은 이 레이어에 넣지 않아요 (큰 제목 아래 부제처럼)
  function textLayer(full, bg, pa, W, H, others) {
    others = others || [];
    var mine = cores(pa);
    var b = clip(pa.box, W, H, 2);
    var bw = b.right - b.left, bh = b.bottom - b.top;
    if (bw < 2 || bh < 2) return null;
    var back = ringColor(full, b);
    var main = inkColor(full, b, back);
    if (!main) return null; // 배경과 거의 같은 색: 보이지 않는 글자
    var runs = pa.runs.map(function (r) {
      var rb = clip(r.box, W, H, 1);
      var c = rb.right - rb.left > 1 && rb.bottom - rb.top > 1 ? inkColor(full, rb, back) : null;
      return { start: r.start, length: r.length, box: rb, fg: c || main };
    });
    // 비슷한 색(거리 40 미만)은 한 색으로
    var colors = [];
    runs.forEach(function (r) {
      var same = colors.filter(function (c) { return dist(c, 0, r.fg) < 40; })[0];
      if (same) r.fg = same; else colors.push(r.fg);
    });
    var longest = runs.slice().sort(function (a, c) { return c.length - a.length; })[0];
    var base = colors.length > 1 && longest ? longest.fg : main;
    var d = full.data, bd = bg.data, img = newImage(bw, bh), o = img.data;
    var minX = bw, minY = bh, maxX = -1, maxY = -1;
    for (var y = 0; y < bh; y++) for (var x = 0; x < bw; x++) {
      var gx = b.left + x, gy = b.top + y, fg = base;
      if (others.length) { var o2 = near(others, gx, gy); if (o2 < Infinity && o2 < near(mine, gx, gy)) continue; } // 두 띠가 겹치면 기준선이 가까운 쪽
      if (colors.length > 1) for (var k = 0; k < runs.length; k++) {
        var rb = runs[k].box;
        if (gx >= rb.left && gx < rb.right && gy >= rb.top && gy < rb.bottom) { fg = runs[k].fg; break; }
      }
      var full2 = Math.max(24, dist(fg, 0, back));
      var i = (gy * W + gx) * 4, a = Math.max(0, Math.min(1, (dist(d, i, back) - full2 * 0.15) / (full2 * 0.7)));
      if (a <= 0) continue;
      var q = (y * bw + x) * 4;
      o[q] = fg[0]; o[q + 1] = fg[1]; o[q + 2] = fg[2]; o[q + 3] = Math.round(a * 255);
      bd[i] = back[0]; bd[i + 1] = back[1]; bd[i + 2] = back[2];
      if (a >= 0.5) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    if (maxX < 0) return null;
    var crop = cropImage(img, minX, minY, maxX + 1, maxY + 1);
    var leading = pa.steps.length ? pa.steps.reduce(function (t, v) { return t + v; }, 0) / pa.steps.length : null;
    var style = { fontSize: Math.round(pa.size * 10) / 10, fillColor: { r: base[0], g: base[1], b: base[2] }, fauxBold: false };
    if (leading) { style.leading = Math.round(leading * 10) / 10; style.autoLeading = false; }
    // 글은 조각을 이은 그대로 (빈칸·줄바꿈은 groupLines·mergeParagraphs 가 하나씩만 넣어요). 구간 = 다음 조각 앞까지
    var text = pa.text;
    var styleRuns = colors.length > 1 ? runs.map(function (r, n) {
      var st = {}; for (var k2 in style) st[k2] = style[k2];
      st.fillColor = { r: r.fg[0], g: r.fg[1], b: r.fg[2] };
      var end = n + 1 < runs.length ? runs[n + 1].start : text.length;
      return { length: end - (n ? r.start : 0), style: st };
    }) : [];
    return {
      name: text.replace(/\n/g, " ").slice(0, 40), left: b.left + minX, top: b.top + minY, right: b.left + maxX + 1, bottom: b.top + maxY + 1, imageData: crop,
      text: { text: text, transform: [1, 0, 0, 1, Math.round(pa.box.left), Math.round(pa.baseline)], style: style, styleRuns: styleRuns }
    };
  }

  function cropImage(img, x0, y0, x1, y1) {
    var w = x1 - x0, h = y1 - y0, out = newImage(w, h), s = img.data, o = out.data;
    for (var y = 0; y < h; y++) {
      var from = ((y0 + y) * img.width + x0) * 4;
      o.set(s.subarray(from, from + w * 4), y * w * 4);
    }
    return out;
  }

  async function toPsd(buffer, opts) {
    opts = opts || {};
    var pdfjsLib = lib();
    var bytes = new Uint8Array(buffer);
    if (!isPdf(bytes)) throw new Error("PDF 형식이 아니에요. 일러스트레이터 파일은 저장할 때 'PDF 호환 파일 만들기'를 켜 주세요.");
    var pdf = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    var page = await pdf.getPage(1);
    var base = page.getViewport({ scale: 1 });
    var s = Math.min(4, MAX_SIDE / Math.max(base.width, base.height));
    var vp = page.getViewport({ scale: s });
    var W = Math.round(vp.width), H = Math.round(vp.height);
    var canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
    // intent "print": 화면용(display)은 애니메이션 프레임을 기다려서, 탭이 뒤에 있으면 멈춰요
    await page.render({ canvasContext: ctx, viewport: vp, intent: "print" }).promise;
    var full = ctx.getImageData(0, 0, W, H);
    var tc = await page.getTextContent();
    var warnings = [];
    if (pdf.numPages > 1) warnings.push("PDF가 " + pdf.numPages + "쪽이에요. 첫 쪽만 검사해요.");

    // ---- 글자 조각 → 줄 → 문단
    var frags = [], rotated = 0;
    tc.items.forEach(function (it) {
      if (!it || typeof it.str !== "string") return;
      var t = pdfjsLib.Util.transform(vp.transform, it.transform);
      var fh = Math.hypot(t[2], t[3]);
      if (fh && (Math.abs(t[1]) > fh * 0.05 || Math.abs(t[2]) > fh * 0.05)) { rotated++; frags.push({ str: "", eol: it.hasEOL }); return; } // 기울어진 글은 빼요
      var st = (tc.styles && tc.styles[it.fontName]) || {};
      frags.push({ str: it.str, x: t[4], y: t[5], w: it.width * s, fh: fh, asc: st.ascent, desc: st.descent, eol: it.hasEOL, font: it.fontName, family: st.fontFamily || "" });
    });
    var paras = mergeParagraphs(groupLines(frags));
    if (rotated) warnings.push("기울어지거나 세로로 쓴 글자 " + rotated + "조각은 검사에서 뺐어요.");

    // ---- 문단마다 글자 레이어 (글자 모양 = 배경과 얼마나 다른가)
    var bg = newImage(W, H, new Uint8ClampedArray(full.data));
    var children = [{ id: 1, name: "배경", left: 0, top: 0, right: W, bottom: H, imageData: bg }];
    var id = 2;
    var coreList = paras.map(cores);
    paras.forEach(function (pa, n) {
      var others = [];
      coreList.forEach(function (c, m) { if (m !== n) others = others.concat(c); });
      var layer = textLayer(full, bg, pa, W, H, others);
      if (!layer) return;
      var fontName = pa.family;
      try { var f = page.commonObjs.get(pa.font); if (f && f.name) fontName = String(f.name).replace(/^[A-Z]{6}\+/, ""); } catch (e) { /* 글꼴 이름을 몰라도 괜찮아요 */ }
      layer.id = id++;
      layer.text.style.font = { name: fontName || "PDF" };
      layer.text.styleRuns.forEach(function (r) { r.style.font = layer.text.style.font; });
      children.push(layer);
    });
    if (children.length === 1) {
      throw new Error("PDF에서 글자를 찾지 못했어요. 글자를 윤곽선(아웃라인)으로 바꾸지 않고, 글자가 살아 있는 PDF로 내보내 주세요.");
    }
    warnings.push("PDF에서 읽었어요: 글자색·배경은 그림에서 재요. 자간·레이어 효과는 PDF에 없어서 검사하지 않고, 고친 모습은 근사치예요. 고치는 건 원래 프로그램에서 해 주세요.");
    var ppi = Math.round(72 * s * 100) / 100;
    return {
      psd: {
        width: W, height: H, colorMode: 3, bitsPerChannel: 8,
        imageData: full,
        imageResources: { resolutionInfo: { horizontalResolution: ppi, horizontalResolutionUnit: "PPI", widthUnit: "Inches", verticalResolution: ppi, verticalResolutionUnit: "PPI", heightUnit: "Inches" } },
        children: children
      },
      warnings: warnings,
      pages: pdf.numPages
    };
  }

  return { toPsd: toPsd, isPdf: isPdf, groupLines: groupLines, mergeParagraphs: mergeParagraphs, textLayer: textLayer, cores: cores };
});
