/**
 * Sudoku: a square board of nine boxes, each a shallow tile ruled into a
 * 3 × 3 of cells, a few of them holding a given. The box under the pointer
 * rises and takes the bright edge; its neighbours rise a little, less the
 * farther they are, staggered out from it. At rest the tiles stand at uneven
 * heights and one box is raised and bright. The slider is the stagger, in ms.
 *
 * The pattern: discrete items (Riffle) on a grid. Tweens, a stagger by
 * distance, and a hit test on each box's resting body.
 */
const {
  Cam, clamp, facing, fit, prism, proj, rings, unproj, seg,
  tween, tset, tval, tdone, flatDot, mk, place, pointer, put, register, disposer, solid,
} = HL;

const BOX = 38, GAP = 3, CELL = BOX / 3, EXT = 3 * BOX + 2 * GAP, PAD = 6, PB = 6, IN = 2.4;
const LIFT = 15, NEAR = [0, 5, 1.5];
/** Rest heights, row by row: uneven, with box 2·3 raised. */
const H0 = [[3, 4.5, 2.5], [4, 3, 9], [2, 3.5, 5]];
const REST = [1, 2];
/** Each box's givens, as cell indices 0 to 8, read row by row. */
const GIVEN = [[0, 4, 8], [1, 5], [2, 3, 7], [0, 6], [4], [1, 2, 8], [3, 5], [0, 7, 8], [2, 6]];

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 1.9);
  fit(C, [[-PAD, -PAD, -PB], [EXT + PAD, EXT + PAD, -PB], [EXT + PAD, -PAD, -PB], [-PAD, EXT + PAD, -PB], [0, 0, LIFT + 4]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [pr, pi] = rings(-PAD, -PAD, EXT + PAD, EXT + PAD, 9, 2.2);
  put(solid(g), prism(P, front, pr, pi, -PB, 0));

  // diagonal by diagonal from the far corner: back to front
  const boxes = [];
  for (let s = 0; s <= 4; s++) for (let r = 0; r < 3; r++) {
    const c = s - r;
    if (c < 0 || c > 2) continue;
    const x0 = c * (BOX + GAP), y0 = r * (BOX + GAP);
    const [ring, inner] = rings(x0, y0, x0 + BOX, y0 + BOX, 4, 1.4);
    const el = solid(g), lines = mk("path", { class: "nf lo" }, el.g);
    const dots = GIVEN[r * 3 + c].map((k) => ({ k, el: flatDot(el.g, C, 1.7, "dot m") }));
    boxes.push({ r, c, x0, y0, ring, inner, el, lines, dots, h0: H0[r][c], z: tween(H0[r][c]), drawn: NaN });
  }

  function draw(b, h) {
    if (h === b.drawn) return;
    b.drawn = h;
    put(b.el, prism(P, front, b.ring, b.inner, 0, h));
    const { x0, y0 } = b;
    let d = "";
    for (const t of [CELL, 2 * CELL]) {
      d += seg(P(x0 + t, y0 + IN, h), P(x0 + t, y0 + BOX - IN, h));
      d += seg(P(x0 + IN, y0 + t, h), P(x0 + BOX - IN, y0 + t, h));
    }
    b.lines.setAttribute("d", d);
    for (const q of b.dots) place(q.el, P(x0 + ((q.k % 3) + 0.5) * CELL, y0 + (Math.floor(q.k / 3) + 0.5) * CELL, h));
  }

  const L = register(stage, (_dt, now) => {
    let m = false;
    for (const b of boxes) { draw(b, tval(b.z, now)); if (!tdone(b.z, now)) m = true; }
    return m;
  });
  bag.add(L.unregister);

  /** The box whose resting body holds the point: sought at its foot, middle and top. */
  function hit([sx, sy]) {
    let best = null, bd = BOX / 2 + GAP / 2;
    for (const b of boxes) for (const z of [0, b.h0 / 2, b.h0]) {
      const [wx, wy] = unproj(C, sx, sy, z);
      const m = Math.max(Math.abs(wx - b.x0 - BOX / 2), Math.abs(wy - b.y0 - BOX / 2));
      if (m < bd) { bd = m; best = b; }
    }
    return best;
  }

  let act;
  /** Raises box a (null lets go): the stagger spreads out from it. */
  function setActive(a) {
    if (a === act) return;
    act = a;
    const now = performance.now(), f = a || boxes.find((b) => b.r === REST[0] && b.c === REST[1]);
    for (const b of boxes) {
      const d = Math.max(Math.abs(b.r - f.r), Math.abs(b.c - f.c));
      tset(b.z, a ? (b === a ? LIFT : clamp(b.h0 + NEAR[d], 0, LIFT - 4)) : b.h0, now, Math.hypot(b.r - f.r, b.c - f.c) * stag);
      b.el.sil.classList.toggle("hi", b === f);
    }
    read.textContent = a ? `box ${a.r + 1}·${a.c + 1}` : "rest";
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
  name: "sudoku",
  means: "A board of nine boxes: the one under the pointer rises, and its neighbours follow it up a little, less the farther they are.",
  rules: [1, 2, 4, 5],
  range: [0, 40, 80],
  tour: [[90, 169], [200, 110], [200, 220], null],
  mount,
});
