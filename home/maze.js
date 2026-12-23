/**
 * Hedge Maze: a small garden maze on a low bed, its walls clipped hedges, a
 * hedgehog standing at the crossroads in the middle and berries waiting on
 * the paths, facing the viewer. The trail it has already walked, in from the near gate, is
 * bare. The pointer over a path lights the hedgehog's way there, drawn out
 * from the hedgehog along the paths, and the berries on that way lift,
 * staggered by how far along it they lie. At rest its way south and round the corner is lit.
 * The slider is the stagger, in ms.
 *
 * The pattern: discrete items on a grid. Tweens, a stagger by distance along
 * the route, and a hit test that marches the pointer's ray down through the
 * resting hedges to the ground, so nothing that lifts changes the pick.
 */
const {
  Cam, circ, facing, fit, hull, lerp, open, poly, prism, proj, ringAt, rings, rrect, unproj, seg,
  tween, tset, tval, tdone, flatDot, place, mk, pointer, put, register, disposer, solid,
} = HL;

const MAP = [
  "#######",
  "#...#.#",
  "#.###.#",
  "#.....#",
  "###.#.#",
  "#...#..",
  "#######",
];
const N = 7, CELL = 18, EXT = N * CELL, PAD = 5, PB = 5, HH = 7, IN = 1.6, BR = 3.4, BH = 5.2, LIFT = 6;
const HOME = [3, 3], REST = [1, 5];
const EATEN = ["4,3", "5,3", "5,4", "5,5", "6,5"]; // walked already, in from the gate: no berry
const isPath = (c, r) => c >= 0 && r >= 0 && c < N && r < N && MAP[r][c] === ".";
const isHedge = (c, r) => c >= 0 && r >= 0 && c < N && r < N && MAP[r][c] === "#";
const mid = (c, r) => [(c + 0.5) * CELL, (r + 0.5) * CELL];
const at = (ring, x, y) => ring.map((q) => ({ ...q, u: q.u + x, v: q.v + y }));

/** The hedges as runs, longest first, so the walls read as long clipped rows. Each is [c0, r0, c1, r1]. */
function runs() {
  const free = MAP.map((row, r) => [...row].map((_, c) => isHedge(c, r))), out = [];
  const ok = (c, r) => c >= 0 && r >= 0 && c < N && r < N && free[r][c];
  for (;;) {
    let best = null;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (ok(c, r)) for (const [dc, dr] of [[1, 0], [0, 1]]) {
      let n = 1;
      while (ok(c + n * dc, r + n * dr)) n++;
      if (!best || n > best[4]) best = [c, r, c + (n - 1) * dc, r + (n - 1) * dr, n];
    }
    if (!best) return out;
    for (let r = best[1]; r <= best[3]; r++) for (let c = best[0]; c <= best[2]; c++) free[r][c] = false;
    out.push(best.slice(0, 4));
  }
}

