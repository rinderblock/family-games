/*
 * Family Games — shared Hairline motion. Load after the page's markup (end of body), before the game script.
 *
 * Two clocks, as in Hairline:
 *   - a discrete change (a card is played, a die is held, a panel opens) gets a long ease-out:
 *     Motion.EASE = cubic-bezier(.32,.72,0,1), Motion.DUR = 700ms (Motion.MOVE = 420ms for things in play);
 *   - something that follows a finger gets a spring (k 100, c 18, m 1): Motion.spring / Motion.loop.
 * Stagger spreads out from what was touched: delay = |i - origin| * step (Motion.delay), or by
 * distance on screen for grids (Motion.ripple). Under "reduce motion" everything lands at once.
 *
 * API
 *   Motion.reduced()                        true when the reader asked for less motion
 *   Motion.delay(i, origin, step=40)        ms of delay for item i when origin was touched
 *   Motion.snap(els, key)                   remembers where elements are (key(el) -> id); call BEFORE a re-render
 *   Motion.glide(els, before, key, opts)    after the re-render, slides each element from where it was to where it is now
 *                                           (FLIP, using the CSS `translate` property so it composes with any transform).
 *                                           opts: { dur=MOVE, origin (index), step=30, enter: true to rise-in new elements }
 *   Motion.enter(el, delay=0, dy=10)        a new element rises a little and fades in
 *   Motion.ripple(els, originEl, step=35, fn)   calls fn(el, delayMs) for each el, delay by on-screen distance from originEl
 *   Motion.pulse(el)                        a quiet "yes" — the element dips and returns (scale .96 -> 1)
 *   Motion.nope(el)                         a small sideways shake on the 700ms curve
 *   Motion.draw(el, opts)                   draws a thin outline round el, stroke by stroke; opts { color, dur=900, radius }
 *   Motion.line(svgPathOrLine, dur=700)     draws an existing svg path/line in (stroke-dashoffset)
 *   Motion.spring(x)                        {x, v, t}: write .t to retarget
 *   Motion.step(sp, dt)                     advances a spring; returns true while moving
 *   Motion.loop(tick)                       runs tick(dt seconds) every frame until it returns false; returns stop()
 * Overlays: any `.overlay` whose `hidden` attribute is removed gets its `.panel` outline drawn automatically.
 */
