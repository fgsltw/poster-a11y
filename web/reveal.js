// 가이드·사례 모음·from Team NOKI: 스크롤해서 화면에 들어오는 항목을 하나씩 떠오르게 해요 (홈 화면과 같은 느낌)
//   같은 때 들어온 항목끼리는 조금씩 늦게 떠서 '하나씩' 보여요
//   움직임 줄이기 설정이면 은은하게 나타나기만, 스크립트가 없거나 오래된 브라우저면 처음부터 다 보여요
(function () {
  // 휴대폰에서 메뉴가 넘치면 지금 보고 있는 탭이 보이게 옆으로 밀어 둬요
  var cur = document.querySelector(".topnav [aria-current]");
  if (cur && cur.parentNode.scrollWidth > cur.parentNode.clientWidth) cur.parentNode.scrollLeft = cur.offsetLeft - cur.parentNode.offsetLeft - 16;
  // 길잡이(guide.html)는 움직임 없이 바로 보여요 (12/8 사용자 요청)
  if (!("IntersectionObserver" in window) || document.body.hasAttribute("data-noreveal")) return;
  var SEL = [
    ".rule h2", ".rule .std", ".rule dt", ".rule dd", ".rule > p:not(.std)", ".conf-list li", ".rule .cta",
    ".card", ".note", ".scene > div", ".scene .win", ".letter"
  ].join(",");
  var root = document.documentElement;
  root.classList.add(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "calm" : "motion");
  var queue = [], timer = null;
  function flush() {
    // 같은 때 들어온 것들은 위에서 아래 순서로 0.09초씩 늦게
    queue.sort(function (a, b) { return a.getBoundingClientRect().top - b.getBoundingClientRect().top; });
    queue.forEach(function (el, i) { el.style.transitionDelay = Math.min(i, 8) * 0.09 + "s"; el.classList.add("in"); });
    queue = []; timer = null;
  }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      io.unobserve(e.target); queue.push(e.target);
      // dt 와 짝인 dd 는 같이
      if (e.target.tagName === "DT" && e.target.nextElementSibling) { io.unobserve(e.target.nextElementSibling); queue.push(e.target.nextElementSibling); }
    });
    if (queue.length && !timer) timer = setTimeout(flush, 30);
  }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
  function watch() {
    document.querySelectorAll(SEL).forEach(function (el) {
      if (el.classList.contains("rv")) return;
      el.classList.add("rv"); io.observe(el);
    });
  }
  watch();
  // 나중에 채워지는 목록(헷갈리기 쉬운 글자)도
  new MutationObserver(watch).observe(document.querySelector("main") || document.body, { childList: true, subtree: true });
  // 혹시 관찰이 늦어도 글이 숨은 채로 남지 않게, 스크롤이 멈추면 화면 안의 것은 모두 보여요
  var t2 = null;
  window.addEventListener("scroll", function () {
    clearTimeout(t2);
    t2 = setTimeout(function () {
      var vh = window.innerHeight;
      document.querySelectorAll(".rv:not(.in)").forEach(function (el) { var r = el.getBoundingClientRect(); if (r.top < vh && r.bottom > 0) { io.unobserve(el); el.classList.add("in"); } });
    }, 400);
  }, { passive: true });
})();
