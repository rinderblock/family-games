/**
 * Cribbage: a long rounded pegboard with two tracks of holes in groups of five,
 * and one player's two pegs standing in the near track. The pointer's place
 * along the board is where the lead peg wants to be: it follows on a spring,
 * rising out between holes and dropping into each, and never passes behind
 * the trailing peg or off the end of the track. The hole it is making for is
 * bright. The slider is how high the peg hops between holes.
 *
 * The pattern: a continuous position. One spring, a clamp at both ends, and a
 * hit test on the board's top plane, which never moves.
 */
const {
  Cam, circ, clamp, facing, fit, lerp, prism, proj, rings, unproj, spring, stepS,
  flatDot, mk, place, pointer, put, register, disposer, solid,
} = HL;

const N = 30, SPC = 4.4, GAP = 4.6, HX0 = 9, BL = HX0 * 2 + (N - 1) * SPC + 5 * GAP, BW = 36, BH = 7;
const TY = [12, 24], TRAIL = 9, REST = 17, SR = 1.8, HR = 2.7, SH = 13, HH = 3.4;

/** The x of hole k, groups of five set apart; fractional k lies between holes. */
const hx0 = (k) => HX0 + k * SPC + Math.floor(k / 5) * GAP;
const hx = (s) => { const k = clamp(Math.floor(s), 0, N - 2); return lerp(hx0(k), hx0(k + 1), s - k); };
/** The continuous hole position over board x: the inverse of hx. */
function sAt(x) {
  if (x <= hx0(0)) return 0;
  for (let k = 0; k < N - 1; k++) if (x <= hx0(k + 1)) return k + (x - hx0(k)) / (hx0(k + 1) - hx0(k));
  return N - 1;
}
const at = (ring, x, y) => ring.map((q) => ({ ...q, u: q.u + x, v: q.v + y }));

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let lift = value;
  const C = Cam(45, 0.5, 2.3);
  fit(C, [[0, 0, 0], [BL, BW, 0], [BL, 0, 0], [0, BW, 0], [hx0(N - 1), TY[1], BH + SH + HH + 8], [hx0(TRAIL), TY[1], BH + SH + HH]], 200, 168);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [br, bi] = rings(0, 0, BL, BW, 9, 2);
  put(solid(g), prism(P, front, br, bi, 0, BH));
  // the seam down the middle, between the two players' tracks
  mk("path", { d: "M" + P(hx0(0) - 3, BW / 2, BH) + "L" + P(hx0(N - 1) + 3, BW / 2, BH), class: "nf lo" }, g);
  const holes = TY.map((y) => Array.from({ length: N }, (_, k) => {
    const el = flatDot(g, C, 0.95, "dot off");
    place(el, P(hx0(k), y, BH));
    return el;
  }));

  /** A peg: a slim shaft with a wider head, standing in the near track. */
  const shaft = [circ(SR, 24), circ(SR - 0.5, 24)], head = [circ(HR, 28), circ(HR - 0.7, 28)];
  function peg() { return { s: solid(g), h: solid(g) }; }
  function drawPeg(pg, x, z) {
    put(pg.s, prism(P, front, at(shaft[0], x, TY[1]), at(shaft[1], x, TY[1]), z, z + SH));
    put(pg.h, prism(P, front, at(head[0], x, TY[1]), at(head[1], x, TY[1]), z + SH, z + SH + HH));
  }
  drawPeg(peg(), hx0(TRAIL), BH);
  const lead = peg(), sp = spring(REST);
  [lead.s.sil, lead.h.sil].forEach((el) => el.classList.add("hi"));
  let drawn = NaN, lit = null;

  function draw() {
    if (sp.x === drawn) return;
    drawn = sp.x;
    const f = sp.x - Math.floor(sp.x);
    drawPeg(lead, hx(sp.x), BH + lift * Math.sin(Math.PI * f));
    // the hole it is making for: read from the spring's target, never from where the peg is now
    const want = holes[1][Math.round(sp.t)];
    if (want !== lit) { if (lit) lit.setAttribute("class", "dot off"); want.setAttribute("class", "dot"); lit = want; }
  }

  const B = register(stage, (dt) => { const m = stepS(sp, dt); draw(); return m; });
  bag.add(B.unregister);

  function aim(t) {
    sp.t = t ?? REST;
    read.textContent = t == null ? "rest" : `hole ${Math.round(t) + 1}`;
    B.wake();
  }

  bag.add(pointer(stage, {
    move: (p) => {
      const [x, y] = unproj(C, p[0], p[1], BH);
      if (x < -6 || x > BL + 6 || y < -8 || y > BW + 8) return aim(null);
      aim(clamp(sAt(x), TRAIL + 1, N - 1));
    },
    leave: () => aim(null),
  }));
  read.textContent = "rest";
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { lift = v; drawn = NaN; B.wake(); draw(); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "cribbage",
  means: "A cribbage pegboard: the lead peg hops along its track to where the pointer is, never behind the trailing peg.",
  rules: [1, 3, 5, 8],
  range: [2, 5, 8],
  tour: [[161, 145], [289, 208], [226, 177], null],
  mount,
});
