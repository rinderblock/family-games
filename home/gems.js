/**
 * Gems: a tray holding a 4 × 4 of cut gems, four kinds told apart by their
 * cut (round, square, hexagon, triangle), each a low tapered stone with a flat
 * table. The gem under the pointer lifts and takes the bright edge; the gems
 * of its kind in its row and column lift a little less, staggered out from
 * it, a match lighting up. At rest three of a kind sit raised in a row. The
 * slider is the stagger, in ms.
 *
 * The pattern: discrete items (Riffle) on a grid. Tweens, a stagger by
 * distance, and a hit test on each gem's resting body.
 */
const {
  Cam, facing, fit, fillet, hull, open, poly, prism, proj, rings, ringAt, unproj, seg,
  tween, tset, tval, tdone, mk, pointer, put, register, disposer, solid,
} = HL;

const N = 4, CELL = 30, EXT = N * CELL, PAD = 6, PB = 6, GH = 9, LIFT = 13, MATCH = 7, TRIO = 6;
/** Kinds, row by row; row 3 holds a trio at rest. */
const KIND = [[0, 1, 3, 2], [2, 3, 1, 0], [1, 1, 1, 3], [3, 0, 2, 1]];
const TRIO_ROW = 2, TRIO_COLS = [0, 1, 2], REST = [2, 1];
/** Each kind's cut: sides (0 is round), turn in degrees, foot radius, corner radius. */
const CUT = [
  { n: 0, a: 0, r: 12, f: 0 },
  { n: 4, a: 0, r: 14, f: 2 },
  { n: 6, a: 0, r: 13.2, f: 1.6 },
  { n: 3, a: 90, r: 14.5, f: 2.2 },
];

/** A cut's outline at radius r around (cx, cy), as ring samples with outward normals, and its corners. */
function outline({ n, a, f }, r, cx, cy) {
  const k = n || 20, base = [];
  for (let i = 0; i < k; i++) { const t = ((a + (360 * i) / k) * Math.PI) / 180; base.push([r * Math.cos(t), r * Math.sin(t)]); }
  const pts = n ? fillet(base, base.map(() => f * (r / 12)), 3) : base;
  const ring = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length], o = pts[(i + pts.length - 1) % pts.length];
    const nu = q[1] - o[1], nv = o[0] - q[0], l = Math.hypot(nu, nv);
    return { u: cx + p[0], v: cy + p[1], nu: nu / l, nv: nv / l };
  });
  return { ring, corners: n ? base.map(([u, v]) => ({ u: cx + u, v: cy + v, nu: u / r, nv: v / r })) : [] };
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 1.98);
  fit(C, [[-PAD, -PAD, -PB], [EXT + PAD, EXT + PAD, -PB], [EXT + PAD, -PAD, -PB], [-PAD, EXT + PAD, -PB], [CELL / 2, CELL / 2, GH + LIFT + 2]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [pr, pi] = rings(-PAD, -PAD, EXT + PAD, EXT + PAD, 9, 2.2);
  put(solid(g), prism(P, front, pr, pi, -PB, 0));
  // the tray's well: a lip a little inside the rim
  const [, well] = rings(-PAD, -PAD, EXT + PAD, EXT + PAD, 9, 4.4);
  mk("path", { d: poly(ringAt(P, well, 0)), class: "nf lo" }, g);

  const gems = [];
  for (let s = 0; s <= 2 * (N - 1); s++) for (let r = 0; r < N; r++) {
    const c = s - r;
    if (c < 0 || c >= N) continue;
    const kind = KIND[r][c], cut = CUT[kind], cx = (c + 0.5) * CELL, cy = (r + 0.5) * CELL;
    const foot = outline(cut, cut.r, cx, cy), top = outline(cut, cut.r * 0.6, cx, cy);
    const h0 = r === TRIO_ROW && TRIO_COLS.includes(c) ? TRIO : 0;
    const el = solid(g), facets = mk("path", { class: "nf lo" }, el.g);
    gems.push({ r, c, kind, cx, cy, foot, top, h0, el, facets, z: tween(h0), drawn: NaN });
  }

  function draw(m, z) {
    if (z === m.drawn) return;
    m.drawn = z;
    const sil = poly(hull(ringAt(P, m.foot.ring, z).concat(ringAt(P, m.top.ring, z + GH))));
    put(m.el, { sil, crease: open(ringAt(P, m.top.ring.concat([m.top.ring[0]]), z + GH)) });
    // the facet edges that face the viewer, from the table's corners down to the girdle's
    m.facets.setAttribute("d", m.top.corners.map((t, i) => {
      const b = m.foot.corners[i];
      return front(b) ? seg(P(t.u, t.v, z + GH), P(b.u, b.v, z)) : "";
    }).join(""));
  }

  const L = register(stage, (_dt, now) => {
    let mv = false;
    for (const m of gems) { draw(m, tval(m.z, now)); if (!tdone(m.z, now)) mv = true; }
    return mv;
  });
  bag.add(L.unregister);

  /** The gem whose resting body holds the point, sought at its foot, middle and table. */
  function hit([sx, sy]) {
    let best = null, bd = CELL / 2;
    for (const m of gems) for (const z of [m.h0, m.h0 + GH / 2, m.h0 + GH]) {
      const [wx, wy] = unproj(C, sx, sy, z), d = Math.max(Math.abs(wx - m.cx), Math.abs(wy - m.cy));
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  let act;
  /** Lifts gem a (null lets go), and the gems of its kind in its row and column. */
  function setActive(a) {
    if (a === act) return;
    act = a;
    const now = performance.now(), f = a || gems.find((m) => m.r === REST[0] && m.c === REST[1]);
    for (const m of gems) {
      const line = m.r === f.r || m.c === f.c;
      const to = !a ? m.h0 : m === a ? LIFT : line && m.kind === a.kind ? MATCH : 0;
      tset(m.z, to, now, (Math.abs(m.r - f.r) + Math.abs(m.c - f.c)) * stag);
      m.el.sil.classList.toggle("hi", m === f);
    }
    read.textContent = a ? `r${a.r + 1} c${a.c + 1}` : "rest";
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
  name: "gems",
  means: "A tray of cut gems: the one under the pointer lifts, and the gems of its kind in its row and column rise with it.",
  rules: [1, 2, 4, 5, 10],
  range: [0, 40, 80],
  tour: [[158, 141], [242, 151], [200, 214], null],
  mount,
});
