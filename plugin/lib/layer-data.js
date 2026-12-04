/*
 * layer-data.js — 포토샵 연동(기술 A)이 검사 엔진(기술 B)에 넘기는 데이터를 만드는 공용 코드
 *
 * 같은 파일을 세 곳에서 씁니다.
 *   - 포토샵 플러그인(UXP): require("./lib/layer-data.js")
 *   - Node 변환기:          require("../plugin/lib/layer-data.js")
 *   - 브라우저 변환기:      <script src="...layer-data.js"> → window.LayerData
 * 그래서 포토샵에서 뽑든 PSD 파일에서 뽑든 결과 형식이 똑같습니다.
 * 형식 설명은 docs/layer-data.md 를 보세요.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LayerData = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SCHEMA_VERSION = "0.9";
  var MM_PER_INCH = 25.4;

  function round(n, digits) {
    if (n == null || !isFinite(n)) return null;
    var f = Math.pow(10, digits == null ? 2 : digits);
    return Math.round(n * f) / f;
  }

  function clamp255(v) {
    return Math.max(0, Math.min(255, Math.round(v)));
  }

  function toHex(r, g, b) {
    return (
      "#" +
      [r, g, b]
        .map(function (v) {
          var s = clamp255(v).toString(16).toUpperCase();
          return s.length === 1 ? "0" + s : s;
        })
        .join("")
    );
  }

  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
    if (!m) return null;
    return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
  }

  // WCAG 2.x 상대 휘도 (0~1)
  function relativeLuminance(r, g, b) {
    function ch(v) {
      v = v / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  }

  /*
   * CMYK ↔ RGB 변환 (인쇄용 포스터 대응)
   * 포토샵 기본 CMYK 프로필(U.S. Web Coated SWOP v2)을 근사한 다항식이에요. ag-psd 가 픽셀을 변환할 때
   * 쓰는 것과 같은 식이라, 글자색과 배경 픽셀이 같은 기준으로 RGB가 돼요.
   * 계수 출처: pdf.js (DeviceCmykCS, https://github.com/mozilla/pdf.js), Copyright 2012 Mozilla Foundation,
   * Apache License 2.0
   * 문서마다 실제 CMYK 프로필이 다를 수 있어서 결과는 '근사치'예요.
   */
  // c, m, y, k: 잉크 양 0~1  →  { r, g, b } 0~255
  function cmykToRgb(c, m, y, k) {
    var o = cmykToRgbRaw(c, m, y, k);
    return { r: clamp255(o[0]), g: clamp255(o[1]), b: clamp255(o[2]) };
  }

  // 반올림·자르기 전 값 (역변환 계산용)
  function cmykToRgbRaw(c, m, y, k) {
    var r = 255 +
      c * (-4.387332384609988 * c + 54.48615194189176 * m + 18.82290502165302 * y + 212.25662451639585 * k - 285.2331026137004) +
      m * (1.7149763477362134 * m - 5.6096736904047315 * y - 17.873870861415444 * k - 5.497006427196366) +
      y * (-2.5217340131683033 * y - 21.248923337353073 * k + 17.5119270841813) +
      k * (-21.86122147463605 * k - 189.48180835922747);
    var g = 255 +
      c * (8.841041422036149 * c + 60.118027045597366 * m + 6.871425592049007 * y + 31.159100130055922 * k - 79.2970844816548) +
      m * (-15.310361306967817 * m + 17.575251261109482 * y + 131.35250912493976 * k - 190.9453302588951) +
      y * (4.444339102852739 * y + 9.8632861493405 * k - 24.86741582555878) +
      k * (-20.737325471181034 * k - 187.80453709719578);
    var b = 255 +
      c * (0.8842522430003296 * c + 8.078677503112928 * m + 30.89978309703729 * y - 0.23883238689178934 * k - 14.183576799673286) +
      m * (10.49593273432072 * m + 63.02378494754052 * y + 50.606957656360734 * k - 112.23884253719248) +
      y * (0.03296041114873217 * y + 115.60384449646641 * k - 193.58209356861505) +
      k * (-22.33816807309886 * k - 180.12613974708367);
    return [r, g, b];
  }

  // RGB(0~255) → CMYK 잉크(0~1). cmykToRgb 의 역함수를 숫자로 풀어요 (가우스-뉴턴).
  // 표현할 수 없는 색(인쇄 색 영역 밖)은 가장 가까운 색으로 맞추고 error 를 돌려줘요.
  function rgbToCmyk(r, g, b) {
    function f(x, k) {
      var c = cmykToRgbRaw(x[0], x[1], x[2], k);
      return [c[0] - r, c[1] - g, c[2] - b];
    }
    function sq(e) { return e[0] * e[0] + e[1] * e[1] + e[2] * e[2]; }
    function solve(k) {
      var x = [0.3, 0.3, 0.3];
      for (var it = 0; it < 30; it++) {
        var e = f(x, k);
        var J = [[], [], []], h = 1e-4;
        for (var j = 0; j < 3; j++) {
          var x2 = x.slice();
          x2[j] += h;
          var e2 = f(x2, k);
          for (var i = 0; i < 3; i++) J[i][j] = (e2[i] - e[i]) / h;
        }
        // (JᵀJ) d = -Jᵀe
        var A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], v = [0, 0, 0];
        for (i = 0; i < 3; i++) {
          for (j = 0; j < 3; j++) for (var t = 0; t < 3; t++) A[i][j] += J[t][i] * J[t][j];
          for (t = 0; t < 3; t++) v[i] -= J[t][i] * e[t];
          A[i][i] += 1e-6;
        }
        var d = solve3(A, v);
        if (!d) break;
        for (i = 0; i < 3; i++) x[i] = Math.min(1, Math.max(0, x[i] + d[i]));
        if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) < 1e-7) break;
      }
      return { x: x, err: sq(f(x, k)) };
    }
    var k0 = 1 - Math.max(r, g, b) / 255;
    var best = null;
    var ks = [0, 0.25, 0.5, 0.75, 0.9, 1].map(function (s) { return k0 * s; });
    for (var n = 0; n < ks.length; n++) {
      var s = solve(ks[n]);
      // 오차가 거의 같으면 검정 잉크(K)를 더 쓰는 쪽을 골라요 (인쇄에서 흔한 방식)
      if (!best || s.err < best.err - 1 || (Math.abs(s.err - best.err) <= 1 && ks[n] > best.k)) best = { x: s.x, k: ks[n], err: s.err };
    }
    return { c: best.x[0], m: best.x[1], y: best.x[2], k: best.k, error: Math.sqrt(best.err) };
  }

  function solve3(A, v) {
    var det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
    if (Math.abs(det) < 1e-12) return null;
    function d(col) {
      var M = A.map(function (row, i) { return row.map(function (val, j) { return j === col ? v[i] : val; }); });
      return M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    }
    return [d(0) / det, d(1) / det, d(2) / det];
  }

  // 잉크 0~1 → 사람이 읽는 퍼센트 표기 { c, m, y, k } (정수 %)
  function cmykPercent(cmyk) {
    return { c: Math.round(cmyk.c * 100), m: Math.round(cmyk.m * 100), y: Math.round(cmyk.y * 100), k: Math.round(cmyk.k * 100) };
  }

  function pxToMm(px, ppi) {
    return ppi ? (px / ppi) * MM_PER_INCH : null;
  }

  function pxToPt(px, ppi) {
    return ppi ? (px * 72) / ppi : null;
  }

  function ptToPx(pt, ppi) {
    return ppi ? (pt * ppi) / 72 : null;
  }

  // 글꼴 이름과 가짜 굵게(faux bold)로 굵기를 추정합니다. 엔진은 이 값을 '추정'으로만 써야 해요.
  function guessWeight(fontName, styleName, fauxBold) {
    var s = ((fontName || "") + " " + (styleName || "")).toLowerCase();
    var weight = "regular";
    if (/(thin|hairline|extralight|ultralight|light|semilight)/.test(s)) weight = "light";
    if (/(medium)/.test(s)) weight = "medium";
    if (/(semibold|demibold|bold|black|heavy|extrabold|ultrabold)/.test(s)) weight = "bold";
    if (fauxBold && weight !== "bold") weight = "bold";
    return weight;
  }

  /*
   * 글자 영역의 배경 픽셀을 요약합니다.
   *
   * composite: 글자가 '빠진' 합성 이미지 또는 글자가 포함된 합성 이미지
   *   { data, width, height, components(3|4), originX, originY }  (origin = 문서 좌표에서 이 이미지의 왼쪽 위)
   * textMask:  글자 레이어 자체의 픽셀 (알파로 글자 모양을 알 수 있음). 없으면 null
   *   { data, width, height, components(4), originX, originY }
   * bounds:    검사할 영역 (문서 좌표) { left, top, right, bottom }
   * opts.compositeHasText: composite 에 글자가 그려져 있으면 true → 글자 픽셀은 빼고 셉니다.
   * opts.nearGlyphPx: 주면 글자(빼는 띠 바깥)에서 이만큼 안에 있는 픽셀만 배경으로 셉니다 (12/4). textMask 가 있을 때만 써요.
   */
  function summarizeBackground(composite, textMask, bounds, opts) {
    opts = opts || {};
    var maxSamples = opts.maxSamples || 1024;
    var alphaThreshold = opts.alphaThreshold == null ? 0 : opts.alphaThreshold;
    // 글자 가장자리의 흐릿한(안티앨리어싱) 픽셀이 배경으로 섞이지 않게 글자 주변 몇 px도 뺍니다.
    var dilate = opts.maskDilatePx == null ? 1 : opts.maskDilatePx;
    var compositeHasText = !!opts.compositeHasText;

    var cc = composite.components || 4;
    var mc = textMask ? textMask.components || 4 : 0;

    // 글자 픽셀을 dilate px만큼 넓힌 판을 한 번에 만들어요 (가로 → 세로 누적합, 넓이에 비례하는 시간)
    //   예전엔 픽셀마다 주변 (2×dilate+1)²칸을 다시 봐서, 큰 그림자(7.psd 제목: dilate 197px)가 있으면
    //   계산이 끝나지 않았어요 (460만 픽셀 × 15만 칸). 결과는 예전과 같아요 (12/4)
    var AW = Math.max(0, bounds.right - bounds.left), AH = Math.max(0, bounds.bottom - bounds.top);
    var hasMask = !!(textMask && compositeHasText && AW && AH);
    // 글자 픽셀을 r px만큼 넓힌 판 (AW×AH, 1 = 글자에서 r px 안)
    function dilated(r) {
      var yy, xx;
      // 판 밖(영역 바깥)에 있는 글자 픽셀도 r 안이면 들어가야 해서, 영역을 r만큼 넓혀 봐요
      var PW = AW + 2 * r, PH = AH + 2 * r;
      var big = new Uint8Array(PW * PH);
      for (yy = 0; yy < PH; yy++) {
        var my1 = bounds.top - r + yy - textMask.originY;
        if (my1 < 0 || my1 >= textMask.height) continue;
        for (xx = 0; xx < PW; xx++) {
          var mx1 = bounds.left - r + xx - textMask.originX;
          if (mx1 < 0 || mx1 >= textMask.width) continue;
          var a1 = mc === 4 ? textMask.data[(my1 * textMask.width + mx1) * 4 + 3] : 255;
          if (a1 > alphaThreshold) big[yy * PW + xx] = 1;
        }
      }
      // 가로로 넓히기: 각 줄의 누적합으로 [x-r, x+r] 안에 글자가 있는지
      var horiz = new Uint8Array(AW * PH), pre = new Int32Array(PW + 1);
      for (yy = 0; yy < PH; yy++) {
        pre[0] = 0;
        for (xx = 0; xx < PW; xx++) pre[xx + 1] = pre[xx] + big[yy * PW + xx];
        for (xx = 0; xx < AW; xx++) if (pre[xx + 2 * r + 1] - pre[xx] > 0) horiz[yy * AW + xx] = 1;
      }
      big = null;
      // 세로로 넓히기
      var res = new Uint8Array(AW * AH);
      var col = new Int32Array(PH + 1);
      for (xx = 0; xx < AW; xx++) {
        col[0] = 0;
        for (yy = 0; yy < PH; yy++) col[yy + 1] = col[yy] + horiz[yy * AW + xx];
        for (yy = 0; yy < AH; yy++) if (col[yy + 2 * r + 1] - col[yy] > 0) res[yy * AW + xx] = 1;
      }
      return res;
    }
    var covered = hasMask ? dilated(dilate) : null;
    // 글자 가까이만 배경으로 봐요 (12/4, 11.psd): 글자 상자 안이라도 글자에서 멀리 떨어진 곳
    //   (예: 'AUG.31 ──── SEP.22' 두 날짜 사이의 흰 선)은 글자를 읽을 때 뒤에 있는 배경이 아니에요.
    //   nearGlyphPx 를 주면, 글자를 빼는 띠(dilate) 바깥으로 그만큼 안에 있는 픽셀만 재요
    var nearPx = opts.nearGlyphPx > 0 ? Math.ceil(opts.nearGlyphPx) : 0;
    var near = hasMask && nearPx ? dilated(dilate + nearPx) : null;
    function isTextPixel(x, y) {
      return covered[(y - bounds.top) * AW + (x - bounds.left)] === 1;
    }
    function isFar(x, y) {
      return near[(y - bounds.top) * AW + (x - bounds.left)] === 0;
    }

    // 픽셀을 배열에 쌓지 않고 두 번 훑어요 (아주 큰 글자도 메모리를 적게 써요, 12/4 7.psd).
    //   1번째: 개수·합·가장 어둡고 밝은 색 → 평균. 2번째: 같은 순서로 편차·고르게 고른 표본. 결과는 예전(배열에 쌓기)과 같아요
    var excludedByMask = 0;
    function each(fn) {
      for (var y = bounds.top; y < bounds.bottom; y++) {
        var cy = y - composite.originY;
        if (cy < 0 || cy >= composite.height) continue;
        for (var x = bounds.left; x < bounds.right; x++) {
          var cx = x - composite.originX;
          if (cx < 0 || cx >= composite.width) continue;
          if (covered && isTextPixel(x, y)) { fn(null); continue; }
          if (near && isFar(x, y)) continue;
          var i = (cy * composite.width + cx) * cc;
          fn(composite.data[i], composite.data[i + 1], composite.data[i + 2]);
        }
      }
    }

    var n = 0, sr = 0, sg = 0, sb = 0, sl = 0, darkest = null, lightest = null;
    each(function (r, g, b) {
      if (r === null) { excludedByMask++; return; }
      var l = relativeLuminance(r, g, b);
      n++; sr += r; sg += g; sb += b; sl += l;
      if (!darkest || l < darkest[3]) darkest = [r, g, b, l];
      if (!lightest || l > lightest[3]) lightest = [r, g, b, l];
    });

    if (!n) {
      return { method: opts.method || "unknown", sampleCount: 0, excludedTextPixels: excludedByMask, samples: [], stats: null };
    }

    var meanL = sl / n;
    var varL = 0;
    // 균등하게 골라 최대 maxSamples 개만 넘깁니다 (JSON 크기 제한)
    var samples = [];
    var step = Math.max(1, n / maxSamples);
    var k = 0, nextS = 0;
    each(function (r, g, b) {
      if (r === null) return;
      varL += Math.pow(relativeLuminance(r, g, b) - meanL, 2);
      if (samples.length < maxSamples && nextS < n && k === Math.floor(nextS)) {
        samples.push(toHex(r, g, b));
        nextS += step;
      }
      k++;
    });

    return {
      method: opts.method || "unknown",
      sampleCount: n,
      excludedTextPixels: excludedByMask,
      samples: samples,
      stats: {
        meanColor: toHex(sr / n, sg / n, sb / n),
        darkestColor: toHex(darkest[0], darkest[1], darkest[2]),
        lightestColor: toHex(lightest[0], lightest[1], lightest[2]),
        luminanceMin: round(darkest[3], 4),
        luminanceMax: round(lightest[3], 4),
        luminanceMean: round(meanL, 4),
        luminanceStdDev: round(Math.sqrt(varL / n), 4)
      }
    };
  }

  /*
   * 글자를 감싼 버튼·띠·상자 찾기 (v0.8, background.container)
   *   글자 바로 뒤가 한 가지 색(단색 배경)이면, 그 색이 글자 바깥으로 어디까지 이어지는지 재요.
   *   네 방향 모두 포스터 가장자리에 닿기 전에 끝나고, 포스터 면적의 maxShare보다 작으면 '글자를 담은 도형'으로 봐요.
   *   엔진이 글자를 키울 때 이 안에 들어가는 만큼만 키워요 (3.psd '예매하기' 알약 버튼)
   *
   * composite: 합성 이미지 { data, width, height, components, originX, originY } — 글자 둘레보다 넓게 읽은 것
   * bounds:    글자 상자 (문서 좌표)
   * background: summarizeBackground 결과 (글자 뒤 색이 한 가지인지 봐요)
   * docW, docH: 문서 크기 (px)
   * 돌려주는 값: { left, top, right, bottom, color } 또는 null
   */
  var CONTAINER = {
    solidStdDev: 0.03, // 글자 뒤 밝기 편차가 이보다 작아야 '단색' (종이 질감 정도는 괜찮아요)
    colorTolerance: 48, // R·G·B 차이 합이 이 안이면 같은 색
    missRun: 3, // 다른 색 픽셀이 이만큼 이어지면 도형이 끝난 걸로 봐요 (질감의 점 몇 개는 넘겨요)
    maxShare: 0.25, // 포스터의 이 비율보다 넓으면 도형이 아니라 배경이에요
    // 세 줄에서 잰 경계가 이 안에서 맞아야 해요 (px, 글자 높이 × edgeSpreadEm 과 큰 쪽).
    //   도형 테두리는 곧게 이어지지만, 다른 글자·그림에 부딪혀 멈춘 경계는 줄마다 달라요 (3.psd '시립아트홀' 위 일시 줄: 42px 차이)
    edgeSpreadPx: 4,
    edgeSpreadEm: 0.15
  };
  function findContainer(composite, bounds, background, docW, docH, opts) {
    if (!composite || !bounds || !background || !background.stats) return null;
    if (background.stats.luminanceStdDev > CONTAINER.solidStdDev) return null;
    var c = hexToRgb(background.stats.meanColor);
    if (!c) return null;
    var ref = [c.r, c.g, c.b];
    var cc = composite.components || 4;
    function same(x, y) {
      var cx = x - composite.originX, cy = y - composite.originY;
      if (cx < 0 || cy < 0 || cx >= composite.width || cy >= composite.height) return false;
      var i = (cy * composite.width + cx) * cc;
      return Math.abs(composite.data[i] - ref[0]) + Math.abs(composite.data[i + 1] - ref[1]) + Math.abs(composite.data[i + 2] - ref[2]) <= CONTAINER.colorTolerance;
    }
    // (x, y)에서 (dx, dy) 방향으로 같은 색이 이어지는 마지막 좌표. 시작점이 다른 색이면 null
    function reach(x, y, dx, dy) {
      if (!same(x, y)) return null;
      var last = dx ? x : y, miss = 0;
      while (true) {
        x += dx; y += dy;
        if (x < 0 || y < 0 || x >= docW || y >= docH) return dx ? (dx < 0 ? -1 : docW) : (dy < 0 ? -1 : docH);
        if (same(x, y)) { last = dx ? x : y; miss = 0; }
        else if (++miss >= CONTAINER.missRun) return last;
      }
    }
    var h = bounds.bottom - bounds.top, w = bounds.right - bounds.left;
    var left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    // 글자 높이의 1/4·1/2·3/4 줄에서 좌우로, 폭의 1/4·1/2·3/4 줄에서 위아래로 재고, 가장 안쪽을 써요
    var lefts = [], rights = [], tops = [], bottoms = [];
    [0.25, 0.5, 0.75].forEach(function (f) {
      var y = Math.round(bounds.top + h * f), x = Math.round(bounds.left + w * f);
      lefts.push(reach(bounds.left - 1, y, -1, 0));
      rights.push(reach(bounds.right, y, 1, 0));
      tops.push(reach(x, bounds.top - 1, 0, -1));
      bottoms.push(reach(x, bounds.bottom, 0, 1));
    });
    if ([lefts, rights, tops, bottoms].some(function (a) { return a.some(function (v) { return v == null; }); })) return null;
    if (opts && opts.debug) opts.debug.push({ lefts: lefts, rights: rights, tops: tops, bottoms: bottoms });
    var spread = Math.max(CONTAINER.edgeSpreadPx, h * CONTAINER.edgeSpreadEm);
    if ([lefts, rights, tops, bottoms].some(function (a) { return Math.max.apply(null, a) - Math.min.apply(null, a) > spread; })) return null;
    left = Math.max.apply(null, lefts); right = Math.min.apply(null, rights);
    top = Math.max.apply(null, tops); bottom = Math.min.apply(null, bottoms);
    // 포스터 가장자리까지 이어지면 도형이 아니라 바탕이에요
    if (left < 0 || top < 0 || right >= docW || bottom >= docH) return null;
    var box = { left: left, top: top, right: right + 1, bottom: bottom + 1 };
    if ((box.right - box.left) * (box.bottom - box.top) > docW * docH * CONTAINER.maxShare) return null;
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, color: background.stats.meanColor };
  }

  /*
   * 포스터 전체에서 많이 쓴 색 (v0.7, 대체텍스트 분위기 초안용)
   *   composite: 합성 이미지 { data(RGBA), width, height }
   *   돌려주는 값: [{ color: "#RRGGBB", share: 0~1 }] — 많은 순서, 비율 3% 이상, 최대 6개
   *   방법: 4만 화소쯤으로 건너뛰며 읽고 → 채널마다 16단계로 묶고 → 가까운 색(RGB 거리 48 이하)끼리 합쳐요
   */
  function summarizePalette(composite, opts) {
    opts = opts || {};
    if (!composite || !composite.data) return null;
    var W = composite.width, H = composite.height, cc = composite.components || 4;
    var step = Math.max(1, Math.round(Math.sqrt((W * H) / (opts.samples || 40000))));
    var bins = {}, total = 0;
    for (var y = 0; y < H; y += step) {
      for (var x = 0; x < W; x += step) {
        var i = (y * W + x) * cc;
        if (cc === 4 && composite.data[i + 3] < 128) continue;
        var r = composite.data[i], g = composite.data[i + 1], b = composite.data[i + 2];
        var key = (r >> 4) + "," + (g >> 4) + "," + (b >> 4);
        var bin = bins[key] || (bins[key] = { n: 0, r: 0, g: 0, b: 0 });
        bin.n++; bin.r += r; bin.g += g; bin.b += b; total++;
      }
    }
    if (!total) return null;
    var list = Object.keys(bins).map(function (k) { var v = bins[k]; return { n: v.n, r: v.r / v.n, g: v.g / v.n, b: v.b / v.n }; })
      .sort(function (a, b) { return b.n - a.n; });
    var clusters = [], maxDist = opts.mergeDistance || 48;
    list.forEach(function (c) {
      for (var j = 0; j < clusters.length; j++) {
        var k = clusters[j];
        var d = Math.sqrt(Math.pow(k.r - c.r, 2) + Math.pow(k.g - c.g, 2) + Math.pow(k.b - c.b, 2));
        if (d <= maxDist) {
          var n = k.n + c.n;
          k.r = (k.r * k.n + c.r * c.n) / n; k.g = (k.g * k.n + c.g * c.n) / n; k.b = (k.b * k.n + c.b * c.n) / n; k.n = n;
          return;
        }
      }
      clusters.push({ n: c.n, r: c.r, g: c.g, b: c.b });
    });
    return clusters.sort(function (a, b) { return b.n - a.n; })
      .filter(function (c) { return c.n / total >= (opts.minShare || 0.03); })
      .slice(0, opts.max || 6)
      .map(function (c) { return { color: toHex(c.r, c.g, c.b), share: round(c.n / total, 3) }; });
  }

  /*
   * 레이어 효과(레이어 스타일)를 대비 계산에 쓰는 모양으로 정리해요 (v0.6)
   *   fx:     ag-psd 의 layer.effects 모양 { disabled, scale, stroke:[...], solidFill:[...], gradientOverlay:[...], outerGlow, dropShadow:[...], ... }
   *   colorToHex: 효과 색({r,g,b} / CMYK / 회색)을 "#RRGGBB" 로 바꾸는 함수 (CMYK 는 cmykToRgb 기준)
   * 돌려주는 값 (켜진 효과만, 없으면 null):
   *   { fillColor, fillOpacity, fillBlendMode     — 색 덮기(Color Overlay): 실제로 보이는 글자 색
   *     gradientColors, gradientOpacity           — 그레이디언트 덮기: 글자 색이 이 색들 사이로 바뀌어요
   *     stroke: { color, sizePx, position, opacity, blendMode }   — 외곽선 (단색만. 그레이디언트·패턴 외곽선은 color null)
   *     outerGlow: { color, sizePx, opacity, blendMode }          — 바깥 광선 (글자 둘레 후광)
   *     dropShadow: { color, distancePx, sizePx, opacity }        — 그림자 (한쪽에만 생겨요)
   *     other: ["innerShadow", "bevel", ...]                      — 대비 계산에 넣지 않은 효과
   *     ringPx }                                                  — 글자 둘레에 효과가 차지하는 폭 (배경을 잴 때 빼요)
   * 크기는 문서 px (효과 크기 조절 scale 반영). 포토샵 플러그인에서 효과를 읽는 방법은 확인 필요
   */
  function normalizeEffects(fx, colorToHex) {
    if (!fx || fx.disabled) return null;
    var scale = fx.scale == null ? 1 : fx.scale;
    function on(e) { return e && e.enabled !== false && e.present !== false; }
    function first(list) {
      list = Array.isArray(list) ? list : list ? [list] : [];
      for (var i = 0; i < list.length; i++) if (on(list[i])) return list[i];
      return null;
    }
    function size(v) { return v == null ? 0 : round((typeof v === "number" ? v : v.value || 0) * scale, 2); }
    function op(v) { return v == null ? 1 : round(v, 3); }
    var out = { fillColor: null, fillOpacity: 1, fillBlendMode: "normal", gradientColors: null, gradientOpacity: 1, stroke: null, outerGlow: null, dropShadow: null, other: [], ringPx: 0 };
    var used = false;

    var fill = first(fx.solidFill);
    if (fill && fill.color) {
      out.fillColor = colorToHex(fill.color);
      out.fillOpacity = op(fill.opacity);
      out.fillBlendMode = fill.blendMode || "normal";
      used = true;
    }
    var grad = first(fx.gradientOverlay);
    if (grad && grad.gradient && grad.gradient.colorStops && grad.gradient.colorStops.length) {
      out.gradientColors = grad.gradient.colorStops.map(function (c) { return colorToHex(c.color); }).filter(Boolean);
      out.gradientOpacity = op(grad.opacity);
      used = true;
    } else if (grad) {
      out.other.push("gradientOverlay");
    }
    var st = first(fx.stroke);
    if (st) {
      var ssize = size(st.size);
      out.stroke = {
        color: (st.fillType || "color") === "color" && st.color ? colorToHex(st.color) : null,
        sizePx: ssize,
        position: st.position || "outside",
        opacity: op(st.opacity),
        blendMode: st.blendMode || "normal"
      };
      out.ringPx = Math.max(out.ringPx, st.position === "inside" ? 0 : st.position === "center" ? ssize / 2 : ssize);
      used = true;
    }
    var glow = on(fx.outerGlow) ? fx.outerGlow : null;
    if (glow) {
      var gsize = size(glow.size);
      out.outerGlow = { color: glow.color ? colorToHex(glow.color) : null, sizePx: gsize, opacity: op(glow.opacity), blendMode: glow.blendMode || "screen" };
      out.ringPx = Math.max(out.ringPx, gsize);
      used = true;
    }
    var sh = first(fx.dropShadow);
    if (sh) {
      var dist = size(sh.distance), shsize = size(sh.size);
      out.dropShadow = { color: sh.color ? colorToHex(sh.color) : null, distancePx: dist, sizePx: shsize, opacity: op(sh.opacity) };
      out.ringPx = Math.max(out.ringPx, dist + shsize);
      used = true;
    }
    ["innerShadow", "innerGlow", "bevel", "satin", "patternOverlay"].forEach(function (k) {
      var e = Array.isArray(fx[k]) ? first(fx[k]) : on(fx[k]) ? fx[k] : null;
      if (e) { out.other.push(k); used = true; }
    });
    out.ringPx = round(out.ringPx, 1);
    return used ? out : null;
  }

  function boundsWithMm(b, ppi) {
    var out = {
      left: b.left,
      top: b.top,
      right: b.right,
      bottom: b.bottom,
      width: b.right - b.left,
      height: b.bottom - b.top
    };
    return {
      px: out,
      mm: {
        left: round(pxToMm(out.left, ppi), 1),
        top: round(pxToMm(out.top, ppi), 1),
        width: round(pxToMm(out.width, ppi), 1),
        height: round(pxToMm(out.height, ppi), 1)
      }
    };
  }

  /*
   * 텍스트 레이어 하나를 공통 형식으로 만듭니다.
   * input: { id, name, groupPath, text, fontName, fontPostScriptName, fontStyleName, fauxBold,
   *          sizePx (변형까지 반영된 실제 크기), sizeSourcePx, scale, color(hex), colorRuns,
   *          opacity(0~1), fillOpacity(0~1), blendMode, visible, bounds, background, ppi, docKey, warnings }
   */
  /*
   * 줄 간격·자간
   *   input.leadingSourcePx: 줄 간격 (글꼴 크기와 같은 단위). 없으면 자동 줄 간격
   *   input.autoLeadingRatio: 자동 줄 간격 비율 (포토샵 기본 1.2)
   *   input.tracking: 포토샵 자간 (1/1000 em)
   */
  function buildSpacing(input) {
    var text = input.text || "";
    var lines = text.split(/\r\n|\r|\n/).filter(function (s) { return s.trim(); }).length || 1;
    var src = input.sizeSourcePx;
    var auto = input.leadingSourcePx == null || input.autoLeading === true;
    var ratio = auto ? (input.autoLeadingRatio || 1.2) : src ? input.leadingSourcePx / src : null;
    return {
      lineCount: lines,
      lineHeightRatio: ratio == null ? null : round(ratio, 3),
      autoLeading: auto,
      letterSpacingEm: input.tracking == null ? 0 : round(input.tracking / 1000, 3),
      note: "줄 수는 줄바꿈 기준이에요. 글상자 안에서 자동으로 넘어간 줄은 세지 않아요."
    };
  }

  function buildTextLayer(input) {
    var ppi = input.ppi;
    var b = input.bounds ? boundsWithMm(input.bounds, ppi) : null;
    var opacity = input.opacity == null ? 1 : input.opacity;
    var fill = input.fillOpacity == null ? 1 : input.fillOpacity;
    return {
      id: input.id,
      key: input.docKey + "#" + input.id,
      name: input.name || "",
      groupPath: input.groupPath || [],
      groupIds: input.groupIds || [],
      text: input.text || "",
      sizePt: round(pxToPt(input.sizePx, ppi), 1),
      sizePx: round(input.sizePx, 1),
      sizeMm: round(pxToMm(input.sizePx, ppi), 2),
      sizeDetail: {
        sourcePx: round(input.sizeSourcePx, 2),
        transformScale: round(input.scale, 4),
        note: "sizePt = 글꼴 크기 × 변형 비율 × 72 / ppi"
      },
      font: {
        name: input.fontName || null,
        postScriptName: input.fontPostScriptName || null,
        style: input.fontStyleName || null,
        fauxBold: !!input.fauxBold,
        // v0.4: 기울임(가짜 기울임 포함), 대문자 설정 ("all" | "small" | null)
        fauxItalic: !!input.fauxItalic,
        caps: input.caps || null,
        weightGuess: guessWeight(input.fontPostScriptName || input.fontName, input.fontStyleName, input.fauxBold)
      },
      // 줄·글자 간격 (v0.3). 비율은 모두 '글자 크기의 몇 배'
      spacing: buildSpacing(input),
      // 글자 기준점 (베이스라인 왼쪽, 문서 px). 글자 크기를 바꿀 때 이 점을 중심으로 커져요 (v0.3)
      origin: input.origin ? { x: round(input.origin.x, 1), y: round(input.origin.y, 1) } : null,
      color: input.color || null,
      colorSource: input.colorSource || null,
      colorRuns: input.colorRuns || [],
      // v0.5: 글자 구간이 여러 개일 때 구간마다 { text, color, sizePx, fontName, bold, italic, underline }
      styleRuns: input.styleRuns || [],
      opacity: round(opacity * fill, 3),
      opacityDetail: { layer: round(opacity, 3), fill: round(fill, 3) },
      blendMode: input.blendMode || "normal",
      // v0.6: 켜진 레이어 효과 (normalizeEffects 모양). 없으면 null
      effects: input.effects || null,
      visible: input.visible !== false,
      bounds: b ? b.px : null,
      boundsMm: b ? b.mm : null,
      background: input.background || null,
      purpose: null,
      purposeSource: null,
      purposeSuggested: null,
      warnings: input.warnings || []
    };
  }

  function buildDocument(input) {
    var ppi = input.ppi;
    return {
      schemaVersion: SCHEMA_VERSION,
      source: input.source, // "psd-file" | "photoshop"
      extractedAt: new Date().toISOString(),
      document: {
        key: input.docKey,
        name: input.name || null,
        path: input.path || null,
        widthPx: input.widthPx,
        heightPx: input.heightPx,
        ppi: ppi,
        colorMode: input.colorMode || "RGB",
        widthMm: round(pxToMm(input.widthPx, ppi), 1),
        heightMm: round(pxToMm(input.heightPx, ppi), 1),
        purpose: null,
        // v0.7: 포스터 전체에서 많이 쓴 색 [{ color, share }] (summarizePalette). 합성 이미지가 없으면 null
        palette: input.palette || null,
        // v0.7: 글자가 아닌 보이는 레이어 [{ id, name, areaShare, bounds }] — 넓은 순서. 대체텍스트 분위기 힌트용 (이름)
        //   v0.9: bounds { left, top, right, bottom } (문서 px) — 엔진이 글자를 키우거나 줄 간격을 넓힐 때 부딪히는지 봐요. 없으면 안 봐요
        //   v0.9: textLike { lines, lineHeightPx } (있을 때만) — 그림 속에 글자 같은 모양이 있어요 (검사는 못 해요)
        artLayers: input.artLayers || []
      },
      groups: input.groups || [],
      layers: input.layers || [],
      warnings: input.warnings || []
    };
  }

  /*
   * 그림 레이어 속 글자 같은 모양 찾기 (v0.9, 12/4 14.psd '동대문구 거주자에 한해 무료 입장'이 그림 레이어)
   *   글자 레이어가 아니면 크기·대비를 잴 수 없어서, 그런 그림이 있다고 알리기만 해요 (글자를 읽지는 않아요, OCR 아님)
   *   알파(투명도)로 모양을 보고: 잉크 있는 줄 → 줄마다 잉크 있는 열 덩어리(글자·낱말) 수를 셉니다.
   *   글자 줄 = 높이가 판의 일정 이상이고, 폭이 높이의 TEXT_LIKE.minAspect 배 이상, 덩어리가 minSegments 개 이상이고
   *   덩어리 속이 꽉 차지 않은(글자는 획 사이가 비어 있어요, maxSegFill) 줄. 그런 줄이 잉크 줄 높이의 minLineShare 이상이면 '글자 같음'
   *   불투명한 그림(사진 등, 투명한 곳이 거의 없음)은 모양을 알 수 없어 보지 않아요
   * imageData: { data(RGBA), width, height } (레이어 픽셀)  →  null 또는 { lines, lineHeightPx }
   */
  var TEXT_LIKE_MAX_SHARE = 0.3;
  var TEXT_LIKE = { maxSide: 800, alpha: 127, minTransparent: 0.3, minLinePx: 6, minAspect: 2, minSegments: 4, maxSegFill: 0.75, minLineShare: 0.6 };
  function detectTextLike(img) {
    if (!img || !img.width || !img.height) return null;
    var T = TEXT_LIKE, W0 = img.width, H0 = img.height;
    var k = Math.max(1, Math.ceil(Math.max(W0, H0) / T.maxSide));
    var W = Math.ceil(W0 / k), H = Math.ceil(H0 / k);
    // 줄인 판: k×k 칸 중 하나라도 잉크면 잉크
    var ink = new Uint8Array(W * H), inkCount = 0, x, y;
    for (y = 0; y < H0; y++) for (x = 0; x < W0; x++) {
      if (img.data[(y * W0 + x) * 4 + 3] > T.alpha) {
        var i = ((y / k) | 0) * W + ((x / k) | 0);
        if (!ink[i]) { ink[i] = 1; inkCount++; }
      }
    }
    if (!inkCount || 1 - inkCount / (W * H) < T.minTransparent) return null;
    var rows = new Int32Array(H);
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) rows[y] += ink[y * W + x];
    var lines = [], inkRows = 0, start = -1;
    for (y = 0; y <= H; y++) {
      var on = y < H && rows[y] > 0;
      if (on) inkRows++;
      if (on && start < 0) start = y;
      if (!on && start >= 0) { lines.push([start, y]); start = -1; }
    }
    var textRows = 0, heights = [];
    lines.forEach(function (ln) {
      var h = ln[1] - ln[0];
      if (h < T.minLinePx) return;
      var segs = [], s0 = -1, left = -1, right = -1, segInk = 0;
      for (var cx = 0; cx <= W; cx++) {
        var colInk = 0;
        if (cx < W) for (var cy = ln[0]; cy < ln[1]; cy++) colInk += ink[cy * W + cx];
        if (colInk) { if (left < 0) left = cx; right = cx; }
        if (colInk && s0 < 0) { s0 = cx; segInk = 0; }
        segInk += colInk;
        if (!colInk && s0 >= 0) { segs.push(segInk / ((cx - s0) * h)); s0 = -1; }
      }
      if (left < 0 || (right - left + 1) < h * T.minAspect || segs.length < T.minSegments) return;
      // 덩어리 속이 꽉 찬 것(네모·동그라미를 늘어놓은 무늬)은 글자로 보지 않아요 — 가운데 값으로 봐요
      segs.sort(function (a, b) { return a - b; });
      if (segs[segs.length >> 1] > T.maxSegFill) return;
      textRows += h; heights.push(h * k);
    });
    if (!heights.length || textRows / inkRows < T.minLineShare) return null;
    heights.sort(function (a, b) { return a - b; });
    return { lines: heights.length, lineHeightPx: heights[heights.length >> 1] };
  }

  // 배경을 재는 범위: 글자에서 글자 크기(em)의 이만큼 안 (12/4). 글자 사이·단어 사이 빈칸(보통 0.25~0.35em)은 들어가고,
  //   멀리 떨어진 선·도형은 빠져요. 아주 작은 글자도 최소 MIN px은 봐요
  var NEAR_GLYPH_EM = 0.25;
  var NEAR_GLYPH_MIN_PX = 4;

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    NEAR_GLYPH_EM: NEAR_GLYPH_EM,
    NEAR_GLYPH_MIN_PX: NEAR_GLYPH_MIN_PX,
    findContainer: findContainer,
    round: round,
    toHex: toHex,
    hexToRgb: hexToRgb,
    relativeLuminance: relativeLuminance,
    cmykToRgb: cmykToRgb,
    rgbToCmyk: rgbToCmyk,
    cmykPercent: cmykPercent,
    pxToMm: pxToMm,
    pxToPt: pxToPt,
    ptToPx: ptToPx,
    guessWeight: guessWeight,
    summarizeBackground: summarizeBackground,
    TEXT_LIKE: TEXT_LIKE,
    TEXT_LIKE_MAX_SHARE: TEXT_LIKE_MAX_SHARE,
    detectTextLike: detectTextLike,
    summarizePalette: summarizePalette,
    normalizeEffects: normalizeEffects,
    buildTextLayer: buildTextLayer,
    buildDocument: buildDocument
  };
});
