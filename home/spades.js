/**
 * Books: the tricks won so far, each a squared stack of face-down cards, set
 * in a shallow arc on the table. The stacks stand at uneven heights, the edges
 * of their cards showing as dim lines down the front. The pointer over a book
 * raises it, and its neighbours less, staggered outwards from it. At rest the
 * tallest book's edge is bright. The slider is how high the book rises.
 *
 * The pattern: discrete items (Riffle). Tweens, a stagger and a falloff by
 * distance, and a hit test on the resting row: the book whose rest centre is
 * nearest the pointer's screen x.
 */
const {
  Cam, fit, proj, facing, rings, rrect, prism, poly, open, ringAt, run, extremes, seg,
  tween, tset, tval, tdone, mk, solid, put, register, pointer, disposer,
} = HL;

const CW = 28, CH = 40, CR = 3.5, CT = 1.2, NB = 5, SP = 34, ARC = 11, STEP = 45, LAYER = 1.8;
const HB = [7, 9.6, 6.2, 11.2, 8.2], TURN = [3, -4, 2.5, -2, 5], FALL = [1, 0.45, 0.15];
// The last card laid on each book, not quite squared: its turn on the stack, in degrees.
const TOP = [6, -5, 8, -7, 4];
const BRIGHT = 3;

/** A ring turned by deg about the origin and set down at (cx, cy); normals turn with it. */
function spin(ring, cx, cy, deg) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return ring.map((q) => ({ u: cx + q.u * c - q.v * s, v: cy + q.u * s + q.v * c, nu: q.nu * c - q.nv * s, nv: q.nu * s + q.nv * c }));
}
/** A card's footprint and crease, long side along u before turning. */
const cardRings = (cx, cy, deg) => rings(-CH / 2, -CW / 2, CH / 2, CW / 2, CR, 1.2).map((r) => spin(r, cx, cy, deg));

/** Book i: its centre on the arc (left to right on screen, the ends nearer), and its turn, square to the arc. */
function spot(i) {
  const t = i - (NB - 1) / 2, a = SP * t / Math.SQRT2, b = ARC * t * t / Math.SQRT2;
  return { cx: a + b, cy: -a + b, deg: 45 + (Math.atan2(2 * ARC * t, SP) * 180) / Math.PI + TURN[i] };
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let rise = value;

  const books = HB.map((h, i) => ({ i, h, ...spot(i) }));
  const ext = books.flatMap((b) => [[b.cx - 26, b.cy - 26, 0], [b.cx + 26, b.cy + 26, 0], [b.cx, b.cy, b.h + 24]]);
  const C = Cam(45, 0.5, 1.9);
  fit(C, ext, 200, 170);
  const P = proj(C), front = facing(C);
  const g = mk("g", {}, svg);

  // Far to near: the middle of the arc first, its ends last.
  books.slice().sort((p, q) => p.cx + p.cy - (q.cx + q.cy)).forEach((b) => {
    [b.ring, b.inner] = cardRings(b.cx, b.cy, b.deg);
    [b.tring, b.tinner] = cardRings(b.cx, b.cy, b.deg + TOP[b.i]);
    b.back = spin(rrect(-CH / 2 + 4, -CW / 2 + 4, CH / 2 - 4, CW / 2 - 4, 1.6, 4), b.cx, b.cy, b.deg + TOP[b.i]);
    const grp = mk("g", {}, g);
    b.drop = mk("path", { class: "dash" }, grp); // dashed drops to the table while raised, under the book
    b.el = solid(grp);
    b.edges = mk("path", { class: "nf lo" }, grp); // the cards' edges down the front
    b.card = solid(grp); // the top card, a little turned
    b.top = mk("path", { class: "nf lo" }, grp); // the printed border of the top card's back
    b.z = tween(0);
    b.drawn = NaN;
  });

  function draw(b, lift) {
    if (lift === b.drawn) return;
    b.drawn = lift;
    put(b.el, prism(P, front, b.ring, b.inner, lift, lift + b.h - CT));
    put(b.card, prism(P, front, b.tring, b.tinner, lift + b.h - CT, lift + b.h));
    const near = run(b.ring, front), lines = [];
    for (let z = LAYER; z < b.h - CT - 0.9; z += LAYER) lines.push(open(ringAt(P, near, lift + z)));
    b.edges.setAttribute("d", lines.join(""));
    b.top.setAttribute("d", poly(ringAt(P, b.back, lift + b.h)));
    b.drop.setAttribute("d", lift > 1 ? extremes(P, b.ring).map((q) => seg(P(q.u, q.v, lift), P(q.u, q.v, 0))).join("") : "");
  }

  // The hit test reads the resting row: each book's rest centre on screen, and the row's band.
  const xs = books.map((b) => P(b.cx, b.cy, b.h)[0]);
  const half = (xs[NB - 1] - xs[0]) / (NB - 1) / 2;
  const yTop = Math.min(...books.map((b) => P(b.cx, b.cy, b.h)[1])) - 34, yBot = Math.max(...books.map((b) => P(b.cx, b.cy, 0)[1])) + 26;
  function hit([sx, sy]) {
    if (sy < yTop || sy > yBot || sx < xs[0] - half || sx > xs[NB - 1] + half) return -1;
    let best = 0;
    xs.forEach((x, i) => { if (Math.abs(sx - x) < Math.abs(sx - xs[best])) best = i; });
    return best;
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    books.forEach((b) => { draw(b, tval(b.z, now)); if (!tdone(b.z, now)) moving = true; });
    return moving;
  });
  bag.add(B.unregister);

  let act = -2;
  /** Raises book a and its neighbours by distance (-1 sets them down), staggered outwards from it. */
  function setActive(a, force) {
    if (a === act && !force) return;
    const now = performance.now(), from = a >= 0 ? a : Math.max(act, BRIGHT);
    act = a;
    books.forEach((b, i) => {
      const k = Math.abs(i - (a >= 0 ? a : from));
      tset(b.z, a < 0 ? 0 : rise * (FALL[k] || 0), now, Math.abs(i - from) * STEP);
      for (const el of [b.el, b.card]) el.sil.classList.toggle("hi", i === (a < 0 ? BRIGHT : a));
    });
    read.textContent = a < 0 ? "rest" : "book " + (a + 1);
    B.wake();
  }
  setActive(-1);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { rise = v; if (act >= 0) setActive(act, true); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "spades",
  means: "The books you have won, squared stacks of cards in an arc: the one you touch rises, and its neighbours less.",
  rules: [1, 2, 3, 5],
  range: [8, 16, 24],
  tour: [[135, 151], [329, 185], [200, 146], null],
  mount,
});
