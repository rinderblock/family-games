/**
 * Cascade: a solitaire tableau column of five face-up cards lying on the
 * table, each stepped forward so only its top strip shows, beside a squared
 * face-down stock. The pointer over a card lifts that card and every card on
 * top of it as one run, staggered outwards from the card touched. Each face-up
 * card carries a corner index dot on its strip; the top card shows its pips.
 * The slider is the stagger, in ms.
 *
 * The pattern: discrete items (Riffle). Tweens, a stagger by distance, and a
 * hit test on each card's own resting top, so a lifted run cannot flip it.
 */
const {
  Cam, fit, proj, facing, rings, rrect, prism, poly, ringAt, unproj, extremes, seg,
  tween, tset, tval, tdone, mk, solid, put, flatDot, place, register, pointer, disposer,
} = HL;

const CW = 28, CH = 40, CR = 3.5, CT = 1.2, N = 5, G = 10, LIFT = 14;
// A column laid by hand: each card's sideways slip and turn, [dv, deg].
const LAY = [[0.6, -2], [-0.5, 1.2], [0.4, -0.6], [-0.3, 1.6], [0.2, -1]];
// The stock: four backs, squared but not quite, [du, dv, deg].
const STOCK = [[0, 0, 1.5], [0.5, -0.4, 0.4], [-0.3, 0.3, -0.8], [0.3, 0.1, 0.6]];
const SX = CH / 2 + 2, SY = CW * 1.5 + 9;

/** A ring turned by deg about the origin and set down at (cx, cy); normals turn with it. */
function spin(ring, cx, cy, deg) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return ring.map((q) => ({ u: cx + q.u * c - q.v * s, v: cy + q.u * s + q.v * c, nu: q.nu * c - q.nv * s, nv: q.nu * s + q.nv * c }));
}
/** A card's footprint and crease, long side along x before turning. */
const cardRings = (cx, cy, deg) => rings(-CH / 2, -CW / 2, CH / 2, CW / 2, CR, 1.2).map((r) => spin(r, cx, cy, deg));
/** A point on a card, in its own (u, v), to the world. */
function local(cx, cy, deg, u, v) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return [cx + u * c - v * s, cy + u * s + v * c];
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 3.35);
  const X1 = CH + (N - 1) * G;
  fit(C, [[-2, -2, 0], [X1 + 2, CW + 2, 0], [X1 + 2, -2, 0], [-2, SY + CW / 2 + 2, 0], [0, 0, N * CT + LIFT]], 200, 166);
  const P = proj(C), front = facing(C);
  const g = mk("g", {}, svg);

  // The column, far card first: each lies on the one before it, so appending is painting back to front.
  const cards = [];
  for (let k = 0; k < N; k++) {
    const cx = CH / 2 + k * G, cy = CW / 2 + LAY[k][0], deg = LAY[k][1];
    const [ring, inner] = cardRings(cx, cy, deg);
    // a lifted run's dashed drops, painted under the card they hang from
    const drop = mk("path", { class: "dash" }, g), el = solid(g);
    // the corner index on the strip, and on the top card its three pips
    const spots = [[-CH / 2 + 4, -CW / 2 + 4]];
    if (k === N - 1) spots.push([-9, 0], [0, 0], [9, 0], [CH / 2 - 4, CW / 2 - 4]);
    const dots = spots.map(([u, v], i) => ({ w: local(cx, cy, deg, u, v), el: flatDot(el.g, C, i === 0 || i === 4 ? 0.7 : 1.1, i === 0 || i === 4 ? "dot off" : "dot m") }));
    cards.push({ cx, cy, deg, ring, inner, el, drop, dots, z: tween(0), drawn: NaN });
  }

  // The stock: nearer than the column, so painted after it; plates bottom to top; the top back keeps a dim border, as a card back would.
  STOCK.forEach(([du, dv, deg], j) => {
    const [r, inr] = cardRings(SX + du, SY + dv, deg);
    put(solid(g), prism(P, front, r, inr, j * CT, (j + 1) * CT));
    if (j === STOCK.length - 1) {
      const back = spin(rrect(-CH / 2 + 4, -CW / 2 + 4, CH / 2 - 4, CW / 2 - 4, 1.6, 4), SX + du, SY + dv, deg);
      mk("path", { d: poly(ringAt(P, back, (j + 1) * CT)), class: "nf lo" }, g);
    }
  });


  /** Card k at `lift`; `gap` is how far it hangs over the card under it, which its drops span. */
  function draw(cd, k, lift, gap) {
    if (lift === cd.drawn && gap === cd.gap) return;
    cd.drawn = lift; cd.gap = gap;
    const z0 = k * CT + lift;
    put(cd.el, prism(P, front, cd.ring, cd.inner, z0, z0 + CT));
    cd.dots.forEach((d) => place(d.el, P(d.w[0], d.w[1], z0 + CT)));
    cd.drop.setAttribute("d", gap > 1 ? extremes(P, cd.ring).map((q) => seg(P(q.u, q.v, z0), P(q.u, q.v, z0 - gap))).join("") : "");
  }

  /** The topmost card whose resting top lies under the point; -1 for none. */
  function hit([sx, sy]) {
    for (let k = N - 1; k >= 0; k--) {
      const cd = cards[k], [wx, wy] = unproj(C, sx, sy, (k + 1) * CT);
      const c = Math.cos((cd.deg * Math.PI) / 180), s = Math.sin((cd.deg * Math.PI) / 180);
      const dx = wx - cd.cx, dy = wy - cd.cy, u = dx * c + dy * s, v = -dx * s + dy * c;
      if (Math.abs(u) <= CH / 2 + 1 && Math.abs(v) <= CW / 2 + 1) return k;
    }
    return -1;
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    const lifts = cards.map((cd) => tval(cd.z, now));
    cards.forEach((cd, k) => { draw(cd, k, lifts[k], lifts[k] - (k ? lifts[k - 1] : 0)); if (!tdone(cd.z, now)) moving = true; });
    return moving;
  });
  bag.add(B.unregister);

  let act = -2;
  /** Lifts the run from card a up (-1 sets it down). The stagger spreads out from the card touched, or the one let go. */
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : Math.max(act, 0);
    act = a;
    cards.forEach((cd, k) => {
      tset(cd.z, a >= 0 && k >= a ? LIFT : 0, now, Math.abs(k - from) * stag);
      cd.el.sil.classList.toggle("hi", a < 0 ? k === N - 1 : k === a);
    });
    read.textContent = a < 0 ? "rest" : "run " + (N - a);
    B.wake();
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
  name: "solitaire",
  means: "A tableau column beside the stock: touch a card and it lifts with every card on top of it, as one run.",
  rules: [1, 2, 5, 9],
  range: [0, 40, 90],
  tour: [[290, 198], [208, 164], [161, 148], null],
  mount,
});
