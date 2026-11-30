/*
 * pdf-extract.js — PDF(·AI) 포스터를 'PSD처럼' 바꿔요. (브라우저 전용, pdf.js 필요)
 *
 * 11/30 인터뷰: 인디자인·일러스트레이터·피그마를 쓰는 사람도 PSD로 바꾸지 않고 검수받을 수 있게.
 *   세 프로그램 모두 PDF로 내보낼 수 있고, 일러스트레이터 .ai 파일은 보통 'PDF 호환'으로 저장돼 그대로 열려요.
 *
 * 어떻게:
 *   1. 첫 쪽을 그림으로 그려요 (긴 변 약 2200px) → 합성 이미지
 *   2. pdf.js 의 글자 정보(글·위치·크기·글꼴)를 줄 단위로 모아요
 *   3. 줄마다: 둘레 픽셀로 배경색을, 줄 안에서 배경과 가장 다른 색으로 글자색을 재고,
 *      '배경과 얼마나 다른가'로 글자 모양(알파)을 만들어 글자 레이어로 써요
 *   4. 배경 레이어는 글자 자리를 배경색으로 메워요 (고친 글자를 다시 그릴 때 원래 글자가 비치지 않게)
 *   돌려주는 값은 ag-psd 가 읽은 PSD와 같은 모양이라, 검사·고친 모습 미리보기를 그대로 써요.
 *
 * 한계 (화면에 알려요):
 *   - 글자를 윤곽선(아웃라인)으로 바꾼 PDF는 글자가 없어서 검사할 수 없어요
 *   - 한 줄 안에서 색만 다른 강조(예: 빨간 '매진')는 한 색으로 읽어요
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

    // ---- 글자 조각 → 줄
    var lines = [], cur = null, rotated = 0;
    function flush() { if (cur && cur.text.trim()) lines.push(cur); cur = null; }
    tc.items.forEach(function (it) {
      if (!it || typeof it.str !== "string") return;
      var t = pdfjsLib.Util.transform(vp.transform, it.transform);
      var fh = Math.hypot(t[2], t[3]);
      if (!fh) { if (it.hasEOL) flush(); return; }
      if (Math.abs(t[1]) > fh * 0.05 || Math.abs(t[2]) > fh * 0.05) { rotated++; if (it.hasEOL) flush(); return; } // 기울어진 글은 빼요
      var st = (tc.styles && tc.styles[it.fontName]) || {};
      var asc = st.ascent || 0.85, desc = st.descent != null ? st.descent : -0.2;
      var x = t[4], y = t[5], w = it.width * s;
      var box = { left: x, right: x + w, top: y - fh * asc, bottom: y - fh * desc };
      // 같은 줄: 기준선이 거의 같고, 사이가 글자 크기만큼보다 가깝고, 크기가 비슷할 때만 (이름표 '일시'와 값처럼 떨어진 글은 따로)
      var join = cur && Math.abs(cur.baseline - y) < fh * 0.4 && x - cur.box.right < fh * 1.2 && Math.abs(cur.size - fh) < fh * 0.2;
      if (!join) {
        flush();
        cur = { text: "", box: box, baseline: y, size: fh, fontName: it.fontName, family: st.fontFamily || "" };
      } else {
        if (it.str && x - cur.box.right > fh * 0.18 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += " ";
        cur.box.left = Math.min(cur.box.left, box.left); cur.box.right = Math.max(cur.box.right, box.right);
        cur.box.top = Math.min(cur.box.top, box.top); cur.box.bottom = Math.max(cur.box.bottom, box.bottom);
      }
      cur.text += it.str;
      if (it.hasEOL) flush();
    });
    flush();
    if (rotated) warnings.push("기울어지거나 세로로 쓴 글자 " + rotated + "조각은 검사에서 뺐어요.");

    // ---- 줄마다 글자 레이어 (글자 모양 = 배경과 얼마나 다른가)
    var bg = new ImageData(new Uint8ClampedArray(full.data), W, H);
    var children = [{ id: 1, name: "배경 (PDF)", left: 0, top: 0, right: W, bottom: H, imageData: bg }];
    var id = 2;
    lines.forEach(function (ln) {
      var b = {
        left: Math.max(0, Math.floor(ln.box.left) - 2), top: Math.max(0, Math.floor(ln.box.top) - 2),
        right: Math.min(W, Math.ceil(ln.box.right) + 2), bottom: Math.min(H, Math.ceil(ln.box.bottom) + 2)
      };
      var bw = b.right - b.left, bh = b.bottom - b.top;
      if (bw < 2 || bh < 2) return;
      var back = ringColor(full, b), d = full.data, far = 0, ds = new Float32Array(bw * bh);
      for (var y = 0; y < bh; y++) for (var x = 0; x < bw; x++) {
        var i = ((b.top + y) * W + b.left + x) * 4, v = dist(d, i, back);
        ds[y * bw + x] = v; if (v > far) far = v;
      }
      if (far < 24) return; // 배경과 거의 같은 색: 보이지 않는 글자
      // 글자색: 배경과 가장 다른 픽셀들(상위)의 가운데 값
      var R = [], G = [], B = [];
      for (var k = 0; k < ds.length; k++) if (ds[k] >= far * 0.75) {
        var ii = ((b.top + ((k / bw) | 0)) * W + b.left + (k % bw)) * 4; R.push(d[ii]); G.push(d[ii + 1]); B.push(d[ii + 2]);
      }
      var fg = [med(R), med(G), med(B)];
      var full2 = Math.max(24, dist(fg, 0, back));
      var img = new ImageData(bw, bh), o = img.data, bd = bg.data;
      for (var q = 0; q < ds.length; q++) {
        var a = Math.max(0, Math.min(1, (ds[q] - full2 * 0.15) / (full2 * 0.7)));
        if (a <= 0) continue;
        o[q * 4] = fg[0]; o[q * 4 + 1] = fg[1]; o[q * 4 + 2] = fg[2]; o[q * 4 + 3] = Math.round(a * 255);
        var bi = ((b.top + ((q / bw) | 0)) * W + b.left + (q % bw)) * 4; // 배경에서는 글자 자리를 배경색으로
        bd[bi] = back[0]; bd[bi + 1] = back[1]; bd[bi + 2] = back[2];
      }
      var fontName = ln.family;
      try { var f = page.commonObjs.get(ln.fontName); if (f && f.name) fontName = String(f.name).replace(/^[A-Z]{6}\+/, ""); } catch (e) { /* 글꼴 이름을 몰라도 괜찮아요 */ }
      var text = ln.text.replace(/\s+/g, " ").trim();
      children.push({
        id: id++, name: text.slice(0, 40), left: b.left, top: b.top, right: b.right, bottom: b.bottom, imageData: img,
        text: {
          text: text,
          transform: [1, 0, 0, 1, Math.round(ln.box.left), Math.round(ln.baseline)],
          style: { fontSize: Math.round(ln.size * 10) / 10, fillColor: { r: fg[0], g: fg[1], b: fg[2] }, font: { name: fontName || "PDF" }, fauxBold: false }
        }
      });
    });
    if (children.length === 1) {
      throw new Error("PDF에서 글자를 찾지 못했어요. 글자를 윤곽선(아웃라인)으로 바꾸지 않고, 글자가 살아 있는 PDF로 내보내 주세요.");
    }
    warnings.push("PDF에서 읽었어요: 줄마다 글자색·배경을 그림에서 재요. 한 줄 안에서 색만 다른 강조는 한 색으로 읽고, 고친 모습은 근사치예요. 고치는 건 원래 프로그램에서 해 주세요.");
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

  return { toPsd: toPsd, isPdf: isPdf };
});
