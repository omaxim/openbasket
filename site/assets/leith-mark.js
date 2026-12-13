// Leith Research mark for other sites (Tympanum, openbasket, …): turns every element with
// data-leith-mark into the wordmark "Leith Research" with the wine dot over the i, and plays the
// dot's animations in turn — a map ping when it first comes into view, then every few seconds
// while it is on screen the next one of: pulse, jump, split into dashes, ping. Hover, focus or a
// tap makes it jump. Self-contained: injects its own CSS once. Nothing moves under
// prefers-reduced-motion. Copy this file as is; the canonical version lives in LeithResearchPage.
(function () {
  if (typeof document === "undefined" || window.__leithMark) return;
  window.__leithMark = true;
  const CSS = `
.lr-mark { position: relative; white-space: nowrap; overflow: visible; -webkit-tap-highlight-color: transparent; }
.lr-mark b { font-weight: 600; }
.lr-mark .lr-i { position: relative; }
/* the dot hangs from a zero-size box sitting exactly on the baseline (an empty inline-block's
   bottom is the baseline in every font), so only the stem height of the font in use matters;
   that is measured from the real glyph in JS (--lr-xh, --lr-iw) */
.lr-mark .lr-base { display: inline-block; position: relative; width: 0; height: 0; vertical-align: baseline; }
.lr-mark .lr-dot { position: absolute; left: calc(var(--lr-iw, .27em) * -.5); bottom: calc(var(--lr-xh, .53em) + .09em); width: .236em; height: .236em; margin-left: -.118em; transform-origin: 50% 100%; pointer-events: none; }
.lr-mark .lr-core { position: absolute; inset: 0; border-radius: 50%; background: var(--leith-wine, #9c3848); }
.lr-mark .lr-dot::before, .lr-mark .lr-dot::after { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 1.5px solid var(--leith-wine, #9c3848); opacity: 0; }
.lr-mark .lr-dot i { position: absolute; left: 50%; top: 50%; width: .3em; height: .085em; margin: -.0425em 0 0 -.15em; border-radius: .05em; background: var(--leith-wine, #9c3848); opacity: 0; transform: rotate(var(--a)); }
@media (prefers-color-scheme: dark) { .lr-mark { --leith-wine: var(--leith-wine-dark, #e06a7b); } }
@keyframes lrm-jump {
  0% { transform: translateY(0); animation-timing-function: cubic-bezier(0, .55, .45, 1); }
  12% { transform: translateY(0) scale(1.16, .84); animation-timing-function: cubic-bezier(0, .55, .45, 1); }
  44% { transform: translateY(-.34em) scale(.93, 1.07); animation-timing-function: cubic-bezier(.55, 0, 1, .45); }
  74% { transform: translateY(0) scale(1.12, .88); animation-timing-function: cubic-bezier(0, .55, .45, 1); }
  87% { transform: translateY(-.05em); animation-timing-function: cubic-bezier(.55, 0, 1, .45); }
  100% { transform: translateY(0); }
}
@keyframes lrm-pop { 0% { transform: scale(0); animation-timing-function: cubic-bezier(.2, .8, .3, 1.2); } 35% { transform: scale(1.18); } 55% { transform: scale(.95); } 72%, 100% { transform: scale(1); } }
@keyframes lrm-ring { 0% { transform: scale(.9); opacity: 0; } 25% { transform: scale(1); opacity: .9; } 100% { transform: scale(3.4); opacity: 0; } }
@keyframes lrm-pulse { 0% { transform: scale(1); animation-timing-function: cubic-bezier(0, .55, .45, 1); } 30% { transform: scale(1.38); animation-timing-function: ease-in-out; } 62% { transform: scale(.93); } 100% { transform: scale(1); } }
@keyframes lrm-vanish { 0% { transform: scale(1); } 18%, 78% { transform: scale(0); } 90% { transform: scale(1.15); } 100% { transform: scale(1); } }
@keyframes lrm-dash {
  0% { transform: rotate(var(--a)) translateX(0) scale(0); opacity: 0; }
  14% { opacity: 1; }
  38% { transform: rotate(calc(var(--a) + 30deg)) translateX(.5em) scale(1); }
  62% { transform: rotate(calc(var(--a) + 60deg)) translateX(.5em) scale(1); opacity: 1; }
  86% { transform: rotate(calc(var(--a) + 90deg)) translateX(0) scale(.3); opacity: 1; }
  100% { transform: rotate(calc(var(--a) + 90deg)) translateX(0) scale(0); opacity: 0; }
}
.lr-mark:hover .lr-dot, .lr-mark:focus-visible .lr-dot, .lr-mark.jump .lr-dot { animation: lrm-jump .55s both; }
.lr-mark.ping .lr-core { animation: lrm-pop 1s both; }
.lr-mark.ping .lr-dot::before { animation: lrm-ring 1s .12s cubic-bezier(.2, .6, .35, 1) both; }
.lr-mark.ping .lr-dot::after { animation: lrm-ring 1s .3s cubic-bezier(.2, .6, .35, 1) both; }
.lr-mark.pulse .lr-core { animation: lrm-pulse .7s both; }
.lr-mark.split .lr-core { animation: lrm-vanish 1.4s both; }
.lr-mark.split .lr-dot i { animation: lrm-dash 1.4s cubic-bezier(.4, 0, .3, 1) both; }
@media (prefers-reduced-motion: reduce) { .lr-mark .lr-dot, .lr-mark .lr-dot *, .lr-mark .lr-dot::before, .lr-mark .lr-dot::after { animation: none !important; } }`;
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const ORDER = ["pulse", "jump", "split", "ping"], MS = { ping: 1400, pulse: 800, jump: 600, split: 1500 };

  // Stem height and width of the dotless i in whatever font the host page uses, so the dot sits
  // the same distance above the stem everywhere (system fonts, Plex, fallbacks before load).
  const cv = document.createElement("canvas").getContext("2d");
  function fit(el) {
    const i = el.querySelector(".lr-i");
    if (!i || !cv) return;
    const cs = getComputedStyle(i), px = parseFloat(cs.fontSize) || 16;
    cv.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
    const m = cv.measureText("ı");
    if (!m.actualBoundingBoxAscent) return;
    el.style.setProperty("--lr-xh", (m.actualBoundingBoxAscent / px).toFixed(4) + "em");
    el.style.setProperty("--lr-iw", (m.width / px).toFixed(4) + "em");
  }
  const refit = () => document.querySelectorAll(".lr-mark").forEach(fit);
  document.fonts && document.fonts.ready.then(refit);
  document.fonts && document.fonts.addEventListener && document.fonts.addEventListener("loadingdone", refit);
  addEventListener("resize", refit);

  function mark(el) {
    if (el.classList.contains("lr-mark")) return;
    el.classList.add("lr-mark");
    el.setAttribute("aria-label", "Leith Research");
    el.innerHTML = '<b>Le<span class="lr-i">ı<span class="lr-base"><span class="lr-dot" aria-hidden="true"><span class="lr-core"></span></span></span></span>th</b> Research';
    fit(el);
    const dot = el.querySelector(".lr-dot");
    for (let k = 0; k < 7; k++) { const d = document.createElement("i"); d.style.setProperty("--a", (k * 51.4 + 10).toFixed(1) + "deg"); dot.append(d); }
    let t = 0, next = 0, seen = false, every = 0;
    const play = c => {
      if (still.matches) return;
      for (const x of ORDER) el.classList.remove(x);
      void el.offsetWidth;
      el.classList.add(c);
      clearTimeout(t); t = setTimeout(() => el.classList.remove(c), MS[c]);
    };
    // on screen: a ping first, then the next animation every 6-9 s
    const tick = () => { play(ORDER[next++ % ORDER.length]); every = setTimeout(tick, 6000 + Math.random() * 3000); };
    new IntersectionObserver(([e]) => {
      clearTimeout(every);
      if (!e.isIntersecting || document.hidden) return;
      if (!seen) { seen = true; play("ping"); every = setTimeout(tick, 5000); }
      else every = setTimeout(tick, 1200);
    }).observe(el);
    el.addEventListener("pointerdown", e => { if (e.pointerType === "touch") play("jump"); });
  }
  const run = () => document.querySelectorAll("[data-leith-mark]").forEach(mark);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
  // pages that render their footer later (single-page apps)
  new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
})();