/** Back to front: a before b when it lies wholly behind along x or y, and not wholly beside it on the other axis. */
function order(items) {
  const behind = (a, b) => (a.x1 <= b.x0 && !(b.y1 <= a.y0)) || (a.y1 <= b.y0 && !(b.x1 <= a.x0));
  const left = items.slice(), out = [];
  while (left.length) {
    left.sort((a, b) => a.x0 + a.y0 - b.x0 - b.y0);
    const i = left.findIndex((a) => !left.some((b) => b !== a && behind(b, a)));
    out.push(left.splice(i < 0 ? 0 : i, 1)[0]);
  }
  return out;
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 1.85);
  fit(C, [[-PAD, -PAD, -PB], [EXT + PAD, EXT + PAD, -PB], [EXT + PAD, -PAD, -PB], [-PAD, EXT + PAD, -PB], [0, 0, HH], [EXT, 0, HH], [0, EXT, HH]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [br, bi] = rings(-PAD, -PAD, EXT + PAD, EXT + PAD, 8, 2);
  put(solid(g), prism(P, front, br, bi, -PB, 0));

  // the paths as a tree out from the hedgehog: each cell knows its parent and its depth
  const cells = new Map(), key = (c, r) => c + "," + r, q = [[HOME[0], HOME[1]]];
  cells.set(key(...HOME), { c: HOME[0], r: HOME[1], d: 0, up: null });
  while (q.length) {
    const [c, r] = q.shift(), me = cells.get(key(c, r));
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(c + dc, r + dr);
      if (isPath(c + dc, r + dr) && !cells.has(k)) { cells.set(k, { c: c + dc, r: r + dr, d: me.d + 1, up: me }); q.push([c + dc, r + dr]); }
    }
  }
  // the route's segments lie on the bed, under everything standing on it
  const lines = mk("g", {}, g);
  for (const m of cells.values()) if (m.up) {
    m.line = mk("path", { class: "nf hi" }, lines);
    m.t = tween(0); m.drawn = 0;
  }

  const items = runs().map(([c0, r0, c1, r1]) => ({ kind: "hedge", x0: c0, y0: r0, x1: c1 + 1, y1: r1 + 1 }));
  for (const m of cells.values()) {
    const it = { x0: m.c, y0: m.r, x1: m.c + 1, y1: m.r + 1, m };
    if (m.d === 0) items.push({ ...it, kind: "hog" });
    else if (!EATEN.includes(key(m.c, m.r))) items.push({ ...it, kind: "berry" });
  }
  const ring = circ(BR, 28), foot = circ(BR * 0.72, 28), crease = circ(BR * 0.45, 14), berries = [];
  for (const it of order(items)) {
    if (it.kind === "hedge") {
      const [r, i] = rings(it.x0 * CELL + IN, it.y0 * CELL + IN, it.x1 * CELL - IN, it.y1 * CELL - IN, 5, 1.6);
      put(solid(g), prism(P, front, r, i, 0, HH));
    } else if (it.kind === "berry") {
      const el = solid(g), stem = mk("path", { class: "nf lo" }, el.g);
      berries.push(it.m.berry = { m: it.m, el, stem, xy: mid(it.m.c, it.m.r), z: tween(0), drawn: NaN });
    } else hog(...mid(it.m.c, it.m.r));
  }

  /** The hedgehog, facing the viewer along +y: the domed body and its spines, then the snout in front, an eye, a nose. */
  function hog(x, y) {
    const foot = rrect(x - 6.5, y - 8, x + 6.5, y + 6.5, 6, 5), waist = rrect(x - 5.6, y - 7, x + 5.6, y + 5, 5.2, 5);
    const top = rrect(x - 3.2, y - 4.5, x + 3.2, y + 1.5, 3, 5), inner = rrect(x - 2.2, y - 3.5, x + 2.2, y + 0.5, 2, 5);
    const b = solid(g);
    put(b, { sil: poly(hull(ringAt(P, foot, 0).concat(ringAt(P, waist, 6), ringAt(P, top, 9.5)))), crease: open(ringAt(P, inner.concat([inner[0]]), 9.5)) });
    // spines: short strokes out of the back and flanks of the dome
    mk("path", { class: "nf", d: [-150, -120, -90, -60, -30, 0, 30].map((deg) => {
      const t = (deg * Math.PI) / 180, u = Math.sin(t), v = -Math.cos(t);
      return seg(P(x + u * 4.6, y - 1.5 + v * 5.2, 7.8), P(x + u * 7.4, y - 1.5 + v * 8.6, 9.6));
    }).join("") }, b.g);
    const sf = rrect(x - 3.4, y + 1, x + 3.4, y + 6, 2.4, 3), st = rrect(x - 1, y + 10.4, x + 1, y + 12.4, 0.9, 3);
    const h = solid(g);
    put(h, { sil: poly(hull(ringAt(P, sf, 2).concat(ringAt(P, sf, 7.6), ringAt(P, st, 3.4), ringAt(P, st, 5.2)))), crease: "" });
    place(flatDot(h.g, C, 0.8, "dot m"), P(x + 2.6, y + 6.4, 6.6));
    place(flatDot(h.g, C, 0.8, "dot m"), P(x, y + 12.6, 4.3));
  }

  function drawBerry(b, z) {
    if (z === b.drawn) return;
    b.drawn = z;
    const [x, y] = b.xy;
    put(b.el, { sil: poly(hull(ringAt(P, at(foot, x, y), z).concat(ringAt(P, at(ring, x, y), z + BH / 2), ringAt(P, at(foot, x, y), z + BH)))), crease: open(ringAt(P, at(crease, x, y), z + BH)) + "Z" });
    b.stem.setAttribute("d", seg(P(x, y, z + BH), P(x + 0.6, y - 0.4, z + BH + 1.8)));
  }
  function drawLine(m, t) {
    if (t === m.drawn) return;
    m.drawn = t;
    const a = mid(m.up.c, m.up.r), b = mid(m.c, m.r);
    m.line.setAttribute("d", t <= 0.001 ? "" : open([P(a[0], a[1], 0), P(lerp(a[0], b[0], t), lerp(a[1], b[1], t), 0)]));
  }

  const L = register(stage, (_dt, now) => {
    let mv = false;
    for (const b of berries) { drawBerry(b, tval(b.z, now)); if (!tdone(b.z, now)) mv = true; }
    for (const m of cells.values()) if (m.up) { drawLine(m, tval(m.t, now)); if (!tdone(m.t, now)) mv = true; }
    return mv;
  });
  bag.add(L.unregister);

  /** The path cell the pointer sees: its ray marched down through the resting hedges; a hedge in the way holds the pick. */
  function hit([sx, sy]) {
    for (const z of [HH, HH * 0.66, HH * 0.33, 0]) {
      const [wx, wy] = unproj(C, sx, sy, z), c = Math.floor(wx / CELL), r = Math.floor(wy / CELL);
      if (isHedge(c, r)) return undefined;
      if (z === 0) return cells.get(key(c, r)) || null;
    }
  }

  let act;
  /** Lights the route from the hedgehog to cell a (null: the rest route), its berries lifting along it. */
  function setActive(a) {
    if (a === undefined || a === act) return;
    act = a;
    const now = performance.now(), to = a || cells.get(key(...REST)), on = new Set();
    for (let m = to; m; m = m.up) on.add(m);
    let n = 0;
    for (const m of cells.values()) {
      const lit = on.has(m);
      if (m.up) tset(m.t, lit ? 1 : 0, now, lit ? (m.d - 1) * stag : 0);
      if (m.berry) { tset(m.berry.z, lit ? LIFT : 0, now, lit ? m.d * stag : 0); if (lit) n++; }
    }
    read.textContent = !a ? "rest" : n === 1 ? "1 berry" : `${n} berries`;
    L.wake();
  }
  setActive(null);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(null) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { stag = v; },
    destroy: bag.dispose,
  };
}

hairline({
  name: "maze",
  means: "A hedge maze with a hedgehog at its crossroads: the pointer over a path lights the hedgehog's way there, and the berries on it lift.",
  rules: [1, 2, 4, 5, 6],
  range: [0, 45, 90],
  tour: [[176, 129], [247, 141], [294, 164], null],
  mount,
});
