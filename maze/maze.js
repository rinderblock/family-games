/* Hedge Maze: UI-free core (MazeCore: PRNG, level generation + validation, step) at the top, UI below. */
var MazeCore = (function () {
  'use strict';
  var DX = [0, -1, 0, 1], DY = [-1, 0, 1, 0], OPP = [2, 3, 0, 1]; // 0 up, 1 left, 2 down, 3 right
  var WALL = 0, PATH = 1, DEN = 2, DOOR = 3;
  var NONE = 0, BERRY = 1, ACORN = 2;
  var LEVELS = 100;

  /* ---------- seeded PRNG (mulberry32) ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(n, k) {
    var h = Math.imul((n | 0) ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul((k | 0) + 1, 0xC2B2AE35);
    h ^= h >>> 13; h = Math.imul(h, 0x27D4EB2F);
    return (h ^ (h >>> 16)) >>> 0;
  }

  /* ---------- difficulty curve ---------- */
  function params(n) {
    n = Math.max(1, Math.min(LEVELS, n | 0));
    var cw = n <= 4 ? 5 : n <= 20 ? 7 : n <= 50 ? 9 : 11;                 // cells across (odd: a centre column)
    var ch = cw === 5 ? 5 : cw === 7 ? (n <= 10 ? 6 : 7) : cw === 9 ? (n <= 35 ? 8 : 9) : (n <= 75 ? 10 : 11);
    var hog = 5 + (n - 1) / 99;                                            // tiles per second
    var ratio = n <= 80 ? 0.55 + 0.40 * (n - 1) / 79 : 0.95 + 0.09 * (n - 80) / 20; // fox / hedgehog speed
    return {
      n: n, cw: cw, ch: ch,
      foxes: n <= 6 ? 1 : n <= 15 ? 2 : n <= 32 ? 3 : 4,
      hogSpeed: hog, ratio: ratio, foxSpeed: hog * ratio,
      sleep: Math.max(3, 8 - 5 * (n - 1) / 99),                            // seconds foxes stay asleep
      acorns: n <= 20 ? 4 : n <= 50 ? 3 : 2,
      first: n <= 10 ? 3 : 1.5,                                            // first fox leaves the den after
      interval: Math.max(2, 7 - 5 * (n - 1) / 60),                         // then one more every
      loops: 0.2 - 0.1 * (n - 1) / 99,                                     // extra openings (more = roomier)
      tunnel: n % 10 === 0                                                 // every 10th level: a tunnel through the hedge
    };
  }

  /* ---------- level generation ---------- */
  function genOnce(n, k) {
    var P = params(n), cw = P.cw, ch = P.ch, W = 2 * cw + 1, H = 2 * ch + 1;
    var mid = (cw - 1) / 2, jm = (ch - 1) >> 1, cx = 2 * mid + 1, cy = 2 * jm + 1;
    var R = rng(hash(n, k));
    var g = new Uint8Array(W * H);
    function isDen(i, j) { return j === jm && i >= mid - 1 && i <= mid + 1; }
    function inCells(i, j) { return i >= 0 && j >= 0 && i < cw && j < ch; }
    function set(x, y, v) { g[y * W + x] = v; }
    function get(x, y) { return g[y * W + x]; }
    function openWall(x, y) { set(x, y, PATH); set(W - 1 - x, y, PATH); }
    var i, j, d;
    for (j = 0; j < ch; j++) for (i = 0; i < cw; i++) if (!isDen(i, j)) set(2 * i + 1, 2 * j + 1, PATH);

    // spanning tree on the left half (centre column included), mirrored to the right
    var seen = new Uint8Array(cw * ch), stack = [[mid, jm + 1]];
    seen[(jm + 1) * cw + mid] = 1;
    while (stack.length) {
      var cur = stack[stack.length - 1], opts = [];
      for (d = 0; d < 4; d++) {
        var ni = cur[0] + DX[d], nj = cur[1] + DY[d];
        if (inCells(ni, nj) && ni <= mid && !isDen(ni, nj) && !seen[nj * cw + ni]) opts.push(d);
      }
      if (!opts.length) { stack.pop(); continue; }
      d = opts[Math.floor(R() * opts.length)];
      var ti = cur[0] + DX[d], tj = cur[1] + DY[d];
      openWall(cur[0] + ti + 1, cur[1] + tj + 1);
      seen[tj * cw + ti] = 1;
      stack.push([ti, tj]);
    }
    // a few extra openings for loops
    for (j = 0; j < ch; j++) for (i = 0; i <= mid; i++) {
      if (isDen(i, j)) continue;
      for (d = 2; d < 4; d++) { // down and right only, so each wall is visited once
        var ai = i + DX[d], aj = j + DY[d];
        if (!inCells(ai, aj) || isDen(ai, aj) || ai > mid + 1) continue;
        var wx = i + ai + 1, wy = j + aj + 1;
        if (get(wx, wy) === WALL && R() < P.loops) openWall(wx, wy);
      }
    }
    // braid: no dead ends (each cell gets at least two open sides)
    function deg(x, y) {
      var c = 0;
      for (var e = 0; e < 4; e++) { var nx = x + DX[e], ny = y + DY[e]; if (nx >= 0 && ny >= 0 && nx < W && ny < H && get(nx, ny) === PATH) c++; }
      return c;
    }
    var changed = true, guard = 0;
    while (changed && guard++ < 50) {
      changed = false;
      for (j = 0; j < ch; j++) for (i = 0; i <= mid; i++) {
        if (isDen(i, j)) continue;
        var x = 2 * i + 1, y = 2 * j + 1;
        if (deg(x, y) >= 2) continue;
        var cand = [], pref = [];
        for (d = 0; d < 4; d++) {
          var bi = i + DX[d], bj = j + DY[d];
          if (!inCells(bi, bj) || isDen(bi, bj)) continue;
          if (get(x + DX[d], y + DY[d]) !== WALL) continue;
          cand.push(d);
          if (deg(2 * bi + 1, 2 * bj + 1) < 2) pref.push(d);
        }
        var pick = pref.length ? pref : cand;
        if (!pick.length) continue;
        d = pick[Math.floor(R() * pick.length)];
        openWall(x + DX[d], y + DY[d]);
        changed = true;
      }
    }
    // den in the middle, door on top
    for (var x2 = cx - 2; x2 <= cx + 2; x2++) set(x2, cy, DEN);
    set(cx, cy - 1, DOOR);
    if (P.tunnel) { set(0, cy, PATH); set(W - 1, cy, PATH); }

    var start = { x: cx, y: cy + 2 };
    var items = new Uint8Array(W * H), berries = 0;
    for (var t = 0; t < W * H; t++) if (g[t] === PATH) { items[t] = BERRY; berries++; }
    items[start.y * W + start.x] = NONE; berries--;
    var spots = P.acorns === 4 ? [[1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2]]
      : P.acorns === 3 ? [[1, H - 2], [W - 2, H - 2], [cx, 1]] : [[1, 1], [W - 2, 1]];
    spots.forEach(function (p) { var q = p[1] * W + p[0]; if (items[q] === BERRY) { items[q] = ACORN; berries--; } });
    return {
      n: n, k: k, P: P, W: W, H: H, g: g, items: items, berries: berries, start: start,
      den: { x: cx, y: cy }, door: { x: cx, y: cy - 1 }, exit: { x: cx, y: cy - 2 }
    };
  }

  function nb(L, x, y, d) { return { x: (x + DX[d] + L.W) % L.W, y: (y + DY[d] + L.H) % L.H }; }
  function tile(L, x, y) { return L.g[y * L.W + x]; }

  function bfs(L, sx, sy, ok) {
    var seen = new Uint8Array(L.W * L.H), q = [sx, sy], h = 0;
    seen[sy * L.W + sx] = 1;
    while (h < q.length) {
      var x = q[h++], y = q[h++];
      for (var d = 0; d < 4; d++) {
        var p = nb(L, x, y, d), id = p.y * L.W + p.x;
        if (!seen[id] && ok(L.g[id])) { seen[id] = 1; q.push(p.x, p.y); }
      }
    }
    return seen;
  }

  function validate(L) {
    var W = L.W, H = L.H, x, y, res = { symmetric: true, deadEnds: 0, unreachable: 0, denConnected: false, berries: L.berries };
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      if (L.g[y * W + x] !== L.g[y * W + (W - 1 - x)] || L.items[y * W + x] !== L.items[y * W + (W - 1 - x)]) res.symmetric = false;
      if (L.g[y * W + x] === PATH) {
        var c = 0;
        for (var d = 0; d < 4; d++) { var p = nb(L, x, y, d); if (tile(L, p.x, p.y) === PATH) c++; }
        if (c < 2) res.deadEnds++;
      }
    }
    var seen = bfs(L, L.start.x, L.start.y, function (v) { return v === PATH; });
    for (var i = 0; i < W * H; i++) if (L.items[i] && !seen[i]) res.unreachable++;
    var fromDen = bfs(L, L.den.x, L.den.y, function (v) { return v !== WALL; });
    res.denConnected = !!fromDen[L.start.y * W + L.start.x];
    res.ok = res.symmetric && !res.deadEnds && !res.unreachable && res.denConnected && L.berries > 0;
    return res;
  }

  function genLevel(n) {
    var L;
    for (var k = 0; k < 20; k++) { L = genOnce(n, k); if (validate(L).ok) return L; }
    return L;
  }

  /* ---------- game state ---------- */
  function newGame(L) {
    var s = {
      L: L, P: L.P, items: new Uint8Array(L.items), left: L.berries,
      lives: 3, score: 0, phase: 'ready', phaseT: 0, time: 0,
      sleepT: 0, combo: 0, modeClock: 0, rng: rng(hash(L.n, 777)), events: [],
      hog: null, foxes: []
    };
    for (var i = 0; i < L.P.foxes; i++) s.foxes.push({ kind: i });
    resetActors(s);
    return s;
  }
  function resetActors(s) {
    var L = s.L, P = s.P;
    s.hog = { x: L.start.x, y: L.start.y, dir: -1, want: -1, face: 1, p: 0, rx: L.start.x, ry: L.start.y, moving: false };
    s.sleepT = 0; s.combo = 0; s.modeClock = 0;
    var k = s.foxes.length;
    s.foxes.forEach(function (f, i) {
      f.sx = L.den.x + (i - (k - 1) / 2);
      toDen(s, f, P.first + i * P.interval);
    });
  }
  function toDen(s, f, wait) {
    f.mode = 'den'; f.wait = wait; f.x = s.L.den.x; f.y = s.L.den.y; f.dir = 0; f.p = 0;
    f.rx = f.sx; f.ry = s.L.den.y; f.path = null;
  }
  function ev(s, type, data) { var e = data || {}; e.type = type; s.events.push(e); }

  function hogOpen(s, x, y, d) { var p = nb(s.L, x, y, d); return tile(s.L, p.x, p.y) === PATH; }

  function input(s, d) {
    if (d < 0 || d > 3) return;
    s.hog.want = d;
    if (s.phase === 'ready') { s.phase = 'play'; ev(s, 'start'); }
  }
  function tap(s) { if (s.phase === 'ready') { s.phase = 'play'; ev(s, 'start'); } }

  function eat(s) {
    var h = s.hog, id = h.y * s.L.W + h.x, it = s.items[id];
    if (!it) return;
    s.items[id] = NONE;
    if (it === BERRY) { s.score += 10; s.left--; ev(s, 'berry', { x: h.x, y: h.y }); }
    else {
      s.score += 50; s.sleepT = s.P.sleep; s.combo = 0;
      s.foxes.forEach(function (f) {
        if (f.mode !== 'run' && f.mode !== 'sleep') return;
        if (f.mode === 'run') { // turn round now, so they head the other way when they wake
          if (f.p > 0) { var q = nb(s.L, f.x, f.y, f.dir); f.x = q.x; f.y = q.y; f.p = 1 - f.p; }
          f.dir = OPP[f.dir];
        }
        f.mode = 'sleep';
      });
      ev(s, 'acorn', { x: h.x, y: h.y });
    }
  }

  function moveHog(s, dt) {
    var h = s.hog;
    if (h.dir < 0) {
      if (h.want >= 0 && hogOpen(s, h.x, h.y, h.want)) h.dir = h.want; else { h.moving = false; return; }
    }
    if (h.want >= 0 && h.want === OPP[h.dir]) { // reverse at once, mid-tile
      if (h.p > 0) { var q = nb(s.L, h.x, h.y, h.dir); h.x = q.x; h.y = q.y; h.p = 1 - h.p; }
      h.dir = h.want;
    }
    h.face = h.dir; h.moving = true;
    h.p += s.P.hogSpeed * dt;
    while (h.p >= 1) {
      h.p -= 1;
      var n = nb(s.L, h.x, h.y, h.dir); h.x = n.x; h.y = n.y;
      eat(s);
      if (h.want >= 0 && h.want !== h.dir && hogOpen(s, h.x, h.y, h.want)) h.dir = h.want; // buffered turn
      if (!hogOpen(s, h.x, h.y, h.dir)) { h.p = 0; h.dir = -1; h.moving = false; break; }
      h.face = h.dir;
    }
    h.rx = h.x + (h.dir >= 0 ? DX[h.dir] * h.p : 0);
    h.ry = h.y + (h.dir >= 0 ? DY[h.dir] * h.p : 0);
  }

  function scatter(s) { var t = s.modeClock; return t < 7 || (t >= 27 && t < 34) || (t >= 54 && t < 59); }
  function target(s, f) {
    var L = s.L, h = s.hog, sc = scatter(s);
    var corners = [{ x: L.W, y: -2 }, { x: -1, y: -2 }, null, { x: -1, y: L.H + 1 }];
    if (f.kind === 0) return sc ? corners[0] : { x: h.x, y: h.y };
    if (f.kind === 1) return sc ? corners[1] : { x: h.x + DX[h.face] * 4, y: h.y + DY[h.face] * 4 };
    if (f.kind === 2) return null; // wanderer
    var dx = h.x - f.x, dy = h.y - f.y;
    return sc || dx * dx + dy * dy <= 64 ? corners[3] : { x: h.x, y: h.y };
  }
  function choose(s, f) {
    var opts = [], d;
    for (d = 0; d < 4; d++) if (d !== OPP[f.dir] && hogOpen(s, f.x, f.y, d)) opts.push(d);
    if (!opts.length) return OPP[f.dir];
    if (opts.length === 1) return opts[0];
    var t = target(s, f);
    if (!t) return opts[Math.floor(s.rng() * opts.length)];
    var best = opts[0], bd = Infinity;
    opts.forEach(function (o) {
      var nx = f.x + DX[o], ny = f.y + DY[o], dd = (nx - t.x) * (nx - t.x) + (ny - t.y) * (ny - t.y);
      if (dd < bd) { bd = dd; best = o; }
    });
    return best;
  }

  function moveFox(s, f, dt) {
    var L = s.L;
    if (f.mode === 'den') {
      if (s.sleepT <= 0) f.wait -= dt;
      f.rx = f.sx; f.ry = L.den.y + Math.sin(s.time * 4 + f.kind) * 0.08;
      if (f.wait <= 0) { f.mode = 'exit'; f.path = [{ x: f.sx, y: L.den.y }, { x: L.den.x, y: L.den.y }, { x: L.exit.x, y: L.exit.y }]; f.pi = 1; f.ry = L.den.y; }
      return;
    }
    if (f.mode === 'exit') {
      var step = 3.5 * dt;
      while (step > 0 && f.pi < f.path.length) {
        var tg = f.path[f.pi], ddx = tg.x - f.rx, ddy = tg.y - f.ry, dist = Math.abs(ddx) + Math.abs(ddy);
        if (dist <= step) { f.rx = tg.x; f.ry = tg.y; step -= dist; f.pi++; }
        else { f.rx += Math.sign(ddx) * Math.min(step, Math.abs(ddx)); f.ry += Math.sign(ddy) * Math.min(step, Math.abs(ddy)); step = 0; }
      }
      if (f.pi >= f.path.length) {
        f.x = L.exit.x; f.y = L.exit.y; f.p = 0; f.dir = 0; f.dir = choose(s, f);
        f.mode = s.sleepT > 0 ? 'sleep' : 'run';
      }
      return;
    }
    if (f.mode === 'run') {
      f.p += s.P.foxSpeed * dt;
      while (f.p >= 1) {
        f.p -= 1;
        var n = nb(L, f.x, f.y, f.dir); f.x = n.x; f.y = n.y;
        f.dir = choose(s, f);
      }
    }
    f.rx = f.x + DX[f.dir] * f.p; f.ry = f.y + DY[f.dir] * f.p;
  }

  function near(s, f) {
    var W = s.L.W, dx = Math.abs(s.hog.rx - f.rx), dy = Math.abs(s.hog.ry - f.ry);
    dx = Math.min(dx, W - dx);
    return dx * dx + dy * dy < 0.36;
  }
  function collide(s) {
    for (var i = 0; i < s.foxes.length; i++) {
      var f = s.foxes[i];
      if ((f.mode !== 'run' && f.mode !== 'sleep') || !near(s, f)) continue;
      if (f.mode === 'sleep') {
        var pts = Math.min(1600, 200 * Math.pow(2, s.combo)); s.combo++; s.score += pts;
        ev(s, 'foxHome', { x: f.rx, y: f.ry, pts: pts, kind: f.kind });
        toDen(s, f, 3);
      } else {
        s.phase = 'dying'; s.phaseT = 1.4; ev(s, 'caught', { kind: f.kind });
        return;
      }
    }
  }

  // One fixed logic step (dt seconds, e.g. 1/60). Pushes events into s.events.
  function step(s, dt) {
    if (s.phase === 'dying') {
      s.phaseT -= dt;
      if (s.phaseT <= 0) {
        s.lives--;
        if (s.lives <= 0) { s.phase = 'lost'; ev(s, 'lost'); }
        else { resetActors(s); s.phase = 'ready'; ev(s, 'ready'); }
      }
      return;
    }
    if (s.phase !== 'play') return;
    s.time += dt;
    if (s.sleepT > 0) {
      s.sleepT -= dt;
      if (s.sleepT <= 0) {
        s.sleepT = 0;
        s.foxes.forEach(function (f) { if (f.mode === 'sleep') f.mode = 'run'; });
        ev(s, 'wake');
      }
    } else s.modeClock += dt;
    moveHog(s, dt);
    if (s.left <= 0) { s.phase = 'won'; ev(s, 'won', { lives: s.lives }); return; }
    collide(s);
    if (s.phase !== 'play') return;
    for (var i = 0; i < s.foxes.length; i++) moveFox(s, s.foxes[i], dt);
    collide(s);
  }

  function stars(lives) { return Math.max(1, Math.min(3, lives | 0)); }

  return {
    DX: DX, DY: DY, OPP: OPP, WALL: WALL, PATH: PATH, DEN: DEN, DOOR: DOOR, BERRY: BERRY, ACORN: ACORN, LEVELS: LEVELS,
    rng: rng, hash: hash, params: params, genOnce: genOnce, genLevel: genLevel, validate: validate,
    newGame: newGame, step: step, input: input, tap: tap, stars: stars
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = MazeCore;

/* ================= UI ================= */
if (typeof document !== 'undefined') (function () {
  'use strict';
  var C = MazeCore, SVGNS = 'http://www.w3.org/2000/svg', STEP = 1 / 60;
  var KEY_PROG = 'fg-maze-progress', KEY_SET = 'fg-maze-settings';
  function $(id) { return document.getElementById(id); }
  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }
  var hasMotion = typeof Motion !== 'undefined';

  var prog = load(KEY_PROG, null);
  if (!prog || typeof prog !== 'object' || typeof prog.stars !== 'object' || !prog.stars) prog = { done: 0, stars: {}, best: {} };
  prog.done = Math.max(0, Math.min(C.LEVELS, prog.done | 0));
  if (!prog.best || typeof prog.best !== 'object') prog.best = {};
  var settings = load(KEY_SET, null) || {};
  if (settings.sound === undefined) settings.sound = false;
  function saveProg() { store(KEY_PROG, prog); }

  var svg = $('maze'), stage = $('stage'), game = $('game');
  var L = null, s = null, cell = 20, acc = 0, last = 0;
  var layers = {}, itemEls = {}, hogEl = null, hogAnim = null, hogFace = null, foxEls = [];
  var wallPaths = [];

  /* ---------- sound (WebAudio, off by default, created on a gesture) ---------- */
  var actx = null, blip = 0;
  function tone(freq, dur, type, vol, delay) {
    if (!settings.sound) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      var t0 = actx.currentTime + (delay || 0), o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) { /* audio unavailable */ }
  }
  function sndBerry() { blip ^= 1; tone(blip ? 660 : 880, 0.05, 'sine', 0.04); }
  function sndAcorn() { tone(392, 0.12, 'triangle', 0.09); tone(523, 0.16, 'triangle', 0.08, 0.08); }
  function sndHome() { tone(784, 0.09, 'sine', 0.08); tone(1046, 0.14, 'sine', 0.07, 0.07); }
  function sndCaught() { tone(330, 0.18, 'triangle', 0.09); tone(247, 0.3, 'triangle', 0.08, 0.15); }
  function sndWin() { [523, 659, 784, 1046].forEach(function (f, k) { tone(f, 0.3, 'triangle', 0.09, k * 0.11); }); }

  /* ---------- drawings ---------- */
  function hogMarkup() {
    var pts = [], N = 11, ox = -0.05, oy = 0.05, rx = 0.36, ry = 0.27;
    for (var k = 0; k <= 2 * N; k++) {
      var a = (150 + 185 * k / (2 * N)) * Math.PI / 180, r = k % 2 ? 1.32 : 1;
      pts.push((ox + Math.cos(a) * rx * r).toFixed(3) + ' ' + (oy + Math.sin(a) * ry * r).toFixed(3));
    }
    var ns = ' vector-effect="non-scaling-stroke" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
    return '<path d="M' + pts.join(' L') + ' Q 0.32 0.34 0 0.33 Q -0.34 0.32 ' + pts[0] + ' Z" style="fill:var(--hogfill);stroke:var(--hog)"' + ns + '/>' +
      '<path d="M -0.2 0.33 v 0.08 M 0.1 0.33 v 0.08" style="fill:none;stroke:var(--hog)"' + ns + '/>' +
      '<path d="M 0.04 -0.05 Q 0.3 -0.07 0.45 0.1 Q 0.3 0.25 0.04 0.23 Q -0.04 0.09 0.04 -0.05 Z" style="fill:var(--hogface);stroke:var(--hog)"' + ns + '/>' +
      '<circle cx="0.45" cy="0.1" r="0.05" style="fill:var(--ink)"/>' +
      '<circle cx="0.21" cy="0.05" r="0.038" style="fill:var(--ink)"/>';
  }
  var NS = ' vector-effect="non-scaling-stroke" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"';
  var FOX_AWAKE =
    '<path d="M -0.42 -0.06 L -0.33 -0.44 L -0.12 -0.22 L 0.12 -0.22 L 0.33 -0.44 L 0.42 -0.06 L 0.06 0.38 L -0.06 0.38 Z" style="fill:var(--foxfill);stroke:var(--fox)"' + NS + '/>' +
    '<path d="M -0.42 -0.06 L -0.15 0.07 L -0.04 0.37 L -0.06 0.38 Z M 0.42 -0.06 L 0.15 0.07 L 0.04 0.37 L 0.06 0.38 Z" style="fill:var(--ground);stroke:none"/>' +
    '<path d="M -0.42 -0.06 L -0.15 0.07 L -0.04 0.37 M 0.42 -0.06 L 0.15 0.07 L 0.04 0.37 M -0.3 -0.33 L -0.2 -0.24 M 0.3 -0.33 L 0.2 -0.24" style="fill:none;stroke:var(--fox)"' + NS + '/>' +
    '<g class="eyes"><circle cx="-0.13" cy="-0.04" r="0.048" style="fill:var(--ink)"/><circle cx="0.13" cy="-0.04" r="0.048" style="fill:var(--ink)"/></g>' +
    '<circle cx="0" cy="0.34" r="0.055" style="fill:var(--ink)"/>';
  var FOX_ASLEEP =
    '<circle cx="0" cy="0.05" r="0.3" style="fill:var(--sunk);stroke:var(--muted)"' + NS + '/>' +
    '<path d="M -0.18 -0.18 L -0.1 -0.36 L 0.02 -0.24" style="fill:var(--sunk);stroke:var(--muted)"' + NS + '/>' +
    '<path d="M -0.3 0.08 Q -0.26 0.38 0.06 0.38 Q 0.36 0.36 0.38 0.08 Q 0.38 -0.05 0.28 -0.1" style="fill:none;stroke:var(--muted)"' + NS + '/>' +
    '<path d="M -0.16 0.02 q 0.05 0.05 0.1 0 M 0.04 0.02 q 0.05 0.05 0.1 0" style="fill:none;stroke:var(--muted)"' + NS + '/>' +
    '<text class="zz" x="0.2" y="-0.27" font-size="0.28" style="fill:var(--muted)">z</text>';
  var ACORN =
    '<path d="M -0.15 0 Q -0.15 0.2 0 0.26 Q 0.15 0.2 0.15 0 Z" style="fill:var(--acornfill);stroke:var(--acorn)"' + NS + '/>' +
    '<path d="M -0.19 0.01 Q -0.19 -0.18 0 -0.18 Q 0.19 -0.18 0.19 0.01 Z" style="fill:var(--acorncap);stroke:var(--acorn)"' + NS + '/>' +
    '<path d="M 0 -0.18 l 0.04 -0.08" style="fill:none;stroke:var(--acorn)"' + NS + '/>';

  function mk(tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function buildDefs() {
    var defs = mk('defs', null, svg);
    defs.innerHTML = '<symbol id="hog-s" viewBox="-0.5 -0.5 1 1" overflow="visible">' + hogMarkup() + '</symbol>';
  }

  /* ---------- scene ---------- */
  function wallSkeleton() {
    var W = L.W, H = L.H, d = '';
    function wall(x, y) { return x >= 0 && y >= 0 && x < W && y < H && L.g[y * W + x] === C.WALL; }
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      if (!wall(x, y)) continue;
      var r = wall(x + 1, y), b = wall(x, y + 1);
      if (r) d += 'M' + (x + .5) + ' ' + (y + .5) + 'h1';
      if (b) d += 'M' + (x + .5) + ' ' + (y + .5) + 'v1';
      if (r && b && wall(x + 1, y + 1)) d += 'M' + (x + .5) + ' ' + (y + .5) + 'l1 1';
      if (!r && !b && !wall(x - 1, y) && !wall(x, y - 1)) d += 'M' + (x + .5) + ' ' + (y + .5) + 'h0';
    }
    return d;
  }
  function buildScene() {
    while (svg.lastChild) svg.removeChild(svg.lastChild);
    buildDefs();
    var W = L.W, H = L.H;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var clip = mk('clipPath', { id: 'mz-clip' }, svg.querySelector('defs'));
    mk('rect', { x: 0, y: 0, width: W, height: H }, clip);
    var root = mk('g', { 'clip-path': 'url(#mz-clip)' }, svg);
    layers.walls = mk('g', { class: 'walls' }, root);
    var d = wallSkeleton();
    wallPaths = ['edge', 'gap1', 'mid', 'gap2'].map(function (c) {
      return mk('path', { d: d, class: 'w-' + c, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, layers.walls);
    });
    // den: a sunk floor and a little gate
    var den = mk('g', { class: 'den' }, root);
    mk('rect', { x: L.den.x - 2 + .1, y: L.den.y + .12, width: 4.8, height: .76, rx: .38, class: 'den-floor' }, den);
    mk('path', { d: 'M' + (L.door.x + .08) + ' ' + (L.door.y + .5) + 'h.84', class: 'den-gate' }, den);
    layers.items = mk('g', { class: 'items' }, root);
    itemEls = {};
    for (var i = 0; i < W * H; i++) {
      var it = s.items[i]; if (!it) continue;
      var x = i % W, y = (i / W) | 0, e;
      if (it === C.BERRY) e = mk('circle', { cx: x + .5, cy: y + .5, r: .12, class: 'berry' }, layers.items);
      else {
        e = mk('g', { transform: 'translate(' + (x + .5) + ' ' + (y + .5) + ')' }, layers.items);
        var inner = mk('g', { class: 'acorn' }, e); inner.innerHTML = ACORN;
      }
      itemEls[i] = e;
    }
    layers.foxes = mk('g', { class: 'foxes' }, root);
    foxEls = s.foxes.map(function (f) {
      var g = mk('g', { class: 'fox' }, layers.foxes);
      var a = mk('g', { class: 'awake' }, g); a.innerHTML = FOX_AWAKE;
      var z = mk('g', { class: 'asleep' }, g); z.innerHTML = FOX_ASLEEP;
      return { g: g, awake: a, asleep: z, eyes: a.querySelector('.eyes'), state: '' };
    });
    hogEl = mk('g', { class: 'hog' }, root);
    hogAnim = mk('g', { class: 'hog-anim' }, hogEl);
    hogFace = mk('g', null, hogAnim);
    mk('use', { href: '#hog-s', x: -.5, y: -.5, width: 1, height: 1 }, hogFace);
    layers.fx = mk('g', { class: 'fx' }, root);
    sizeStrokes();
    render();
  }

  /* ---------- layout ---------- */
  function layout() {
    var w = game.clientWidth, h = game.clientHeight;
    game.className = w > h * 1.15 ? 'land' : 'port';
    if (!L) return;
    var sw = stage.clientWidth, sh = stage.clientHeight;
    cell = Math.max(8, Math.floor(Math.min(sw / L.W, sh / L.H)));
    svg.style.width = cell * L.W + 'px'; svg.style.height = cell * L.H + 'px';
    stage.style.setProperty('--cell', cell + 'px');
    sizeStrokes();
  }
  function sizeStrokes() {
    if (!wallPaths.length) return;
    var hair = 1 / cell, w1 = 0.74, w2 = 0.36;
    wallPaths[0].setAttribute('stroke-width', w1);
    wallPaths[1].setAttribute('stroke-width', Math.max(0, w1 - 2 * hair));
    wallPaths[2].setAttribute('stroke-width', w2);
    wallPaths[3].setAttribute('stroke-width', Math.max(0, w2 - 2 * hair));
  }

  /* ---------- render ---------- */
  var FACE = ['rotate(-90)', 'scale(-1 1)', 'rotate(90)', ''];
  function render() {
    if (!s) return;
    var h = s.hog, bob = h.moving && s.phase === 'play' ? Math.sin(s.time * 22) * 0.03 : 0;
    hogEl.setAttribute('transform', 'translate(' + (h.rx + .5).toFixed(3) + ' ' + (h.ry + .5 + bob).toFixed(3) + ')');
    hogFace.setAttribute('transform', FACE[h.face] || '');
    var stir = s.sleepT > 0 && s.sleepT < 1.6 && Math.floor(s.sleepT * 5) % 2 === 0;
    s.foxes.forEach(function (f, i) {
      var e = foxEls[i]; if (!e) return;
      e.g.setAttribute('transform', 'translate(' + (f.rx + .5).toFixed(3) + ' ' + (f.ry + .5).toFixed(3) + ')');
      var st = f.mode === 'sleep' ? (stir ? 'awake' : 'asleep') : 'awake';
      if (st !== e.state) { e.state = st; e.awake.style.display = st === 'awake' ? '' : 'none'; e.asleep.style.display = st === 'asleep' ? '' : 'none'; }
      e.g.classList.toggle('indoor', f.mode === 'den');
      var d = f.mode === 'den' ? 2 : f.dir;
      e.eyes.setAttribute('transform', 'translate(' + (C.DX[d] * .05) + ' ' + (C.DY[d] * .05) + ')');
    });
  }

  /* ---------- HUD ---------- */
  function hud() {
    if (!s) return;
    $('h-level').textContent = L.n;
    $('h-berries').textContent = s.left;
    $('h-score').textContent = s.score;
    var box = $('h-lives');
    if (box.childNodes.length !== 3) {
      box.innerHTML = '';
      for (var i = 0; i < 3; i++) box.insertAdjacentHTML('beforeend', '<svg viewBox="-0.5 -0.5 1 1" aria-hidden="true"><use href="#hog-s" x="-0.5" y="-0.5" width="1" height="1"/></svg>');
    }
    for (var k = 0; k < 3; k++) box.childNodes[k].classList.toggle('lost', k >= s.lives);
    box.setAttribute('aria-label', s.lives + ' lives');
    $('info').innerHTML = 'Level <b>' + L.n + '</b>';
  }

  var toastTimer = 0;
  function toast(big, small, ms) {
    var t = $('toast');
    $('toast-big').textContent = big; $('toast-small').textContent = small || '';
    $('toast-small').hidden = !small;
    t.hidden = false;
    if (hasMotion) Motion.enter(t, 0, 8);
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(function () { t.hidden = true; }, ms);
  }
  function hideToast() { clearTimeout(toastTimer); $('toast').hidden = true; }
  function readyToast() {
    var sub = s.lives < 3 ? (s.lives === 1 ? 'Last hedgehog. Careful!' : s.lives + ' hedgehogs left') :
      L.P.tunnel ? 'Level ' + L.n + ' has a tunnel through the hedge' : 'Level ' + L.n;
    toast('Swipe to start', sub);
  }

  /* ---------- effects ---------- */
  function ring(x, y) {
    var c = mk('circle', { cx: x + .5, cy: y + .5, r: .45, class: 'ring' }, layers.fx);
    if (c.animate && !(hasMotion && Motion.reduced())) {
      c.animate([{ transform: 'scale(.4)', opacity: .9 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 600, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' })
        .onfinish = function () { c.remove(); };
    } else setTimeout(function () { c.remove(); }, 300);
  }
  function popup(x, y, text) {
    var t = mk('text', { x: x + .5, y: y + .2, class: 'pop', 'text-anchor': 'middle', 'font-size': .55 }, layers.fx);
    t.textContent = text;
    if (t.animate && !(hasMotion && Motion.reduced())) {
      t.animate([{ transform: 'translateY(0)', opacity: 0 }, { transform: 'translateY(-.2px)', opacity: 1, offset: .2 }, { transform: 'translateY(-1px)', opacity: 0 }],
        { duration: 1000, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }).onfinish = function () { t.remove(); };
    } else setTimeout(function () { t.remove(); }, 800);
  }

  /* ---------- events from the core ---------- */
  function handle(e) {
    switch (e.type) {
      case 'start': hideToast(); break;
      case 'berry': {
        var id = e.y * L.W + e.x; if (itemEls[id]) { itemEls[id].remove(); delete itemEls[id]; }
        sndBerry(); hud(); break;
      }
      case 'acorn': {
        var ia = e.y * L.W + e.x; if (itemEls[ia]) { itemEls[ia].remove(); delete itemEls[ia]; }
        ring(e.x, e.y); sndAcorn(); hud();
        toast('Foxes asleep!', 'Bump one to send it home', 1400);
        break;
      }
      case 'foxHome': ring(e.x, e.y); popup(e.x, e.y, '+' + e.pts); sndHome(); hud(); break;
      case 'caught': sndCaught(); hogEl.classList.add('dying'); break;
      case 'ready':
        hogEl.classList.remove('dying'); layers.fx.innerHTML = ''; hud(); readyToast(); break;
      case 'lost': hud(); setTimeout(function () { showOver(false); }, 500); break;
      case 'won': winLevel(); break;
    }
  }

  function winLevel() {
    var n = L.n, st = C.stars(s.lives);
    prog.done = Math.max(prog.done, n);
    prog.stars[n] = Math.max(prog.stars[n] | 0, st);
    var newBest = s.score > (prog.best[n] | 0);
    if (newBest) prog.best[n] = s.score;
    saveProg();
    sndWin(); hud();
    if (hasMotion) Motion.pulse(svg);
    setTimeout(function () { showOver(true, st, newBest); }, 900);
  }

  /* ---------- loop ---------- */
  function overlayOpen() {
    return !$('menu').hidden || !$('levels').hidden || !$('settings').hidden || !$('over').hidden;
  }
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = last ? Math.min(0.25, (now - last) / 1000) : 0; last = now;
    if (!s || document.hidden || overlayOpen()) { acc = 0; return; }
    if (s.phase === 'play' || s.phase === 'dying') {
      acc += dt;
      while (acc >= STEP) {
        C.step(s, STEP); acc -= STEP;
        if (s.events.length) { var evs = s.events; s.events = []; evs.forEach(handle); }
        if (s.phase !== 'play' && s.phase !== 'dying') { acc = 0; break; }
      }
    } else acc = 0;
    render();
  }

  /* ---------- input ---------- */
  function steer(d) {
    if (!s || overlayOpen()) return;
    C.input(s, d);
    if (s.events.length) { var evs = s.events; s.events = []; evs.forEach(handle); }
  }
  function tapPlay() {
    if (!s || overlayOpen()) return;
    C.tap(s);
    if (s.events.length) { var evs = s.events; s.events = []; evs.forEach(handle); }
  }
  var ptr = null;
  game.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, fired: false };
    try { game.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  game.addEventListener('pointermove', function (e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    e.preventDefault();
    var dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    var d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 2 : 0);
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.fired = true;
    steer(d);
  });
  function endPtr(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    var moved = Math.abs(e.clientX - ptr.x0) + Math.abs(e.clientY - ptr.y0);
    if (!ptr.fired && moved < 14 && e.type === 'pointerup') tapPlay();
    ptr = null;
  }
  game.addEventListener('pointerup', endPtr);
  game.addEventListener('pointercancel', endPtr);
  game.addEventListener('dblclick', function (e) { e.preventDefault(); });
  document.addEventListener('touchmove', function (e) { if (!e.target.closest || !e.target.closest('.overlay')) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  var KEYS = { ArrowUp: 0, KeyW: 0, ArrowLeft: 1, KeyA: 1, ArrowDown: 2, KeyS: 2, ArrowRight: 3, KeyD: 3 };
  document.addEventListener('keydown', function (e) {
    if (e.code in KEYS && !overlayOpen()) { e.preventDefault(); steer(KEYS[e.code]); return; }
    if ((e.code === 'Space' || e.code === 'Enter') && !overlayOpen() && s) { e.preventDefault(); tapPlay(); return; }
    if (e.code === 'Escape') { if (overlayOpen()) closeOverlay(); else if (s) showMenu(); }
  });

  /* ---------- screens ---------- */
  function hideAll() { ['menu', 'levels', 'settings', 'over'].forEach(function (id) { $(id).hidden = true; }); }
  function inProgress() { return !!s && (s.phase === 'play' || s.phase === 'dying' || (s.phase === 'ready' && (s.score > 0 || s.lives < 3))); }
  function nextLevel() { return Math.min(C.LEVELS, prog.done + 1); }
  function totalStars() { var t = 0; Object.keys(prog.stars).forEach(function (k) { t += prog.stars[k] | 0; }); return t; }
  function showMenu() {
    hideAll();
    var going = inProgress();
    $('btn-continue').hidden = !going;
    $('btn-restart').hidden = !going;
    $('btn-play').textContent = 'Play level ' + nextLevel();
    $('btn-play').classList.toggle('primary', !going);
    $('menu-best').textContent = prog.done ? prog.done + ' of ' + C.LEVELS + ' levels done · ' + totalStars() + ' stars' : '';
    $('menu').hidden = false;
  }
  function showLevels() {
    hideAll();
    var box = $('level-grid'); box.innerHTML = '';
    $('lvl-total').textContent = totalStars() + ' / ' + (C.LEVELS * 3) + ' stars';
    for (var n = 1; n <= C.LEVELS; n++) {
      var b = document.createElement('button'), st = prog.stars[n] | 0, open = n <= prog.done + 1;
      b.className = 'lv' + (open ? '' : ' locked') + (st ? ' done' : '') + (n === nextLevel() && !st ? ' cur' : '');
      b.disabled = !open;
      b.setAttribute('aria-label', 'Level ' + n + (open ? ', ' + st + ' stars' : ', locked'));
      var num = document.createElement('span'); num.className = 'num'; num.textContent = n;
      var sts = document.createElement('span'); sts.className = 'sts';
      for (var i = 0; i < 3; i++) { var x = document.createElement('i'); x.className = i < st ? 'on' : ''; x.textContent = '★'; sts.appendChild(x); }
      b.appendChild(num); b.appendChild(sts);
      (function (k) { b.addEventListener('click', function () { startLevel(k); }); })(n);
      box.appendChild(b);
    }
    $('levels').hidden = false;
    var cur = box.querySelector('.lv.cur') || box.children[Math.max(0, nextLevel() - 1)];
    if (cur) cur.scrollIntoView({ block: 'center' });
    if (hasMotion) {
      var vis = Array.prototype.slice.call(box.children, Math.max(0, nextLevel() - 16), nextLevel() + 15);
      Motion.ripple(vis, cur, 30, function (el, d) { Motion.enter(el, Math.min(d, 450), 8); });
    }
  }
  function showSettings() {
    hideAll();
    var b = $('set-sound'); b.classList.toggle('on', settings.sound); b.textContent = settings.sound ? 'On' : 'Off';
    $('btn-reset-prog').textContent = 'Reset progress'; $('btn-reset-prog')._armed = false;
    $('settings').hidden = false;
  }
  function closeOverlay() { hideAll(); if (!s) showMenu(); }
  function showOver(won, st, newBest) {
    hideAll();
    var n = L.n;
    $('end-title').textContent = won ? (n === C.LEVELS ? 'All 100 levels done!' : 'Level ' + n + ' complete!') : 'The foxes got you';
    var box = $('end-stars'); box.innerHTML = ''; box.hidden = !won;
    if (won) for (var i = 0; i < 3; i++) {
      var x = document.createElement('span'); x.className = 'bigstar' + (i < st ? ' on' : ''); x.textContent = '★';
      x.style.animationDelay = (i * 160) + 'ms'; box.appendChild(x);
    }
    $('end-sub').textContent = won
      ? 'Score ' + s.score + (newBest ? ' · new best' : (prog.best[n] ? ' · best ' + prog.best[n] : ''))
      : 'No harm done. Your levels and stars are safe. Try this one again?';
    $('btn-next').hidden = !won || n >= C.LEVELS;
    $('btn-retry').classList.toggle('primary', !won);
    $('btn-retry').textContent = won ? 'Play again' : 'Retry level';
    $('over').hidden = false;
  }

  function startLevel(n) {
    n = Math.max(1, Math.min(C.LEVELS, n | 0));
    L = C.genLevel(n); s = C.newGame(L);
    hideAll(); layout(); buildScene(); hud(); readyToast();
    if (hasMotion) Motion.enter(svg, 0, 6);
  }

  $('btn-levels').addEventListener('click', showLevels);
  $('btn-pause').addEventListener('click', showMenu);
  $('btn-settings').addEventListener('click', showSettings);
  $('btn-close-settings').addEventListener('click', closeOverlay);
  $('btn-continue').addEventListener('click', function () { hideAll(); });
  $('btn-restart').addEventListener('click', function () { startLevel(L.n); });
  $('btn-play').addEventListener('click', function () { startLevel(nextLevel()); });
  $('btn-menu-levels').addEventListener('click', showLevels);
  $('btn-levels-back').addEventListener('click', function () { if (inProgress()) hideAll(); else showMenu(); });
  $('btn-retry').addEventListener('click', function () { startLevel(L.n); });
  $('btn-next').addEventListener('click', function () { startLevel(L.n + 1); });
  $('btn-over-levels').addEventListener('click', showLevels);
  $('set-sound').addEventListener('click', function () {
    settings.sound = !settings.sound; store(KEY_SET, settings); showSettings(); if (settings.sound) sndHome();
  });
  $('btn-reset-prog').addEventListener('click', function () {
    var b = $('btn-reset-prog');
    if (!b._armed) { b._armed = true; b.textContent = 'Tap again to erase all stars'; return; }
    prog = { done: 0, stars: {}, best: {} }; saveProg(); b._armed = false; b.textContent = 'Progress erased';
  });

  window.addEventListener('resize', function () { requestAnimationFrame(layout); });
  window.addEventListener('orientationchange', function () { setTimeout(layout, 120); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && s && (s.phase === 'play' || s.phase === 'dying') && !overlayOpen()) showMenu(); });

  layout();
  startLevel(nextLevel()); // the next level waits behind the menu
  showMenu();
  requestAnimationFrame(frame);

  // test hook for debugging in a browser
  window.__maze = { get s() { return s; }, get L() { return L; }, start: startLevel, steer: steer, core: C };
})();
