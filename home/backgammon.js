/**
 * Backgammon: a folding board in two halves, its long points drawn on the
 * felt, with the opening position stacked on it: two, five, three and five of
 * each side. Dark checkers carry a ridge ring on their tops; light ones are
 * plain. The pointer over a stack lifts its top checker, and the top checkers
 * of the stacks nearby along the track rise less, staggered by distance. The
 * slider is how high the chosen checker lifts.
 *
 * The pattern: discrete items at different heights. Tweens, a stagger by
 * distance, and a hit test on each stack's resting column on screen, so a
 * lifted checker never changes which stack is under the pointer.
 */
const {
  Cam, circ, clamp, facing, fit, open, prism, proj, ringAt, rings, tdone, tset, tval, tween,
  mk, pointer, put, register, disposer, solid,
} = HL;

const HW = 72, GAPX = 6, BD = 100, BT = 6, M = 4, PW = (HW - 2 * M) / 6, PH = 38, CR = 5, CH = 2.6;
const STAG = 45, REST_PT = 13, NUDGE = 3;
// the opening position: [point, count, dark]
const START = [[1, 2, 1], [6, 5, 0], [8, 3, 0], [12, 5, 1], [13, 5, 0], [17, 3, 1], [19, 5, 1], [24, 2, 0]];

/** Point n's centre on the board: 1–12 run right to left along the near edge, 13–24 left to right along the far one. */
function spot(n) {
  const near = n <= 12, k = near ? 12 - n : n - 13; // 0..11, left to right
  const x = (k < 6 ? 0 : HW + GAPX) + M + (k % 6 + 0.5) * PW;
  return [x, near ? BD - M - CR : M + CR];
}
const at = (ring, x, y) => ring.map((q) => ({ ...q, u: q.u + x, v: q.v + y }));

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let LIFT = value, act = -2;
  const BL = 2 * HW + GAPX, S = 1.72, C = Cam(45, 0.5, S);
  fit(C, [[0, 0, 0], [BL, BD, 0], [BL, 0, 0], [0, BD, 0], [spot(19)[0], spot(19)[1], BT + 5 * CH + 22]], 200, 166);
  const P = proj(C), front = facing(C);
  const ring = circ(CR, 32), crease = circ(CR - 0.9, 32), ridge = circ(CR * 0.45, 20);

  const g = mk("g", {}, svg), stacks = [];
  /** One half of the board: its plate, then the points on its felt as two zigzags, near and far. */
  function half(x0) {
    const [r, i] = rings(x0, 0, x0 + HW, BD, 7, 1.8);
    put(solid(g), prism(P, front, r, i, 0, BT));
    for (const [yb, yt] of [[M, M + PH], [BD - M, BD - M - PH]]) {
      const zz = [];
      for (let k = 0; k < 6; k++) zz.push(P(x0 + M + k * PW, yb, BT), P(x0 + M + (k + 0.5) * PW, yt, BT));
      zz.push(P(x0 + HW - M, yb, BT));
      mk("path", { d: open(zz), class: "nf lo" }, g);
    }
  }
  const sorted = START.map(([n, c, dark]) => ({ n, c, dark, xy: spot(n) })).sort((a, b) => a.xy[0] + a.xy[1] - b.xy[0] - b.xy[1]);
  for (const side of [0, 1]) {
    half(side * (HW + GAPX));
    // back to front within the half, bottom to top within a stack
    for (const s of sorted.filter((q) => (q.xy[0] > HW) === !!side)) {
      const [x, y] = s.xy, cs = [];
      for (let j = 0; j < s.c; j++) {
        const el = solid(g), z0 = BT + j * CH;
        const mark = s.dark ? mk("path", { class: "nf lo" }, el.g) : null;
        const ck = { el, mark, x, y, z0, drawn: NaN };
        cs.push(ck);
        drawChecker(ck, 0);
      }
      stacks.push({ ...s, cs, top: cs[cs.length - 1], z: tween(0) });
    }
  }

  function drawChecker(ck, lift) {
    if (lift === ck.drawn) return;
    ck.drawn = lift;
    const z0 = ck.z0 + lift;
    put(ck.el, prism(P, front, at(ring, ck.x, ck.y), at(crease, ck.x, ck.y), z0, z0 + CH));
    if (ck.mark) ck.mark.setAttribute("d", open(ringAt(P, at(ridge, ck.x, ck.y), z0 + CH)) + "Z");
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    for (const s of stacks) { drawChecker(s.top, tval(s.z, now)); if (!tdone(s.z, now)) moving = true; }
    return moving;
  });
  bag.add(B.unregister);

  /** The stack whose RESTING column on screen passes nearest the point; -1 when none is close. */
  function hit([sx, sy]) {
    let best = -1, bd = CR * S * 1.25;
    stacks.forEach((s, i) => {
      const [ax, ay] = P(s.xy[0], s.xy[1], BT), [, ty] = P(s.xy[0], s.xy[1], BT + s.cs.length * CH);
      const d = Math.hypot(sx - ax, sy - clamp(sy, ty, ay));
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  /** Lifts stack a's top checker; its neighbours along the track rise less, later. -1 returns to rest. */
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), on = a >= 0 ? stacks[a] : stacks.find((s) => s.n === REST_PT);
    act = a;
    for (const s of stacks) {
      const d = Math.abs(s.n - on.n), me = s === on;
      const to = a < 0 ? (me ? NUDGE : 0) : LIFT * clamp(1 - d / 5, 0, 1);
      tset(s.z, to, now, d * STAG);
      s.top.el.sil.classList.toggle("hi", me);
    }
    read.textContent = a < 0 ? "rest" : `pt ${on.n}`;
    B.wake();
  }
  setActive(-1);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { LIFT = v; const a = act; act = -2; setActive(a); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "backgammon",
  means: "A backgammon board in its opening position: the pointer lifts the top checker of a stack, and nearby stacks stir after it.",
  rules: [1, 2, 4, 5],
  range: [8, 14, 20],
  tour: [[170, 76], [165, 171], [265, 125], null],
  mount,
});