var Motion = (function () {
  'use strict';
  var EASE = 'cubic-bezier(.32,.72,0,1)', DUR = 700, MOVE = 420;
  var mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduced() { return !!(mq && mq.matches); }
  function can(el) { return el && typeof el.animate === 'function' && !reduced(); }

  function delay(i, origin, step) {
    if (origin == null || origin < 0) return 0;
    return Math.abs(i - origin) * (step == null ? 40 : step);
  }

  function snap(els, key) {
    var m = new Map();
    Array.prototype.forEach.call(els, function (el) {
      var k = key(el); if (k == null) return;
      var r = el.getBoundingClientRect();
      m.set(k, { x: r.left, y: r.top });
    });
    return m;
  }

  function glide(els, before, key, opts) {
    opts = opts || {};
    if (reduced() || !before) return;
    var list = Array.prototype.slice.call(els);
    list.forEach(function (el, i) {
      if (!can(el)) return;
      var k = key(el), old = k == null ? null : before.get(k);
      var d = delay(i, opts.origin, opts.step == null ? 30 : opts.step);
      if (!old) { if (opts.enter) enter(el, d); return; }
      var r = el.getBoundingClientRect(), dx = old.x - r.left, dy = old.y - r.top;
      if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
      el.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0px 0px' }],
        { duration: opts.dur || MOVE, easing: EASE, delay: d, fill: 'backwards' });
    });
  }

  function enter(el, d, dy) {
    if (!can(el)) return;
    el.animate([{ opacity: 0, translate: '0px ' + (dy == null ? 10 : dy) + 'px' }, { opacity: 1, translate: '0px 0px' }],
      { duration: DUR, easing: EASE, delay: d || 0, fill: 'backwards' });
  }

  function ripple(els, originEl, step, fn) {
    var o = originEl && originEl.getBoundingClientRect(), list = Array.prototype.slice.call(els);
    if (!o) { list.forEach(function (el) { fn(el, 0); }); return; }
    var unit = Math.max(1, Math.min(o.width, o.height)), ox = o.left + o.width / 2, oy = o.top + o.height / 2;
    list.forEach(function (el) {
      var r = el.getBoundingClientRect();
      var dist = Math.hypot(r.left + r.width / 2 - ox, r.top + r.height / 2 - oy) / unit;
      fn(el, reduced() ? 0 : Math.round(dist * (step == null ? 35 : step)));
    });
  }

  function pulse(el) {
    if (!can(el)) return;
    el.animate([{ scale: '1' }, { scale: '.96' }, { scale: '1' }], { duration: 420, easing: EASE });
  }

  function nope(el) {
    if (!can(el)) return;
    el.animate([{ translate: '0px 0px' }, { translate: '-6px 0px' }, { translate: '5px 0px' }, { translate: '-2px 0px' }, { translate: '0px 0px' }],
      { duration: DUR, easing: EASE });
  }

  var SVGNS = 'http://www.w3.org/2000/svg';
  /* Draws a thin rounded outline round el, then removes it; the element's own border is hidden meanwhile. */
  function draw(el, opts) {
    opts = opts || {};
    if (!can(el)) return;
    var cs = getComputedStyle(el), w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) return;
    var rad = opts.radius != null ? opts.radius : (parseFloat(cs.borderTopLeftRadius) || 0);
    if (cs.position === 'static') el.style.position = 'relative';
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('width', w); svg.setAttribute('height', h);
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;left:' + (-parseFloat(cs.borderLeftWidth || 0)) + 'px;top:' + (-parseFloat(cs.borderTopWidth || 0)) +
      'px;pointer-events:none;overflow:visible;z-index:2';
    var r = document.createElementNS(SVGNS, 'rect');
    r.setAttribute('x', .5); r.setAttribute('y', .5); r.setAttribute('width', w - 1); r.setAttribute('height', h - 1);
    r.setAttribute('rx', Math.max(0, rad - .5)); r.setAttribute('pathLength', '1');
    r.setAttribute('fill', 'none');
    r.style.cssText = 'stroke:' + (opts.color || 'var(--ink)') + ';stroke-width:1;stroke-dasharray:1 1;stroke-dashoffset:1';
    svg.appendChild(r); el.appendChild(svg);
    var oldColor = el.style.borderColor;
    el.style.borderColor = 'transparent';
    var a = r.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: opts.dur || 900, easing: EASE, fill: 'forwards' });
    a.onfinish = function () {
      el.style.borderColor = oldColor;
      var f = svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: EASE, fill: 'forwards' });
      f.onfinish = function () { svg.remove(); };
    };
  }

  function line(p, dur) {
    if (!can(p)) return;
    p.setAttribute('pathLength', '1');
    p.style.strokeDasharray = '1 1';
    var a = p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: dur || DUR, easing: EASE, fill: 'forwards' });
    a.onfinish = function () { p.style.strokeDasharray = ''; a.cancel(); };
  }

  function spring(x) { return { x: x, v: 0, t: x }; }
  function step(sp, dt) {
    if (reduced()) { sp.x = sp.t; sp.v = 0; return false; }
    var k = 100, c = 18, m = 1, h = Math.min(dt, 1 / 30);
    var a = (-k * (sp.x - sp.t) - c * sp.v) / m;
    sp.v += a * h; sp.x += sp.v * h;
    if (Math.abs(sp.x - sp.t) < 0.05 && Math.abs(sp.v) < 0.05) { sp.x = sp.t; sp.v = 0; return false; }
    return true;
  }
  function loop(tick) {
    var raf = 0, last = 0, stopped = false;
    function frame(now) {
      if (stopped) return;
      var dt = last ? (now - last) / 1000 : 1 / 60; last = now;
      if (tick(dt) === false || document.hidden) { raf = 0; last = 0; return; }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return function stop() { stopped = true; if (raf) cancelAnimationFrame(raf); };
  }

  /* Overlays: draw the panel's outline whenever one opens. */
  function watchOverlays() {
    if (!window.MutationObserver) return;
    var mo = new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        var o = m.target;
        if (o.classList && o.classList.contains('overlay') && !o.hidden && m.oldValue !== null) {
          var p = o.querySelector('.panel');
          if (p) requestAnimationFrame(function () { draw(p, { dur: 900 }); });
        }
      });
    });
    mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
  }
  if (document.body) watchOverlays(); else document.addEventListener('DOMContentLoaded', watchOverlays);

  return {
    EASE: EASE, DUR: DUR, MOVE: MOVE, reduced: reduced, delay: delay, snap: snap, glide: glide, enter: enter,
    ripple: ripple, pulse: pulse, nope: nope, draw: draw, line: line, spring: spring, step: step, loop: loop
  };
})();
