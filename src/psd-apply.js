/*
 * psd-apply.js — 포토샵 없이 PSD 파일에 수정 제안을 적용해 '접근성 버전' PSD를 만듭니다.
 *
 * 하는 일
 *   - 글자 색 바꾸기          { layerId, type: "color", value: "#524D42" }
 *     (색 구간만)             { layerId, type: "color", value: "#524D42", runs: [{ from: "#8A8478", value: "#524D42" }] }
 *   - 글자 크기 바꾸기        { layerId, type: "size", valuePt: 18 }
 *   - 글자 뒤 배경 띠 넣기    { layerId, type: "backplate", color: "#FFFFFF", opacity: 0.85, paddingMm: 1.5 }
 *   - 굵게 (가짜 굵게)        { layerId, type: "weight", fauxBold: true }
 *   - 굵게 (진짜 굵은 글꼴)    { layerId, type: "weight", postScriptName: "Oswald-Regular", family, cssFamilies, weight } (12/4)
 *   - 줄 간격·자간            { layerId, type: "spacing", lineHeight: 1.5, letterSpacingEm: 0 }
 *   - 레이어를 다시 합성해서 미리보기(합성 이미지)를 새로 만들기
 *
 * 원본 PSD 객체는 건드리지 않고 복사본을 고쳐서 돌려줘요.
 * 글자를 포토샵처럼 다시 그리지는 못해요. 대신 기존 글자 픽셀의 색을 바꾸거나 크기를 늘려서
 * 미리보기를 만들고, 파일을 포토샵에서 열면 포토샵이 글자를 새로 그리도록 표시해요
 * (writePsd 옵션 invalidateTextLayers: true).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../plugin/lib/layer-data.js"));
  else root.PsdApply = factory(root.LayerData);
})(typeof self !== "undefined" ? self : this, function (LD) {
  "use strict";

  var MM_PER_INCH = 25.4;

  function getPpi(psd) {
    var ri = psd.imageResources && psd.imageResources.resolutionInfo;
    if (!ri) return 72;
    return ri.horizontalResolutionUnit === "PPCM" ? ri.horizontalResolution * 2.54 : ri.horizontalResolution;
  }

  /*
   * PSD 객체 깊은 복사.
   * 포토샵에서 저장한 PSD는 썸네일 등이 브라우저 canvas 로 읽혀서 structuredClone 이 실패해요
   * ("HTMLCanvasElement object could not be cloned"). 그런 객체는 복사하지 않고 그대로 같이 써요 (수정하지 않는 부분이에요).
   */
  function clone(obj) {
    if (typeof structuredClone === "function") {
      try { return structuredClone(obj); } catch (e) { /* 아래 방법으로 */ }
    }
    return deepCopy(obj);
  }
  function deepCopy(v) {
    if (v === null || typeof v !== "object") return v;
    if (ArrayBuffer.isView(v)) return v.slice();
    if (v instanceof ArrayBuffer) return v.slice(0);
    if (v instanceof Date) return new Date(v.getTime());
    if (Array.isArray(v)) return v.map(deepCopy);
    var proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return v; // canvas, ImageBitmap 같은 브라우저 객체
    var out = {};
    for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = deepCopy(v[k]);
    return out;
  }

  // 레이어 ID로 레이어와 그 레이어가 들어 있는 목록(부모)을 찾아요.
  function findLayer(list, id) {
    for (var i = 0; i < list.length; i++) {
      var l = list[i];
      if (l.id === id) return { layer: l, siblings: list, index: i };
      if (l.children) {
        var r = findLayer(l.children, id);
        if (r) return r;
      }
    }
    return null;
  }

  function maxId(list) {
    var m = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id > m) m = list[i].id;
      if (list[i].children) m = Math.max(m, maxId(list[i].children));
    }
    return m;
  }

  function transformScaleY(t) {
    if (!t || t.length < 4) return 1;
    return Math.sqrt(t[2] * t[2] + t[3] * t[3]) || 1;
  }

  function effectiveFontPx(text) {
    var runs = text.styleRuns || [];
    var size = text.style && text.style.fontSize;
    if (runs.length) {
      var best = runs[0];
      for (var i = 1; i < runs.length; i++) if (runs[i].length > best.length) best = runs[i];
      if (best.style.fontSize != null) size = best.style.fontSize;
    }
    return size == null ? null : size * transformScaleY(text.transform);
  }

  // ------------------------------------------------------------ 합성

  /*
   * 레이어를 아래부터 다시 합성해요.
   * 레이어 혼합 모드는 곱하기·스크린·오버레이 같은 '채널별' 모드를 반영해요 (12/4, 11.psd: 맨 위 스크린 질감 레이어가 표준으로 덮여 고친 모습이 새까맸어요).
   *   색조·채도·색상·광도 같은 모드와 그룹 혼합 모드는 '표준'으로 근사하고 warnings 에 적어요.
   * 레이어 효과·조정 레이어·클리핑 마스크는 계산하지 않아요 → warnings 에 적어요. 단 켜진 색상 오버레이는 반영해요 (12/4)
   * region { left, top, right, bottom } 을 주면 그 부분만 합성해요 (항목별 전후 미리보기를 빠르게 만들 때).
   */
  function compositePsd(psd, region) {
    var ox = region ? Math.max(0, Math.floor(region.left)) : 0;
    var oy = region ? Math.max(0, Math.floor(region.top)) : 0;
    var W = region ? Math.min(psd.width, Math.ceil(region.right)) - ox : psd.width;
    var H = region ? Math.min(psd.height, Math.ceil(region.bottom)) - oy : psd.height;
    W = Math.max(1, W); H = Math.max(1, H);
    var out = new Float32Array(W * H * 4); // 0~1, 프리멀티플라이드
    var warnings = [];

    // 바깥 획(외곽선): 레이어 픽셀 아래에 그려요 — 바깥 획은 글자 밖에만 보여서 결과가 같아요 (12/4)
    function drawStrokes(layer, groupOpacity) {
      var img = layer.imageData;
      if (!img) return;
      enabledStrokes(layer).forEach(function (st) {
        var op = groupOpacity * (layer.opacity == null ? 1 : layer.opacity) * (st.opacity == null ? 1 : st.opacity);
        if (op <= 0) return;
        var sa = strokeAlpha(img, st.size.value), c = overlayRgb(st.color);
        var cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
        var left = layer.left - sa.pad, top = layer.top - sa.pad;
        for (var y = 0; y < sa.height; y++) {
          var dy = top + y - oy;
          if (dy < 0 || dy >= H) continue;
          for (var x = 0; x < sa.width; x++) {
            var dx = left + x - ox;
            if (dx < 0 || dx >= W) continue;
            var a = sa.alpha[y * sa.width + x] * op;
            if (a <= 0) continue;
            var di = (dy * W + dx) * 4, inv = 1 - a;
            out[di] = cr * a + out[di] * inv; out[di + 1] = cg * a + out[di + 1] * inv; out[di + 2] = cb * a + out[di + 2] * inv;
            out[di + 3] = a + out[di + 3] * inv;
          }
        }
      });
    }

    function draw(layer, groupOpacity, mode) {
      var img = layer.imageData;
      if (!img) return;
      drawStrokes(layer, groupOpacity);
      var op = groupOpacity * (layer.opacity == null ? 1 : layer.opacity) * (layer.fillOpacity == null ? 1 : layer.fillOpacity);
      if (op <= 0) return;
      // 켜진 '색상 오버레이'(Color Overlay)는 레이어 픽셀 색 대신 그 색을 칠해요 (12/4, 7.psd: 흰 배경 레이어 + 검정 오버레이)
      //   레이어 모양(알파)은 그대로, 색만 오버레이 색과 그 불투명도만큼 섞어요. '표준'이 아닌 혼합 모드는 '표준'으로 근사해요
      var ov = enabledColorOverlay(layer), ovc = null, ova = 0;
      if (ov && ov.color) {
        ovc = overlayRgb(ov.color);
        ova = ov.opacity == null ? 1 : ov.opacity;
        if (ov.blendMode && ov.blendMode !== "normal") warnings.push("'" + layer.name + "'의 색상 오버레이 혼합 모드(" + ov.blendMode + ")는 '표준'으로 근사했어요.");
      }
      // 결과 영역과 겹치는 부분만 돌아요
      var y0 = Math.max(0, oy - layer.top), y1 = Math.min(img.height, oy + H - layer.top);
      var x0 = Math.max(0, ox - layer.left), x1 = Math.min(img.width, ox + W - layer.left);
      for (var y = y0; y < y1; y++) {
        var dy = layer.top + y - oy;
        for (var x = x0; x < x1; x++) {
          var dx = layer.left + x - ox;
          var si = (y * img.width + x) * 4;
          var a = (img.data[si + 3] / 255) * op;
          if (a <= 0) continue;
          var di = (dy * W + dx) * 4;
          var inv = 1 - a;
          var r = img.data[si], g = img.data[si + 1], b = img.data[si + 2];
          if (ovc) { r += (ovc[0] - r) * ova; g += (ovc[1] - g) * ova; b += (ovc[2] - b) * ova; }
          var sr = r / 255, sg = g / 255, sb = b / 255;
          var ab = out[di + 3];
          if (mode && ab > 0) {
            // W3C 합성 규칙: 아래 색(Cb)과 섞은 색 B(Cb, Cs)를, 아래가 있는 만큼(ab) 레이어 색 대신 써요
            var cr = out[di] / ab, cg = out[di + 1] / ab, cb = out[di + 2] / ab;
            sr = (1 - ab) * sr + ab * mode(cr, sr);
            sg = (1 - ab) * sg + ab * mode(cg, sg);
            sb = (1 - ab) * sb + ab * mode(cb, sb);
          }
          out[di] = sr * a + out[di] * inv;
          out[di + 1] = sg * a + out[di + 1] * inv;
          out[di + 2] = sb * a + out[di + 2] * inv;
          out[di + 3] = a + ab * inv;
        }
      }
    }

    function walk(list, groupOpacity) {
      // ag-psd 순서: 아래 레이어부터
      for (var i = 0; i < list.length; i++) {
        var l = list[i];
        if (l.hidden) continue;
        var bm = l.blendMode || "normal";
        if (l.children) {
          if (bm !== "pass through" && bm !== "normal") warnings.push("그룹 '" + l.name + "'의 혼합 모드(" + bm + ")는 미리보기에 반영되지 않아요.");
          walk(l.children, groupOpacity * (l.opacity == null ? 1 : l.opacity));
          continue;
        }
        var mode = BLEND[bm] || null;
        if (bm !== "normal" && !mode) warnings.push("레이어 '" + l.name + "'의 혼합 모드(" + bm + ")는 미리보기에 반영되지 않아요.");
        if (l.clipping) warnings.push("레이어 '" + l.name + "'의 클리핑 마스크는 미리보기에 반영되지 않아요.");
        // 켜진 효과 중 색상 오버레이는 반영해요. 그 밖의 켜진 효과(그림자·외곽선 등)만 알려요
        if (unreflectedEffects(l).length) warnings.push("레이어 '" + l.name + "'의 레이어 효과(" + unreflectedEffects(l).join(", ") + ")는 미리보기에 반영되지 않아요.");
        if (l.adjustment) warnings.push("조정 레이어 '" + l.name + "'는 미리보기에 반영되지 않아요.");
        draw(l, groupOpacity, mode);
      }
    }
    walk(psd.children || [], 1);

    var data = new Uint8ClampedArray(W * H * 4);
    for (var i = 0; i < W * H; i++) {
      var a = out[i * 4 + 3];
      if (a > 0) {
        data[i * 4] = Math.round((out[i * 4] / a) * 255);
        data[i * 4 + 1] = Math.round((out[i * 4 + 1] / a) * 255);
        data[i * 4 + 2] = Math.round((out[i * 4 + 2] / a) * 255);
      }
      data[i * 4 + 3] = Math.round(a * 255);
    }
    return { imageData: { width: W, height: H, data: data }, warnings: unique(warnings) };
  }

  // 채널별 혼합 모드: b = 아래 색, s = 레이어 색 (0~1). 이름은 ag-psd 의 blendMode 값이에요 (12/4)
  function hardLight(b, s) { return s <= 0.5 ? b * 2 * s : 1 - (1 - b) * (1 - (2 * s - 1)); }
  function softLight(b, s) {
    if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
    var d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
    return b + (2 * s - 1) * (d - b);
  }
  var BLEND = {
    "multiply": function (b, s) { return b * s; },
    "screen": function (b, s) { return b + s - b * s; },
    "overlay": function (b, s) { return hardLight(s, b); },
    "darken": function (b, s) { return Math.min(b, s); },
    "lighten": function (b, s) { return Math.max(b, s); },
    "color dodge": function (b, s) { return b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)); },
    "color burn": function (b, s) { return b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s); },
    "hard light": hardLight,
    "soft light": softLight,
    "difference": function (b, s) { return Math.abs(b - s); },
    "exclusion": function (b, s) { return b + s - 2 * b * s; },
    "linear burn": function (b, s) { return Math.max(0, b + s - 1); },
    "linear dodge": function (b, s) { return Math.min(1, b + s); },
    "subtract": function (b, s) { return Math.max(0, b - s); },
    "divide": function (b, s) { return s <= 0 ? (b > 0 ? 1 : 0) : Math.min(1, b / s); }
  };

  // 두 이미지가 얼마나 다른지 (채널 평균 차이, 최대 차이)
  function compareImageData(a, b) {
    if (!a || !b || a.width !== b.width || a.height !== b.height) return null;
    var sum = 0, max = 0, n = a.data.length;
    for (var i = 0; i < n; i++) {
      var d = Math.abs(a.data[i] - b.data[i]);
      sum += d;
      if (d > max) max = d;
    }
    return { meanDiff: sum / n, maxDiff: max };
  }

  function unique(arr) {
    var seen = {}, out = [];
    for (var i = 0; i < arr.length; i++) if (!seen[arr[i]]) { seen[arr[i]] = 1; out.push(arr[i]); }
    return out;
  }

  // ------------------------------------------------------------ 수정 하나하나

  function setTextStyle(text, fn) {
    if (text.style) fn(text.style);
    else text.style = {}, fn(text.style);
    (text.styleRuns || []).forEach(function (r) { fn(r.style); });
  }

  // 글자 스타일의 채우기 색 → RGB hex (psd-extract 의 colorToHex 와 같은 계산)
  function fillHex(c) {
    if (!c) return null;
    if ("c" in c && "m" in c && "y" in c && "k" in c) {
      var x = LD.cmykToRgb(c.c / 255, c.m / 255, c.y / 255, c.k / 255);
      return LD.toHex(x.r, x.g, x.b).toUpperCase();
    }
    if ("r" in c && "g" in c && "b" in c) return LD.toHex(c.r, c.g, c.b).toUpperCase();
    if ("fr" in c) {
      var s = c.fr > 1 || c.fg > 1 || c.fb > 1 ? 1 : 255;
      return LD.toHex(c.fr * s, c.fg * s, c.fb * s).toUpperCase();
    }
    return null;
  }

  // 넣을 색 준비: CMYK 문서에는 CMYK 글자색으로 (디자이너가 보는 값처럼 % 단위로 반올림)
  function prepareColor(hex, isCmyk) {
    var rgb = LD.hexToRgb(hex);
    if (!rgb) throw new Error("색 형식이 잘못됐어요: " + hex);
    if (!isCmyk) return { fill: { r: rgb.r, g: rgb.g, b: rgb.b }, rgb: rgb, note: "" };
    var ink = LD.rgbToCmyk(rgb.r, rgb.g, rgb.b);
    var pct = LD.cmykPercent(ink);
    var printable = LD.cmykToRgb(pct.c / 100, pct.m / 100, pct.y / 100, pct.k / 100);
    var note = " (CMYK " + pct.c + "/" + pct.m + "/" + pct.y + "/" + pct.k + ")";
    if (ink.error > 6) note += " ⚠ 인쇄로 낼 수 없는 색이라 가장 가까운 색 " + LD.toHex(printable.r, printable.g, printable.b) + "로 바꿨어요";
    return { fill: { c: (pct.c / 100) * 255, m: (pct.m / 100) * 255, y: (pct.y / 100) * 255, k: (pct.k / 100) * 255 }, rgb: printable, note: note };
  }

  /*
   * fix.value 만 있으면 글자 전체를 그 색으로,
   * fix.runs: [{ from: "#8A8478", value: "#6F6A5E" }] 가 있으면 그 색 구간만 바꾸고 나머지(강조색 등)는 그대로 둬요.
   */
  // 켜진 레이어 효과 중 미리보기 합성이 반영하지 않는 것 (색상 오버레이 solidFill 은 반영해요)
  var FX_KO = { dropShadow: "그림자", innerShadow: "안쪽 그림자", outerGlow: "바깥 광선", innerGlow: "안쪽 광선", bevel: "경사와 엠보스",
    satin: "새틴", stroke: "획", gradientOverlay: "그레이디언트 오버레이", patternOverlay: "패턴 오버레이" };
  function unreflectedEffects(layer) {
    var fx = layer.effects, out = [];
    if (!fx || fx.disabled) return out;
    Object.keys(FX_KO).forEach(function (k) {
      var list = Array.isArray(fx[k]) ? fx[k] : fx[k] ? [fx[k]] : [];
      // 바깥·단색 획(외곽선)은 반영해요 (12/4, 'outline' 수정)
      if (k === "stroke") list = list.filter(function (e) { return !drawableStroke(e); });
      if (list.some(function (e) { return e && e.enabled !== false && e.present !== false; })) out.push(FX_KO[k]);
    });
    return out;
  }
  // 미리보기에 그릴 수 있는 획: 켜져 있고, 바깥(outside)·단색·'표준' 혼합
  function drawableStroke(e) {
    return !!(e && e.enabled !== false && e.present !== false && (e.position || "outside") === "outside" &&
      (e.fillType || "color") === "color" && e.color && (!e.blendMode || e.blendMode === "normal") && e.size && e.size.value > 0);
  }
  function enabledStrokes(layer) {
    var fx = layer.effects;
    if (!fx || fx.disabled) return [];
    var list = Array.isArray(fx.stroke) ? fx.stroke : fx.stroke ? [fx.stroke] : [];
    return list.filter(drawableStroke);
  }
  // 글자 모양(알파 ≥ 50%)에서 r px 안쪽 거리 → 바깥 획 알파 (chamfer 3-4 거리, 가장자리 0.5px 부드럽게)
  function strokeAlpha(img, r) {
    var pad = Math.ceil(r) + 1, W = img.width + 2 * pad, H = img.height + 2 * pad, INF = 1e9;
    var d = new Float32Array(W * H), x, y, i;
    for (i = 0; i < d.length; i++) d[i] = INF;
    for (y = 0; y < img.height; y++) for (x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 128) d[(y + pad) * W + x + pad] = 0;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      i = y * W + x; var v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) { v = Math.min(v, d[i - W] + 3); if (x > 0) v = Math.min(v, d[i - W - 1] + 4); if (x < W - 1) v = Math.min(v, d[i - W + 1] + 4); }
      d[i] = v;
    }
    for (y = H - 1; y >= 0; y--) for (x = W - 1; x >= 0; x--) {
      i = y * W + x; var u = d[i];
      if (x < W - 1) u = Math.min(u, d[i + 1] + 3);
      if (y < H - 1) { u = Math.min(u, d[i + W] + 3); if (x < W - 1) u = Math.min(u, d[i + W + 1] + 4); if (x > 0) u = Math.min(u, d[i + W - 1] + 4); }
      d[i] = u;
    }
    var a = new Float32Array(W * H);
    for (i = 0; i < a.length; i++) a[i] = Math.max(0, Math.min(1, r + 0.5 - d[i] / 3));
    return { width: W, height: H, pad: pad, alpha: a };
  }
  // ag-psd 효과 색 → [r, g, b] (RGB 문서는 r·g·b, CMYK 문서는 c·m·y·k 0~255일 수 있어요)
  function overlayRgb(c) {
    if (c.r != null) return [c.r, c.g, c.b];
    if (c.c != null) { var k = 1 - c.k / 255; return [255 * (1 - c.c / 255) * k, 255 * (1 - c.m / 255) * k, 255 * (1 - c.y / 255) * k]; }
    return [0, 0, 0];
  }
  // 켜진 '색 덮기'(Color Overlay) 효과. 있으면 글자 색이 아니라 이 색이 보여요 (v0.6)
  function enabledColorOverlay(layer) {
    var fx = layer.effects;
    if (!fx || fx.disabled) return null;
    var list = Array.isArray(fx.solidFill) ? fx.solidFill : fx.solidFill ? [fx.solidFill] : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].enabled !== false && list[i].present !== false) return list[i];
    return null;
  }

  // 결과 설명에 쓰는 포토샵 혼합 모드 이름
  var MODE_KO = { normal: "표준", multiply: "곱하기", screen: "스크린", overlay: "오버레이", darken: "어둡게 하기", lighten: "밝게 하기",
    "color burn": "색상 번", "linear burn": "선형 번", "color dodge": "색상 닷지", "linear dodge": "선형 닷지(추가)", "soft light": "소프트 라이트",
    "hard light": "하드 라이트", "vivid light": "선명한 라이트", "linear light": "선형 라이트", "pin light": "핀 라이트", "hard mix": "하드 혼합",
    difference: "차이", exclusion: "제외", subtract: "빼기", divide: "나누기", hue: "색조", saturation: "채도", color: "색상", luminosity: "광도",
    "darker color": "어두운 색상", "lighter color": "밝은 색상" };
  function applyColor(layer, fix, isCmyk) {
    // 혼합 모드 글자: 엔진이 '표준'으로 바꾼다고 보고 색을 골랐어요 (fix.blendMode)
    var modeNote = "";
    if (fix.blendMode && layer.blendMode !== fix.blendMode) {
      var from = layer.blendMode || "normal";
      modeNote = "혼합 모드 " + (MODE_KO[from] || from) + " → " + (MODE_KO[fix.blendMode] || fix.blendMode) + ", ";
      layer.blendMode = fix.blendMode;
    }
    return modeNote + applyColorOnly(layer, fix, isCmyk);
  }

  function applyColorOnly(layer, fix, isCmyk) {
    var img = layer.imageData;
    // 색 덮기가 있으면 덮는 색과 글자 색을 둘 다 바꿔요 → 덮기 불투명도와 상관없이 보이는 색 = 고친 색
    var overlay = enabledColorOverlay(layer);
    if (overlay) {
      var v = fix.runs && fix.runs.length ? fix.runs[0].value : fix.value;
      var c = prepareColor(v, isCmyk);
      overlay.color = c.fill;
      setTextStyle(layer.text, function (s) { s.fillColor = c.fill; });
      if (img) {
        for (var o = 0; o < img.data.length; o += 4) {
          if (img.data[o + 3] === 0) continue;
          img.data[o] = c.rgb.r; img.data[o + 1] = c.rgb.g; img.data[o + 2] = c.rgb.b;
        }
      }
      return "색 덮기·글자색 → " + v.toUpperCase() + c.note;
    }
    if (!fix.runs || !fix.runs.length) {
      var one = prepareColor(fix.value, isCmyk);
      setTextStyle(layer.text, function (s) { s.fillColor = one.fill; });
      // 미리보기: 글자 모양(알파)은 그대로 두고 색만 바꿔요 → 정확해요
      if (img) {
        for (var i = 0; i < img.data.length; i += 4) {
          if (img.data[i + 3] === 0) continue;
          img.data[i] = one.rgb.r;
          img.data[i + 1] = one.rgb.g;
          img.data[i + 2] = one.rgb.b;
        }
      }
      return "글자색 → " + fix.value.toUpperCase() + one.note;
    }

    // 색 구간별로 바꾸기
    var map = {};
    fix.runs.forEach(function (r) { map[String(r.from).toUpperCase()] = { value: r.value.toUpperCase(), to: prepareColor(r.value, isCmyk) }; });
    // 바꾸기 전 글자에 있던 색들 (미리보기에서 픽셀이 어느 색 구간인지 고를 때 써요)
    var palette = [];
    setTextStyle(layer.text, function (s) {
      var h = fillHex(s.fillColor);
      if (h && palette.indexOf(h) < 0) palette.push(h);
    });
    var matched = {};
    setTextStyle(layer.text, function (s) {
      var h = fillHex(s.fillColor);
      if (h && map[h]) { s.fillColor = map[h].to.fill; matched[h] = true; }
    });
    var missing = Object.keys(map).filter(function (h) { return !matched[h]; });
    if (missing.length === Object.keys(map).length) throw new Error("바꿀 색 구간을 찾지 못했어요: " + missing.join(", "));

    // 미리보기: 픽셀마다 가장 가까운 원래 색을 찾아서, 바꾸는 색이면 새 색으로 (안티앨리어싱은 알파라서 색은 그대로예요)
    if (img) {
      var pal = palette.map(function (h) { return { hex: h, rgb: LD.hexToRgb(h) }; });
      for (var j = 0; j < img.data.length; j += 4) {
        if (img.data[j + 3] === 0) continue;
        var best = null, bd = Infinity;
        for (var k = 0; k < pal.length; k++) {
          var dr = img.data[j] - pal[k].rgb.r, dg = img.data[j + 1] - pal[k].rgb.g, db = img.data[j + 2] - pal[k].rgb.b;
          var d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; best = pal[k].hex; }
        }
        var m = best && map[best];
        if (!m) continue;
        img.data[j] = m.to.rgb.r;
        img.data[j + 1] = m.to.rgb.g;
        img.data[j + 2] = m.to.rgb.b;
      }
    }
    var kept = palette.filter(function (h) { return !map[h]; });
    return "글자색 " + Object.keys(matched).map(function (h) { return h + " → " + map[h].value + map[h].to.note; }).join(", ") +
      (kept.length ? " (그대로 둔 색: " + kept.join(", ") + ")" : "") +
      (missing.length ? " ⚠ 찾지 못한 색: " + missing.join(", ") : "");
  }

  // ------------------------------------------------------------ 색만 다른 강조 → 모양으로도 (굵게 + 밑줄, 밝기)
  //   fix.runs: [{ from: "#C62828", bold: true, underline: true, value?: "#7F1616" }]
  //   PSD: 그 색 구간의 글자 스타일에 가짜 굵게·밑줄(·색)을 켜요
  //   미리보기: 그 색 픽셀만 조금 두껍게 그리고, 그 구간 아래에 밑줄을 그어요 (근사)
  function applyEmphasis(layer, fix, isCmyk) {
    var map = {};
    (fix.runs || []).forEach(function (r) { map[String(r.from).toUpperCase()] = { run: r, to: r.value ? prepareColor(r.value, isCmyk) : null }; });
    var runs = layer.text.styleRuns || [];
    if (!runs.length) throw new Error("글자 구간(스타일)이 하나뿐이라 강조 구간을 찾을 수 없어요.");
    var palette = [];
    setTextStyle(layer.text, function (s) { var h = fillHex(s.fillColor); if (h && palette.indexOf(h) < 0) palette.push(h); });
    var hit = 0;
    runs.forEach(function (r) {
      var h = fillHex(r.style && r.style.fillColor), m = h && map[h];
      if (!m) return;
      if (m.run.bold) r.style.fauxBold = true;
      if (m.run.underline) r.style.underline = true;
      if (m.to) r.style.fillColor = m.to.fill;
      hit++;
    });
    if (!hit) throw new Error("강조할 색 구간을 찾지 못했어요: " + Object.keys(map).join(", "));

    var img = layer.imageData;
    if (img) {
      // 미리보기 그림: 강조 색마다 따로 (색이 여럿이면 굵게·밑줄도 색마다 다를 수 있어요)
      var pal = palette.map(function (h) { return { hex: h, rgb: LD.hexToRgb(h) }; });
      var W = img.width, H = img.height, masks = {};
      for (var p = 0; p < W * H; p++) {
        var j = p * 4;
        if (img.data[j + 3] === 0) continue;
        var best = null, bd = Infinity;
        for (var k = 0; k < pal.length; k++) {
          var dr = img.data[j] - pal[k].rgb.r, dg = img.data[j + 1] - pal[k].rgb.g, db = img.data[j + 2] - pal[k].rgb.b, d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; best = pal[k].hex; }
        }
        if (best && map[best]) {
          var M = masks[best] || (masks[best] = { mask: new Uint8Array(W * H), minX: W, maxX: -1, maxY: -1 });
          M.mask[p] = 1;
          var x = p % W, y = (p / W) | 0;
          if (x < M.minX) M.minX = x; if (x > M.maxX) M.maxX = x; if (y > M.maxY) M.maxY = y;
        }
      }
      var px = effectiveFontPx(layer.text) || 20;
      var colorOf = function (h) { return map[h].to ? map[h].to.rgb : LD.hexToRgb(map[h].run.from); };
      // 굵게(또는 색만 바꾸기): 원래 그림을 기준으로 강조 색 픽셀 주변을 같은 색으로 채워요
      var src = new Uint8ClampedArray(img.data);
      Object.keys(masks).forEach(function (h) {
        var M = masks[h], m = map[h], col = colorOf(h);
        if (m.run.bold) {
          var rr = Math.max(1, Math.round(px * 0.025));
          for (var y2 = 0; y2 < H; y2++) for (var x2 = 0; x2 < W; x2++) {
            var a = 0;
            for (var dy = -rr; dy <= rr; dy++) for (var dx = -rr; dx <= rr; dx++) {
              var sx = x2 + dx, sy = y2 + dy;
              if (sx < 0 || sy < 0 || sx >= W || sy >= H || dx * dx + dy * dy > rr * rr || !M.mask[sy * W + sx]) continue;
              a = Math.max(a, src[(sy * W + sx) * 4 + 3]);
            }
            var o = (y2 * W + x2) * 4;
            if (a > img.data[o + 3] || (a && M.mask[y2 * W + x2])) { img.data[o] = col.r; img.data[o + 1] = col.g; img.data[o + 2] = col.b; img.data[o + 3] = Math.max(a, img.data[o + 3]); }
          }
        } else if (m.to) {
          for (var q = 0; q < W * H; q++) if (M.mask[q]) { img.data[q * 4] = col.r; img.data[q * 4 + 1] = col.g; img.data[q * 4 + 2] = col.b; }
        }
      });
      // 밑줄: 강조 색마다 그 구간 아래 (글자 크기의 8% 띄우고 6% 굵기). 그림 밖이면 그림을 아래로 늘려요
      Object.keys(masks).forEach(function (h) {
        var M = masks[h], col = colorOf(h);
        if (!map[h].run.underline) return;
        var gap = Math.max(2, Math.round(px * 0.08)), th = Math.max(2, Math.round(px * 0.06));
        var y0 = M.maxY + gap, need = y0 + th - img.height;
        if (need > 0) {
          var grown = new Uint8ClampedArray(W * (img.height + need) * 4);
          grown.set(img.data);
          layer.imageData = img = { width: W, height: img.height + need, data: grown };
          layer.bottom = layer.top + img.height;
        }
        for (var yy = y0; yy < y0 + th; yy++) for (var xx = M.minX; xx <= M.maxX; xx++) {
          var u = (yy * W + xx) * 4;
          img.data[u] = col.r; img.data[u + 1] = col.g; img.data[u + 2] = col.b; img.data[u + 3] = 255;
        }
      });
    }
    return "강조 구간 " + (fix.runs || []).map(function (r) {
      return String(r.from).toUpperCase() + " " + [r.bold ? "굵게" : "", r.underline ? "밑줄" : "", r.value ? "색 " + r.value.toUpperCase() : ""].filter(Boolean).join("·");
    }).join(" / ");
  }

  // 양선형 보간으로 크기를 바꿔요 (프리멀티플라이드로 계산해서 가장자리 색 번짐을 막아요)
  function resample(img, scale) {
    var nw = Math.max(1, Math.round(img.width * scale));
    var nh = Math.max(1, Math.round(img.height * scale));
    var out = new Uint8ClampedArray(nw * nh * 4);
    for (var y = 0; y < nh; y++) {
      var sy = (y + 0.5) / scale - 0.5;
      var y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(img.height - 1, y0 + 1), fy = Math.min(1, Math.max(0, sy - y0));
      for (var x = 0; x < nw; x++) {
        var sx = (x + 0.5) / scale - 0.5;
        var x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(img.width - 1, x0 + 1), fx = Math.min(1, Math.max(0, sx - x0));
        var acc = [0, 0, 0, 0];
        var pts = [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]];
        for (var k = 0; k < 4; k++) {
          var i = (pts[k][1] * img.width + pts[k][0]) * 4, w = pts[k][2], a = img.data[i + 3] / 255;
          acc[0] += img.data[i] * a * w;
          acc[1] += img.data[i + 1] * a * w;
          acc[2] += img.data[i + 2] * a * w;
          acc[3] += a * w;
        }
        var o = (y * nw + x) * 4;
        if (acc[3] > 0) {
          out[o] = acc[0] / acc[3];
          out[o + 1] = acc[1] / acc[3];
          out[o + 2] = acc[2] / acc[3];
        }
        out[o + 3] = acc[3] * 255;
      }
    }
    return { width: nw, height: nh, data: out };
  }

  function applySize(layer, valuePt, ppi) {
    var cur = effectiveFontPx(layer.text);
    if (!cur) throw new Error("현재 글자 크기를 알 수 없어요.");
    var targetPx = LD.ptToPx(valuePt, ppi);
    var factor = targetPx / cur;
    setTextStyle(layer.text, function (s) {
      if (s.fontSize != null) s.fontSize = s.fontSize * factor;
      if (s.leading != null) s.leading = s.leading * factor;
    });
    // 미리보기: 글자 기준점(베이스라인 왼쪽)을 중심으로 픽셀을 늘려요 → 근사치
    var t = layer.text.transform || [1, 0, 0, 1, layer.left, layer.bottom];
    var ox = t[4], oy = t[5];
    if (layer.imageData) {
      var img = resample(layer.imageData, factor);
      var left = Math.round(ox + (layer.left - ox) * factor);
      var top = Math.round(oy + (layer.top - oy) * factor);
      layer.imageData = img;
      layer.left = left;
      layer.top = top;
      layer.right = left + img.width;
      layer.bottom = top + img.height;
    }
    return "글자 크기 → " + LD.round(valuePt, 1) + "pt (×" + LD.round(factor, 2) + ")";
  }

  // 굵게: 포토샵 '가짜 굵게(Faux Bold)'를 켜요. 미리보기는 글자 모양을 조금 두껍게(팽창) 그려서 근사해요.
  function applyWeight(layer) {
    setTextStyle(layer.text, function (s) { s.fauxBold = true; });
    var img = layer.imageData;
    var px = effectiveFontPx(layer.text) || 20;
    var r = Math.max(1, Math.round(px * 0.025));
    if (img) {
      var W = img.width, H = img.height, nw = W + 2 * r, nh = H + 2 * r;
      var out = new Uint8ClampedArray(nw * nh * 4);
      for (var y = 0; y < nh; y++) {
        for (var x = 0; x < nw; x++) {
          var best = -1, bi = 0;
          for (var dy = -r; dy <= r; dy++) {
            var sy = y - r + dy;
            if (sy < 0 || sy >= H) continue;
            for (var dx = -r; dx <= r; dx++) {
              if (dx * dx + dy * dy > r * r) continue;
              var sx = x - r + dx;
              if (sx < 0 || sx >= W) continue;
              var si = (sy * W + sx) * 4;
              if (img.data[si + 3] > best) { best = img.data[si + 3]; bi = si; }
            }
          }
          if (best <= 0) continue;
          var o = (y * nw + x) * 4;
          out[o] = img.data[bi]; out[o + 1] = img.data[bi + 1]; out[o + 2] = img.data[bi + 2]; out[o + 3] = best;
        }
      }
      layer.imageData = { width: nw, height: nh, data: out };
      layer.left -= r; layer.top -= r; layer.right = layer.left + nw; layer.bottom = layer.top + nh;
    }
    return "가짜 굵게(Faux Bold) 켜기 — 작은 글씨에서는 번져 보일 수 있어요. 같은 글꼴의 Regular로 바꾸면 더 좋아요";
  }

  // 글꼴 바꾸기: 모든 글자 구간의 글꼴을 fix.postScriptName 으로 (fix.upright 면 가짜 기울임도 꺼요).
  //   포토샵에 그 글꼴이 설치돼 있어야 제대로 보여요 (엔진은 설치돼 있을 때만 이 수정을 만들어요).
  //   미리보기: opts.renderText 가 있고 글자색이 하나면 새 글꼴로 글자 그림을 다시 그려요 → 근사치 (정렬·줄 간격은 대략)
  function applyFont(layer, fix, opts) {
    if (!fix.postScriptName) throw new Error("바꿀 글꼴 이름(postScriptName)이 필요해요.");
    var colors = [];
    setTextStyle(layer.text, function (s) {
      s.font = { name: fix.postScriptName };
      if (fix.upright) s.fauxItalic = false;
      var h = fillHex(s.fillColor);
      if (h && colors.indexOf(h) < 0) colors.push(h);
    });
    var label = (fix.family || fix.postScriptName) + (fix.weight ? " " + fix.weight : "");
    var px = effectiveFontPx(layer.text);
    var img = null;
    if (opts && opts.renderText && layer.imageData && px && colors.length <= 1) {
      img = opts.renderText(String(layer.text.text || ""), px, colors[0] || "#000000", fix.postScriptName, { cssFamilies: fix.cssFamilies || [], weight: fix.weight || "regular" });
    }
    if (!img) return { message: "글꼴 → " + label + " (미리보기에는 반영 안 됨, 포토샵에서 열면 반영돼요)", redrawn: false };
    placeRedrawn(layer, img, px);
    return { message: "글꼴 → " + label + " (미리보기는 근사치)", redrawn: true };
  }

  // '모두 대문자(All Caps)' 끄기: 글자 내용은 그대로, 보이는 모양만 입력한 대소문자로 (fix.caps "normal")
  //   미리보기: opts.renderText 가 있고 글자색이 하나면 입력한 글자를 다시 그려요 (원래 글꼴이 없으면 비슷한 고딕, 근사치)
  function applyCaps(layer, fix, opts) {
    var colors = [];
    setTextStyle(layer.text, function (s) {
      s.fontCaps = 0;
      var h = fillHex(s.fillColor);
      if (h && colors.indexOf(h) < 0) colors.push(h);
    });
    var st = layer.text.style || {};
    var fontName = st.font && st.font.name;
    var px = effectiveFontPx(layer.text);
    var img = null;
    if (opts && opts.renderText && layer.imageData && px && colors.length <= 1) {
      img = opts.renderText(String(layer.text.text || ""), px, colors[0] || "#000000", fontName,
        { cssFamilies: fontName ? [fontName] : [], weight: /bold|black|heavy/i.test(fontName || "") || st.fauxBold ? "bold" : "regular" });
    }
    if (!img) return { message: "'모두 대문자' 끄기 (미리보기에는 반영 안 됨, 포토샵에서 열면 반영돼요)", redrawn: false };
    placeRedrawn(layer, img, px);
    return { message: "'모두 대문자' 끄기 (미리보기는 근사치)", redrawn: true };
  }

  // 다시 그린 글자 그림을 원래 글자 기준점(첫 줄 베이스라인)에 놓아요. 가운데·오른쪽 정렬이면 그 기준으로.
  //   renderText 는 첫 줄 베이스라인을 px × 1.05 에 그려요
  function placeRedrawn(layer, img, px) {
    var t = layer.text.transform || [1, 0, 0, 1, layer.left, layer.bottom];
    var just = (layer.text.paragraphStyle && layer.text.paragraphStyle.justification) || "left";
    var ax = Math.round(t[4]);
    layer.left = just === "center" ? Math.round(ax - img.width / 2) : just === "right" ? ax - img.width : ax;
    layer.top = Math.round(t[5] - px * 1.05);
    layer.imageData = img;
    layer.right = layer.left + img.width;
    layer.bottom = layer.top + img.height;
  }

  // 줄 간격(글자 크기의 배수)·자간(em).
  //   미리보기: 원래 글자 그림을 줄 덩어리 → 글자 덩어리로 나눠 늘어난 간격만큼 밀어요 (근사치).
  //   원래 글꼴 모양을 그대로 쓰니까 장식 글꼴도 모양이 바뀌지 않아요. 붙어 있는 글자는 함께 움직여요.
  function applySpacing(layer, fix) {
    var parts = [];
    var t = layer.text, base = t.style && t.style.fontSize;
    var st = t.style || {};
    var oldTracking = st.tracking || 0;
    var autoOld = st.autoLeading === true || (st.autoLeading == null && st.leading == null);
    var oldLeading = autoOld ? (base || 0) * 1.2 : st.leading;
    setTextStyle(t, function (s) {
      var size = s.fontSize != null ? s.fontSize : base;
      if (fix.lineHeight != null && size) { s.autoLeading = false; s.leading = size * fix.lineHeight; }
      if (fix.letterSpacingEm != null) s.tracking = Math.round(fix.letterSpacingEm * 1000);
    });
    if (fix.lineHeight != null) parts.push("줄 간격 → 글자 크기의 " + fix.lineHeight + "배");
    if (fix.letterSpacingEm != null) parts.push("자간 → " + Math.round(fix.letterSpacingEm * 1000) + " (" + fix.letterSpacingEm + "em)");
    if (!parts.length) throw new Error("lineHeight 나 letterSpacingEm 이 필요해요.");
    // 미리보기
    var px = effectiveFontPx(t);
    var scale = base ? (px || 0) / base : 1;
    var dx = fix.letterSpacingEm != null && px ? (fix.letterSpacingEm - oldTracking / 1000) * px : 0;
    var dy = fix.lineHeight != null && base && oldLeading ? (base * fix.lineHeight - oldLeading) * scale : 0;
    var lines = String(t.text || "").split(/\r\n|\r|\n/);
    var just = (t.paragraphStyle && t.paragraphStyle.justification) || "left";
    var shifted = layer.imageData ? shiftGlyphs(layer.imageData, lines, dx, dy, just) : null;
    if (!shifted) return { message: parts.join(", ") + " (미리보기에는 반영 안 됨, 포토샵에서 열면 반영돼요)", redrawn: false };
    layer.imageData = shifted.img;
    layer.left += shifted.offsetX;
    layer.top += shifted.offsetY;
    layer.right = layer.left + shifted.img.width;
    layer.bottom = layer.top + shifted.img.height;
    return { message: parts.join(", ") + " (미리보기는 근사치)", redrawn: true };
  }

  // 글자 그림을 줄 → 글자 덩어리로 나눠 밀기. 나누기 어려우면 null
  //   dx: 글자 하나마다 늘어나는 간격(px) · dy: 줄 하나마다 늘어나는 간격(px) · lines: 줄마다 글자
  function shiftGlyphs(img, lines, dx, dy, just) {
    var W = img.width, H = img.height, D = img.data;
    if (!W || !H || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return null;
    var ink = function (x, y) { return D[(y * W + x) * 4 + 3] > 8; };
    // 1) 줄 덩어리: 잉크가 있는 가로줄 묶음. 줄 수와 다르면 가장 좁은 틈부터 합쳐요
    var bands = runs(H, function (y) { for (var x = 0; x < W; x++) if (ink(x, y)) return true; return false; });
    var want = lines.filter(function (l) { return l.trim(); }).length || 1;
    bands = mergeTo(bands, want);
    if (bands.length !== want) { if (Math.abs(dy) >= 0.5) return null; bands = [{ a: 0, b: H - 1 }]; }
    var textLines = lines.filter(function (l) { return l.trim(); });
    // 2) 글자 덩어리: 줄 안에서 '이어진 잉크 조각'(연결 요소)을 찾아 글자로 묶어요 (11/26)
    //    세로줄로 자르면 자간이 좁아 겹친 글자(LGBTQIA+, 자간 -120)를 가르지 못해서 조각 단위로 바꿨어요.
    //    한 글자가 여러 조각(이 = ㅇ + ㅣ, Q의 꼬리)이면 겹치거나 가장 가까운 조각끼리 합쳐 글자 수에 맞춰요.
    //    조각 수 = 글자 수면 글자 순서대로 정확히 밀고, 다르면(글자끼리 붙음) 위치로 어림해요.
    var lab = new Int32Array(W * H), shiftOf = [null], stack = [];
    var lineGroups = [];
    bands.forEach(function (band, li) {
      var comps = [];
      for (var y0 = band.a; y0 <= band.b; y0++) {
        for (var x0 = 0; x0 < W; x0++) {
          if (lab[y0 * W + x0] || !ink(x0, y0)) continue;
          var id = shiftOf.length, c = { id: id, minx: x0, maxx: x0 };
          shiftOf.push(null);
          lab[y0 * W + x0] = id; stack.push(y0 * W + x0);
          while (stack.length) {
            var k = stack.pop(), px = k % W, py = (k - px) / W;
            if (px < c.minx) c.minx = px;
            if (px > c.maxx) c.maxx = px;
            for (var ny = py - 1; ny <= py + 1; ny++) {
              if (ny < band.a || ny > band.b) continue;
              for (var nx = px - 1; nx <= px + 1; nx++) {
                if (nx < 0 || nx >= W) continue;
                var q = ny * W + nx;
                if (!lab[q] && ink(nx, ny)) { lab[q] = id; stack.push(q); }
              }
            }
          }
          comps.push(c);
        }
      }
      if (!comps.length) return;
      comps.sort(function (a, b) { return a.minx - b.minx; });
      // 가로로 절반 넘게 겹치는 조각은 한 글자 (가 위의 받침, Q의 꼬리, i의 점)
      var groups = [];
      comps.forEach(function (c) {
        var g = groups[groups.length - 1];
        var ov = g ? Math.min(g.maxx, c.maxx) - Math.max(g.minx, c.minx) : -1;
        if (g && ov > 0.5 * Math.min(g.maxx - g.minx + 1, c.maxx - c.minx + 1)) {
          g.comps.push(c); g.minx = Math.min(g.minx, c.minx); g.maxx = Math.max(g.maxx, c.maxx);
        } else groups.push({ comps: [c], minx: c.minx, maxx: c.maxx });
      });
      var text = textLines[li] || textLines[0] || "";
      var chars = Array.from(text.replace(/\s+$/, ""));
      var slots = [];
      chars.forEach(function (ch, i) { if (ch.trim()) slots.push(i); });
      var glyphCount = slots.length || 1;
      while (groups.length > glyphCount) { // 가장 가까운 이웃끼리 합쳐요
        var bi = 0, bg = Infinity;
        for (var i = 0; i < groups.length - 1; i++) { var gp = groups[i + 1].minx - groups[i].maxx; if (gp < bg) { bg = gp; bi = i; } }
        var A = groups[bi], B = groups[bi + 1];
        groups.splice(bi, 2, { comps: A.comps.concat(B.comps), minx: Math.min(A.minx, B.minx), maxx: Math.max(A.maxx, B.maxx) });
      }
      // 글자끼리 붙어서 조각 < 글자 수면: 넓은 조각에 글자 몇 개가 들었는지 폭으로 나눠 정하고,
      //   글자 사이를 지나는 '구불구불한 자르는 선'(잉크가 가장 적은 길)으로 나눠요. 직선으로 자르면 T의 가로획·Q의 꼬리가 잘려요
      var gx0 = groups[0].minx, gx1 = groups[groups.length - 1].maxx, gadv = (gx1 - gx0 + 1) / glyphCount;
      var ks = groups.map(function (g) { return Math.max(1, Math.round((g.maxx - g.minx + 1) / gadv)); });
      var sum = function () { return ks.reduce(function (a, b) { return a + b; }, 0); };
      while (sum() > glyphCount) { var r = -1; ks.forEach(function (k, i) { if (k > 1 && (r < 0 || k > ks[r])) r = i; }); if (r < 0) break; ks[r]--; }
      while (sum() < glyphCount) { var a2 = 0; ks.forEach(function (k, i) { if ((groups[i].maxx - groups[i].minx) / k > (groups[a2].maxx - groups[a2].minx) / ks[a2]) a2 = i; }); ks[a2]++; }
      var slot = 0;
      groups.forEach(function (g, gi) {
        var k = ks[gi], w = g.maxx - g.minx + 1;
        var mine = {};
        g.comps.forEach(function (c) { mine[c.id] = true; shiftOf[c.id] = g; });
        g.seams = [];
        for (var j = 1; j < k; j++) g.seams.push(findSeam(lab, D, W, band, mine, Math.round(g.minx + (w * j) / k), Math.max(2, Math.round((w / k) * 0.45))));
        g.shifts = [];
        for (var p = 0; p < k; p++) g.shifts.push(Math.round((slots[Math.min(slot + p, slots.length - 1)] || 0) * dx));
        slot += k;
        g.sx = g.shifts[0]; g.sxMax = g.shifts[g.shifts.length - 1]; g.sy = Math.round(li * dy); g.line = li; g.top = band.a;
      });
      lineGroups.push({ band: band, groups: groups });
    });
    if (!lineGroups.length) return null;
    // 줄마다 늘어난 폭 → 가운데·오른쪽 정렬이면 줄을 그만큼 왼쪽으로
    lineGroups.forEach(function (L) {
      var g = Math.max.apply(null, L.groups.map(function (x) { return x.sxMax; }));
      var back = just === "center" ? Math.round(g / 2) : just === "right" ? g : 0;
      L.groups.forEach(function (x) { x.shifts = x.shifts.map(function (v) { return v - back; }); x.sx = x.shifts[0]; x.sxMax = x.shifts[x.shifts.length - 1]; });
    });
    var minX = 0, minY = 0, maxX = W, maxY = H;
    lineGroups.forEach(function (L) { L.groups.forEach(function (g) {
      minX = Math.min(minX, g.minx + g.sx); maxX = Math.max(maxX, g.maxx + 1 + g.sxMax);
      minY = Math.min(minY, L.band.a + g.sy); maxY = Math.max(maxY, L.band.b + 1 + g.sy);
    }); });
    var NW = maxX - minX, NH = maxY - minY, out = new Uint8ClampedArray(NW * NH * 4);
    lineGroups.forEach(function (L) {
      var gs = L.groups;
      for (var y = L.band.a; y <= L.band.b; y++) {
        for (var x = 0; x < W; x++) {
          var k = y * W + x, si = k * 4, a = D[si + 3];
          if (!a) continue;
          var g = lab[k] ? shiftOf[lab[k]] : null;
          if (!g) { // 아주 옅은 가장자리 픽셀: 가로로 가장 가까운 글자에 붙여요
            var best = Infinity;
            for (var i = 0; i < gs.length; i++) {
              var dd = x < gs[i].minx ? gs[i].minx - x : x > gs[i].maxx ? x - gs[i].maxx : 0;
              if (dd < best) { best = dd; g = gs[i]; }
            }
          }
          if (!g) continue;
          var piece = 0; // 이 픽셀이 자르는 선 몇 개의 오른쪽에 있나 = 조각 안 몇 번째 글자
          for (var si2 = 0; si2 < g.seams.length; si2++) if (x > g.seams[si2][y - L.band.a]) piece++;
          var oi = ((y + g.sy - minY) * NW + (x + g.shifts[piece] - minX)) * 4;
          if (a >= out[oi + 3]) { out[oi] = D[si]; out[oi + 1] = D[si + 1]; out[oi + 2] = D[si + 2]; out[oi + 3] = a; }
        }
      }
    });
    return { img: { width: NW, height: NH, data: out }, offsetX: minX, offsetY: minY };
  }
  // 위에서 아래로 내려가며 이 글자 조각(mine)의 잉크를 가장 적게 지나는 세로 '자르는 선' (줄마다 한 칸씩만 옆으로)
  //   돌려주는 값: 줄마다 자르는 x (그 x 까지는 왼쪽 글자)
  function findSeam(lab, D, W, band, mine, target, win) {
    var x0 = Math.max(0, target - win), x1 = Math.min(W - 1, target + win), n = x1 - x0 + 1, rows = band.b - band.a + 1;
    var cost = new Float64Array(n), from = new Int32Array(rows * n);
    var c = function (x, y) { var k = y * W + x; return lab[k] && mine[lab[k]] ? D[k * 4 + 3] : 0; };
    for (var i = 0; i < n; i++) cost[i] = c(x0 + i, band.a) + Math.abs(x0 + i - target) * 0.01;
    for (var r = 1; r < rows; r++) {
      var next = new Float64Array(n);
      for (var i2 = 0; i2 < n; i2++) {
        var best = i2, bv = cost[i2];
        if (i2 > 0 && cost[i2 - 1] + 1 < bv) { bv = cost[i2 - 1] + 1; best = i2 - 1; }
        if (i2 < n - 1 && cost[i2 + 1] + 1 < bv) { bv = cost[i2 + 1] + 1; best = i2 + 1; }
        next[i2] = bv + c(x0 + i2, band.a + r);
        from[r * n + i2] = best;
      }
      cost = next;
    }
    var end = 0;
    for (var i3 = 1; i3 < n; i3++) if (cost[i3] < cost[end]) end = i3;
    var seam = new Int32Array(rows);
    for (var r2 = rows - 1; r2 >= 0; r2--) { seam[r2] = x0 + end; if (r2) end = from[r2 * n + end]; }
    return seam;
  }

  // 조건이 참인 칸이 이어진 구간들 [{a, b}]
  function runs(n, has) {
    var out = [], start = -1;
    for (var i = 0; i < n; i++) {
      if (has(i)) { if (start < 0) start = i; }
      else if (start >= 0) { out.push({ a: start, b: i - 1 }); start = -1; }
    }
    if (start >= 0) out.push({ a: start, b: n - 1 });
    return out;
  }
  // 구간이 want 개보다 많으면, 틈이 가장 좁은 이웃끼리 합쳐요
  function mergeTo(list, want) {
    list = list.slice();
    while (list.length > want) {
      var best = 0, gap = Infinity;
      for (var i = 0; i < list.length - 1; i++) { var g = list[i + 1].a - list[i].b; if (g < gap) { gap = g; best = i; } }
      list.splice(best, 2, { a: list[best].a, b: list[best + 1].b });
    }
    return list;
  }

  // 글자 크기를 키운 뒤(또는 글꼴을 바꿔 폭이 달라진 뒤): 포스터 밖으로 나가거나 다른 글자와 겹치는지
  //   changed: [레이어 id] (모두 '글자를 키웠더니') 또는 { 레이어 id: "글꼴을 바꿨더니" ... }
  function layoutWarnings(psd, changed) {
    var verbOf = {};
    if (Array.isArray(changed)) changed.forEach(function (id) { verbOf[id] = "글자를 키웠더니"; });
    else Object.keys(changed || {}).forEach(function (id) { verbOf[id] = changed[id]; });
    var texts = [];
    (function walk(list) {
      list.forEach(function (l) {
        if (l.children) walk(l.children);
        else if (l.text && !l.hidden && l.right > l.left) texts.push(l);
      });
    })(psd.children || []);
    var out = [];
    texts.forEach(function (l) {
      var verb = verbOf[l.id];
      if (!verb) return;
      var name = "'" + (l.name || l.id) + "'";
      if (l.left < 0 || l.top < 0 || l.right > psd.width || l.bottom > psd.height) out.push(name + " " + verb + " 포스터 밖으로 나가요. 위치를 옮기거나 여러 줄로 나눠 주세요.");
      texts.forEach(function (o) {
        if (o === l) return;
        var w = Math.min(l.right, o.right) - Math.max(l.left, o.left), h = Math.min(l.bottom, o.bottom) - Math.max(l.top, o.top);
        if (w > 2 && h > 2) out.push(name + " " + verb + " '" + (o.name || o.id) + "'와(과) 겹쳐요. 위치나 간격을 조정해 주세요.");
      });
    });
    return out;
  }

  /*
   * 글자 둘레 외곽선 (12/4, 9.psd): 레이어 효과 '획'(바깥, 단색)을 넣어요. 글자색은 그대로예요.
   *   fix: { type: "outline", color: "#321C04", widthPx: 15 }  (widthPx = 문서 px)
   *   이미 켜진 획이 있으면 바꾸지 않아요 (디자이너가 정한 외곽선)
   */
  function applyOutline(layer, fix, isCmyk) {
    if (!layer.text) throw new Error("글자 레이어가 아니에요");
    var fx = layer.effects || {};
    var have = Array.isArray(fx.stroke) ? fx.stroke : fx.stroke ? [fx.stroke] : [];
    if (!fx.disabled && have.some(function (e) { return e && e.enabled !== false && e.present !== false; }))
      throw new Error("이미 외곽선(획)이 있어서 바꾸지 않았어요.");
    var c = prepareColor(fix.color, isCmyk);
    var w = Math.max(1, Math.round(fix.widthPx || 2));
    fx.stroke = [{ present: true, showInDialog: true, enabled: true, overprint: false, size: { units: "Pixels", value: w },
      position: "outside", fillType: "color", blendMode: "normal", opacity: 1, color: c.fill }];
    fx.disabled = false;
    layer.effects = fx;
    return "글자 둘레에 " + w + "px 외곽선 " + fix.color + c.note;
  }

  function applyBackplate(found, fix, ppi, newId, isCmyk) {
    var layer = found.layer;
    var rgb = LD.hexToRgb(fix.color || "#FFFFFF");
    if (!rgb) throw new Error("배경 띠 색 형식이 잘못됐어요: " + fix.color);
    if (isCmyk) {
      // 저장할 때 CMYK로 바뀌니까 인쇄로 낼 수 있는 색으로 미리 맞춰요
      var pct = LD.cmykPercent(LD.rgbToCmyk(rgb.r, rgb.g, rgb.b));
      rgb = LD.cmykToRgb(pct.c / 100, pct.m / 100, pct.y / 100, pct.k / 100);
    }
    var opacity = fix.opacity == null ? 0.85 : fix.opacity;
    var pad = Math.round(((fix.paddingMm == null ? 1.5 : fix.paddingMm) / MM_PER_INCH) * ppi);
    var left = layer.left - pad, top = layer.top - pad, right = layer.right + pad, bottom = layer.bottom + pad;
    var w = right - left, h = bottom - top;
    var data = new Uint8ClampedArray(w * h * 4);
    for (var i = 0; i < w * h; i++) {
      data[i * 4] = rgb.r;
      data[i * 4 + 1] = rgb.g;
      data[i * 4 + 2] = rgb.b;
      data[i * 4 + 3] = 255;
    }
    var plate = {
      id: newId,
      name: "접근성 배경 띠 · " + (layer.name || layer.id),
      left: left, top: top, right: right, bottom: bottom,
      opacity: opacity,
      blendMode: "normal",
      imageData: { width: w, height: h, data: data }
    };
    // ag-psd 목록은 아래부터라서, 글자 레이어 바로 앞에 넣으면 '바로 아래'가 돼요
    found.siblings.splice(found.index, 0, plate);
    return { message: "배경 띠 추가 (" + (fix.color || "#FFFFFF").toUpperCase() + ", " + Math.round(opacity * 100) + "%, 여백 " + pad + "px)", layerId: newId };
  }

  // ------------------------------------------------------------ 전체

  /*
   * fixes: [{ layerId, type, ... }]  — 형식은 docs/apply-fixes.md
   * 돌려주는 값: { psd, applied: [...], skipped: [...], warnings: [...], previewMatchesOriginal }
   */
  function applyFixes(originalPsd, fixes, opts) {
    opts = opts || {};
    var psd = clone(originalPsd);
    var ppi = getPpi(psd);
    var applied = [], skipped = [], warnings = [];

    // 미리보기를 믿을 수 있는지: 원본을 다시 합성해서 저장된 합성 이미지와 비교
    // opts.quick: 원본 비교와 전체 합성을 건너뛰어요 (항목별 미리보기용. 결과 psd.imageData 는 원본 그대로)
    var recomposed = opts.quick ? { imageData: null, warnings: [] } : compositePsd(psd);
    var cmp = compareImageData(recomposed.imageData, psd.imageData);
    var previewMatchesOriginal = cmp ? cmp.meanDiff < 2 : null;
    if (cmp && !previewMatchesOriginal) warnings.push("이 PSD는 다시 합성한 결과가 원본과 달라요 (평균 차이 " + LD.round(cmp.meanDiff, 1) + "). 미리보기는 참고용이에요.");
    warnings = warnings.concat(recomposed.warnings);

    var nextId = maxId(psd.children || []) + 1;
    var sizedIds = [], changedIds = {}, spacingNote = false;
    // 배경 띠는 레이어 순서를 바꾸니까 맨 마지막에 처리해요
    var late = { backplate: 1 };
    // 강조(굵게·밑줄)는 원래 글자색으로 구간을 찾으니까, 글자색을 바꾸기 전에 먼저 처리해요
    //   (같은 글자에 글자색 수정이 함께 있으면, 색이 먼저 바뀌어 강조할 구간을 못 찾았어요)
    var ordered = fixes.filter(function (f) { return f.type === "emphasis"; })
      .concat(fixes.filter(function (f) { return !late[f.type] && f.type !== "emphasis"; }))
      .concat(fixes.filter(function (f) { return f.type === "backplate"; }));

    for (var i = 0; i < ordered.length; i++) {
      var f = ordered[i];
      var found = findLayer(psd.children || [], f.layerId);
      if (!found) { skipped.push({ fix: f, reason: "레이어를 찾지 못했어요." }); continue; }
      if (!found.layer.text) { skipped.push({ fix: f, reason: "텍스트 레이어가 아니에요." }); continue; }
      try {
        if (f.type === "color") applied.push({ fix: f, message: applyColor(found.layer, f, psd.colorMode === 4) });
        else if (f.type === "size") { applied.push({ fix: f, message: applySize(found.layer, f.valuePt, ppi) }); sizedIds.push(f.layerId); }
        else if (f.type === "weight" && f.postScriptName) {
          // 같은 글꼴의 진짜 굵은 글꼴로 (엔진은 그 글꼴이 있을 때만 이렇게 만들어요). 글꼴 바꾸기와 같은 방식
          var wr = applyFont(found.layer, f, opts);
          applied.push({ fix: f, message: wr.message.replace(/^글꼴 → /, "굵기 → ") });
          if (wr.redrawn) changedIds[f.layerId] = "굵은 글꼴로 바꿨더니";
        }
        else if (f.type === "weight") applied.push({ fix: f, message: applyWeight(found.layer) });
        else if (f.type === "caps") {
          var cr = applyCaps(found.layer, f, opts);
          applied.push({ fix: f, message: cr.message });
          if (cr.redrawn) changedIds[f.layerId] = "대문자를 껐더니";
        }
        else if (f.type === "font") {
          var fr = applyFont(found.layer, f, opts);
          applied.push({ fix: f, message: fr.message });
          if (fr.redrawn) changedIds[f.layerId] = "글꼴을 바꿨더니";
        }
        else if (f.type === "emphasis") applied.push({ fix: f, message: applyEmphasis(found.layer, f, psd.colorMode === 4) });
        else if (f.type === "outline") applied.push({ fix: f, message: applyOutline(found.layer, f, psd.colorMode === 4) });
        else if (f.type === "spacing") {
          var sr = applySpacing(found.layer, f);
          applied.push({ fix: f, message: sr.message });
          if (sr.redrawn) changedIds[f.layerId] = "간격을 넓혔더니";
          else spacingNote = true;
        }
        else if (f.type === "backplate") {
          var r = applyBackplate(found, f, ppi, nextId++, psd.colorMode === 4);
          applied.push({ fix: f, message: r.message, createdLayerId: r.layerId });
        } else skipped.push({ fix: f, reason: "모르는 수정 종류예요: " + f.type });
      } catch (e) {
        skipped.push({ fix: f, reason: e.message });
      }
    }

    if (spacingNote) warnings.push("일부 줄 간격·자간 변경은 미리보기에 보이지 않아요. 포토샵에서 파일을 열면 반영돼요.");
    sizedIds.forEach(function (id) { changedIds[id] = "글자를 키웠더니"; });
    warnings = warnings.concat(layoutWarnings(psd, changedIds));
    if (!opts.quick) psd.imageData = compositePsd(psd).imageData;
    return { psd: psd, applied: applied, skipped: skipped, warnings: warnings, previewMatchesOriginal: previewMatchesOriginal };
  }

  // 결과 PSD를 쓸 때 쓰는 옵션: 포토샵이 열 때 글자를 새로 그리게 해요.
  var WRITE_OPTIONS = { invalidateTextLayers: true };

  return {
    applyFixes: applyFixes,
    compositePsd: compositePsd,
    compareImageData: compareImageData,
    findLayer: findLayer,
    WRITE_OPTIONS: WRITE_OPTIONS
  };
});
