// Waypage: motion (DESIGN.md §4), through keel's engine
// (src/keel/motion.js, shared with LifeLog and new apps). Springs sampled
// into CSS linear(): on touch stiffness 400, damping 32 for screens,
// sheets and cards, 600 and 40 for small controls; on a desktop (1024 px
// and up, a mouse or trackpad) the same shapes critically damped, quicker
// and without overshoot. Nothing fades but dialogs (1.49.0) and drop-downs
// (2026-12): what comes grows out of what was tapped or in from an edge,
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
  // A drop-down, and the slide of a segmented control's choice.
  const dropT = tier(K.spring(700, "critical"), K.spring(1000, "critical"));
  M.timings = { rise: riseT, drop: dropT };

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

  // A drop-down settles out of its button's edge: it fades in as it comes
  // the last few pixels and from 97%, and goes back the same way, quicker.
  function dropFrames(el, anchor) {
    const P = el.getBoundingClientRect();
    const up = !!(anchor && anchor.height && anchor.top >= P.bottom - 1);
    const x = anchor && anchor.width && P.width ? Math.max(0, Math.min(P.width, anchor.left + anchor.width / 2 - P.left)) + "px" : "50%";
    return { origin: x + (up ? " 100%" : " 0"), d: up ? 1 : -1 };
  }
  M.dropIn = (el, anchor) => {
    const { origin, d } = dropFrames(el, anchor);
    return play(el, [
      { opacity: 0, transform: "translateY(" + 8 * d + "px) scale(0.97)", transformOrigin: origin },
      { opacity: 1, offset: 0.4 },
      { opacity: 1, transform: "none", transformOrigin: origin },
    ], dropT(), true);
  };
  M.dropOut = (el, anchor) => {
    const { origin, d } = dropFrames(el, anchor);
    return play(el, [
      { opacity: 1, transform: "none", transformOrigin: origin },
      { opacity: 0, transform: "translateY(" + 4 * d + "px) scale(0.98)", transformOrigin: origin },
    ], { duration: 140, easing: "cubic-bezier(0.4, 0, 1, 1)" }, false);
  };
})();
