/*
 * engine.js — 검사 엔진 (기술 B 기준 구현)
 *
 * 입력: 공통 레이어 데이터 (docs/layer-data.md) + 보는 환경
 * 출력: 검사 결과 (docs/engine.md) — 목적에 따라 다르게 판정하고, 다르게 고치는 방법을 제안해요
 *
 *   const result = Engine.checkDocument(layerData, { medium: "wall", distanceM: 2, lighting: "normal" });
 *   const fixes  = Engine.toApplyFixes(result);   // → A 의 applyFixes 에 그대로 넣기
 *
 * 포토샵 없이 동작하는 순수 JS 예요 (Node·브라우저·UXP 공통).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./policies.js"), require("./color.js"), require("./roles.js"));
  } else {
    root.Engine = factory(root.EnginePolicies, root.EngineColor, root.EngineRoles);
  }
})(typeof self !== "undefined" ? self : this, function (DEFAULT_POLICIES, C, R) {
  "use strict";

  var STATUS_LABELS = { pass: "통과", warn: "주의", fail: "실패", advisory: "참고", conflict: "충돌" };
  var STATUS_ORDER = { conflict: 0, fail: 1, warn: 2, advisory: 3, pass: 4 };
  var ARCMIN = Math.PI / (180 * 60);

  function round(n, d) {
    var f = Math.pow(10, d == null ? 2 : d);
    return Math.round(n * f) / f;
  }
  function short(t) {
    t = String(t || "");
    return t.length > 12 ? t.slice(0, 11) + "…" : t;
  }
  // 정책 문구의 {이름} 자리를 채워요 (policies.messages)
  function fmt(t, vars) {
    return String(t).replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? vars[k] : m; });
  }
  function ceilHalf(n) {
    return Math.ceil(n * 2) / 2;
  }
  function floorHalf(n) {
    return Math.floor(n * 2 + 1e-9) / 2;
  }

  // ---------------------------------------------------------------- 목적 추천
  // 일시·장소·가격·접근성 정보 → 정보 전달
  // 제목, 제목과 같은 그룹의 글자, 제목 크기의 40% 이상인 큰 글자 → 예술적 표현
  function suggestPurposes(layers, roles, P) {
    P = P || DEFAULT_POLICIES;
    var title = null;
    layers.forEach(function (l) { if (roles[l.id].role === "title") title = l; });
    var titleSize = title ? title.sizePt || 0 : 0;
    var titleGroup = title && title.groupIds && title.groupIds.length ? title.groupIds[title.groupIds.length - 1] : null;
    var out = {};
    layers.forEach(function (l) {
      var role = roles[l.id].role;
      var p;
      if (role === "date" || role === "place" || role === "price" || role === "access") p = "info";
      else if (role === "title") p = "art";
      else if (titleGroup != null && (l.groupIds || []).indexOf(titleGroup) >= 0) p = "art";
      else p = (l.sizePt || 0) >= titleSize * P.purposeSuggestion.artSizeRatio ? "art" : "info";
      out[l.id] = p;
    });
    var kinds = {};
    layers.forEach(function (l) { kinds[out[l.id]] = true; });
    var doc = kinds.art && kinds.info ? "mixed" : kinds.art ? "art" : "info";
    return { layers: out, document: doc };
  }

  // ---------------------------------------------------------------- 환경
  // 확인할 색각이상 유형 (policies.colorVision.types 순서대로)
  function cvdTypesOf(env, policies) {
    var all = (policies.colorVision && policies.colorVision.types) || [];
    if (Array.isArray(env.colorVision)) return all.filter(function (t) { return env.colorVision.indexOf(t) >= 0; });
    return env.colorVision === false ? [] : all.slice();
  }
  function resolveEnv(env, policies, doc) {
    env = env || {};
    var medium = env.medium || "wall";
    var base = policies.environments[medium] || policies.environments.wall;
    return {
      medium: medium,
      mediumLabel: base.label,
      distanceM: env.distanceM || base.distanceM,
      lighting: env.lighting || "normal",
      // 누가 보나요: 일반 / 저시력(0.3) / 시각장애(0.2) / 심한 시각장애(0.06)
      viewer: policies.viewers && policies.viewers[env.viewer] ? env.viewer : "general",
      viewerLabel: policies.viewers ? (policies.viewers[env.viewer] || policies.viewers.general).label : "일반 시력",
      acuity: policies.viewers && policies.viewers[env.viewer] ? policies.viewers[env.viewer].acuity : null,
      // 색각이상(적·녹·청색맹)인 사람도 보나요 (기본: 예, 세 가지 모두)
      //   env.colorVision: true(세 가지 모두) / false(안 봐요) / ["protan", ...](고른 유형만)
      colorVision: cvdTypesOf(env, policies).length > 0,
      cvdTypes: cvdTypesOf(env, policies),
      // SNS: 휴대폰 화면 너비에 맞춰 보이는 크기
      displayScaleMmPerPx: base.screenWidthMm ? base.screenWidthMm / doc.document.widthPx : null,
      // 글자 크기(pt)를 무엇으로 잴지: "print"(인쇄 크기) / "screen"(휴대폰 화면에 보이는 크기)
      sizeBasis: base.sizeBasis || (base.screenWidthMm ? "screen" : "print"),
      screenCssPxPerPx: base.screenWidthCssPx ? base.screenWidthCssPx / doc.document.widthPx : null,
      // 바꿀 글꼴(policies.fontReplace)을 이 브라우저가 찾았나요: true / false / null(모름). 미리보기·안내에만 써요 (수정은 늘 만들어요)
      fontInstalled: env.fontInstalled === true ? true : env.fontInstalled === false ? false : null,
      // 글꼴이 있는지 묻는 함수 (화면이 넘겨요): heavierFontOf 결과 → true / false / null(모름). 진짜 굵은 글꼴로 바꿀지 정해요
      fontAvailable: typeof env.fontAvailable === "function" ? env.fontAvailable : null,
      // 바꿀 글꼴: "recommended"(온고딕) / "system"(내 컴퓨터 기본 고딕, 받을 필요 없음)
      fontChoice: env.fontChoice === "system" ? "system" : "recommended",
      // 운영체제 (기본 고딕을 고를 때): "windows" / "mac" / null(모름)
      platform: env.platform === "windows" || env.platform === "mac" ? env.platform : null
    };
  }

  // 절대 크기 기준(큰 글자, 얇아도 괜찮은 크기)에 쓰는 글자 크기(pt)
  //   인쇄 매체: 인쇄 크기(sizePt) 그대로
  //   SNS: 휴대폰 화면에 보이는 크기. 화면 CSS px → pt (1pt = 4/3 px)
  function effectivePt(l, env, doc) {
    if (env.sizeBasis !== "screen" || !env.screenCssPxPerPx) return l.sizePt || 0;
    var px = l.sizePx != null ? l.sizePx : ((l.sizePt || 0) * doc.document.ppi) / 72;
    return (px * env.screenCssPxPerPx * 3) / 4;
  }

  // ---------------------------------------------------------------- 글자 크기
  // 이 각도(′)가 되려면 몇 pt 가 필요한지 (인쇄 pt 기준. SNS는 문서 pt 로 바꿔서)
  // 글자 높이 ÷ 글꼴 크기: 한글·한자·가나·대문자·숫자는 glyphHeightRatio(0.8),
  //   영어 소문자가 많은 글자는 x-높이(latinLowercaseHeightRatio)로 재요 — 소문자는 같은 pt라도 작게 보여요
  function glyphRatioOf(l, P) {
    var S = P.size, t = String(l.text || "");
    var letters = t.match(/[A-Za-z\u3131-\uD79D\u3040-\u30FF\u4E00-\u9FFF]/g) || [];
    var lower = t.match(/[a-z]/g) || [];
    if (!S.latinLowercaseHeightRatio || !letters.length) return S.glyphHeightRatio;
    return lower.length / letters.length >= S.latinLowercaseShare ? S.latinLowercaseHeightRatio : S.glyphHeightRatio;
  }

  function ptForArcmin(arcmin, env, P, doc, ratio) {
    var S = P.size;
    ratio = ratio || S.glyphHeightRatio;
    var needGlyphMm = Math.tan(arcmin * ARCMIN) * env.distanceM * 1000;
    var needEmPx = env.displayScaleMmPerPx
      ? needGlyphMm / ratio / env.displayScaleMmPerPx
      : ((needGlyphMm / ratio) / 25.4) * doc.document.ppi;
    return ceilHalf((needEmPx * 72) / doc.document.ppi);
  }

  // 키울 수 있는 가장 큰 크기(pt) (size.growCap): 배율 상한과 크기 순서(위계) 상한 중 작은 값
  //   크기 순서는 원래 크기로 봐요 (다른 글자의 수정을 적용할지는 디자이너가 정하니까요)
  //   돌려주는 값: { pt, by: "scale" | "rank", scale, name }  — growCap 이 없으면 null
  function growCapOf(l, doc, P, secondary) {
    var G = P.size.growCap, me = l.sizePt || 0;
    if (!G || !me) return null;
    var scale = secondary && G.secondaryMaxScale ? G.secondaryMaxScale : G.maxScale;
    var cap = { pt: floorHalf(me * scale), by: "scale", scale: scale, name: null };
    (doc.layers || []).forEach(function (o) {
      if (o.id === l.id || o.visible === false || !o.text || !String(o.text).trim()) return;
      var size = o.sizePt || 0;
      if (size < me * G.tierRatio) return;
      var pt = floorHalf(size * G.keepBelowRatio);
      if (pt < cap.pt) cap = { pt: pt, by: "rank", scale: scale, name: short(o.text) };
    });
    // ④ 포스터 가장자리 여백 안에 남는 만큼 (edgeMarginRatio). 쪽마다 정책 여백과 원래 거리 중 작은 쪽
    var b0 = l.bounds, Wd = doc.document && doc.document.widthPx, Hd = doc.document && doc.document.heightPx;
    if (G.edgeMarginRatio && b0 && Wd && Hd) {
      var m = safeMarginPx(doc, P);
      var side = {
        left: Math.min(m, Math.max(0, b0.left)), top: Math.min(m, Math.max(0, b0.top)),
        right: Math.min(m, Math.max(0, Wd - b0.right)), bottom: Math.min(m, Math.max(0, Hd - b0.bottom))
      };
      var fe = maxScaleInside(l, doc, side);
      if (fe !== Infinity) {
        var withoutEdge = Math.max(cap.pt, me);
        var ept = Math.max(me, floorHalf(me * fe));
        if (ept < withoutEdge) cap = { pt: ept, by: "edge", scale: scale, name: null, marginPx: Math.round(m), withoutEdgePt: withoutEdge };
      }
    }
    // ③ 글자를 감싼 버튼·띠 안에 들어가는 만큼 (데이터 v0.8 background.container)
    var box = l.background && l.background.container, b = l.bounds;
    if (box && b && G.containerSidePad != null) {
      var bh = box.bottom - box.top;
      // 쪽마다 여백: 정책 여백과 원래 여백 중 작은 쪽
      var pad = {
        left: Math.min(Math.max(0, b.left - box.left), bh * G.containerSidePad),
        right: Math.min(Math.max(0, box.right - b.right), bh * G.containerSidePad),
        top: Math.min(Math.max(0, b.top - box.top), bh * G.containerTopPad),
        bottom: Math.min(Math.max(0, box.bottom - b.bottom), bh * G.containerTopPad)
      };
      // 글자는 기준점(origin)을 중심으로 커져요 (scaledBox와 같은 방식). 쪽마다 넘지 않는 배율
      var o = l.origin || { x: b.left, y: b.bottom }, f = Infinity;
      var lim = function (edge, origin, limit) { var d = edge - origin; return d === 0 || (limit - origin) / d <= 0 ? Infinity : (limit - origin) / d; };
      if (b.left < o.x) f = Math.min(f, lim(b.left, o.x, box.left + pad.left));
      if (b.right > o.x) f = Math.min(f, lim(b.right, o.x, box.right - pad.right));
      if (b.top < o.y) f = Math.min(f, lim(b.top, o.y, box.top + pad.top));
      if (b.bottom > o.y) f = Math.min(f, lim(b.bottom, o.y, box.bottom - pad.bottom));
      if (f !== Infinity) {
        var withoutContainer = cap.by === "edge" ? cap.withoutEdgePt : Math.max(cap.pt, me);
        var cpt = Math.max(me, floorHalf(me * f));
        if (cpt < withoutContainer) cap = { pt: cpt, by: "container", scale: scale, name: null, container: box, pad: pad, withoutContainerPt: withoutContainer };
      }
    }
    if (cap.pt < me) cap.pt = me;
    return cap;
  }

  // 버튼·띠를 얼마나 키워야 글자를 targetPt로 키울 수 있는지 (%, 가로·세로). 원래 여백을 그대로 둔다고 보고 계산해요
  function containerGrowth(l, cap, targetPt) {
    var box = cap.container, b = l.bounds, me = l.sizePt || 0, f = targetPt / me, pad = cap.pad;
    var needW = (b.right - b.left) * f + pad.left + pad.right, needH = (b.bottom - b.top) * f + pad.top + pad.bottom;
    return {
      width: Math.max(0, Math.ceil((needW / (box.right - box.left) - 1) * 100)),
      height: Math.max(0, Math.ceil((needH / (box.bottom - box.top) - 1) * 100))
    };
  }

  function checkSize(l, env, pol, P, doc, role) {
    var S = P.size;
    var ratio = glyphRatioOf(l, P);
    var glyphPx = (l.sizePx || 0) * ratio;
    var glyphMm = env.displayScaleMmPerPx ? glyphPx * env.displayScaleMmPerPx : (glyphPx / doc.document.ppi) * 25.4;
    var angle = Math.atan(glyphMm / (env.distanceM * 1000)) / ARCMIN;

    // 주최·후원 같은 부가 정보는 덜 엄격하게, 저시력 기준은 정책에 따라 판정에 넣거나 참고로만
    var secondary = (S.secondaryRoles || []).indexOf(role) >= 0;
    var T = sizeArcmin(env.acuity, secondary, P), V = env.acuity, LVR = P.lowVisionReading;
    var passArcmin = T.pass, warnArcmin = T.warn, lowVisionArcmin = T.lowVision;

    var status = angle >= passArcmin ? "pass" : secondary ? "advisory" : angle >= warnArcmin ? "warn" : "fail";
    if (status !== "pass" && pol.judge === "advisory") status = "advisory";

    var recommendedPt = ptForArcmin(passArcmin, env, P, doc, ratio);
    var lowVisionOk = angle >= lowVisionArcmin;
    var lowVisionPt = ptForArcmin(lowVisionArcmin, env, P, doc, ratio);
    // 필요한 글자가 포스터에 비해 너무 크면 → 키우는 대신 큰 글씨 안내문
    var needGlyphPx = ((recommendedPt * doc.document.ppi) / 72) * ratio;
    var tooBig = !!(LVR && needGlyphPx > doc.document.heightPx * LVR.maxGlyphOfPosterHeight);

    var res = {
      check: "size",
      status: status,
      metric: "글자 높이 " + round(glyphMm, 1) + "mm" + (ratio !== S.glyphHeightRatio ? "(영어 소문자 키)" : "") + " · " + env.distanceM + "m에서 " + round(angle, 1) + "′ (기준 " + round(passArcmin, 1) + "′" +
        (secondary ? ", 부가 정보" : "") + (V ? ", " + env.viewerLabel : "") + ")" +
        // 저시력 참고는 일반 시력으로 검사할 때, 통과한 글자에만 붙여요
        (!V && status === "pass" && !lowVisionOk && !S.lowVisionRequired ? " · 참고: 저시력(" + S.lowVisionAcuity + ")까지 고려하면 " + lowVisionPt + "pt 이상" : ""),
      detail: {
        glyphMm: round(glyphMm, 2), glyphRatio: ratio, arcmin: round(angle, 2), passArcmin: round(passArcmin, 2), recommendedPt: recommendedPt,
        secondary: secondary, viewer: env.viewer, acuity: V || null,
        lowVisionReadable: lowVisionOk, lowVisionPt: lowVisionPt, tooBig: tooBig
      },
      fix: null
    };
    if (status !== "pass") {
      res.message = secondary && pol.judge !== "advisory"
        ? fmt(P.messages.sizeSecondary, { pt: recommendedPt })
        : pol.messages.size;
      // 자동 수정이 없는 글자(예술 글자 등)도 '키우면 어떤지' 참고 그림은 상한(분위기·버튼·가장자리) 안에서 보여 줘요 (12/4, 5.psd)
      //   예전엔 화면이 상한 없는 추천 크기(16 → 32pt)로 그려서 분위기와 가장자리 여백을 무시했어요
      if (!tooBig) {
        var pcap = growCapOf(l, doc, P, secondary);
        res.detail.previewPt = pcap && pcap.pt < recommendedPt ? pcap.pt : recommendedPt;
        if (pcap && pcap.pt < recommendedPt) res.detail.previewCappedBy = pcap.by;
      }
      if (tooBig && !secondary) {
        // 포스터 글자만 키워서는 어려워요 → 큰 글씨 안내문·대체텍스트
        res.message = fmt(P.messages.sizeTooBig, {
          viewer: V ? env.viewerLabel + " 기준으로 " : "",
          pt: recommendedPt,
          percent: Math.round((needGlyphPx / doc.document.heightPx) * 100)
        });
        res.alternative = { type: "largePrint", notice: P.messages.largePrintNotice };
      } else if (pol.fix.allowSize) {
        // '참고'인 부가 정보 수정은 '모두 추가'에 들어가지 않아요 (하나씩 추가는 가능)
        res.fix = { type: "size", valuePt: recommendedPt, strategy: pol.fix.strategy, passes: true };
        // 키우기 상한: 포스터의 짜임·분위기를 지키는 만큼만 키우고, 모자라면 억지로 맞추지 않아요
        var cap = growCapOf(l, doc, P, secondary);
        if (cap && cap.pt < recommendedPt) {
          var reason = fmt(P.messages.sizeCapReasons[cap.by], { scale: cap.scale, name: cap.name });
          res.detail.growCap = { pt: cap.pt, by: cap.by, scale: cap.scale, name: cap.name, wantPt: recommendedPt };
          var noRoom = cap.pt <= (l.sizePt || 0);
          var msg;
          if (cap.by === "container") {
            // 버튼·띠가 없었다면 키웠을 크기(다른 상한까지)를 목표로, 버튼을 얼마나 키워야 하는지 알려요
            var targetPt = Math.min(recommendedPt, cap.withoutContainerPt);
            var g = containerGrowth(l, cap, targetPt), A = P.messages.sizeGrowAxis;
            var grow = [g.width ? fmt(A.width, { pct: g.width }) : null, g.height ? fmt(A.height, { pct: g.height }) : null].filter(Boolean).join(", ");
            res.detail.growCap.container = cap.container;
            res.detail.growCap.containerGrow = g;
            res.detail.growCap.targetPt = targetPt;
            msg = fmt(noRoom ? P.messages.sizeCappedContainerNoRoom : P.messages.sizeCappedContainer, { pt: cap.pt, targetPt: targetPt, grow: grow });
          } else if (cap.by === "edge") {
            // 가장자리가 없었다면 키웠을 크기(다른 상한까지)를 목표로, 안쪽으로 옮기라고 알려요
            var edgeTarget = Math.min(recommendedPt, cap.withoutEdgePt);
            res.detail.growCap.marginPx = cap.marginPx;
            res.detail.growCap.targetPt = edgeTarget;
            msg = fmt(noRoom ? P.messages.sizeCappedEdgeNoRoom : P.messages.sizeCappedEdge, { pt: cap.pt, targetPt: edgeTarget });
          } else {
            msg = noRoom ? fmt(P.messages.sizeCappedNoRoom, { reason: reason }) : fmt(P.messages.sizeCapped, { pt: cap.pt, wantPt: recommendedPt, reason: reason });
          }
          res.message = msg;
          if (noRoom) res.fix = null;
          else res.fix = { type: "size", valuePt: cap.pt, strategy: pol.fix.strategy, passes: false, capped: true, wantPt: recommendedPt, cappedBy: cap.by };
        }
      }
    }
    return res;
  }

  // ---------------------------------------------------------------- 대비
  function backgroundRgbs(l) {
    var bg = l.background;
    if (!bg || !bg.samples || !bg.samples.length) return null;
    return bg.samples.map(C.hexToRgb);
  }

  // 글자 레이어의 혼합 모드 (11/30). 계산식이 있으면 그 이름, '표준'이면 null
  function blendModeOf(l) {
    var m = String(l.blendMode || "normal").toLowerCase();
    if (m === "normal" || m === "pass through" || m === "dissolve") return null;
    return C.blendModeSupported(m) ? m : null;
  }
  // 배경 위에 실제로 보이는 글자 색 (혼합 모드 → 불투명도 순서)
  function seenText(textRgb, bg, alpha, mode) {
    var top = mode ? C.blendModeColor(textRgb, bg, mode) : textRgb;
    return alpha < 1 ? C.blend(top, bg, alpha) : top;
  }
  // 배경 샘플 하나하나와의 대비 (반투명 글자는 배경과 섞어서, 혼합 모드면 그 식으로)
  function contrastsFor(textRgb, bgs, alpha, mode) {
    return bgs.map(function (bg) { return C.contrast(seenText(textRgb, bg, alpha, mode), bg); }).sort(function (a, b) { return a - b; });
  }

  function percentile(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  }

  function complexityOf(l, P) {
    var sd = l.background && l.background.stats ? l.background.stats.luminanceStdDev : 0;
    return sd < P.contrast.complexity.simple ? "simple" : sd < P.contrast.complexity.busy ? "moderate" : "busy";
  }
  var COMPLEXITY_LABELS = { simple: "단순한 배경", moderate: "약간 복잡한 배경", busy: "복잡한 그림 배경" };

  // 배경 띠: 흰색·짙은색 중, (모든 글자색이) 기준을 넘는 가장 옅은 띠를 골라요 (12/3)
  //   불투명도는 backplate.minOpacity부터 opacityStep씩 올려 maxOpacity(목적별)까지 찾아요
  //   어느 색도 기준을 못 넘으면 예전처럼 최대 불투명도에서 대비가 가장 좋은 띠 (passes: false)
  // 포스터 색으로 만든 띠 색 후보 (contrast.backplate.posterColors). 많이 쓴 색 순서, 짙은 띠 → 밝은 띠
  //   돌려주는 값: [{ hex, from }]  — from: 바탕이 된 포스터 색
  function posterPlateColors(doc, P) {
    var PC = P.contrast.backplate.posterColors, pal = doc && doc.document && doc.document.palette;
    if (!PC || !pal || !pal.length) return [];
    var out = [], seen = {};
    var add = function (lch, from) {
      var hex = C.rgbToHex(C.oklchToRgb(lch));
      if (!seen[hex]) { seen[hex] = true; out.push({ hex: hex, from: from }); }
    };
    pal.forEach(function (p) {
      var rgb = C.hexToRgb(p.color);
      if (!rgb) return;
      var lch = C.rgbToOklch(rgb);
      if (lch.C < PC.minChroma) return;
      add({ L: PC.darkL, C: Math.min(lch.C, PC.darkMaxChroma), h: lch.h }, p.color.toUpperCase());
      add({ L: PC.lightL, C: Math.min(lch.C, PC.lightMaxChroma), h: lch.h }, p.color.toUpperCase());
    });
    return out;
  }

  // 외곽선 색 고르기: 글자가 배경보다 밝으면 짙은 색, 어두우면 밝은 색. 포스터 색 후보 먼저, 그다음 기본 색.
  //   외곽선은 불투명이라 글자 ↔ 외곽선 대비 하나로 봐요 (글자색이 여럿이면 가장 낮은 쪽). 목표(여유 포함) → 기준 순서
  function tryOutline(textRgbs, midBgLum, fixTarget, target, doc, P) {
    var O = P.contrast.outline;
    var light = C.luminance(textRgbs[0]) > midBgLum;
    var cands = posterPlateColors(doc, P).concat(O.colors.map(function (h) { return { hex: h, from: null }; }))
      .filter(function (c) { var lum = C.luminance(C.hexToRgb(c.hex)); return light ? lum < midBgLum : lum > midBgLum; });
    var scored = cands.map(function (c) {
      var rgb = C.hexToRgb(c.hex);
      return { hex: c.hex, from: c.from, contrast: Math.min.apply(null, textRgbs.map(function (t) { return C.contrast(t, rgb); })) };
    });
    var pick = function (goal) { for (var i = 0; i < scored.length; i++) if (scored[i].contrast >= goal) return scored[i]; return null; };
    return pick(fixTarget) || pick(target);
  }

  //   posterColors: posterPlateColors 결과. 이 색들로 먼저 찾고, 못 넘으면 기본 색(흰색·짙은색)으로 찾아요
  function tryBackplate(textRgbs, bgs, alpha, target, maxOpacity, P, mode, posterColors) {
    var B = P.contrast.backplate;
    var contrastAt = function (plate, opacity) {
      // 띠를 깐 뒤 글자 밑 색: PSD에 실제로 들어가는 정수 색으로 계산해요 (#46과 같은 반올림 문제)
      var under = bgs.map(function (bg) { return C.blendStored(plate, bg, opacity); });
      return Math.min.apply(null, textRgbs.map(function (t) { return percentile(contrastsFor(t, under, alpha, mode), P.contrast.worstPercentile); }));
    };
    // 찾아볼 불투명도 (옅은 것부터, 마지막은 늘 maxOpacity)
    var steps = [];
    if (B.minOpacity != null && B.opacityStep > 0) {
      for (var o = B.minOpacity; o < maxOpacity - 1e-9; o += B.opacityStep) steps.push(round(o, 2));
    }
    steps.push(maxOpacity);
    var best = null;
    // 이 색들 중 기준을 넘는 가장 옅은 띠. 같은 진하기면: 포스터 색은 앞 순서(많이 쓴 색), 기본 색은 대비가 더 좋은 색
    var search = function (list, keepOrder) {
      var lightest = null;
      list.forEach(function (cand) {
        var plate = C.hexToRgb(cand.hex);
        for (var i = 0; i < steps.length; i++) {
          var c = contrastAt(plate, steps[i]);
          if (c >= target) {
            if (!lightest || steps[i] < lightest.opacity || (steps[i] === lightest.opacity && !keepOrder && c > lightest.contrast)) lightest = { color: cand.hex, opacity: steps[i], contrast: c, from: cand.from || null };
            return;
          }
        }
        var top = contrastAt(plate, maxOpacity);
        if (!best || top > best.contrast) best = { color: cand.hex, opacity: maxOpacity, contrast: top, from: cand.from || null };
      });
      return lightest;
    };
    var found = (posterColors && posterColors.length && search(posterColors, true)) ||
      search(B.colors.map(function (hex) { return { hex: hex }; }));
    if (found) { found.passes = true; return found; }
    best.passes = false;
    return best;
  }

  // 글자 안에 색이 여러 가지면(강조색 등) 색마다 따로 계산해요
  // 글자 색 목록. 색 덮기·그레이디언트 덮기 효과가 있으면 실제로 보이는 색이에요 (v0.6)
  //   포토샵에서 색 덮기가 그레이디언트 덮기보다 위에 있어요
  function colorRunsOf(l) {
    var list = (l.colorRuns && l.colorRuns.length ? l.colorRuns : [l.color]).filter(Boolean).map(function (h) { return h.toUpperCase(); });
    var fx = l.effects;
    if (fx && fx.gradientColors && fx.gradientColors.length) list = overlayColors(list, fx.gradientColors, fx.gradientOpacity);
    if (fx && fx.fillColor) list = overlayColors(list, [fx.fillColor], fx.fillOpacity);
    var seen = {}, out = [];
    list.forEach(function (h) { if (!seen[h] && C.hexToRgb(h)) { seen[h] = true; out.push(h); } });
    return out;
  }
  function overlayColors(base, over, opacity) {
    var a = opacity == null ? 1 : opacity, out = [];
    over.forEach(function (o) {
      if (a >= 0.999) { out.push(o.toUpperCase()); return; }
      base.forEach(function (b) { out.push(C.rgbToHex(C.blend(C.hexToRgb(o), C.hexToRgb(b), a).map(Math.round)).toUpperCase()); });
    });
    return out;
  }
  // 덮기 효과가 글자 색을 다 가리는지 (그러면 구간마다 색을 달리해도 안 보여요)
  function overlayHidesRuns(l) {
    var fx = l.effects;
    return !!(fx && ((fx.fillColor && fx.fillOpacity >= 0.999) || (fx.gradientColors && fx.gradientOpacity >= 0.999)));
  }

  // 효과 색이 배경 위에 섞여 보이는 색 (표준·스크린·곱하기만 계산하고, 나머지는 표준으로 어림)
  function mixEffect(rgb, bg, opacity, mode) {
    var top = mode === "screen" ? [0, 1, 2].map(function (i) { return 255 - ((255 - rgb[i]) * (255 - bg[i])) / 255; })
      : mode === "multiply" ? [0, 1, 2].map(function (i) { return (rgb[i] * bg[i]) / 255; }) : rgb;
    return C.blend(top, bg, opacity == null ? 1 : opacity);
  }

  // 외곽선·바깥 광선을 대비로 칠 수 있는지
  function ringUsable(e, l, E) {
    if (!e) return null;
    if (!e.color) return { ok: false, why: "gradientStroke" };
    var minPx = Math.max(E.outlineMinPx, (l.sizePx || 0) * E.outlineMinEm);
    if (e.opacity < E.minOpacity || e.sizePx < minPx) return { ok: false, why: "thin", sizePx: e.sizePx };
    return { ok: true };
  }

  // 외곽선·광선 경로의 대비 (하위 2% 값). sim: 색각이상 흉내 함수 (없으면 일반 눈)
  //   outline: 샘플마다 '글자–외곽선', '외곽선–배경' 중 나은 쪽 / glow: 광선이 배경과 섞인 색을 배경으로
  function effectRoutes(l, fill, bgs, alpha, P, sim, st, gl, approx) {
    var fx = l.effects, see = sim || function (c) { return c; }, out = { outline: null, glow: null };
    var sorted = function (a) { return a.sort(function (x, y) { return x - y; }); };
    var mode = blendModeOf(l);
    var over = function (bg) { return see(seenText(fill, bg, alpha, mode)); };
    if (st && st.ok) {
      var s = fx.stroke, rgb = C.hexToRgb(s.color);
      if (approx && s.blendMode && ["normal", "screen", "multiply"].indexOf(s.blendMode) < 0) approx[s.blendMode] = true;
      out.outline = percentile(sorted(bgs.map(function (bg) {
        var seen = mixEffect(rgb, bg, s.opacity, s.blendMode);
        return Math.max(C.contrast(over(seen), see(seen)), C.contrast(see(seen), see(bg)));
      })), P.contrast.worstPercentile);
    }
    if (gl && gl.ok) {
      var g = fx.outerGlow, grgb = C.hexToRgb(g.color);
      if (approx && g.blendMode && ["normal", "screen", "multiply"].indexOf(g.blendMode) < 0) approx[g.blendMode] = true;
      out.glow = percentile(sorted(bgs.map(function (bg) {
        var halo = mixEffect(grgb, bg, g.opacity, g.blendMode);
        return C.contrast(over(halo), see(halo));
      })), P.contrast.worstPercentile);
    }
    return out;
  }
  // '표준' 혼합 모드로 본 외곽선·광선 경로 대비 (혼합 모드 글자를 고칠 때)
  function effectRoutesNormal(l, hex, bgs, alpha, P) {
    var E = P.contrast.effects;
    if (!l.effects || !E) return 0;
    var copy = {}; for (var k in l) copy[k] = l[k];
    copy.blendMode = "normal";
    var w = effectRoutes(copy, C.hexToRgb(hex), bgs, alpha, P, null, ringUsable(l.effects.stroke, l, E), ringUsable(l.effects.outerGlow, l, E));
    return Math.max(w.outline || 0, w.glow || 0);
  }

  // 색각이상 눈으로 본 대비도 효과를 반영해요 (checkCvdContrast)
  //   mode: 글자 혼합 모드 (고칠 색을 찾을 때는 '표준'으로 바꾼다고 보고 null)
  function cvdWorstWithEffects(l, hex, bgs, simBgs, alpha, P, t, mode) {
    var sim = function (c) { return C.simulateCvd(c, t); };
    var text = C.hexToRgb(hex);
    var base = mode
      ? percentile(bgs.map(function (bg) { return C.contrast(sim(seenText(text, bg, alpha, mode)), sim(bg)); }).sort(function (a, b) { return a - b; }), P.contrast.worstPercentile)
      : percentile(contrastsFor(sim(text), simBgs, alpha), P.contrast.worstPercentile);
    var E = P.contrast.effects;
    if (!l.effects || !E) return base;
    var L2 = l;
    if (!mode && blendModeOf(l)) { L2 = {}; for (var k in l) L2[k] = l[k]; L2.blendMode = "normal"; }
    var w = effectRoutes(L2, C.hexToRgb(hex), bgs, alpha, P, sim, ringUsable(l.effects.stroke, l, E), ringUsable(l.effects.outerGlow, l, E));
    return Math.max(base, w.outline || 0, w.glow || 0);
  }

  // 레이어 효과를 대비에 반영해요. runs[i].worst 를 '글자만 / 외곽선 / 광선' 중 가장 나은 값으로 바꾸고, 알림 내용을 돌려줘요
  //   근거: WebAIM — 외곽선 색은 글자 색으로, 후광은 배경색으로 볼 수 있어요 (policies.contrast.effects)
  function applyEffectsToContrast(l, runs, bgs, alpha, P) {
    var fx = l.effects, E = P.contrast.effects;
    if (!fx || !E) return null;
    var info = { fill: fx.gradientColors ? "gradientOverlay" : fx.fillColor ? "colorOverlay" : null, outline: null, glow: null, shadow: fx.dropShadow ? "notCounted" : null, basis: null, notes: [] };
    var approx = {};
    var st = ringUsable(fx.stroke, l, E), gl = ringUsable(fx.outerGlow, l, E);
    if (st) info.outline = st.ok ? "counted" : st.why;
    if (gl) info.glow = gl.ok ? "counted" : gl.why;
    runs.forEach(function (r) {
      var w = effectRoutes(l, C.hexToRgb(r.color), bgs, alpha, P, null, st, gl, approx);
      var best = r.worst, basis = null;
      if (w.outline != null && w.outline > best) { best = w.outline; basis = "outline"; }
      if (w.glow != null && w.glow > best) { best = w.glow; basis = "glow"; }
      r.textOnly = r.worst;
      r.worst = best;
      if (basis) info.basis = basis;
    });
    if (info.shadow) info.notes.push(E.notes.shadow);
    var thin = [fx.stroke && st && st.why === "thin" ? fx.stroke : null, fx.outerGlow && gl && gl.why === "thin" ? fx.outerGlow : null].filter(Boolean)[0];
    if (thin && !info.basis) info.notes.push(fmt(E.notes.thin, { sizePx: thin.sizePx, minEm: Math.round(E.outlineMinEm * 100) }));
    if (st && st.why === "gradientStroke") info.notes.push(E.notes.gradientStroke);
    Object.keys(approx).forEach(function (m) { info.notes.push(fmt(E.notes.blendApprox, { blendMode: m })); });
    return info;
  }

  function checkContrast(l, env, pol, P, policyKey, docPurpose, altText, doc) {
    var bgs = backgroundRgbs(l);
    var hexes = colorRunsOf(l);
    if (!hexes.length || !bgs) {
      return { check: "contrast", status: "warn", metric: P.messages.contrastUnreadable, detail: {}, fix: null };
    }
    var alpha = l.opacity == null ? 1 : l.opacity;
    var mode = blendModeOf(l); // 곱하기·스크린 등: 실제로 보이는 색으로 재요
    var runs = hexes.map(function (hex) {
      var cs = contrastsFor(C.hexToRgb(hex), bgs, alpha, mode);
      return { color: hex, worst: percentile(cs, P.contrast.worstPercentile), min: cs[0] };
    });
    var fxInfo = applyEffectsToContrast(l, runs, bgs, alpha, P);
    var worstRun = runs.reduce(function (a, b) { return b.worst < a.worst ? b : a; });
    var worst = worstRun.worst;
    var bold = l.font && l.font.weightGuess === "bold";
    var shownPt = effectivePt(l, env, doc);
    var large = shownPt >= P.contrast.largePt || (bold && shownPt >= P.contrast.largeBoldPt);
    var dim = env.lighting === "dim" && policyKey === "info";
    var target = large ? (dim ? P.contrast.dimLarge : P.contrast.large) : dim ? P.contrast.dimNormal : P.contrast.normal;
    // 보는 사람이 저시력이면 정보 글자는 WCAG 1.4.6(AAA) 기준
    var lowVisionContrast = !!(env.acuity && policyKey === "info" && P.lowVisionReading);
    if (lowVisionContrast) target = Math.max(target, large ? P.lowVisionReading.contrastLarge : P.lowVisionReading.contrastNormal);
    var complexity = complexityOf(l, P);
    var multi = runs.length > 1;

    var status = worst >= target ? "pass" : "fail";
    if (status === "fail" && pol.judge === "advisory") status = "advisory";

    var res = {
      check: "contrast",
      status: status,
      metric: "대비 " + round(worst, 1) + ":1 · 기준 " + target + ":1" + (large ? " (큰 글자)" : "") + (lowVisionContrast ? " (저시력 기준)" : "") + " · " + COMPLEXITY_LABELS[complexity] +
        (multi ? " · 글자색 " + runs.length + "가지 중 가장 낮은 색 " + worstRun.color : "") +
        (fxInfo && fxInfo.fill ? " · " + P.contrast.effects.labels[fxInfo.fill] : "") +
        (fxInfo && fxInfo.basis ? " · " + P.contrast.effects.labels[fxInfo.basis] : "") +
        (mode ? " · " + fmt(P.messages.blendModeMetric, { label: P.messages.blendModeLabels[mode] || mode }) : ""),
      detail: {
        worst: round(worst, 2), min: round(worstRun.min, 2), target: target, large: large, complexity: complexity, dimLighting: dim,
        shownPt: round(shownPt, 1), sizeBasis: env.sizeBasis,
        runs: runs.map(function (r) { return { color: r.color, worst: round(r.worst, 2), passes: r.worst >= target }; })
      },
      fix: null,
      alternative: null
    };
    var notes = [];
    var modeLabel = mode ? P.messages.blendModeLabels[mode] || mode : null;
    if (mode) { notes.push(fmt(P.messages.blendModeUsed, { label: modeLabel })); res.detail.blendMode = mode; }
    else if (l.blendMode && ["normal", "pass through", "dissolve"].indexOf(String(l.blendMode).toLowerCase()) < 0) notes.push(fmt(P.messages.blendModeNote, { blendMode: l.blendMode }));
    if (fxInfo) {
      res.detail.effects = { fill: fxInfo.fill, outline: fxInfo.outline, glow: fxInfo.glow, shadow: fxInfo.shadow, basis: fxInfo.basis };
      notes = notes.concat(fxInfo.notes);
    }
    if (notes.length) res.detail.note = notes.join(" · ");
    if (status === "pass") return res;
    res.message = pol.messages.contrast;

    // 1) 같은 색상에서 밝기만 바꾸기 — 기준에 못 미치는 색만 바꾸고, 통과한 색(강조색 등)은 그대로 둬요
    var bgLums = bgs.map(C.luminance).sort(function (a, b) { return a - b; });
    // 아주 드문 얼룩 픽셀(아래·위 2%)은 빼고 찾아요
    var cut = Math.floor(bgLums.length * P.contrast.worstPercentile);
    var lums = bgLums.slice(cut, bgLums.length - cut || bgLums.length);
    // 고칠 목표 = 기준 × 여유 (policies.contrast.fixMargin). 여유만큼 못 가면 기준까지만
    var fixTarget = target * (P.contrast.fixMargin || 1);
    var changes = [], allPass = true, after = Infinity, polarityBlocked = false;
    // 그레이디언트 덮기는 색 하나로 바꿀 수 없어서 색 바꾸기를 건너뛰고 배경 띠로 가요
    var gradientFill = !!(l.effects && l.effects.gradientColors);
    if (gradientFill) { allPass = false; res.detail.note = [res.detail.note, P.contrast.effects.notes.gradientFix].filter(Boolean).join(" · "); }
    // 혼합 모드 글자는 '표준'으로 바꾼다고 보고 색을 찾아요 (그 모드인 채로는 배경마다 결과가 달라서)
    var fixRuns = runs;
    if (mode) {
      fixRuns = hexes.map(function (hex) {
        var r = { color: hex, worst: percentile(contrastsFor(C.hexToRgb(hex), bgs, alpha), P.contrast.worstPercentile) };
        var w = effectRoutesNormal(l, hex, bgs, alpha, P);
        if (w > r.worst) r.worst = w;
        return r;
      });
      res.detail.note = [res.detail.note, fmt(P.messages.blendModeFix, { label: modeLabel })].filter(Boolean).join(" · ");
    }
    // 밝은 글자는 밝게, 어두운 글자는 어둡게 (12/4, 9.psd 흰 제목이 진한 회색으로 뒤집혔어요 → 포스터 인상이 바뀌어요).
    //   배경 가운데 밝기와 비교해 글자가 어느 쪽인지 봐요. 둘이 거의 같으면(policies.contrast.polarityMinContrast 미만) 양쪽 다 찾아요.
    //   그쪽으로 못 맞추면 색은 바꾸지 않고 받침 → 가장 나은 수정으로 넘어가요
    var midBgLum = bgLums[Math.floor(bgLums.length / 2)];
    function polarityOf(hex) {
      if (!P.contrast.keepPolarity) return null;
      var tl = C.luminance(C.hexToRgb(hex));
      if (C.contrastLum(tl, midBgLum) < (P.contrast.polarityMinContrast || 1)) return null;
      return tl > midBgLum ? "lighter" : "darker";
    }
    fixRuns.forEach(function (r) {
      if (r.worst >= target) { after = Math.min(after, r.worst); return; }
      if (gradientFill) return;
      var opts = { maxShift: pol.fix.maxLightnessShift, alpha: alpha, bgRgbs: alpha < 1 ? bgs : null, onlyDirection: polarityOf(r.color) };
      var c = C.findAccessibleColor(r.color, lums, fixTarget, opts);
      if (c && !c.passes && fixTarget > target) c = C.findAccessibleColor(r.color, lums, target, opts);
      // 밝기 방향을 지키느라 못 고친 경우(반대로 가면 됐을 때)만 외곽선 후보예요 (흰 글자 → 더 밝게 못 함)
      if ((!c || !c.passes) && opts.onlyDirection) {
        var free = C.findAccessibleColor(r.color, lums, target, Object.assign({}, opts, { onlyDirection: null }));
        if (free && free.passes) polarityBlocked = true;
      }
      if (!c) { allPass = false; return; }
      c.passes = c.contrast >= target;
      if (!c.passes) allPass = false;
      after = Math.min(after, c.contrast);
      changes.push({ from: r.color, value: c.hex });
    });
    // 혼합 모드만 '표준'으로 바꿔도 되면 색은 그대로 (색 바꾸기 0개)
    if (mode && !changes.length && allPass && !gradientFill) changes = hexes.map(function (h) { return { from: h, value: h }; });
    function colorFix(strategy, passes) {
      if (!changes.length) return null;
      var f = { type: "color", value: changes[0].value, strategy: strategy, passes: passes, contrastBefore: round(worst, 2), contrastAfter: round(after, 2) };
      if (multi) f.runs = changes; // 이 색들만 바꿔요
      if (mode) {
        f.blendMode = "normal"; // 혼합 모드도 '표준'으로
        if (changes.every(function (c) { return c.from.toUpperCase() === c.value.toUpperCase(); })) f.colorUnchanged = true;
      }
      return f;
    }
    if (changes.length && allPass) {
      res.fix = colorFix(pol.fix.strategy, true);
      return res;
    }

    // 1.5) 큰 글자: 글자 둘레 외곽선 — 글자색은 그대로 두고 받침보다 먼저 (12/4, 9.psd 흰 제목)
    var O = P.contrast.outline;
    //   색을 반대 밝기로 뒤집어야만 맞출 수 있었던 글자에만 써요 (그 밖에는 예전처럼 받침)
    if (O && O.enabled && polarityBlocked && (large || !O.onlyLarge) && !gradientFill && !mode && alpha >= 1 && l.sizePx && !(fxInfo && fxInfo.outline)) {
      var outline = tryOutline(hexes.map(C.hexToRgb), midBgLum, fixTarget, target, doc, P);
      if (outline) {
        res.fix = { type: "outline", color: outline.hex, widthPx: Math.max(O.minWidthPx, Math.round(l.sizePx * O.widthEm)), strategy: pol.fix.strategy, passes: true,
          contrastBefore: round(worst, 2), contrastAfter: round(outline.contrast, 2), fromColor: outline.from || undefined };
        return res;
      }
    }

    // 2) 글자 뒤 배경 띠 (복합 목적에서 그림 위 정보 글자는 그림을 가리지 않도록 막아요)
    var overArt = complexity === "busy";
    var plateBlockedByArt = docPurpose === "mixed" && overArt && !P.purposes.mixed.allowBackplateOverArt;
    var plateAllowed = pol.fix.allowBackplate && !plateBlockedByArt;
    if (plateAllowed) {
      var posterColors = posterPlateColors(doc, P);
      var plate = tryBackplate(hexes.map(C.hexToRgb), bgs, alpha, fixTarget, pol.fix.backplateMaxOpacity, P, mode, posterColors);
      if (!plate.passes && fixTarget > target) plate = tryBackplate(hexes.map(C.hexToRgb), bgs, alpha, target, pol.fix.backplateMaxOpacity, P, mode, posterColors);
      if (plate.passes) {
        res.fix = { type: "backplate", color: plate.color, opacity: plate.opacity, paddingMm: P.contrast.backplate.paddingMm, strategy: pol.fix.strategy, passes: true, contrastBefore: round(worst, 2), contrastAfter: round(plate.contrast, 2), fromColor: plate.from || undefined };
        return res;
      }
    }

    // 3) 고쳐도 기준을 못 넘음 → 가장 나은 수정 + 대체 정보
    //    '충돌'은 그림 위 정보 글자라서 그림을 가리는 배경 띠를 막았을 때만이에요.
    //    그림 위가 아닌데도 못 고치면 그냥 '실패'이고, 색만으로는 어렵다고 알려요.
    res.fix = colorFix("minimal", false);
    // 그레이디언트 덮기는 색을 못 바꾸니, 기준에 못 미쳐도 가장 나은 배경 띠를 보여 줘요
    if (!res.fix && gradientFill && plateAllowed && plate) {
      res.fix = { type: "backplate", color: plate.color, opacity: plate.opacity, paddingMm: P.contrast.backplate.paddingMm, strategy: "minimal", passes: false, contrastBefore: round(worst, 2), contrastAfter: round(plate.contrast, 2), fromColor: plate.from || undefined };
    }
    if (res.status === "fail" && pol.messages.contrastNoFix) res.message = pol.messages.contrastNoFix;
    if (policyKey === "info" && plateBlockedByArt) {
      res.status = "conflict";
      res.message = P.messages.conflict;
    }
    if (res.status === "conflict" || pol.support === "alternative") {
      res.alternative = { type: "altText", draft: altText, notice: P.messages.altTextNotice };
    }
    return res;
  }

  // ---------------------------------------------------------------- 색 의존 정보 (WCAG 1.4.1 색 사용)
  //   한 글자 안에서 크기·굵기·기울임·밑줄은 같고 색만 다른 구간 = 색으로만 구분한 정보
  //   그 두 색이 색각이상(적·녹·청색맹)으로 보면 거의 같아지면 '주의'
  function checkColorOnly(l, contrastRes, pol, P) {
    var CV = P.colorVision;
    var runs = (l.styleRuns || []).filter(function (r) { return r.color && C.hexToRgb(r.color); });
    if (!CV || runs.length < 2 || overlayHidesRuns(l)) return null; // 덮기 효과가 색을 다 가리면 구간 색 차이가 안 보여요
    var pairs = [];
    for (var i = 0; i < runs.length; i++) {
      for (var j = i + 1; j < runs.length; j++) {
        var a = runs[i], b = runs[j];
        if (a.color.toUpperCase() === b.color.toUpperCase()) continue;
        var big = Math.max(a.sizePx || 0, b.sizePx || 0) || 1;
        var sameShape = Math.abs((a.sizePx || 0) - (b.sizePx || 0)) <= big * CV.sameSizeRatio &&
          !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline;
        if (!sameShape) continue; // 모양으로도 구분돼요
        var ra = C.hexToRgb(a.color), rb = C.hexToRgb(b.color);
        var normal = C.deltaE(ra, rb);
        if (normal < CV.minDeltaE) continue; // 원래도 거의 같은 색이면 강조가 아니에요
        var lost = CV.types.filter(function (t) { return C.deltaE(C.simulateCvd(ra, t), C.simulateCvd(rb, t)) < CV.minDeltaE; });
        pairs.push({ a: a.text.trim(), b: b.text.trim(), colors: [a.color, b.color], deltaE: round(normal, 3), lostFor: lost });
      }
    }
    if (!pairs.length) return null;
    var lostAll = [];
    pairs.forEach(function (p) { p.lostFor.forEach(function (t) { if (lostAll.indexOf(t) < 0) lostAll.push(t); }); });
    var p0 = pairs.filter(function (p) { return p.lostFor.length; })[0] || pairs[0];
    var names = lostAll.map(function (t) { return CV.labels[t]; }).join("·");
    var fix = lostAll.length ? colorOnlyFix(l, runs, pairs, p0, contrastRes, pol, P) : null;
    return {
      check: "colorOnly",
      status: pol.judge === "advisory" || !lostAll.length ? "advisory" : "warn",
      metric: "“" + short(p0.a) + "”, “" + short(p0.b) + "” 두 부분이 모양은 같고 색만 달라요 (" + p0.colors.join(" · ") + ")" +
        (lostAll.length ? " · " + names + "이면 두 색이 거의 같아 보여요" : ""),
      message: P.messages.colorOnly + (fix ? " " + (fix.runs.length > 1 ? P.messages.colorOnlyFixMulti : fix.runs[0].value ? P.messages.colorOnlyFixWithColor : P.messages.colorOnlyFix) : ""),
      detail: { pairs: pairs, lostFor: lostAll },
      fix: fix
    };
  }
  // 색만 다른 강조를 모양으로도 구분하게 고쳐요
  //   ① 글자가 가장 많은 색 = 본문, 나머지 색 = 강조. 강조 색마다 서로 다른 모양(policies.colorVision.emphasisStyles)을 줘요
  //      → 본문↔강조, 강조↔강조(예: 매진·예매 가능) 모두 색 없이 구분돼요
  //   ② 가장 문제인 쌍(p0)의 강조 쪽은 밝기도 바꿀 수 있으면 함께 바꿔요 (색상은 그대로)
  //      목표: 색각이상 눈으로 봐도 두 색 거리 ≥ fixDeltaE, 배경 대비는 기준 유지. 가장 작은 변화
  function colorOnlyFix(l, runs, pairs, pair, contrastRes, pol, P) {
    var CV = P.colorVision, bgs = backgroundRgbs(l);
    if (!bgs || !contrastRes || !contrastRes.detail || !contrastRes.detail.target) return null;
    var target = contrastRes.detail.target, alpha = l.opacity == null ? 1 : l.opacity, types = pair.lostFor.length ? pair.lostFor : CV.types;
    var order = pair.a.length <= pair.b.length ? [[pair.colors[0], pair.colors[1]], [pair.colors[1], pair.colors[0]]] : [[pair.colors[1], pair.colors[0]], [pair.colors[0], pair.colors[1]]];
    var best = null;
    order.forEach(function (o) {
      if (best && best.passes) return;
      var base = C.rgbToOklch(C.hexToRgb(o[0])), other = C.hexToRgb(o[1]);
      [-1, 1].forEach(function (dir) {
        for (var step = 1; step <= 100; step++) {
          var shift = (step / 100) * dir;
          if (Math.abs(shift) > pol.fix.maxLightnessShift + 1e-9 || base.L + shift < 0 || base.L + shift > 1) break;
          var rgb = C.oklchToHexRgb({ L: base.L + shift, C: base.C, h: base.h }); // 실제로 넣을(반올림한) 색으로 계산
          var dE = Math.min.apply(null, types.map(function (t) { return C.deltaE(C.simulateCvd(rgb, t), C.simulateCvd(other, t)); }));
          var bgWorst = percentile(contrastsFor(rgb, bgs, alpha), P.contrast.worstPercentile);
          var cand = { from: o[0], value: C.rgbToHex(rgb), deltaE: dE, bgContrast: bgWorst, shift: Math.abs(shift), passes: dE >= CV.fixDeltaE && bgWorst >= target };
          if (cand.passes) { if (!best || !best.passes || cand.shift < best.shift) best = cand; break; }
          if (!best || (!best.passes && bgWorst >= target && cand.deltaE > best.deltaE)) best = cand;
        }
      });
    });
    // 색마다 글자 수를 세서 가장 많은 색을 본문으로 봐요. 강조는 짧은 것부터
    var chars = {}, shape = {};
    runs.forEach(function (r) {
      var h = r.color.toUpperCase();
      chars[h] = (chars[h] || 0) + String(r.text || "").trim().length;
      if (!shape[h]) shape[h] = { bold: !!r.bold, underline: !!r.underline };
    });
    var involved = [];
    pairs.forEach(function (p) { p.colors.forEach(function (c) { c = c.toUpperCase(); if (involved.indexOf(c) < 0) involved.push(c); }); });
    var baseColor = Object.keys(chars).sort(function (a, b) { return chars[b] - chars[a]; })[0];
    var accents = involved.filter(function (c) { return c !== baseColor; }).sort(function (a, b) { return chars[a] - chars[b]; });
    if (!accents.length) return null;

    // 강조마다 다른 모양. 굵게·밑줄은 '더하기'만 할 수 있어서, 본문 모양에 더했을 때 서로 다른 모양이 되는 것만 써요
    var key = function (s) { return (s.bold ? "B" : "") + (s.underline ? "U" : ""); };
    var used = {};
    used[key(shape[baseColor])] = true;
    var styles = (CV.emphasisStyles || [{ bold: true, underline: true }]).slice();
    var out = [], allDistinct = true;
    accents.forEach(function (c) {
      var cur = shape[c] || { bold: false, underline: false }, pick = null;
      for (var i = 0; i < styles.length && !pick; i++) {
        var res = { bold: cur.bold || !!styles[i].bold, underline: cur.underline || !!styles[i].underline };
        if (!used[key(res)]) { pick = styles[i]; used[key(res)] = true; styles.splice(i, 1); }
      }
      if (!pick) { allDistinct = false; return; }
      var run = { from: c };
      if (pick.bold) run.bold = true;
      if (pick.underline) run.underline = true;
      out.push(run);
    });
    if (!out.length) return null;

    // 가장 문제인 쌍의 강조 쪽: 밝기 차이까지 낼 수 있으면(passes) 그 색도 같이 넣어요
    var first = out.filter(function (r) { return best && best.passes && best.from.toUpperCase() === r.from; })[0];
    if (first) first.value = best.value;
    return { type: "emphasis", runs: out, strategy: "shape", passes: allDistinct,
      contrastAfter: first ? round(best.bgContrast, 2) : undefined, deltaEAfter: first ? round(best.deltaE, 3) : undefined };
  }

  // 일반 눈으로는 대비가 충분해도, 색각이상으로 보면 대비가 기준 밑으로 떨어지는지
  function checkCvdContrast(l, contrastRes, pol, P) {
    var CV = P.colorVision;
    if (!CV || !contrastRes || contrastRes.status !== "pass") return null; // 원래 대비 문제는 대비 검사가 알려요
    var bgs = backgroundRgbs(l);
    var hexes = colorRunsOf(l);
    if (!bgs || !hexes.length) return null;
    var target = contrastRes.detail.target, alpha = l.opacity == null ? 1 : l.opacity;
    var drops = [];
    CV.types.forEach(function (t) {
      var simBgs = bgs.map(function (bg) { return C.simulateCvd(bg, t); });
      var worst = Infinity;
      hexes.forEach(function (h) {
        worst = Math.min(worst, cvdWorstWithEffects(l, h, bgs, simBgs, alpha, P, t, blendModeOf(l)));
      });
      if (worst < target) drops.push({ type: t, worst: round(worst, 2) });
    });
    if (!drops.length) return null;
    drops.sort(function (a, b) { return a.worst - b.worst; });
    var d0 = drops[0];
    var fix = cvdContrastFix(l, hexes, bgs, alpha, target, pol, P);
    return {
      check: "cvd",
      status: pol.judge === "advisory" ? "advisory" : "warn",
      metric: CV.labels[d0.type] + "으로 보면 대비 " + d0.worst + ":1 (기준 " + target + ":1) · 일반 눈 " + round(contrastRes.detail.worst, 1) + ":1" +
        (drops.length > 1 ? " · " + drops.slice(1).map(function (d) { return CV.labels[d.type] + " " + d.worst + ":1"; }).join(", ") : ""),
      message: P.messages.cvdContrast,
      detail: { drops: drops, target: target, normalWorst: contrastRes.detail.worst },
      fix: fix
    };
  }
  function cvdContrastFix(l, hexes, bgs, alpha, target, pol, P) {
    var CV = P.colorVision;
    var lums = bgs.map(C.luminance).sort(function (a, b) { return a - b; });
    var cut = Math.floor(lums.length * P.contrast.worstPercentile);
    lums = lums.slice(cut, lums.length - cut || lums.length);
    var simBgs = {};
    CV.types.forEach(function (t) { simBgs[t] = bgs.map(function (bg) { return C.simulateCvd(bg, t); }); });
    var cvdWorst = function (hex) {
      return Math.min.apply(null, CV.types.map(function (t) { return cvdWorstWithEffects(l, hex, bgs, simBgs[t], alpha, P, t); }));
    };
    var best = null;
    for (var goal = target; goal <= CV.fixMaxContrast + 1e-9; goal += CV.fixStep) {
      var changes = [], worst = Infinity;
      hexes.forEach(function (h) {
        if (cvdWorst(h) >= target) { worst = Math.min(worst, cvdWorst(h)); return; }
        var c = C.findAccessibleColor(h, lums, goal, { maxShift: pol.fix.maxLightnessShift, alpha: alpha, bgRgbs: alpha < 1 ? bgs : null });
        var hex = c ? c.hex : h;
        worst = Math.min(worst, cvdWorst(hex));
        if (hex.toUpperCase() !== h.toUpperCase()) changes.push({ from: h, value: hex });
      });
      if (!changes.length) continue;
      var cand = { changes: changes, worst: worst, passes: worst >= target };
      if (!best || cand.worst > best.worst) best = cand;
      if (cand.passes) break;
    }
    if (!best) return null;
    var f = { type: "color", value: best.changes[0].value, strategy: "cvd", passes: best.passes, contrastAfter: round(best.worst, 2) };
    if (blendModeOf(l)) f.blendMode = "normal"; // 혼합 모드 글자는 '표준'으로 바꾼다고 보고 찾았어요
    if (hexes.length > 1) f.runs = best.changes;
    return f;
  }

  // ---------------------------------------------------------------- ① 글꼴 가독성 (장식·좁은 글꼴, 기울임, 전부 대문자)
  function checkFont(l, pol, P, env) {
    var F = P.fontLegibility;
    if (!F) return null;
    var raw = (l.font && (l.font.postScriptName || l.font.name)) || "";
    var name = raw.toLowerCase();
    // "NanumBrushScript-Bold" → ["nanum", "brush", "script", "bold"]
    var words = raw.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9가-힣]+/).filter(Boolean);
    function has(list) {
      return !!name && list.some(function (k) {
        k = k.toLowerCase();
        return /[가-힣]/.test(k) ? name.indexOf(k) >= 0 : words.some(function (w) { return w.indexOf(k) === 0; });
      });
    }
    var issues = [];
    var flatName = raw.toLowerCase().replace(/[\s_.-]+/g, "");
    var anywhere = (F.decorativeAnywhere || []).some(function (k) { return flatName.indexOf(k.toLowerCase()) >= 0; });
    if (has(F.decorative) || anywhere) issues.push({ key: "decorative", text: "장식·손글씨 글꼴" });
    if (has(F.condensed)) issues.push({ key: "condensed", text: "폭이 좁은 글꼴" });
    if (has(F.italic) || (l.font && l.font.fauxItalic)) issues.push({ key: "italic", text: "기울임 글꼴" });
    // 영문 전부 대문자: 긴 문장(영문 단어 allCapsMinWords 개 이상)만. 짧은 문구·약어(SOLD OUT, 10AM_08PM)는 넘겨요
    var capsSetting = !!(l.font && l.font.caps === "all");
    var shown = capsSetting ? String(l.text || "").toUpperCase() : String(l.text || "");
    var enWords = shown.match(/[A-Za-z]+/g) || [];
    var letters = enWords.join("");
    var caps = null;
    if (enWords.length >= F.allCapsMinWords && letters === letters.toUpperCase()) {
      // 설정이면 끄고 나서 보일 글(입력한 그대로), 직접 입력이면 대소문자 예시
      caps = { setting: capsSetting, suggested: capsSetting ? String(l.text || "") : suggestCase(shown, F) };
      issues.push({ key: "allCaps", text: "긴 영문 문장 전부 대문자 (" + enWords.length + "단어)" });
    }
    if (!issues.length) return null; // 문제가 있을 때만 결과를 만들어요
    var capsOnly = issues.length === 1 && caps;
    var res = {
      check: "font",
      // 대문자만 문제면 '참고' (짧은 글엔 대문자가 낫다는 연구도 있어서 강하게 말하지 않아요)
      status: pol.judge === "advisory" || capsOnly ? "advisory" : "warn",
      metric: issues.map(function (i) { return i.text; }).join(" · ") + (l.font && l.font.name ? " (" + l.font.name + ")" : ""),
      message: capsOnly ? fmt(P.messages.allCapsLong, { text: caps.suggested }) : pol.messages.font,
      detail: { issues: issues.map(function (i) { return i.key; }), fontName: l.font && l.font.name },
      fix: null
    };
    if (caps) {
      res.detail.caps = { source: caps.setting ? "setting" : "typed", suggestedText: caps.suggested };
      if (capsOnly && caps.setting) res.message += " " + P.messages.allCapsSetting;
      // 포토샵 '모두 대문자' 설정이면 끄기만 하면 돼요 (글자 내용은 그대로). 직접 대문자로 입력한 글은 예시만 보여 줘요
      if (caps.setting && pol.fix && pol.fix.allowFont) res.fix = { type: "caps", caps: "normal", strategy: pol.fix.strategy, passes: true };
    }
    var plan = planFontReplace(l, res.detail.issues, pol, P, env);
    if (plan) {
      res.detail.fontReplace = plan.detail;
      if (plan.note) res.message += " " + plan.note;
      if (plan.fix) res.fix = plan.fix; // 글꼴 수정이 대문자 끄기보다 먼저
    }
    return res;
  }

  // ---------------------------------------------------------------- 화면 낭독기가 실수할 수 있는 글자 (항상 '참고')
  //   글자 모양은 디자이너 뜻이라 고치지 않고, 대체텍스트 초안에 읽기 좋은 글을 넣었다고 알려요
  var ALT_TEXT_ROLES = ["title", "date", "place", "price", "access"]; // roles.altTextDraft 가 넣는 역할
  function checkSpeech(l, P, role) {
    var S = P.speech;
    if (!S) return null;
    var sp = R.speakable(l.text, S);
    if (!sp.issues.length) return null;
    var what = sp.issues.map(function (i) {
      return S.labels[i.key] + " " + i.chars.slice(0, 3).map(function (c) { return "‘" + c + "’"; }).join(" ");
    }).join(" · ");
    return {
      check: "speech",
      status: "advisory",
      metric: what,
      message: !sp.text ? fmt(S.messageDropped, { what: what }) :
        fmt(ALT_TEXT_ROLES.indexOf(role) >= 0 ? S.message : S.messageOther, { what: what, readAs: sp.text }),
      detail: { issues: sp.issues.map(function (i) { return i.key; }), chars: sp.issues, readAs: sp.text },
      fix: null
    };
  }

  // 읽기 쉬운 글꼴(policies.fontReplace)로 바꾸기
  //   정보 글자(pol.fix.allowFont) + 글꼴 모양 문제(fixIssues) + 한글·영문만 → 수정
  //   다른 글자가 섞임 → 수정 없이 그대로 둔다는 안내
  //   이 컴퓨터에서 글꼴을 못 찾음·모름 → 수정은 그대로 + 받는 곳 안내 (11/25: 포토샵은 Adobe Fonts로 켤 수 있고,
  //     Adobe Fonts로 켠 글꼴은 브라우저에 안 보일 수 있어서 설치 여부로 막지 않아요. fix.installed 는 미리보기용)
  function planFontReplace(l, issueKeys, pol, P, env) {
    var R = P.fontReplace;
    if (!R || R.enabled === false || !pol.fix || !pol.fix.allowFont) return null; // 11/30: 기본은 끔 (policies.fontReplace.enabled)
    if (!issueKeys.some(function (k) { return R.fixIssues.indexOf(k) >= 0; })) return null;
    var f = l.font || {};
    var flat = function (s) { return String(s || "").toLowerCase().replace(/[\s_-]+/g, ""); };
    var cur = flat(f.postScriptName) + " " + flat(f.name);
    if (R.matchNames.some(function (n) { return cur.indexOf(flat(n)) >= 0; })) return null; // 이미 그 글꼴
    var weight = fontWeightClass(f, R);
    // 바꿀 글꼴: 추천(온고딕) 또는 내 컴퓨터 기본 고딕(env.fontChoice "system")
    var useSystem = env.fontChoice === "system" && R.systemFallbacks;
    var T = useSystem ? R.systemFallbacks[env.platform] || R.systemFallbacks[R.defaultPlatform] : R;
    var installed = useSystem ? (R.systemFallbacks[env.platform] ? true : null) : env.fontInstalled;
    var vars = { family: T.family, weight: T.weightLabels[weight], url: R.downloadUrl, adobeUrl: R.adobeFontsUrl, recommended: R.family };
    var detail = { family: T.family, weight: weight, postScriptName: T.postScriptNames[weight], choice: useSystem ? "system" : "recommended",
      downloadUrl: R.downloadUrl, adobeFontsUrl: R.adobeFontsUrl };
    if (R.onlyHangulLatin && hasOtherScript(l.text)) {
      detail.status = "otherScript";
      return { detail: detail, note: fmt(P.messages.fontScriptKept, { family: R.family }) };
    }
    detail.status = "ready";
    detail.installed = installed;
    var note;
    if (useSystem) note = fmt(P.messages.fontReplaceSystem, vars);
    else {
      note = fmt(P.messages.fontReplace, vars);
      if (installed !== true) note += " " + fmt(P.messages.fontNotInstalled, vars) + " " + fmt(P.messages.fontSystemHint, vars);
    }
    return {
      detail: detail,
      note: note,
      fix: {
        type: "font", family: T.family, postScriptName: T.postScriptNames[weight], weight: weight, weightLabel: T.weightLabels[weight],
        cssFamilies: T.cssFamilies.slice(), upright: issueKeys.indexOf("italic") >= 0,
        installed: installed, strategy: pol.fix.strategy, passes: true
      }
    };
  }

  // 전부 대문자 → 대소문자 예시: 낱말 첫 글자만 대문자. 3글자 이하는 약어로 보고 그대로
  //   (caseShortWords 에 든 흔한 낱말은 첫 글자만 대문자, caseMinorWords 는 문장 가운데에서 소문자)
  function suggestCase(text, F) {
    var minor = {}, common = {};
    (F.caseMinorWords || []).forEach(function (w) { minor[w] = true; });
    (F.caseShortWords || []).forEach(function (w) { common[w] = true; });
    var first = true;
    return String(text).replace(/[A-Za-z]+/g, function (w) {
      var lower = w.toLowerCase(), out;
      if (minor[lower] && !first) out = lower; // of, the, in …
      else if (w.length <= 3 && !minor[lower] && !common[lower]) out = w; // AM·PM·VIP 같은 약어
      else out = lower.charAt(0).toUpperCase() + lower.slice(1);
      first = false;
      return out;
    });
  }

  // 글자 기준점(origin)을 중심으로 키울 때 포스터 밖으로 안 나가는 최대 배율 (psd-apply 의 키우기와 같은 방식)
  //   margin: 포스터 가장자리에서 띄울 px
  //   margin: 숫자(네 쪽 같게) 또는 { left, top, right, bottom } (쪽마다)
  function maxScaleInside(l, doc, margin) {
    var b = l.bounds, W = doc.document.widthPx, H = doc.document.heightPx;
    var m = typeof margin === "object" && margin ? margin : { left: margin || 0, top: margin || 0, right: margin || 0, bottom: margin || 0 };
    if (!b || !W || !H) return Infinity;
    var ox = l.origin ? l.origin.x : b.left, oy = l.origin ? l.origin.y : b.bottom;
    var f = Infinity;
    if (b.left < ox) f = Math.min(f, (ox - m.left) / (ox - b.left));
    if (b.right > ox) f = Math.min(f, (W - m.right - ox) / (b.right - ox));
    if (b.top < oy) f = Math.min(f, (oy - m.top) / (oy - b.top));
    if (b.bottom > oy) f = Math.min(f, (H - m.bottom - oy) / (b.bottom - oy));
    return Math.max(0, f);
  }
  // 포스터 가장자리 여백(px) = 짧은 변 × size.growCap.edgeMarginRatio. 화면의 제목 키우기도 같은 값을 써요
  function safeMarginPx(doc, P) {
    P = P || DEFAULT_POLICIES;
    var G = P.size.growCap, W = doc.document.widthPx, H = doc.document.heightPx;
    return G && G.edgeMarginRatio && W && H ? Math.min(W, H) * G.edgeMarginRatio : 0;
  }

  // 원래 굵기 → regular / bold / extraBold
  function fontWeightClass(f, R) {
    var s = [f.postScriptName, f.name, f.style].join(" ").toLowerCase();
    var hit = function (list) { return list.some(function (k) { return s.indexOf(k) >= 0; }); };
    if (hit(R.weightKeywords.extraBold)) return "extraBold";
    if (hit(R.weightKeywords.bold)) return "bold";
    if (f.fauxBold) return R.fauxBoldAs || "bold";
    return "regular";
  }

  // 한글·영문(라틴) 말고 다른 글자(중국어·일본어·키릴 등)가 섞였는지. 숫자·기호·공백은 괜찮아요
  function hasOtherScript(text) {
    var rest = String(text || "").replace(/[A-Za-zÀ-ɏᄀ-ᇿ㄰-㆏ꥠ-꥿가-힣ힰ-퟿]/g, "");
    return /\p{L}/u.test(rest);
  }

  // ---------------------------------------------------------------- ① 글자 굵기
  // 같은 글꼴의 진짜 굵은 글꼴 이름 (weight.realBold): Oswald-Light → { postScriptName: "Oswald-Regular", family: "Oswald", fromWeight: 300 }
  //   글꼴 이름 끝의 얇은 굵기 낱말(LightItalic의 Light 포함)만 바꿔요. 못 찾으면 null
  function heavierFontOf(font, P) {
    var RB = P.weight.realBold, name = font && (font.postScriptName || font.name);
    if (!RB || !name) return null;
    for (var i = 0; i < RB.thinTokens.length; i++) {
      var t = RB.thinTokens[i];
      var m = new RegExp("^(.*?)[-_ ]?" + t + "(Italic|It|Oblique)?$", "i").exec(name);
      if (!m || !m[1]) continue;
      var base = m[1], italic = m[2];
      return {
        postScriptName: base + "-" + (italic ? (RB.to === "Regular" ? "" : RB.to) + italic : RB.to),
        family: base.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2"),
        familyRaw: base,
        fromWeight: RB.cssWeights[t] || 300,
        toWeight: RB.cssWeights[RB.to] || 400
      };
    }
    return null;
  }

  function checkWeight(l, pol, P, env, doc, role) {
    var w = l.font && l.font.weightGuess;
    if (P.weight.thinWeights.indexOf(w) < 0) return null; // 얇은 글꼴일 때만 결과를 만들어요
    var shownPt = effectivePt(l, env, doc);
    var big = shownPt >= P.weight.okAbovePt;
    // 주최·후원 같은 부가 정보는 '참고'로만 (weight.secondaryAdvisory)
    var secondary = !!(P.weight.secondaryAdvisory && (P.size.secondaryRoles || []).indexOf(role) >= 0);
    var status = big ? "pass" : pol.judge === "advisory" || secondary ? "advisory" : "warn";
    var res = {
      check: "weight",
      status: status,
      metric: "얇은 글꼴 (" + (l.font.name || "이름 없음") + ") · " + round(shownPt, 1) + "pt" + (env.sizeBasis === "screen" ? " (화면에 보이는 크기)" : "") + (big ? " — 충분히 커서 괜찮아요" : ""),
      detail: { weightGuess: w, fontName: l.font.name, okAbovePt: P.weight.okAbovePt, shownPt: round(shownPt, 1), sizeBasis: env.sizeBasis, secondary: secondary },
      fix: null
    };
    if (status !== "pass") {
      res.message = secondary && pol.judge !== "advisory" ? P.messages.weightSecondary : pol.messages.weight;
      var heavier = heavierFontOf(l.font, P);
      // 그 글꼴이 있는지: 화면이 env.fontAvailable(글꼴)로 알려 줘요 (true/false/null=모름)
      var has = heavier && typeof env.fontAvailable === "function" ? env.fontAvailable(heavier) : null;
      res.detail.heavierFont = heavier ? heavier.postScriptName : null;
      res.detail.heavierFontAvailable = has;
      if (pol.fix.allowWeight) {
        if (has === true) {
          res.fix = { type: "weight", postScriptName: heavier.postScriptName, family: heavier.family, cssFamilies: heavier.family === heavier.familyRaw ? [heavier.family] : [heavier.family, heavier.familyRaw], weight: "regular", fauxBold: false, strategy: pol.fix.strategy, passes: true };
        } else {
          res.fix = { type: "weight", fauxBold: true, strategy: pol.fix.strategy, passes: true };
          res.message += " " + (heavier ? fmt(P.messages.weightFauxNote, { name: heavier.postScriptName }) : P.messages.weightFauxNoteNoName);
        }
      }
    }
    return res;
  }

  // ---------------------------------------------------------------- ④ 텍스트 간격
  function checkSpacing(l, pol, P, env, doc) {
    var s = l.spacing;
    if (!s) return null;
    var S = P.spacing, issues = [], fix = null;
    var multi = s.lineCount >= 2;
    // 큰 글자(제목급)는 본문 기준(1.5배) 대신 lineHeightLargeMin — 줄끼리 닿을 만큼 좁을 때만
    var bold = l.font && l.font.weightGuess === "bold";
    var shownPt = env && doc ? effectivePt(l, env, doc) : l.sizePt || 0;
    var large = shownPt >= P.contrast.largePt || (bold && shownPt >= P.contrast.largeBoldPt);
    var lhMin = large && S.lineHeightLargeMin != null ? S.lineHeightLargeMin : S.lineHeightMin;
    if (multi && s.lineHeightRatio != null && s.lineHeightRatio < lhMin) {
      issues.push("줄 간격 " + round(s.lineHeightRatio, 2) + "배 (기준 " + lhMin + "배 이상" + (large ? ", 큰 글자" : "") + ")");
      fix = fix || {};
      fix.lineHeight = large ? Math.max(lhMin, 1) : S.lineHeightMin; // 큰 글자는 1배(글꼴 기본)로만 넓혀요
    }
    if (s.letterSpacingEm < S.letterSpacingMin) {
      issues.push("자간 " + s.letterSpacingEm + "em (기준 " + S.letterSpacingMin + "em 이상)");
      fix = fix || {};
      fix.letterSpacingEm = S.letterSpacingFixTo != null ? S.letterSpacingFixTo : S.letterSpacingMin;
    }
    // 한 줄이고 자간도 괜찮으면 결과를 만들지 않아요
    if (!issues.length && !multi) return null;
    var status = issues.length ? (pol.judge === "advisory" ? "advisory" : "warn") : "pass";
    var res = {
      check: "spacing",
      status: status,
      metric: issues.length ? issues.join(" · ") : "줄 간격 " + round(s.lineHeightRatio, 2) + "배 · " + s.lineCount + "줄",
      detail: { lineCount: s.lineCount, lineHeightRatio: s.lineHeightRatio, letterSpacingEm: s.letterSpacingEm, large: large, lineHeightMin: lhMin, wcag: { lineHeight: S.lineHeightMin, letterSpacing: S.letterSpacingWcag, wordSpacing: S.wordSpacingWcag } },
      fix: null
    };
    if (issues.length) {
      res.message = pol.messages.spacing;
      if (pol.fix.allowSpacing) res.fix = Object.assign({ type: "spacing", strategy: pol.fix.strategy, passes: true }, fix);
    }
    return res;
  }

  // ---------------------------------------------------------------- ③ 확대 후 잘림·겹침
  function boxOf(l) {
    var b = l.bounds;
    return b ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : null;
  }
  // 글자 기준점(베이스라인 왼쪽)을 중심으로 factor 배 키운 상자 — A 의 applyFixes 와 같은 방식
  function scaledBox(l, factor) {
    var b = boxOf(l);
    if (!b) return null;
    var o = l.origin || { x: b.left, y: b.bottom };
    return {
      left: o.x + (b.left - o.x) * factor,
      top: o.y + (b.top - o.y) * factor,
      right: o.x + (b.right - o.x) * factor,
      bottom: o.y + (b.bottom - o.y) * factor
    };
  }
  function overlaps(a, b, tol) {
    return Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;
  }
  function overflowOf(box, W, H, m) {
    var o = { left: m - box.left, top: m - box.top, right: box.right - (W - m), bottom: box.bottom - (H - m) };
    var out = {};
    Object.keys(o).forEach(function (k) { if (o[k] > 0.5) out[k] = Math.round(o[k]); });
    return Object.keys(out).length ? out : null;
  }
  var SIDE_LABELS = { left: "왼쪽", top: "위", right: "오른쪽", bottom: "아래" };

  function sizeFixFactor(l, sizeRes) {
    var f = sizeRes && sizeRes.fix;
    if (!f || f.type !== "size" || !l.sizePt) return 1;
    return f.valuePt / l.sizePt;
  }

  // 위아래로 붙은 같은 역할·같은 크기의 두 줄인가 (한 문구를 레이어 두 개로 나눈 경우, 15.psd '7PM -' + '10PM')
  //   크기 키우기(checkLayout)는 함께 키우고, 정보 계층의 '글자 묶음이 붙어 있음'은 띄우지 않아요 (policies.layout.sameRoleGroup)
  function sameRoleLines(a, b, roleA, roleB, P) {
    var G = P.layout.sameRoleGroup;
    if (!G || !roleA || roleA === "other" || roleA !== roleB || !a.bounds || !b.bounds || !a.sizePx || !b.sizePx) return false;
    if (Math.abs(a.sizePx - b.sizePx) > G.sizeTolerance * Math.max(a.sizePx, b.sizePx)) return false;
    var A = a.bounds, B = b.bounds;
    if (Math.min(A.right, B.right) - Math.max(A.left, B.left) <= 0) return false; // 위아래로 겹쳐 놓여야 해요
    var gap = A.top <= B.top ? B.top - A.bottom : A.top - B.bottom;
    return gap >= -P.layout.overlapTolerancePx && gap <= G.maxGapEm * Math.min(a.sizePx, b.sizePx);
  }

  function checkLayout(doc, layers, perLayer, P) {
    var W = doc.document.widthPx, H = doc.document.heightPx;
    var L = P.layout, out = [];
    var gapEm = P.hierarchy.crowdedGapEm; // 정보 계층의 '글자 묶음이 붙어 있음'과 같은 줄 사이 기준
    // 위아래로 붙은 같은 역할·같은 크기의 줄은 한 묶음 (12/4, 15.psd 일시 '7PM -' + '10PM'):
    //   같은 배율로 함께 키우고, 묶음 안 줄 사이는 '붙음' 기준(crowdedGapEm) 대신 닿지만 않게(groupMinGapEm) 봐요.
    //   묶음 밖의 글자·그림과는 예전과 같은 기준이에요
    var G = L.sameRoleGroup, groupOf = {}, groups = {};
    if (G) {
      var cand = layers.filter(function (l) {
        var sr = perLayer[l.id] && perLayer[l.id].size;
        return sr && sr.role && sr.role !== "other" && l.bounds && l.sizePx && sizeFixFactor(l, sr) > 1;
      });
      var find = function (id) { while (groupOf[id] !== id) id = groupOf[id] = groupOf[groupOf[id]]; return id; };
      cand.forEach(function (l) { groupOf[l.id] = l.id; });
      cand.forEach(function (a) {
        cand.forEach(function (b) {
          if (a.id >= b.id || !sameRoleLines(a, b, perLayer[a.id].size.role, perLayer[b.id].size.role, P)) return;
          groupOf[find(a.id)] = find(b.id);
        });
      });
      cand.forEach(function (l) { var r = find(l.id); (groups[r] = groups[r] || []).push(l); });
      Object.keys(groups).forEach(function (r) { if (groups[r].length < 2) delete groups[r]; });
      var gid = {};
      Object.keys(groups).forEach(function (r) { groups[r].forEach(function (l) { gid[l.id] = r; }); });
      groupOf = gid;
    }
    function sameGroup(a, b) { return groupOf[a.id] != null && groupOf[a.id] === groupOf[b.id]; }
    // 묶음은 가장 작은 배율로 함께 (크기가 달라지지 않게)
    function factorOf(l) {
      var g = groupOf[l.id] != null && groups[groupOf[l.id]];
      if (!g) return sizeFixFactor(l, perLayer[l.id] && perLayer[l.id].size);
      return Math.min.apply(null, g.map(function (m) { return sizeFixFactor(m, perLayer[m.id].size); }));
    }
    // 묶음 안 두 줄: 닿지만 않게 (글자 크기 × groupMinGapEm, 최소 gapSafetyPx)
    function groupTouch(box, em, other) {
      var gap = Math.max(L.gapSafetyPx, G.minGapEm * em);
      return overlaps(box, other, -gap);
    }
    // 묶음 안 추천 크기를 같은 배율로 맞춰요 (가장 작은 배율) + 묶음 표시 (fix.groupWith)
    Object.keys(groups).forEach(function (r) {
      var g = groups[r], gf = factorOf(g[0]);
      g.forEach(function (m) {
        var fx = perLayer[m.id].size.fix;
        if (sizeFixFactor(m, perLayer[m.id].size) > gf + 1e-9) fx.valuePt = Math.floor(m.sizePt * gf * 2) / 2;
        fx.groupWith = g.filter(function (o) { return o.id !== m.id; }).map(function (o) { return o.id; });
      });
    });
    // 모든 수정을 함께 적용했을 때의 상자와 글자 크기(px)
    var after = {}, emAfter = {};
    layers.forEach(function (l) {
      var f = factorOf(l);
      after[l.id] = scaledBox(l, f);
      emAfter[l.id] = (l.sizePx || 0) * f;
    });
    // 위아래로 놓인 두 글자 사이가 너무 좁아지는지: 글자 크기 × crowdedGapEm 보다 좁으면 '붙음'.
    //   원래부터 그보다 좁았다면 지금보다 더 좁아지지만 않으면 돼요 (원래 디자인을 문제 삼지 않아요)
    function tooClose(a, emA, b, emB, orig) {
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) <= L.overlapTolerancePx) return false; // 위아래 이웃이 아니에요
      var upper = a.top <= b.top ? a : b, lower = upper === a ? b : a;
      var gap = lower.top - upper.bottom;
      if (gap < -L.overlapTolerancePx) return false; // 겹침은 overlaps 가 알려요
      var need = gapEm * Math.min(emA, emB);
      // 원래부터 기준보다 좁았으면 '지금보다 더 좁아지는지'만 봐요
      if (orig != null && orig < need) return gap < orig - 0.5;
      // 키운 글자를 실제로 다시 그리면 상자가 몇 px 달라져서, 그만큼 여유(gapSafetyPx)를 둬요
      return gap < need + L.gapSafetyPx;
    }
    function origGap(l, o) {
      return gapBetween(boxOf(l), o.bounds ? boxOf(o) : o.box);
    }
    function gapBetween(a, b) {
      if (!a || !b) return null;
      return a.top <= b.top ? b.top - a.bottom : a.top - b.bottom;
    }
    // 그림 레이어 (v0.9 bounds): 배경처럼 넓은 그림은 빼요. 글자마다 원래부터 겹쳐 있던 그림(글자 밑 장식)도 빼요
    var arts = (doc.document.artLayers || []).filter(function (a) {
      return a.bounds && (a.areaShare == null || a.areaShare < L.artMaxShare);
    }).map(function (a) { return { id: a.id, name: a.name, art: true, box: a.bounds }; });
    var artsOf = {};
    function artsFor(l) {
      if (!artsOf[l.id]) { var b0 = boxOf(l); artsOf[l.id] = b0 ? arts.filter(function (a) { return !overlaps(b0, a.box, L.overlapTolerancePx); }) : []; }
      return artsOf[l.id];
    }
    // 그림과 부딪히는지: 겹치거나, 글자 크기 × crowdedGapEm 보다 붙는지 (글자끼리와 같은 기준, 그림 쪽 크기는 글자와 같다고 봐요)
    function artHits(l, box, em) {
      var hits = [], close = [];
      artsFor(l).forEach(function (a) {
        if (overlaps(box, a.box, L.overlapTolerancePx)) hits.push(a);
        else if (tooClose(box, em, a.box, em, gapBetween(boxOf(l), a.box))) close.push(a);
      });
      return { hits: hits, close: close };
    }
    function problemsAt(l, factor, boxes, ems) {
      boxes = boxes || after; ems = ems || emAfter;
      var box = scaledBox(l, factor);
      if (!box) return null;
      var em = (l.sizePx || 0) * factor, hits = [], close = [];
      layers.forEach(function (o) {
        if (o.id === l.id || !boxes[o.id]) return;
        if (sameGroup(l, o)) { if (groupTouch(box, em, boxes[o.id])) close.push(o); return; }
        if (overlaps(box, boxes[o.id], L.overlapTolerancePx)) hits.push(o);
        else if (tooClose(box, em, boxes[o.id], ems[o.id], origGap(l, o))) close.push(o);
      });
      if (factor > 1) { var ah = artHits(l, box, em); hits = hits.concat(ah.hits); close = close.concat(ah.close); }
      var over = overflowOf(box, W, H, L.canvasMarginPx);
      return hits.length || close.length || over ? { hits: hits, close: close, overflow: over } : null;
    }
    function nameOf(o) { return o.art ? "그림 레이어 '" + short(o.name || "") + "'" : "'" + short(o.text) + "'"; }
    function describeProblem(p) {
      var parts = [];
      if (p.overflow) parts.push("포스터 밖으로 나가요 (" + Object.keys(p.overflow).map(function (k) { return SIDE_LABELS[k] + " " + p.overflow[k] + "px"; }).join(", ") + ")");
      if (p.hits.length) parts.push(p.hits.map(nameOf).join(", ") + "와(과) 겹쳐요");
      if (p.close && p.close.length) parts.push(p.close.map(nameOf).join(", ") + "와(과) 줄 사이가 너무 좁아져요");
      if (p.group && p.group.length) parts.push("같은 묶음 " + p.group.map(nameOf).join(", ") + "와(과) 함께 키워야 하는데 그 줄이 막혀요");
      return parts.join(" · ");
    }
    var textIds = function (list) { return list.filter(function (o) { return !o.art; }).map(function (o) { return o.id; }); };
    var artIds = function (list) { return list.filter(function (o) { return o.art; }).map(function (o) { return o.id; }); };

    // 겹치지 않는 최대 크기: 추천 크기로 키우면 겹치는 글자끼리는 서로 추천 크기가 아니라
    // 실제로 키울 크기를 기준으로 재요. 모두 지금 크기에서 시작해 조금씩(L.fitStep배) 함께 키우고,
    // 더 키우면 겹치거나 잘리는 글자는 거기서 멈춰요. 한 글자가 자리를 다 차지하지 않고 고르게 나눠 가져요.
    //   (모두 추천 크기로 키운 상자와 비교하면, 줄이 촘촘한 글자들은 서로 막혀 조금도 못 키웠어요)
    // 키울 때는 이웃 글자와 줄 사이(위 tooClose와 같은 기준), 포스터 가장자리(폭 × fitMarginOfWidth) 여백을 남겨요
    function fitsAt(l, factor) {
      var b = scaledBox(l, factor);
      if (!b) return false;
      var m = W * L.fitMarginOfWidth, em = (l.sizePx || 0) * factor;
      if (b.left < Math.min(m, l.bounds.left) || b.right > W - m || b.top < 0 || b.bottom > H) return false;
      if (factor > 1) { var ah = artHits(l, b, em); if (ah.hits.length || ah.close.length) return false; }
      return !layers.some(function (o) {
        if (o.id === l.id || !fitted[o.id]) return false;
        if (sameGroup(l, o)) return groupTouch(b, em, fitted[o.id]);
        return overlaps(b, fitted[o.id], L.overlapTolerancePx) || tooClose(b, em, fitted[o.id], emFitted[o.id], origGap(l, o));
      });
    }
    var fitted = {}, fitF = {}, emFitted = {}, growing = [];
    // 묶음은 한 줄이라도 추천 크기에서 문제가 있으면 모두 지금 크기에서 시작해요
    var groupBlocked = {};
    layers.forEach(function (l) { var f = factorOf(l); if (groupOf[l.id] != null && f > 1 && problemsAt(l, f)) groupBlocked[groupOf[l.id]] = true; });
    layers.forEach(function (l) {
      var f = factorOf(l);
      if (f > 1 && (problemsAt(l, f) || groupBlocked[groupOf[l.id]])) { fitted[l.id] = scaledBox(l, 1); fitF[l.id] = 1; emFitted[l.id] = l.sizePx || 0; }
      else { fitted[l.id] = after[l.id]; emFitted[l.id] = emAfter[l.id]; }
    });
    // 키우는 단위: 글자 하나, 또는 묶음 하나 (묶음은 모든 줄이 같은 배율로)
    var seenGroup = {};
    layers.forEach(function (l) {
      if (fitF[l.id] !== 1) return;
      var g = groupOf[l.id] != null ? groups[groupOf[l.id]] : null;
      if (g) { if (seenGroup[groupOf[l.id]]) return; seenGroup[groupOf[l.id]] = true; }
      var members = g || [l];
      if (members.every(function (m) { return fitsAt(m, 1); })) growing.push({ members: members, max: factorOf(l), f: 1 });
    });
    for (var round_ = 0; growing.length && round_ < L.fitMaxRounds; round_++) {
      growing = growing.filter(function (g) {
        var next = Math.min(g.max, g.f * L.fitStep), keep = {};
        // 묶음은 모든 줄을 함께 다음 크기로 놓고 확인해요 (서로의 새 자리와 비교)
        g.members.forEach(function (m) { keep[m.id] = [fitted[m.id], emFitted[m.id]]; fitted[m.id] = scaledBox(m, next); emFitted[m.id] = (m.sizePx || 0) * next; });
        var ok = g.members.every(function (m) { return fitsAt(m, next); });
        if (!ok) { g.members.forEach(function (m) { fitted[m.id] = keep[m.id][0]; emFitted[m.id] = keep[m.id][1]; }); return false; }
        g.f = next; g.members.forEach(function (m) { fitF[m.id] = next; });
        return next < g.max;
      });
    }

    var reported = {};
    layers.forEach(function (l) {
      var sizeRes = perLayer[l.id] && perLayer[l.id].size;
      var factor = factorOf(l);
      var common = { layerId: l.id, layerName: l.name, text: l.text, check: "layout", purpose: sizeRes && sizeRes.purpose, purposeSource: sizeRes && sizeRes.purposeSource };
      if (factor > 1) {
        var p = problemsAt(l, factor);
        // 이 줄은 괜찮아도 같은 묶음의 다른 줄이 막히면 함께 멈춰요
        if (!p && groupBlocked[groupOf[l.id]]) {
          var mates = groups[groupOf[l.id]].filter(function (o) { return o.id !== l.id; });
          p = { hits: [], close: [], overflow: null, group: mates };
        }
        if (!p) {
          out.push(Object.assign({}, common, { status: "pass", metric: "추천 크기 " + sizeRes.fix.valuePt + "pt로 키워도 잘리거나 겹치지 않아요", detail: { factor: round(factor, 2) } }));
          return;
        }
        // 겹치지 않는 가장 큰 크기 찾기
        var lo = fitF[l.id] || 1;
        var maxFitPt = problemsAt(l, lo, fitted, emFitted) ? null : Math.floor(l.sizePt * lo * 2) / 2;
        var res = Object.assign({}, common, {
          status: "warn",
          metric: "추천 크기 " + sizeRes.fix.valuePt + "pt로 키우면 " + describeProblem(p),
          message: P.messages.layoutAfterResize + (maxFitPt && maxFitPt > l.sizePt ? " " + fmt(P.messages.layoutMaxFit, { pt: maxFitPt }) : ""),
          detail: { factor: round(factor, 2), overflow: p.overflow, overlapsWith: textIds(p.hits), tooCloseTo: textIds(p.close), artIds: artIds(p.hits.concat(p.close)), maxFitPt: maxFitPt },
          fix: null
        });
        sizeRes.fix.layoutWarning = res.metric;
        if (maxFitPt) sizeRes.fix.maxFitPt = maxFitPt;
        out.push(res);
        p.hits.forEach(function (o) { if (!o.art) reported[[l.id, o.id].sort().join(":")] = true; });
        return;
      }
      // 지금 이미 겹쳐 있거나 잘린 글자
      var now = problemsAt(l, 1);
      if (!now) return;
      var hits = now.hits.filter(function (o) { return !reported[[l.id, o.id].sort().join(":")]; });
      if (!hits.length && !now.overflow) return;
      hits.forEach(function (o) { reported[[l.id, o.id].sort().join(":")] = true; });
      out.push(Object.assign({}, common, {
        status: sizeRes && sizeRes.purpose === "art" ? "advisory" : "warn",
        metric: "지금 " + describeProblem({ hits: hits, overflow: now.overflow }),
        message: P.messages.layoutNow,
        detail: { overflow: now.overflow, overlapsWith: hits.map(function (o) { return o.id; }) },
        fix: null
      }));
    });

    // 자동 수정이 없는 글자(예술 글자 등)의 참고 그림 크기(detail.previewPt)도 다른 글자와 겹치지 않는 만큼만 (12/4)
    //   정보 글자의 '겹치지 않는 최대 크기'와 같은 기준(겹침·줄 사이)으로, 다른 글자는 실제로 고친 크기(fitted)로 봐요.
    //   원래부터 겹쳐 있던 글자(5.psd 'Twenty artists…'와 세로 제목)는 디자인 그대로라 따지지 않아요
    layers.forEach(function (l) {
      var sizeRes = perLayer[l.id] && perLayer[l.id].size;
      if (!sizeRes || sizeRes.fix || !sizeRes.detail || !(sizeRes.detail.previewPt > (l.sizePt || 0)) || !l.sizePt) return;
      var start = scaledBox(l, 1);
      if (!start) return;
      var already = {};
      layers.forEach(function (o) { if (o.id !== l.id && fitted[o.id] && overlaps(start, fitted[o.id], L.overlapTolerancePx)) already[o.id] = true; });
      var blockers = [];
      var okAt = function (factor) {
        var b = scaledBox(l, factor), em = (l.sizePx || 0) * factor, hit = null;
        if (overflowOf(b, W, H, 0)) return false;
        layers.some(function (o) {
          if (o.id === l.id || !fitted[o.id] || already[o.id]) return false;
          if (overlaps(b, fitted[o.id], L.overlapTolerancePx) || tooClose(b, em, fitted[o.id], emFitted[o.id], origGap(l, o))) { hit = o; return true; }
          return false;
        });
        if (!hit && factor > 1) { var ah = artHits(l, b, em); hit = ah.hits[0] || ah.close[0] || null; }
        if (hit && blockers.indexOf(hit) < 0) blockers.push(hit);
        return !hit;
      };
      var max = sizeRes.detail.previewPt / l.sizePt;
      if (okAt(max)) return;
      blockers = [];
      var f = 1;
      for (var k = 0; k < L.fitMaxRounds; k++) {
        var next = Math.min(max, f * L.fitStep);
        if (!okAt(next)) break;
        f = next;
      }
      var pt = Math.floor(l.sizePt * f * 2) / 2;
      var d = sizeRes.detail;
      d.previewLayout = { wantPt: d.previewPt, blockedBy: textIds(blockers), blockedByArt: artIds(blockers), note: blockers.length ? describeProblem({ hits: blockers, overflow: null }) : null };
      if (pt <= l.sizePt + 0.25) { d.previewPt = l.sizePt; d.previewNoRoom = true; }
      else d.previewPt = pt;
      d.previewCappedBy = "layout";
    });

    // 줄 간격을 넓히면 아래 글자·그림과 부딪히는지 (12/4, 14.psd 'Open Daily / 9am-10pm' 아래 '6/1-8/31' 그림)
    //   포토샵 글상자는 첫 줄 기준선을 두고 아래 줄이 내려가요 → 상자 아래쪽이 (줄 수 - 1) × (새 줄 간격 - 지금) × 글자 크기만큼 늘어요.
    //   글자 크기는 기본으로 넣는 크기 수정(키우면 겹치는 크기 수정은 기본으로 빼요)을 넣은 크기로 봐요
    var defF = {}, defBox = {}, defEm = {};
    layers.forEach(function (l) {
      var sr = perLayer[l.id] && perLayer[l.id].size;
      var f = sr && sr.fix && !sr.fix.layoutWarning ? sizeFixFactor(l, sr) : 1;
      defF[l.id] = f; defBox[l.id] = scaledBox(l, f); defEm[l.id] = (l.sizePx || 0) * f;
    });
    layers.forEach(function (l) {
      var sp = perLayer[l.id] && perLayer[l.id].spacing, s = l.spacing;
      if (!sp || !sp.fix || sp.fix.lineHeight == null || !s || !(s.lineCount >= 2) || s.lineHeightRatio == null || !defBox[l.id]) return;
      var want = sp.fix.lineHeight, ratio = s.lineHeightRatio, em = defEm[l.id];
      var blockers = [], overflow = null;
      function boxAt(lh) { var b = Object.assign({}, defBox[l.id]); b.bottom += (s.lineCount - 1) * (lh - ratio) * em; return b; }
      function okAt(lh) {
        var b = boxAt(lh), hit = null;
        overflow = overflowOf(b, W, H, L.canvasMarginPx);
        if (overflow) return false;
        layers.some(function (o) {
          // 원래부터 겹쳐 있던 글자(11.psd 'VINTAGE…' 상자 안의 '20 99')는 디자인 그대로라 따지지 않아요
          if (o.id === l.id || !defBox[o.id] || overlaps(boxOf(l), boxOf(o) || {}, L.overlapTolerancePx)) return false;
          if (overlaps(b, defBox[o.id], L.overlapTolerancePx) || tooClose(b, em, defBox[o.id], defEm[o.id], origGap(l, o))) { hit = o; return true; }
          return false;
        });
        if (!hit) { var ah = artHits(l, b, em); hit = ah.hits[0] || ah.close[0] || null; }
        if (hit && blockers.indexOf(hit) < 0) blockers.push(hit);
        return !hit;
      }
      if (okAt(want)) return;
      var what = describeProblem({ hits: blockers, overflow: overflow });
      var best = ratio;
      for (var lh = ratio + L.lineHeightFitStep; lh < want; lh += L.lineHeightFitStep) { if (!okAt(lh)) break; best = lh; }
      best = Math.floor(best * 100) / 100;
      sp.detail.layout = { wantLineHeight: want, blockedBy: textIds(blockers), blockedByArt: artIds(blockers), overflow: overflow || null, note: what };
      if (best - ratio >= L.lineHeightMinGain) {
        sp.fix.lineHeight = best;
        sp.fix.passes = false; sp.fix.capped = true; sp.fix.cappedBy = "layout"; sp.fix.wantLineHeight = want;
        sp.detail.note = [sp.detail.note, fmt(P.messages.spacingCappedLayout, { want: want, what: what, lh: best })].filter(Boolean).join(" · ");
      } else {
        delete sp.fix.lineHeight;
        sp.detail.layout.noRoom = true;
        sp.detail.note = [sp.detail.note, fmt(P.messages.spacingNoRoom, { what: what })].filter(Boolean).join(" · ");
        if (sp.fix.letterSpacingEm == null) sp.fix = null;
      }
    });
    return out;
  }

  // ---------------------------------------------------------------- 핵심 정보를 예술로 정했을 때
  // 일시·장소·가격·접근성 정보가 예술 목적이면 판정은 '참고'로 하되, 같은 정보를 글로도 제공하라고 알려요.
  // 가장 큰 글자라 '제목'이 됐지만 내용이 일시·장소인 경우(날짜를 그래픽처럼 크게 쓴 포스터)도 잡아요.
  // "일시" → "일시 정보", "접근성 정보" → 그대로
  function infoLabel(role) {
    var t = R.LABELS[role];
    return /정보$/.test(t) ? t : t + " 정보";
  }
  function checkKeyInfoAsArt(l, roleInfo, purpose, P, altText) {
    if (purpose !== "art" || !P.keyInfoAsArt) return null;
    var keyRoles = P.keyInfoAsArt.roles;
    var role = keyRoles.indexOf(roleInfo.role) >= 0 ? roleInfo.role : null;
    if (!role && roleInfo.role === "title") {
      for (var i = 0; i < keyRoles.length && !role; i++) if (roleInfo.matches.indexOf(keyRoles[i]) >= 0) role = keyRoles[i];
    }
    if (!role) return null;
    return {
      check: "keyInfoAsArt",
      status: "advisory",
      metric: infoLabel(role) + " · 표현 중심으로 정해져 있어요" + (roleInfo.role === "title" ? " (가장 큰 글자라 제목으로 봤어요)" : ""),
      message: P.purposes.art.messages.keyInfoAsArt,
      detail: { role: role, asTitle: roleInfo.role === "title" },
      fix: null,
      alternative: { type: "altText", draft: altText }
    };
  }

  // 문서 전체가 예술이면 같은 알림이 글자마다 반복되지 않게 하나로 묶어요
  function mergeKeyInfoAsArt(list, docPurpose, P, altText) {
    if (docPurpose !== "art" || list.length < 2) return list;
    var roles = [];
    list.forEach(function (x) { if (roles.indexOf(x.detail.role) < 0) roles.push(x.detail.role); });
    roles.sort(function (a, b) { return P.keyInfoAsArt.roles.indexOf(a) - P.keyInfoAsArt.roles.indexOf(b); });
    return [{
      layerId: null,
      check: "keyInfoAsArt",
      purpose: "art",
      status: "advisory",
      metric: roles.map(function (r) { return R.LABELS[r]; }).join(", ") + " · 글자 " + list.length + "개 · 문서 전체를 표현 중심으로 정했어요",
      message: P.purposes.art.messages.keyInfoAsArt,
      detail: { roles: roles, layerIds: list.map(function (x) { return x.layerId; }) },
      fix: null,
      alternative: { type: "altText", draft: altText }
    }];
  }

  // ---------------------------------------------------------------- 핵심 정보 위계 · ⑤ 계층과 그룹화
  function gapBetween(a, b) {
    var dx = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
    var dy = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
    return Math.sqrt(dx * dx + dy * dy);
  }

  // 두 글자 상자가 같은 줄에 있나요: 세로로 겹치는 길이가 작은 쪽 높이의 ratio 이상 (ratio 없으면 늘 아니에요)
  function sameRow(a, b, ratio) {
    if (ratio == null) return false;
    var overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    var h = Math.min(a.bottom - a.top, b.bottom - b.top);
    return h > 0 && overlap >= h * ratio;
  }

  // ---------------------------------------------------------------- 그림으로 된 글자 (12/4, 14.psd)
  //   그림 레이어 속 글자 같은 모양(artLayers[].textLike, v0.9)은 글자 레이어가 아니라 크기·대비를 잴 수 없어요 → 있다고만 알려요
  function checkRasterText(doc, docPurpose, P) {
    var R_ = P.rasterText;
    if (!R_) return null;
    var arts = (doc.document.artLayers || []).filter(function (a) { return a.textLike; });
    if (!arts.length) return null;
    var names = arts.slice(0, R_.maxNames).map(function (a) { return "'" + short(a.name || "") + "'"; }).join(", ") + (arts.length > R_.maxNames ? " 외 " + (arts.length - R_.maxNames) + "곳" : "");
    return {
      layerId: null, layerName: null, text: null, check: "rasterText",
      status: docPurpose === "art" ? R_.statusArt : R_.statusInfo,
      metric: fmt(P.messages.rasterTextMetric, { n: arts.length, names: names }),
      message: P.messages.rasterText,
      detail: { arts: arts.map(function (a) { return { id: a.id, name: a.name, bounds: a.bounds || null, lines: a.textLike.lines, lineHeightPx: a.textLike.lineHeightPx }; }) },
      fix: null
    };
  }

  function checkGrouping(doc, roles, docPurpose, P) {
    var Hc = P.hierarchy, out = [];
    var bad = docPurpose === "art" ? "advisory" : "warn";
    var H = doc.document.heightPx, W = doc.document.widthPx;
    var visible = doc.layers.filter(function (l) { return l.visible !== false && l.text && l.text.trim() && l.bounds; });
    if (!visible.length) return out;

    // 제목과 본문이 구별되는가
    var title = visible.filter(function (l) { return roles[l.id].role === "title"; })[0];
    var others = visible.filter(function (l) { return l !== title; }).map(function (l) { return l.sizePt || 0; }).sort(function (a, b) { return a - b; });
    // 제목만큼 큰 글자(디자인 요소로 크게 쓴 숫자·날짜)는 빼고, 확실히 작은 글자들과 비교해요. 다 비슷하게 크면 그대로
    var tmax = title ? (title.sizePt || 0) * (Hc.bodyMaxRatioOfTitle || 1) : 0;
    var smaller = others.filter(function (s) { return s < tmax; });
    if (smaller.length) others = smaller;
    if (title && others.length) {
      var med = others[Math.floor(others.length / 2)] || 1;
      var ratio = (title.sizePt || 0) / med;
      var ok = ratio >= Hc.titleRatioMin;
      out.push({
        layerId: title.id, layerName: title.name, text: title.text, role: "title", check: "hierarchy",
        status: ok ? "pass" : bad,
        metric: "제목이 본문보다 " + round(ratio, 1) + "배 커요 (기준 " + Hc.titleRatioMin + "배)",
        message: ok ? undefined : P.messages.titleRatio,
        detail: { titleRatio: round(ratio, 2), median: med }
      });
    }

    // 관련 정보가 가까이 있는가
    Hc.relatedPairs.forEach(function (pair) {
      var A = visible.filter(function (l) { return roles[l.id].role === pair[0]; });
      var B = visible.filter(function (l) { return roles[l.id].role === pair[1]; });
      if (!A.length || !B.length) return;
      var best = null;
      A.forEach(function (a) { B.forEach(function (b) {
        var g = gapBetween(a.bounds, b.bounds), row = sameRow(a.bounds, b.bounds, Hc.relatedSameRowOverlap);
        // 같은 줄 짝이 먼저, 그다음 가까운 짝
        if (!best || (row && !best.row) || (row === best.row && g < best.gap)) best = { a: a, b: b, gap: g, row: row };
      }); });
      var r = best.gap / H, near = best.row || r <= Hc.relatedMaxGapRatio;
      var names = { roleA: R.LABELS[pair[0]], roleB: R.LABELS[pair[1]] };
      out.push({
        layerId: best.b.id, layerName: best.b.name, text: best.b.text, role: pair[1], check: "hierarchy",
        status: near ? "pass" : bad,
        metric: best.row ? fmt(P.messages.relatedSameRow, names)
          : R.LABELS[pair[0]] + "–" + R.LABELS[pair[1]] + " 거리: 포스터 높이의 " + Math.round(r * 100) + "% (기준 " + Math.round(Hc.relatedMaxGapRatio * 100) + "% 이하)",
        message: near ? undefined : fmt(P.messages.relatedFar, names),
        detail: { pair: pair, gapPx: Math.round(best.gap), gapRatio: round(r, 3), sameRow: best.row, layerIds: [best.a.id, best.b.id] }
      });
    });

    // 글자 묶음이 너무 붙어 있는가 (위아래로 놓인 글자 사이)
    for (var i = 0; i < visible.length; i++) {
      for (var j = 0; j < visible.length; j++) {
        var a = visible[i].bounds, b = visible[j].bounds;
        if (i === j || a.bottom > b.top) continue; // a 가 b 위에 있을 때만
        if (Math.min(a.right, b.right) <= Math.max(a.left, b.left)) continue; // 가로로 겹치는 범위가 있어야 위아래 이웃
        var gap = b.top - a.bottom;
        var em = Math.min(visible[i].sizePx || 0, visible[j].sizePx || 0);
        // 한 문구를 두 줄로 나눈 같은 역할 줄(크기 키우기에서 한 묶음)은 붙어 있는 게 원래 디자인이라 알리지 않아요 (12/4, 15.psd)
        if (sameRoleLines(visible[i], visible[j], roles[visible[i].id] && roles[visible[i].id].role, roles[visible[j].id] && roles[visible[j].id].role, P)) continue;
        if (em && gap < Hc.crowdedGapEm * em) {
          out.push({
            layerId: visible[j].id, layerName: visible[j].name, text: visible[j].text, check: "hierarchy",
            status: bad,
            metric: "'" + short(visible[i].text) + "'와(과) 사이가 " + Math.round(gap) + "px (글자 크기의 " + round(gap / em, 2) + "배, 기준 " + Hc.crowdedGapEm + "배 이상)",
            message: P.messages.crowded,
            detail: { crowdedWith: visible[i].id, gapPx: Math.round(gap), gapEm: round(gap / em, 2) }
          });
        }
      }
    }

    // 글자가 너무 밀집되어 있는가 (글자 상자 면적 합 / 포스터 면적)
    var area = visible.reduce(function (s, l) { return s + l.bounds.width * l.bounds.height; }, 0);
    var cov = area / (W * H);
    out.push({
      layerId: null, check: "hierarchy",
      status: cov <= Hc.maxTextCoverage ? "pass" : bad,
      metric: "글자가 차지하는 면적: 포스터의 " + Math.round(cov * 100) + "% (기준 " + Math.round(Hc.maxTextCoverage * 100) + "% 이하)",
      message: cov <= Hc.maxTextCoverage ? undefined : P.messages.textCoverage,
      detail: { textCoverage: round(cov, 3) }
    });
    return out;
  }

  // ---------------------------------------------------------------- 정보 전달 지도 (검토 우선순위)
  //   글자마다: 중요도(역할) × (1 − 식별 쉬움). 식별 쉬움 = min(크기, 대비) × 위치
  //   판정(통과·실패)이 아니라 '어디부터 고칠지' 보여주는 지도예요.
  function clamp01(n) { return Math.max(0, Math.min(1, n)); }
  function priorityMap(doc, roles, perLayer, P) {
    var M = P.priorityMap;
    if (!M) return [];
    var W = doc.document.widthPx, H = doc.document.heightPx;
    var out = [];
    doc.layers.forEach(function (l) {
      if (l.visible === false || !l.text || !l.text.trim() || !l.bounds) return;
      var r = perLayer[l.id] || {};
      var role = roles[l.id] ? roles[l.id].role : "other";
      var importance = M.importance[role] != null ? M.importance[role] : M.importance.other;
      var sd = r.size && r.size.detail, cd = r.contrast && r.contrast.detail;
      var size = sd && sd.passArcmin ? clamp01(sd.arcmin / sd.passArcmin) : 0.5;
      var contrast = cd && cd.target && cd.worst != null ? clamp01((cd.worst - 1) / (cd.target - 1)) : 0.5;
      var b = l.bounds, band = M.edgeBand;
      var atEdge = b.left < W * band || b.top < H * band || b.right > W * (1 - band) || b.bottom > H * (1 - band);
      var position = atEdge ? M.edgeFactor : 1;
      var legibility = Math.min(size, contrast) * position;
      var score = importance * (1 - legibility);
      out.push({
        layerId: l.id, text: l.text, role: role, roleLabel: R.LABELS[role],
        importance: round(importance, 2),
        legibility: round(legibility, 2),
        parts: { size: round(size, 2), contrast: round(contrast, 2), position: position, atEdge: atEdge },
        weakest: size <= contrast ? "size" : "contrast",
        score: round(score, 3),
        level: score >= M.levels.high ? "high" : score >= M.levels.mid ? "mid" : "low",
        bounds: { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
      });
    });
    return out.sort(function (a, b) { return b.score - a.score; });
  }

  function checkHierarchy(doc, roles, layerResults, docPurpose, P) {
    var out = [];
    var visible = doc.layers.filter(function (l) { return l.visible !== false; });
    var present = {};
    visible.forEach(function (l) { present[roles[l.id].role] = true; });
    // 그림으로 된 글자(artLayers[].textLike)가 있으면 정보가 그 안에 있을 수 있어요 → '없어요'라고 단정하지 않아요 (12/4, 9.psd 일시·장소가 그림)
    var rasterText = (doc.document.artLayers || []).some(function (a) { return a.textLike; });
    P.essentialRoles.forEach(function (role) {
      if (present[role]) return;
      out.push({
        layerId: null,
        check: "hierarchy",
        status: docPurpose === "art" ? "advisory" : rasterText ? "warn" : "fail",
        metric: R.LABELS[role] + (rasterText ? " 정보를 글자 레이어에서 찾지 못했어요" : " 정보를 찾지 못했어요"),
        message: fmt(rasterText ? P.messages.missingRoleRaster : P.messages.missingRole, { role: R.LABELS[role] }),
        detail: { missingRole: role, maybeInRaster: rasterText || undefined }
      });
    });

    var sizes = visible.map(function (l) { return l.sizePt || 0; }).sort(function (a, b) { return b - a; });
    var median = sizes[Math.floor(sizes.length / 2)] || 0;
    visible.forEach(function (l) {
      var role = roles[l.id].role;
      if (role !== "date" && role !== "place") return;
      // 같은 크기가 여럿이면 '공동 n위'로 보여줘요 (0.1pt 단위로 비교)
      var me = round(l.sizePt || 0, 1);
      var rank = sizes.filter(function (s) { return round(s, 1) > me; }).length + 1;
      var tied = sizes.filter(function (s) { return round(s, 1) === me; }).length;
      var sizeRes = layerResults[l.id] && layerResults[l.id].size;
      var small = (l.sizePt || 0) < median;
      // 이 글자의 목적(예술/정보)에 맞춰 판정해요. 예술 글자는 '주의' 대신 '참고'
      var purpose = sizeRes ? sizeRes.purpose : docPurpose === "art" ? "art" : null;
      var pol = purpose && P.purposes[purpose];
      var bad = pol && pol.judge === "advisory" ? "advisory" : "warn";
      // 저시력은 크기 검사에서 '참고'로 알려줘요. 여기서는 고칠 수 없는 경고를 남기지 않아요
      var lowVision = sizeRes && sizeRes.detail.lowVisionReadable;
      // 글자 크기 검사가 이미 이 글자를 '작다'고 알렸으면 여기서 또 알리지 않아요 (12/4, 5.psd: 크기를 두 번 정하게 됐어요)
      //   크기 항목 하나에서 고치고, 그 항목에 '장소라서 눈에 잘 띄어야 해요'를 덧붙여요
      var covered = small && sizeRes && sizeRes.status !== "pass";
      if (covered) {
        sizeRes.detail.keyInfoSmall = role;
        if (sizeRes.message && P.messages.keyInfoSmallInSize) sizeRes.message += " " + fmt(P.messages.keyInfoSmallInSize, { role: R.LABELS[role] });
      }
      out.push({
        layerId: l.id,
        layerName: l.name,
        text: l.text,
        role: role,
        purpose: purpose,
        purposeSource: sizeRes ? sizeRes.purposeSource : null,
        check: "hierarchy",
        status: small && !covered ? bad : "pass",
        metric: R.LABELS[role] + " · 크기 " + (tied > 1 ? "공동 " : "") + rank + "위 (글자 " + sizes.length + "개 중" + (tied > 1 ? ", 같은 크기 " + tied + "개" : "") + ")" +
          (small ? " · 중간 크기보다 작아요" : "") + (covered ? " · 글자 크기 항목에서 함께 봐요" : ""),
        message: small && !covered ? fmt(P.messages.keyInfoSmall, { role: R.LABELS[role] }) : undefined,
        detail: { role: role, rank: rank, tied: tied, total: sizes.length, smallerThanMedian: small, lowVisionReadable: lowVision, coveredBySize: !!covered }
      });
    });
    return out;
  }

  // ---------------------------------------------------------------- 전체
  function checkDocument(doc, envInput, policies) {
    var P = policies || DEFAULT_POLICIES;
    var env = resolveEnv(envInput, P, doc);
    var layers = doc.layers.filter(function (l) { return l.visible !== false && l.text && l.text.trim(); });
    var roles = R.classify(doc.layers, P.labelLayout);
    var sug = suggestPurposes(layers, roles, P);
    var docPurpose = doc.document.purpose || sug.document;
    var altText = R.altTextDraft(doc.layers, roles, { speech: P.speech, altText: P.altText, mood: moodDraft(doc, P) });

    var results = [];
    var perLayer = {};
    var keyInfoAsArt = [];
    // 색각이상 검사는 고른 유형만 봐요 (세 가지 모두면 policies 그대로)
    var Pcv = env.cvdTypes.length === P.colorVision.types.length ? P
      : Object.assign({}, P, { colorVision: Object.assign({}, P.colorVision, { types: env.cvdTypes }) });
    layers.forEach(function (l) {
      l.purposeSuggested = sug.layers[l.id];
      // 실제 목적: 디자이너가 정한 값 → 없으면 문서 목적(복합이 아니면) → 추천값
      var purpose = l.purpose || (docPurpose !== "mixed" ? docPurpose : null) || sug.layers[l.id];
      var source = l.purpose ? l.purposeSource || "designer" : "suggested";
      var pol = P.purposes[purpose];
      var common = {
        layerId: l.id,
        layerName: l.name,
        text: l.text,
        role: roles[l.id].role,
        purpose: purpose,
        purposeSource: source
      };
      var size = Object.assign({}, common, checkSize(l, env, pol, P, doc, roles[l.id].role));
      var contrast = Object.assign({}, common, checkContrast(l, env, pol, P, purpose, docPurpose, altText, doc));
      perLayer[l.id] = { size: size, contrast: contrast };
      results.push(size, contrast);
      if (env.colorVision) {
        var cvd = checkCvdContrast(l, contrast, pol, Pcv);
        if (cvd) results.push(Object.assign({}, common, cvd));
        var colorOnly = checkColorOnly(l, contrast, pol, Pcv);
        if (colorOnly) results.push(Object.assign({}, common, colorOnly));
      }
      var font = checkFont(l, pol, P, env);
      if (font) results.push(Object.assign({}, common, font));
      var weight = checkWeight(l, pol, P, env, doc, roles[l.id].role);
      if (weight) results.push(Object.assign({}, common, weight));
      var spacing = checkSpacing(l, pol, P, env, doc);
      if (spacing) { spacing = Object.assign({}, common, spacing); perLayer[l.id].spacing = spacing; results.push(spacing); }
      var speech = checkSpeech(l, P, roles[l.id].role);
      if (speech) results.push(Object.assign({}, common, speech));
      var keyInfo = checkKeyInfoAsArt(l, roles[l.id], purpose, P, altText);
      if (keyInfo) keyInfoAsArt.push(Object.assign({}, common, keyInfo));
    });
    results = results.concat(mergeKeyInfoAsArt(keyInfoAsArt, docPurpose, P, altText));
    results = results.concat(checkLayout(doc, layers, perLayer, P));
    results = results.concat(checkHierarchy(doc, roles, perLayer, docPurpose, P));
    results = results.concat(checkGrouping(doc, roles, docPurpose, P));
    var rasterText = checkRasterText(doc, docPurpose, P);
    if (rasterText) results.push(rasterText);
    results.forEach(function (r) { r.statusLabel = STATUS_LABELS[r.status]; });
    results.sort(function (a, b) { return STATUS_ORDER[a.status] - STATUS_ORDER[b.status]; });

    var counts = { pass: 0, warn: 0, fail: 0, advisory: 0, conflict: 0 };
    results.forEach(function (r) { counts[r.status]++; });
    var needsWork = counts.fail + counts.conflict + counts.warn > 0;

    return {
      engineVersion: "0.2",
      policyVersion: P.version,
      environment: env,
      document: {
        key: doc.document.key,
        purpose: docPurpose,
        purposeSource: doc.document.purpose ? "designer" : "suggested",
        purposeSuggested: sug.document
      },
      summary: {
        counts: counts,
        applyAllAllowed: docPurpose !== "art",
        accessibleVersionRecommended: docPurpose !== "art" && needsWork,
        alternativeRecommended: counts.conflict > 0 || (docPurpose === "art" && counts.advisory > 0) ||
          results.some(function (r) { return r.check === "keyInfoAsArt"; }),
        largePrintRecommended: results.some(function (r) { return r.alternative && r.alternative.type === "largePrint"; })
      },
      altTextDraft: altText,
      priority: priorityMap(doc, roles, perLayer, P),
      roles: Object.keys(roles).reduce(function (o, id) { o[id] = roles[id].role; return o; }, {}),
      results: results
    };
  }

  /*
   * 검사 결과 → A 의 수정 목록 (docs/apply-fixes.md)
   *   기본: 실패·주의·충돌 중 기준을 넘는 수정(passes: true)만. 예술 '참고'는 opts.includeAdvisory 로.
   *   한 레이어에 같은 종류 수정이 여럿이면 처음 것만.
   *   키우면 다른 글자와 겹치거나 포스터 밖으로 나가는 크기 수정(fix.layoutWarning)은 기본으로 빼요.
   *     → 디자이너가 위치를 옮긴 뒤 직접 켜도록. 넣으려면 opts.includeLayoutConflicts.
   */
  // 이 결과의 수정을 기본으로 넣나요 (toApplyFixes 기본값, 화면의 [이렇게 고칠게요]가 같은 규칙을 써요)
  //   '참고'(예술 글자, 주최·후원 같은 부가 정보)는 디자인 의도를 지키려고 기본으로 넣지 않아요. 하나씩 눌러서는 넣을 수 있어요
  function isDefaultFix(r, opts) {
    opts = opts || {};
    if (!r || !r.fix || r.layerId == null) return false;
    // 키우기 상한에 걸린 크기 수정(fix.capped)은 기준엔 못 미쳐도 기본으로 넣어요 (분위기를 지키는 만큼 키운 값)
    if (r.fix.passes === false && !opts.includeFailing && !r.fix.capped) return false;
    if (r.status === "pass") return false;
    if (r.status === "advisory" && !opts.includeAdvisory) return false;
    if (r.fix.layoutWarning && !opts.includeLayoutConflicts) return false;
    return true;
  }

  function toApplyFixes(result, opts) {
    opts = opts || {};
    var seen = {}, out = [];
    result.results.forEach(function (r) {
      if (!isDefaultFix(r, opts)) return;
      var key = r.layerId + ":" + r.fix.type;
      if (seen[key]) return;
      seen[key] = true;
      var f = { layerId: r.layerId, type: r.fix.type, reason: r.metric };
      if (r.fix.type === "color") { f.value = r.fix.value; if (r.fix.runs) f.runs = r.fix.runs; if (r.fix.blendMode) f.blendMode = r.fix.blendMode; }
      if (r.fix.type === "size") f.valuePt = r.fix.valuePt;
      if (r.fix.type === "backplate") { f.color = r.fix.color; f.opacity = r.fix.opacity; f.paddingMm = r.fix.paddingMm; }
      if (r.fix.type === "outline") { f.color = r.fix.color; f.widthPx = r.fix.widthPx; }
      if (r.fix.type === "weight") {
        if (r.fix.postScriptName) { f.postScriptName = r.fix.postScriptName; f.family = r.fix.family; f.cssFamilies = r.fix.cssFamilies; f.weight = r.fix.weight; }
        else f.fauxBold = true;
      }
      if (r.fix.type === "caps") f.caps = r.fix.caps;
      if (r.fix.type === "font") ["family", "postScriptName", "weight", "weightLabel", "cssFamilies", "upright", "installed"].forEach(function (k) { f[k] = r.fix[k]; });
      if (r.fix.type === "emphasis") f.runs = r.fix.runs;
      if (r.fix.type === "spacing") {
        if (r.fix.lineHeight != null) f.lineHeight = r.fix.lineHeight;
        if (r.fix.letterSpacingEm != null) f.letterSpacingEm = r.fix.letterSpacingEm;
      }
      out.push(f);
    });
    return out;
  }

  // ---------------------------------------------------------------- 대체텍스트 분위기 초안 (색으로만, v0.7 document.palette)
  //   "[분위기: 아이보리색·탁한 보라색 배경에 짙은 회색 글자, 밝고 차분한 색. 그림 레이어: 벚꽃 — 확인하고 …]"
  function hueDeg(lch) { return ((lch.h * 180) / Math.PI + 360) % 360; }
  function inHue(d, from, to) { return from <= to ? d >= from && d < to : d >= from || d < to; }
  function colorName(hex, N) {
    var lch = C.rgbToOklch(C.hexToRgb(hex)), L = lch.L, ch = lch.C, d = hueDeg(lch);
    if (ch < N.achromaticChroma) {
      if (L >= N.ivory.minL && ch >= N.ivory.minChroma && inHue(d, N.ivory.hues[0], N.ivory.hues[1]) && L < 0.97) return N.ivory.name;
      for (var i = 0; i < N.achromatic.length; i++) if (L >= N.achromatic[i].minL) return N.achromatic[i].name;
    }
    if (L >= N.beige.minL && ch <= N.beige.maxChroma && inHue(d, N.beige.hues[0], N.beige.hues[1])) return N.beige.name;
    var B = N.brown;
    if (inHue(d, B.hues[0], B.hues[1]) && ((L < B.maxL && ch <= B.maxChroma) || (ch < B.mutedChroma && L < B.mutedMaxL))) return (L < N.modifiers.deep.maxL ? N.modifiers.deep.word + " " : "") + B.name;
    var bin = N.hues.filter(function (b) { return inHue(d, b.from, b.to); })[0] || N.hues[0];
    var name = bin.light && L >= N.lightL ? bin.light : bin.dark && L < N.darkL ? bin.dark : bin.name;
    var M = N.modifiers, special = name !== bin.name;
    var mod = L >= M.pale.minL ? M.pale.word : L <= M.deep.maxL && !special ? M.deep.word : ch <= M.muted.maxChroma ? M.muted.word : "";
    return (mod ? mod + " " : "") + name;
  }
  function moodDraft(doc, P) {
    var A = P.altText, pal = doc.document && doc.document.palette;
    if (!A || !A.moodFormat || !pal || !pal.length) return null;
    var Mo = A.mood, N = A.colorNames;
    // 배경색 이름 (같은 이름은 한 번만)
    var bg = [];
    pal.forEach(function (p, i) {
      if (bg.length >= Mo.maxBackground || (i > 0 && p.share < Mo.backgroundMinShare)) return;
      var n = colorName(p.color, N);
      if (bg.indexOf(n) < 0) bg.push(n);
    });
    // 글자색: 보이는 글자 레이어 중 넓은 쪽의 보이는 색 (색 덮기 반영)
    var tally = {};
    (doc.layers || []).forEach(function (l) {
      if (l.visible === false || !l.bounds) return;
      var area = (l.bounds.right - l.bounds.left) * (l.bounds.bottom - l.bounds.top);
      colorRunsOf(l).forEach(function (h) { var n = colorName(h, N); tally[n] = (tally[n] || 0) + area; });
    });
    var textName = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; })[0];
    var colors = bg.join("·") + " 배경" + (textName ? "에 " + textName + " 글자" : "");
    // 색 느낌
    var tot = 0, sumL = 0, chromaShare = 0, warm = 0, cool = 0, sumC = 0;
    pal.forEach(function (p) {
      var lch = C.rgbToOklch(C.hexToRgb(p.color)), d = hueDeg(lch);
      tot += p.share; sumL += lch.L * p.share;
      if (lch.C >= N.achromaticChroma) {
        chromaShare += p.share; sumC += lch.C * p.share;
        if (Mo.warmHues.some(function (r) { return d >= r[0] && d < r[1]; })) warm += p.share;
        if (Mo.coolHues.some(function (r) { return d >= r[0] && d < r[1]; })) cool += p.share;
      }
    });
    var words = [], meanL = sumL / tot, chromatic = chromaShare / tot;
    var light = meanL >= Mo.brightL ? Mo.words.bright : meanL <= Mo.darkL ? Mo.words.dark : null;
    var tone;
    if (chromatic < Mo.minChromaShare) {
      // 무채색 위주: "밝은 무채색 위주" / "어두운 무채색 위주" / "무채색 위주"
      tone = fmt(Mo.mutedFormat, { bright: light ? light[0] + " " : "" });
    } else {
      if (light) words.push(light);
      if (warm / chromaShare >= Mo.temperatureShare) words.push(Mo.words.warm);
      else if (cool / chromaShare >= Mo.temperatureShare) words.push(Mo.words.cool);
      if (sumC / chromaShare >= Mo.vividChroma) words.push(Mo.words.vivid);
      words = words.slice(0, 2);
      tone = !words.length ? "" : fmt(Mo.toneFormat, { words: words.length === 1 ? words[0][0] : words[0][1] + " " + words[1][0] });
    }
    // 그림 레이어 이름 힌트 (그림 내용을 알려 주는 이름만)
    var generic = (Mo.genericLayerWords || []).map(function (w) { return w.toLowerCase(); });
    var names = (doc.document.artLayers || []).map(function (a) { return String(a.name || "").trim(); }).filter(function (n) {
      if (!n) return false;
      var rest = n.toLowerCase().replace(/[0-9\s_\-—–·.,:#()\[\]]+/g, " ").trim().split(/\s+/).filter(function (t) { return t && generic.indexOf(t) < 0; });
      return rest.length > 0;
    }).filter(function (n, i, arr) { return arr.indexOf(n) === i; }).slice(0, Mo.maxHints);
    var hint = names.length ? fmt(Mo.hintFormat, { names: names.join(", ") }) : "";
    return fmt(A.moodFormat, { colors: colors, tone: tone, hint: hint });
  }

  // 글자 크기 기준 각도(′): 판정(checkSize)·홈 화면 막대·접근성 가이드가 같은 값을 쓰도록 한 곳에서 계산해요
  //   acuity: 보는 사람 시력 (없으면 일반 시력), secondary: 주최·후원 같은 부가 정보
  //   - 일반 시력: 통과 passArcmin(15′), 주의 warnArcmin(10′)
  //   - 저시력 이상: 통과 = max(15′, 5′ ÷ 시력 × 여유 2배), 주의 = max(10′, 5′ ÷ 시력)
  function sizeArcmin(acuity, secondary, policies) {
    var P = policies || DEFAULT_POLICIES, S = P.size, LVR = P.lowVisionReading;
    var lowVision = S.readableArcminAt1_0 / S.lowVisionAcuity;
    var pass = secondary ? S.secondaryPassArcmin : S.lowVisionRequired ? Math.max(S.passArcmin, lowVision) : S.passArcmin;
    var warn = S.warnArcmin;
    if (acuity && LVR) {
      var threshold = S.readableArcminAt1_0 / acuity; // 겨우 보이는 크기
      pass = secondary ? Math.max(S.secondaryPassArcmin, threshold) : Math.max(S.passArcmin, threshold * LVR.acuityReserve);
      warn = Math.max(S.warnArcmin, threshold);
      lowVision = threshold;
    }
    return { pass: pass, warn: warn, lowVision: lowVision };
  }
  // 각도(′) → 거리(m)에서의 글자 높이(mm). 판정과 같은 식 (각도 = atan(높이 ÷ 거리))
  function mmForArcmin(arcmin, distanceM) {
    return Math.tan(arcmin * ARCMIN) * distanceM * 1000;
  }

  // 대체텍스트 확인 (디자이너가 고친 글도). check: checkDocument 결과 (roles), doc: 레이어 데이터
  function checkAltText(text, doc, check, policies) {
    var P = policies || DEFAULT_POLICIES;
    if (!P.altText) return { count: String(text || "").length, issues: [] };
    return R.checkAltText(text, doc.layers || [], (check && check.roles) || {}, P.altText, P.speech);
  }

  return {
    maxScaleInside: maxScaleInside,
    safeMarginPx: safeMarginPx,
    growCapOf: growCapOf,
    heavierFontOf: function (font, policies) { return heavierFontOf(font, policies || DEFAULT_POLICIES); },
    isDefaultFix: isDefaultFix,
    checkDocument: checkDocument,
    checkAltText: checkAltText,
    sizeArcmin: sizeArcmin,
    mmForArcmin: mmForArcmin,
    // 색 이름 (대체텍스트 분위기 초안과 같은 이름표). 화면의 그림 분석 도우미가 써요
    colorName: function (hex, policies) { var P = policies || DEFAULT_POLICIES; return colorName(hex, P.altText.colorNames); },
    toApplyFixes: toApplyFixes,
    suggestPurposes: suggestPurposes,
    STATUS_LABELS: STATUS_LABELS,
    DEFAULT_POLICIES: DEFAULT_POLICIES
  };
});
