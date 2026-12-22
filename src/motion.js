// Waypage: motion (DESIGN.md §4), through keel's engine
// (src/keel/motion.js, shared with LifeLog and new apps). Springs sampled
// into CSS linear(): on touch stiffness 400, damping 32 for screens,
// sheets and cards, 600 and 40 for small controls; on a desktop (1024 px
// and up, a mouse or trackpad) the same shapes critically damped, quicker
// and without overshoot. Nothing fades but dialogs (1.49.0), drop-downs
// and the list under the feed chips (2026-12): what comes grows out of what was tapped or in from an edge,
// and leaves the same way. Under prefers-reduced-motion every move becomes
// a 120 ms fade, and Animations off in Settings (1.12.0) stops them all.
// Nothing animates the text of a page being read, and nothing waits on an
// animation to accept input.
(function () {
  window.Waypage = window.Waypage || {};
  const K = window.Keel.motion;
  const DESK = "(min-width: 1024px) and (pointer: fine)";
  const M = K.create({
    touch: { sheet: [400, 32], control: [600, 40] },
    desktop: { sheet: [700, "critical"], control: [1000, "critical"] },
    desktopQuery: DESK,
    reducedMs: 120,
    cssPrefix: "--spring",
  });
  window.Waypage.motion = M;

  // Waypage's own moves (2026-12, Daniel's visual rework), kept here
  // until they go to keel.
  const hasLinear = !!(window.CSS && CSS.supports && CSS.supports("transition-timing-function", "linear(0, 1)"));
  const deskQ = window.matchMedia ? matchMedia(DESK) : { matches: false };
  const curve = (s) => ({ duration: s.ms, easing: hasLinear ? s.curve : "cubic-bezier(0.2, 0.9, 0.3, 1)" });
  const tier = (touch, desk) => { const a = curve(touch), b = curve(desk); return () => (deskQ.matches ? b : a); };
  // A sheet rising from the bottom edge comes to rest on a critically
  // damped spring: the edge-stopped spring it had hit its place still
  // moving and stopped dead there.
  const riseT = tier(K.spring(440, "critical"), K.spring(700, "critical"));

  let moving = 0;
  const keelBusy = M.busy;
  M.busy = () => keelBusy() || moving > 0;
  function play(el, frames, t, show) {
    if (!el || !el.animate || M.still()) return Promise.resolve();
    if (M.reduced()) {
      if (show == null) return Promise.resolve();
      frames = [{ opacity: show ? 0 : 1 }, { opacity: show ? 1 : 0 }];
      t = { duration: 120, easing: "linear" };
    }
    const a = el.animate(frames, { ...t, fill: "both" });
    moving++;
    return a.finished.then(() => a.cancel(), () => {}).finally(() => { moving--; });
  }

  M.rise = (el) => play(el, [{ transform: "translateY(100%)" }, { transform: "none" }], riseT(), true);

  // Screens pushed in from the side and the sidebar come to rest the same
  // way (2026-12): the edge-stopped spring stopped them dead too.
  const dragT = tier(K.spring(600, "critical"), K.spring(1000, "critical"));
  function many(list, t, show) {
    list = list.filter(Boolean);
    if (!list.length) return Promise.resolve();
    if (M.reduced()) return play(list[0][0], [], null, show);
    return Promise.all(list.map(([el, f]) => play(el, f, t, null)));
  }
  const tx = (v) => ({ transform: "translateX(" + v + ")" });
  const drift = () => tx(M.x(-25) + "%");
  const sidePx = (side, k = 1) => M.x(Math.round(side.offsetWidth * 0.2 * k)) + "px";
  const unders = (under, f) => (!under ? [] : Array.isArray(under) ? under : [under]).map((u) => [u, f]);
  M.push = (el, under) => many([[el, [tx(M.x(100) + "%"), { transform: "none" }]], !M.desk() && under && [under, [{ transform: "none" }, drift()]]], riseT(), true);
  M.pop = (el, under, from = 0) => many([[el, [tx(from + "px"), tx(M.x(100) + "%")]], !M.desk() && under && [under, [drift(), { transform: "none" }]]], riseT(), false);
  M.slideIn = (el, under) => many([[el, [tx(M.x(-100) + "%"), { transform: "none" }]], ...unders(under, [{ transform: "none" }, tx(sidePx(el))])], riseT(), true);
  M.slideOut = (el, from = 0, under) => {
    const k = el.offsetWidth ? 1 + M.x(from) / el.offsetWidth : 1;
    return many([[el, [tx(from + "px"), tx(M.x(-100) + "%")]], ...unders(under, [tx(sidePx(el, k)), { transform: "none" }])], from ? dragT() : riseT(), false);
  };

  // A drop-down grows out of its button as Android's own menus do
  // (Daniel's pick, 2026-12-16): from 80% toward the button, on Material
  // 3's fast spatial spring (stiffness 1400, damping ratio 0.9), as it
  // fades in on the fast effects spring (3800, critically damped). It
  // goes back the same way.
  const dropScale = curve(K.spring(1400, 0.9 * 2 * Math.sqrt(1400)));
  const dropFade = curve(K.spring(3800, "critical"));
  function dropOrigin(el, anchor) {
    const P = el.getBoundingClientRect();
    if (!anchor || !anchor.width || !P.width) return "50% 0";
    const up = anchor.top >= P.bottom - 1;
    return Math.max(0, Math.min(P.width, anchor.left + anchor.width / 2 - P.left)) + "px" + (up ? " 100%" : " 0");
  }
  function drop(el, anchor, open) {
    if (!el || !el.animate || M.still()) return Promise.resolve();
    if (M.reduced()) return play(el, [], null, open);
    const o = dropOrigin(el, anchor);
    const f = [{ transform: "scale(0.8)", transformOrigin: o }, { transform: "none", transformOrigin: o }];
    const a = [el.animate(open ? f : f.slice().reverse(), { ...dropScale, fill: "both" }),
      el.animate(open ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { ...dropFade, fill: "both" })];
    moving++;
    return Promise.all(a.map((x) => x.finished)).then(() => a.forEach((x) => x.cancel()), () => {}).finally(() => { moving--; });
  }
  // The fast springs, for small quick moves (the feed chips' pill).
  M.fast = () => ({ ...dropScale });
  M.fastFade = () => ({ ...dropFade });
  M.dropIn = (el, anchor) => drop(el, anchor, true);
  M.dropOut = (el, anchor) => drop(el, anchor, false);
})();
