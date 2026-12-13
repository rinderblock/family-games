/**
 * Tiến Lên: a hand of six cards lying fanned on the table. The pointer picks a
 * card, and it and its neighbours slide forward out of the hand together, a
 * straight being played, staggered outwards from the card picked. Each card
 * carries its rank as a column of dots in its corner, so the run reads as
 * consecutive. At rest one card is nudged forward and bright. The slider is
 * the length of the run, in cards.
 *
 * The pattern: discrete items. Tweens, a stagger by distance, and a hit test on
 * the resting fan (the angle and radius from its pivot on the ground), so a
 * card sliding out from under the pointer cannot flip the choice.
 */
const {
  Cam, clamp, facing, fit, prism, proj, rad, rrect, unproj,
  tset, tval, tdone, tween, flatDot, mk, place, pointer, put, register, disposer, solid,
} = HL;

const N = 6, W = 30, H = 42, R = 3.6, B = 1.4, TK = 1.3;
const RC = 46, SP = 15, MID = -102, PUSH = 14, NUDGE = 7, REST_A = 3, STAG = 45;

/** Card i's angle on the ground, in radians: the fan opens away from the viewer. */
const ang = (i) => rad(MID + (i - (N - 1) / 2) * SP);

/** A card-local ring (u across, v along the radius) turned to angle a and pushed out to radius r. */
function lay(ring, a, r) {
  const er = [Math.cos(a), Math.sin(a)], et = [-er[1], er[0]];
  return ring.map((q) => ({
    u: (r + q.v) * er[0] + q.u * et[0], v: (r + q.v) * er[1] + q.u * et[1],
    nu: q.nv * er[0] + q.nu * et[0], nv: q.nv * er[1] + q.nu * et[1],
  }));
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let L = Math.round(value), act = -2;

  const outer = rrect(-W / 2, -H / 2, W / 2, H / 2, R), inner = rrect(-W / 2 + B, -H / 2 + B, W / 2 - B, H / 2 - B, R - B);
  // fitted to the fan with every card pushed out, so a played run never leaves the frame
  const C = Cam(45, 0.5, 3.7), pts = [];
  for (let i = 0; i < N; i++) for (const r of [RC, RC + PUSH]) for (const q of lay(outer, ang(i), r)) pts.push([q.u, q.v, 0], [q.u, q.v, N * TK]);
  fit(C, pts, 200, 160);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg), cards = [];
  for (let i = 0; i < N; i++) {
    const el = solid(g), pips = [];
    // its rank, as a column of dots in the corner that stays uncovered: the hand runs 1 to 6
    for (let k = 0; k <= i; k++) pips.push(flatDot(el.g, C, 0.75, "dot off"));
    const p = tween(i === REST_A ? NUDGE : 0);
    cards.push({ el, pips, p, drawn: NaN });
  }

  function draw(i, push) {
    const cd = cards[i];
    if (push === cd.drawn) return;
    cd.drawn = push;
    const a = ang(i), z0 = i * TK, r = RC + push;
    put(cd.el, prism(P, front, lay(outer, a, r), lay(inner, a, r), z0, z0 + TK));
    const col = lay(cd.pips.map((_, k) => ({ u: -W / 2 + 4.2, v: H / 2 - 4.6 - k * 2.6, nu: 0, nv: 0 })), a, r);
    cd.pips.forEach((el, k) => place(el, P(col[k].u, col[k].v, z0 + TK)));
  }

  const Bk = register(stage, (_dt, now) => {
    let moving = false;
    cards.forEach((cd, i) => { draw(i, tval(cd.p, now)); if (!tdone(cd.p, now)) moving = true; });
    return moving;
  });
  bag.add(Bk.unregister);

  /** The card whose uncovered strip of the RESTING fan holds the point; -1 off the hand. */
  function hit([sx, sy]) {
    const [x, y] = unproj(C, sx, sy, (N * TK) / 2), r = Math.hypot(x, y);
    if (r < RC - H / 2 + 4 || r > RC + H / 2 + PUSH) return -1;
    let d = Math.atan2(y, x) - ang(0);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const half = W / 2 / r, s = (d + half) / rad(SP);
    if (s < 0 || d > ang(N - 1) - ang(0) + half) return -1;
    return clamp(Math.floor(s), 0, N - 1);
  }

  /** Plays the run around card a, or puts the hand back to rest (-1). The stagger spreads from the card picked or let go. */
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act >= 0 ? act : REST_A;
    act = a;
    const s0 = clamp(a - Math.floor((L - 1) / 2), 0, N - L);
    cards.forEach((cd, i) => {
      const inRun = a >= 0 && i >= s0 && i < s0 + L, me = a < 0 ? i === REST_A : i === a;
      tset(cd.p, inRun ? PUSH : a < 0 && me ? NUDGE : 0, now, Math.abs(i - from) * STAG);
      cd.el.sil.classList.toggle("hi", me);
      cd.pips.forEach((el) => el.setAttribute("class", me ? "dot m" : "dot off"));
    });
    read.textContent = a < 0 ? "rest" : `${L} cards`;
    Bk.wake();
  }

  setActive(-1);
  read.textContent = "rest";
  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { L = Math.round(v); const a = act; act = -2; setActive(a); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "tienlen",
  means: "A hand of cards fanned on the table: the pointer plays a straight, sliding a run of neighbours forward out of the hand.",
  rules: [1, 2, 5, 10],
  range: [3, 4, 5],
  tour: [[117, 126], [268, 197], [215, 145], null],
  mount,
});
