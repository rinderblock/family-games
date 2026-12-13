/**
 * Trick: four cards played face up in a cross, one from each seat, each a
 * little turned as a hand would lay it. The pointer chooses the nearest seat:
 * that card slides in toward the centre and lifts, taking the trick, while the
 * others ease back to their seats, staggered round the table from it. At rest
 * one card sits a little inside the cross: the lead. Pips are dots. The slider
 * is how far in the winning card slides.
 *
 * The pattern: discrete items (Riffle). Tweens, a stagger by distance round
 * the cross, and a hit test on the ground plane against the resting seats.
 */
const {
  Cam, fit, proj, facing, rings, prism, unproj, extremes, seg,
  tween, tset, tval, tdone, mk, solid, put, flatDot, place, register, pointer, disposer,
} = HL;

const CW = 28, CH = 40, CR = 3.5, CT = 1.2, D = 40, LIFT = 8, BACK = -0.12, STEP = 45;
// Seats round the cross: the read-out's name, the direction out from the centre, the turn a hand gave it, and its pips.
const PIP2 = [[-10, 0], [10, 0]], PIP3 = [[-10, 0], [0, 0], [10, 0]];
const PIP4 = [[-10, -6], [-10, 6], [10, -6], [10, 6]], PIP5 = PIP4.concat([[0, 0]]);
const SEATS = [
  { name: "n", dir: -135, turn: 8, pips: PIP2, rest: 0 },
  { name: "e", dir: -45, turn: -6, pips: PIP4, rest: 0 },
  { name: "w", dir: 135, turn: -11, pips: PIP5, rest: 0.22 }, // the lead, a little inside the cross
  { name: "s", dir: 45, turn: 5, pips: PIP3, rest: 0 },
]; // in paint order, far to near
const LEAD = 2, AROUND = ["n", "e", "s", "w"];

/** A ring turned by deg about the origin and set down at (cx, cy); normals turn with it. */
function spin(ring, cx, cy, deg) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return ring.map((q) => ({ u: cx + q.u * c - q.v * s, v: cy + q.u * s + q.v * c, nu: q.nu * c - q.nv * s, nv: q.nu * s + q.nv * c }));
}
/** A card's footprint and crease, long side along u before turning. */
const cardRings = (cx, cy, deg) => rings(-CH / 2, -CW / 2, CH / 2, CW / 2, CR, 1.2).map((r) => spin(r, cx, cy, deg));
/** A point on a card, in its own (u, v), to the world. */
function local(cx, cy, deg, u, v) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return [cx + u * c - v * s, cy + u * s + v * c];
}
const out = (deg, r) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let depth = value;

  // Fitted to the cross pushed out and to a card slid in and lifted.
  const C = Cam(45, 0.5, 2.95), R = D * (1 - BACK) + CH / 2 + 2;
  fit(C, [[-R * 0.71, -R * 0.71, 0], [R * 0.71, R * 0.71, 0], [R * 0.71, -R * 0.71, 0], [-R * 0.71, R * 0.71, 0], [0, 0, LIFT + CT]], 200, 166);
  const P = proj(C), front = facing(C);
  const g = mk("g", {}, svg);

  const cards = SEATS.map((st) => {
    const el = solid(g), deg = st.dir + st.turn;
    // corner indices at two opposite corners, as a printed card has, then the pips
    const spots = [[-CH / 2 + 3.6, -CW / 2 + 3.6], [CH / 2 - 3.6, CW / 2 - 3.6]].concat(st.pips);
    const dots = spots.map((p, i) => ({ p, el: flatDot(el.g, C, i < 2 ? 0.8 : 1, "dot m") }));
    // dashed drops to the table while it is lifted, first in its group so the card covers them
    const drop = mk("path", { class: "dash" }, el.g);
    el.g.prepend(drop);
    return { ...st, deg, el, dots, drop, d: tween(st.rest), z: tween(0), drawn: "" };
  });

  function draw(cd, d, z) {
    const key = d + "," + z;
    if (key === cd.drawn) return;
    cd.drawn = key;
    const [cx, cy] = out(cd.dir, D * (1 - d));
    const [ring, inner] = cardRings(cx, cy, cd.deg);
    put(cd.el, prism(P, front, ring, inner, z, z + CT));
    cd.drop.setAttribute("d", z > 1 ? extremes(P, ring).map((q) => seg(P(q.u, q.v, z), P(q.u, q.v, 0))).join("") : "");
    cd.dots.forEach(({ p, el }) => { const w = local(cx, cy, cd.deg, p[0], p[1]); place(el, P(w[0], w[1], z + CT)); });
  }

  /** The seat nearest the pointer on the table, from the resting seats; -1 off the table. */
  function hit([sx, sy]) {
    const [wx, wy] = unproj(C, sx, sy, 0);
    if (Math.hypot(wx, wy) > R + 6) return -1;
    let best = -1, bd = Infinity;
    cards.forEach((cd, i) => {
      const [cx, cy] = out(cd.dir, D), dd = Math.hypot(wx - cx, wy - cy);
      if (dd < bd) { bd = dd; best = i; }
    });
    return best;
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    cards.forEach((cd) => { draw(cd, tval(cd.d, now), tval(cd.z, now)); if (!tdone(cd.d, now) || !tdone(cd.z, now)) moving = true; });
    return moving;
  });
  bag.add(B.unregister);

  let act = -2;
  /** Seats apart round the cross: 0, 1 or 2. */
  const apart = (i, j) => { const k = Math.abs(AROUND.indexOf(cards[i].name) - AROUND.indexOf(cards[j].name)); return Math.min(k, 4 - k); };
  /** Card a takes the trick (-1 lays the cross back down). The stagger runs round the table from it, or from the one let go. */
  function setActive(a, force) {
    if (a === act && !force) return;
    const now = performance.now(), from = a >= 0 ? a : Math.max(act, LEAD);
    if (a >= 0 && a !== act) { if (act >= 0) g.append(cards[act].el.g); g.append(cards[a].el.g); }
    act = a;
    cards.forEach((cd, i) => {
      const delay = apart(i, from) * STEP;
      tset(cd.d, a < 0 ? cd.rest : i === a ? depth : BACK, now, delay);
      tset(cd.z, i === a ? LIFT : 0, now, delay);
      cd.el.sil.classList.toggle("hi", i === (a < 0 ? LEAD : a));
    });
    read.textContent = a < 0 ? "rest" : cards[a].name;
    B.wake();
  }
  setActive(-1);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { depth = v; if (act >= 0) setActive(act, true); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "hearts",
  means: "A trick of four cards played in a cross: the seat you choose slides its card in and lifts it, taking the trick.",
  rules: [1, 2, 4, 5],
  range: [0.35, 0.6, 0.85],
  tour: [[200, 213], [300, 163], [200, 113], null],
  mount,
});
