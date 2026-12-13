/**
 * Dice: five rounded dice lying loose on a felt plate, each showing its top
 * face as pips. The die under the pointer is held: it lifts and its pips go
 * bright, and the others lift a little by how near they lie, staggered out
 * from it. At rest the middle die is nudged up and bright. The slider is the
 * stagger, in ms per die-width.
 *
 * The pattern: discrete items (Riffle), scattered rather than in a row, so the
 * stagger runs on world distance. The hit test reads each die's rest pose.
 */
const {
  Cam, clamp, facing, fit, prism, proj, rings, rrect, unproj, rad,
  tween, tset, tval, tdone, flatDot, mk, place, pointer, put, register, disposer, solid,
} = HL;

const D = 25, R = 6, B = 1.7, PIP = 2.1, PS = 6.4, NUDGE = 5, HOLD = 16, NB = 6, REACH = 72, SPAN = 40;
const DH = Math.round(D * 0.72); // drawn height: a true cube reads as a pillar at this camera
const PX0 = -8, PX1 = 130, PB = 5;

/** The five dice, left to right on screen: centre, turn in degrees, top value. */
const DICE = [
  { x: 32, y: 100, a: -12, n: 4 },
  { x: 56, y: 62, a: 30, n: 6 },
  { x: 24, y: 24, a: 14, n: 3 },
  { x: 102, y: 66, a: 6, n: 2 },
  { x: 74, y: 16, a: -20, n: 5 },
];
const REST_DIE = 1;

/** Pip layouts in the die's own frame, in units of PS. */
const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

/** A ring turned by a degrees about the origin and moved to (cx, cy). */
function turn(ring, a, cx, cy) {
  const c = Math.cos(rad(a)), s = Math.sin(rad(a));
  return ring.map((q) => ({ u: cx + q.u * c - q.v * s, v: cy + q.u * s + q.v * c, nu: q.nu * c - q.nv * s, nv: q.nu * s + q.nv * c }));
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 1.82);
  fit(C, [[PX0, PX0, -PB], [PX1, PX1, -PB], [PX1, PX0, -PB], [PX0, PX1, -PB], [74, 16, DH + HOLD + 4], [24, 24, DH + HOLD + 4]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [pr, pi] = rings(PX0, PX0, PX1, PX1, 10, 2.2);
  put(solid(g), prism(P, front, pr, pi, -PB, 0));

  // painted back to front: by x + y of each die's centre
  const order = DICE.map((_, i) => i).sort((a, b) => DICE[a].x + DICE[a].y - DICE[b].x - DICE[b].y);
  const dice = DICE.map((d) => ({ ...d }));
  for (const i of order) {
    const d = dice[i];
    d.ring = turn(rrect(-D / 2, -D / 2, D / 2, D / 2, R, 5), d.a, d.x, d.y);
    d.inner = turn(rrect(-D / 2 + B, -D / 2 + B, D / 2 - B, D / 2 - B, R - B, 5), d.a, d.x, d.y);
    d.rest = i === REST_DIE ? NUDGE : 0;
    d.z = tween(d.rest);
    d.el = solid(g);
    const c = Math.cos(rad(d.a)), s = Math.sin(rad(d.a));
    d.pips = PIPS[d.n].map(([u, v]) => ({ x: d.x + (u * c - v * s) * PS, y: d.y + (u * s + v * c) * PS, el: flatDot(d.el.g, C, PIP, "dot m") }));
    d.drawn = NaN;
  }

  function draw(d, z) {
    if (z === d.drawn) return;
    d.drawn = z;
    put(d.el, prism(P, front, d.ring, d.inner, z, z + DH));
    for (const p of d.pips) place(p.el, P(p.x, p.y, z + DH));
  }

  const L = register(stage, (_dt, now) => {
    let m = false;
    for (const d of dice) { draw(d, tval(d.z, now)); if (!tdone(d.z, now)) m = true; }
    return m;
  });
  bag.add(L.unregister);

  /** The die whose resting body holds the point: its footprint, sought at its foot, middle and top. */
  function hit([sx, sy]) {
    let best = -1, bd = D / 2 + 2;
    dice.forEach((d, i) => {
      const c = Math.cos(rad(-d.a)), s = Math.sin(rad(-d.a));
      for (const z of [d.rest, d.rest + DH / 2, d.rest + DH]) {
        const [wx, wy] = unproj(C, sx, sy, z), dx = wx - d.x, dy = wy - d.y;
        const m = Math.max(Math.abs(dx * c - dy * s), Math.abs(dx * s + dy * c));
        if (m < bd) { bd = m; best = i; }
      }
    });
    return best;
  }

  let act = -2;
  /** Holds die a (-1 lets go): it lifts, the others lift by nearness, staggered out from it. */
  function setActive(a) {
    if (a === act) return;
    act = a;
    const now = performance.now(), f = dice[a < 0 ? REST_DIE : a];
    dice.forEach((d, i) => {
      const dist = Math.hypot(d.x - f.x, d.y - f.y);
      const to = a < 0 ? d.rest : i === a ? HOLD : clamp(NB * (1 - dist / REACH), 0, NB);
      tset(d.z, to, now, (dist / SPAN) * stag);
      const on = i === (a < 0 ? REST_DIE : a);
      d.el.sil.classList.toggle("hi", on);
      for (const p of d.pips) p.el.setAttribute("class", on ? "dot" : "dot m");
    });
    read.textContent = a < 0 ? "rest" : `die ${a + 1} · ${dice[a].n}`;
    L.wake();
  }
  setActive(-1);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { stag = v; },
    destroy: bag.dispose,
  };
}

hairline({
  name: "dice",
  means: "Five dice lie loose on the felt: the one under the pointer is held up, and the others stir by how near they lie.",
  rules: [1, 2, 4, 5, 10],
  range: [0, 40, 80],
  tour: [[112, 144], [275, 117], [246, 167], null],
  mount,
});
