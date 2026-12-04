/*
 * color.js — 대비 계산과 '같은 색상, 밝기만 조절' 추천색 찾기 (OKLCH)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.EngineColor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
  }
  function rgbToHex(rgb) {
    return "#" + rgb.map(function (v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16).toUpperCase();
      return s.length < 2 ? "0" + s : s;
    }).join("");
  }
  function toLinear(v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function fromLinear(l) {
    var v = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
    return v * 255;
  }

  // WCAG 상대 휘도와 대비
  function luminance(rgb) {
    return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
  }
  function contrastLum(l1, l2) {
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function contrast(a, b) {
    return contrastLum(luminance(a), luminance(b));
  }

  // 반투명 글자: 글자색 × 불투명도 + 배경 × (1 − 불투명도)  (화면 공간에서 섞음, 포토샵 '표준' 혼합)
  function blend(fg, bg, alpha) {
    return [fg[0] * alpha + bg[0] * (1 - alpha), fg[1] * alpha + bg[1] * (1 - alpha), fg[2] * alpha + bg[2] * (1 - alpha)];
  }

  // ---------------------------------------------------------------- 혼합 모드 (포토샵 레이어 '표준' 말고 곱하기·스크린 등)
  //   top: 글자(위) 색, bottom: 아래 배경 색 (0~255 [r,g,b]). 돌려주는 값: 섞인 색 [r,g,b], 계산식이 없는 모드면 null
  //   식: W3C Compositing and Blending Level 1 (multiply·screen·overlay·darken·lighten·color-dodge·color-burn·
  //       hard-light·soft-light·difference·exclusion·hue·saturation·color·luminosity) + 포토샵 전용 모드의 알려진 식
  //       (linear burn·linear dodge·subtract·divide·vivid·linear·pin light·hard mix·darker·lighter color)
  var SEPARABLE = {
    "normal": function (b, s) { return s; },
    "pass through": function (b, s) { return s; },
    "dissolve": function (b, s) { return s; },
    "multiply": function (b, s) { return b * s; },
    "screen": function (b, s) { return b + s - b * s; },
    "overlay": function (b, s) { return hardLight(s, b); },
    "darken": Math.min,
    "lighten": Math.max,
    "color dodge": colorDodge,
    "color burn": colorBurn,
    "hard light": hardLight,
    "soft light": function (b, s) {
      if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
      var d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
      return b + (2 * s - 1) * (d - b);
    },
    "difference": function (b, s) { return Math.abs(b - s); },
    "exclusion": function (b, s) { return b + s - 2 * b * s; },
    "linear burn": function (b, s) { return Math.max(0, b + s - 1); },
    "linear dodge": function (b, s) { return Math.min(1, b + s); },
    "subtract": function (b, s) { return Math.max(0, b - s); },
    "subtraction": function (b, s) { return Math.max(0, b - s); },
    "divide": function (b, s) { return s === 0 ? 1 : Math.min(1, b / s); },
    "vivid light": function (b, s) { return s <= 0.5 ? colorBurn(b, 2 * s) : colorDodge(b, 2 * (s - 0.5)); },
    "linear light": function (b, s) { return Math.min(1, Math.max(0, b + 2 * s - 1)); },
    "pin light": function (b, s) { return s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1); },
    "hard mix": function (b, s) { return b + s >= 1 ? 1 : 0; }
  };
  function colorDodge(b, s) { return b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)); }
  function colorBurn(b, s) { return b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s); }
  function hardLight(b, s) { return s <= 0.5 ? b * 2 * s : b + (2 * s - 1) - b * (2 * s - 1); }
  // 색상·채도·색·광도 (W3C 비분리 모드)
  function lum(c) { return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; }
  function clipColor(c) {
    var l = lum(c), n = Math.min(c[0], c[1], c[2]), x = Math.max(c[0], c[1], c[2]);
    return c.map(function (v) {
      if (n < 0) v = l + ((v - l) * l) / (l - n);
      if (x > 1) v = l + ((v - l) * (1 - l)) / (x - l);
      return v;
    });
  }
  function setLum(c, l) { var d = l - lum(c); return clipColor([c[0] + d, c[1] + d, c[2] + d]); }
  function sat(c) { return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]); }
  function setSat(c, s) {
    var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    return c.map(function (v) { return mx === mn ? 0 : v === mx ? s : v === mn ? 0 : ((v - mn) * s) / (mx - mn); });
  }
  var NONSEPARABLE = {
    "hue": function (b, s) { return setLum(setSat(s, sat(b)), lum(b)); },
    "saturation": function (b, s) { return setLum(setSat(b, sat(s)), lum(b)); },
    "color": function (b, s) { return setLum(s, lum(b)); },
    "luminosity": function (b, s) { return setLum(b, lum(s)); },
    "darker color": function (b, s) { return lum(s) < lum(b) ? s : b; },
    "lighter color": function (b, s) { return lum(s) > lum(b) ? s : b; }
  };
  function blendModeColor(top, bottom, mode) {
    mode = String(mode || "normal").toLowerCase();
    var b = bottom.map(function (v) { return v / 255; }), s = top.map(function (v) { return v / 255; });
    var out;
    if (SEPARABLE[mode]) out = [0, 1, 2].map(function (i) { return SEPARABLE[mode](b[i], s[i]); });
    else if (NONSEPARABLE[mode]) out = NONSEPARABLE[mode](b, s);
    else return null;
    return out.map(function (v) { return Math.max(0, Math.min(255, v * 255)); });
  }
  function blendModeSupported(mode) {
    mode = String(mode || "normal").toLowerCase();
    return !!(SEPARABLE[mode] || NONSEPARABLE[mode]);
  }

  // PSD에 실제로 들어가는 대로 섞기: 레이어 불투명도는 0~255 단계로 저장되고, 섞인 색도 0~255 정수예요.
  //   (소수점 그대로 계산하면 '통과'라고 한 배경 띠가 다시 검사하면 4.49:1처럼 조금 모자랄 수 있어요)
  function blendStored(fg, bg, alpha) {
    return blend(fg, bg, Math.round(alpha * 255) / 255).map(Math.round);
  }

  // ---------------------------------------------------------------- OKLab / OKLCH (Björn Ottosson, 2020)
  function rgbToOklab(rgb) {
    var r = toLinear(rgb[0]), g = toLinear(rgb[1]), b = toLinear(rgb[2]);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ];
  }
  function oklabToLinear(lab) {
    var l = Math.pow(lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2], 3);
    var m = Math.pow(lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2], 3);
    var s = Math.pow(lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2], 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
  }
  function rgbToOklch(rgb) {
    var lab = rgbToOklab(rgb);
    return { L: lab[0], C: Math.hypot(lab[1], lab[2]), h: Math.atan2(lab[2], lab[1]) };
  }
  // 화면에 낼 수 없는 색이면 채도(C)를 줄여서 맞춰요
  function oklchToRgb(lch) {
    var C = lch.C;
    for (var i = 0; i < 30; i++) {
      var lin = oklabToLinear([lch.L, C * Math.cos(lch.h), C * Math.sin(lch.h)]);
      var ok = lin.every(function (v) { return v >= -1e-4 && v <= 1 + 1e-4; });
      if (ok) return lin.map(function (v) { return Math.max(0, Math.min(255, fromLinear(Math.max(0, Math.min(1, v))))); });
      C *= 0.85;
    }
    var g = fromLinear(Math.max(0, Math.min(1, Math.pow(lch.L, 3))));
    return [g, g, g];
  }

  // 실제로 넣을 색: #RRGGBB로 반올림한 색. 대비는 꼭 이 색으로 계산해요.
  //   (소수점 색으로 계산하면 4.50이 반올림 뒤 4.49가 되어, '통과'라고 한 색이 다시 검사하면 실패할 수 있어요)
  function oklchToHexRgb(lch) {
    return hexToRgb(rgbToHex(oklchToRgb(lch)));
  }

  /*
   * 글자색의 '색상'은 두고 밝기(L)만 바꿔서, 모든 배경 색에 대해 목표 대비를 넘는 색을 찾아요.
   *   bgLums: 배경 휘도 목록 (대표값 몇 개면 충분)
   *   maxShift: 밝기를 바꿀 수 있는 최대 폭 (OKLCH L, 0~1). 예술 목적이면 작게.
   * 돌려주는 값: { hex, contrast, passes, shift, direction } — 못 찾으면 가장 좋아진 색을 passes:false 로
   */
  function findAccessibleColor(textHex, bgLums, target, opts) {
    opts = opts || {};
    var maxShift = opts.maxShift == null ? 1 : opts.maxShift;
    var alpha = opts.alpha == null ? 1 : opts.alpha;
    var bgRgbs = opts.bgRgbs; // 반투명 글자면 배경 색이 필요해요
    var base = rgbToOklch(hexToRgb(textHex));

    function worst(rgb) {
      var min = Infinity;
      if (alpha < 1 && bgRgbs) {
        for (var i = 0; i < bgRgbs.length; i++) min = Math.min(min, contrast(blend(rgb, bgRgbs[i], alpha), bgRgbs[i]));
      } else {
        var l = luminance(rgb);
        for (var j = 0; j < bgLums.length; j++) min = Math.min(min, contrastLum(l, bgLums[j]));
      }
      return min;
    }

    var best = null;
    // opts.onlyDirection: "lighter" | "darker" — 한쪽으로만 찾아요 (밝은 글자는 밝게, 어두운 글자는 어둡게, 12/4)
    var dirs = opts.onlyDirection === "lighter" ? [1] : opts.onlyDirection === "darker" ? [-1] : [-1, 1];
    dirs.forEach(function (dir) {
      for (var step = 1; step <= 100; step++) {
        var shift = (step / 100) * dir;
        if (Math.abs(shift) > maxShift + 1e-9) break;
        var L = base.L + shift;
        if (L < 0 || L > 1) break;
        var rgb = oklchToHexRgb({ L: L, C: base.C, h: base.h });
        var c = worst(rgb);
        var cand = { hex: rgbToHex(rgb), contrast: c, passes: c >= target, shift: Math.abs(shift), direction: dir < 0 ? "darker" : "lighter" };
        if (cand.passes) {
          if (!best || !best.passes || cand.shift < best.shift) best = cand;
          break; // 이 방향에서 가장 작은 변화
        }
        if (!best || (!best.passes && cand.contrast > best.contrast)) best = cand;
      }
    });
    return best;
  }

  // ---------------------------------------------------------------- 색각이상
  // 색각이상으로 보이는 색 (선형 RGB 행렬, 심한 정도 1.0). src/simulate.js 와 같은 값이에요.
  // 출처: Machado, Oliveira, Fernandes (2009) "A Physiologically-based Model for Simulation of Color Vision Deficiency"
  var CVD = {
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039]
  };
  function simulateCvd(rgb, type) {
    var m = CVD[type];
    if (!m) return rgb.slice();
    var r = toLinear(rgb[0]), g = toLinear(rgb[1]), b = toLinear(rgb[2]);
    return [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b].map(function (v) {
      return Math.max(0, Math.min(255, fromLinear(Math.max(0, Math.min(1, v)))));
    });
  }
  // 두 색이 눈에 얼마나 달라 보이는지 (OKLab 거리. 0.02 ≈ 겨우 구분, 0.1 이상이면 확실히 달라요)
  function deltaE(a, b) {
    var x = rgbToOklab(a), y = rgbToOklab(b);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  }

  return {
    simulateCvd: simulateCvd,
    deltaE: deltaE,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    luminance: luminance,
    contrast: contrast,
    contrastLum: contrastLum,
    blend: blend,
    blendStored: blendStored,
    blendModeColor: blendModeColor,
    blendModeSupported: blendModeSupported,
    rgbToOklch: rgbToOklch,
    oklchToRgb: oklchToRgb,
    oklchToHexRgb: oklchToHexRgb,
    findAccessibleColor: findAccessibleColor
  };
});
