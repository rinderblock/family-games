/* Gem Swap: pure board logic (UI-free, testable) + UI at the bottom. */
var GemLogic = (function () {
  'use strict';
  var N = 8;
  var NONE = 0, LINE_H = 1, LINE_V = 2, BURST = 3, PRISM = 4;
  var nextId = 1;

  function newGem(t, s) { return { id: nextId++, t: t, s: s || 0 }; }
  function rnd(b, n) { return Math.floor((b.rng ? b.rng() : Math.random()) * n); }
  function grid(v) { var a = []; for (var r = 0; r < N; r++) { a.push([]); for (var c = 0; c < N; c++) a[r].push(v); } return a; }

  // opts: { colors, stones: [[r,c,hp]], tiles: [[r,c]], rng }
  function create(opts) {
    opts = opts || {};
    var b = { n: N, colors: opts.colors || 5, g: grid(null), stone: grid(0), tile: grid(0), rng: opts.rng || null };
    (opts.stones || []).forEach(function (s) { b.stone[s[0]][s[1]] = s[2] || 1; });
    (opts.tiles || []).forEach(function (s) { if (!b.stone[s[0]][s[1]]) b.tile[s[0]][s[1]] = 1; });
    fillInitial(b);
    ensureMoves(b);
    return b;
  }

  function cAt(b, r, c) {
    if (r < 0 || c < 0 || r >= N || c >= N) return -1;
    var g = b.g[r][c];
    return g ? g.t : -1;
  }

  // Fill all empty non-stone cells so that no three in a row exist.
  function fillInitial(b) {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      if (b.stone[r][c] > 0 || b.g[r][c]) continue;
      var bad = {};
      if (c >= 2 && cAt(b, r, c - 1) >= 0 && cAt(b, r, c - 1) === cAt(b, r, c - 2)) bad[cAt(b, r, c - 1)] = 1;
      if (r >= 2 && cAt(b, r - 1, c) >= 0 && cAt(b, r - 1, c) === cAt(b, r - 2, c)) bad[cAt(b, r - 1, c)] = 1;
      var opts = [];
      for (var t = 0; t < b.colors; t++) if (!bad[t]) opts.push(t);
      b.g[r][c] = newGem(opts[rnd(b, opts.length)]);
    }
  }

  function hasMatch(b) {
    var r, c, t;
    for (r = 0; r < N; r++) for (c = 0; c < N - 2; c++) {
      t = cAt(b, r, c);
      if (t >= 0 && t === cAt(b, r, c + 1) && t === cAt(b, r, c + 2)) return true;
    }
    for (c = 0; c < N; c++) for (r = 0; r < N - 2; r++) {
      t = cAt(b, r, c);
      if (t >= 0 && t === cAt(b, r + 1, c) && t === cAt(b, r + 2, c)) return true;
    }
    return false;
  }

  // Returns { groups: [{cells:[[r,c]], create:{r,c,s,t}|null}] }
  function findMatches(b, swapCells) {
    var runs = [], r, c, e, t, k;
    for (r = 0; r < N; r++) {
      c = 0;
      while (c < N) {
        t = cAt(b, r, c);
        if (t < 0) { c++; continue; }
        e = c; while (e + 1 < N && cAt(b, r, e + 1) === t) e++;
        if (e - c + 1 >= 3) { var cs = []; for (k = c; k <= e; k++) cs.push([r, k]); runs.push({ dir: 'h', t: t, cells: cs }); }
        c = e + 1;
      }
    }
    for (c = 0; c < N; c++) {
      r = 0;
      while (r < N) {
        t = cAt(b, r, c);
        if (t < 0) { r++; continue; }
        e = r; while (e + 1 < N && cAt(b, e + 1, c) === t) e++;
        if (e - r + 1 >= 3) { var cv = []; for (k = r; k <= e; k++) cv.push([k, c]); runs.push({ dir: 'v', t: t, cells: cv }); }
        r = e + 1;
      }
    }
    // union runs sharing cells
    var parent = runs.map(function (_, i) { return i; });
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    var owner = {};
    runs.forEach(function (run, i) {
      run.cells.forEach(function (p) {
        var key = p[0] * N + p[1];
        if (owner[key] === undefined) owner[key] = [i]; else owner[key].push(i);
      });
    });
    Object.keys(owner).forEach(function (key) {
      var l = owner[key];
      for (var i = 1; i < l.length; i++) parent[find(l[i])] = find(l[0]);
    });
    var byRoot = {};
    runs.forEach(function (run, i) { var rt = find(i); (byRoot[rt] = byRoot[rt] || []).push(run); });
    var groups = [];
    Object.keys(byRoot).forEach(function (rt) {
      var rs = byRoot[rt], cellMap = {}, cells = [], hasH = false, hasV = false, maxLen = 0, longRun = null;
      var cnt = {};
      rs.forEach(function (run) {
        if (run.dir === 'h') hasH = true; else hasV = true;
        if (run.cells.length > maxLen) { maxLen = run.cells.length; longRun = run; }
        run.cells.forEach(function (p) {
          var key = p[0] * N + p[1];
          cnt[key] = (cnt[key] || 0) + 1;
          if (!cellMap[key]) { cellMap[key] = 1; cells.push(p); }
        });
      });
      var type = 0, pos = null, color = rs[0].t;
      function plain(p) { var g = b.g[p[0]][p[1]]; return g && !g.s; }
      var swapPos = null;
      (swapCells || []).forEach(function (sc) {
        if (!swapPos && cellMap[sc[0] * N + sc[1]] && plain(sc)) swapPos = sc;
      });
      if (maxLen >= 5) { type = PRISM; pos = swapPos || longRun.cells[Math.floor(longRun.cells.length / 2)]; }
      else if (hasH && hasV) {
        type = BURST; pos = swapPos;
        if (!pos) cells.forEach(function (p) { if (!pos && cnt[p[0] * N + p[1]] > 1) pos = p; });
      } else if (maxLen === 4) {
        type = longRun.dir === 'h' ? LINE_H : LINE_V; pos = swapPos || longRun.cells[1];
      }
      var create = null;
      if (type) {
        if (!plain(pos)) {
          pos = null;
          cells.forEach(function (p) { if (!pos && plain(p)) pos = p; });
        }
        if (pos) create = { r: pos[0], c: pos[1], s: type, t: color };
      }
      groups.push({ cells: cells, create: create });
    });
    return { groups: groups };
  }

  // Settle: gravity + refill. Gems in segments between stones fall within segments.
  function settle(b) {
    for (var c = 0; c < N; c++) {
      var r = N - 1;
      while (r >= 0) {
        if (b.stone[r][c] > 0) { r--; continue; }
        var top = r;
        while (top - 1 >= 0 && b.stone[top - 1][c] <= 0) top--;
        var w = r, k;
        for (k = r; k >= top; k--) {
          if (b.g[k][c]) { if (k !== w) { b.g[w][c] = b.g[k][c]; b.g[k][c] = null; } w--; }
        }
        var cnt = w - top + 1;
        for (k = w; k >= top; k--) {
          var gem = newGem(rnd(b, b.colors));
          gem.fr = k - cnt;
          b.g[k][c] = gem;
        }
        r = top - 1;
      }
    }
  }

  function snapshot(b) {
    var s = [];
    for (var r = 0; r < N; r++) {
      s.push([]);
      for (var c = 0; c < N; c++) {
        var g = b.g[r][c];
        s[r].push(g ? { id: g.id, t: g.t, s: g.s, fr: g.fr === undefined ? null : g.fr } : null);
        if (g) delete g.fr;
      }
    }
    return s;
  }

  // One clearing wave. match: findMatches result or null; forced: {cells:[[r,c]], noTrigger:[ids], effects:[]}
  function processWave(b, match, forced, chain) {
    var clear = {}, protect = {}, hitStone = {}, triggered = {}, queue = [], created = [], effects = [], specials = 0;
    function addCell(r, c) {
      if (r < 0 || c < 0 || r >= N || c >= N) return;
      var key = r * N + c;
      if (b.stone[r][c] > 0) { hitStone[key] = 1; return; }
      if (!b.g[r][c] || clear[key] || protect[key]) return;
      clear[key] = 1; queue.push([r, c]);
    }
    if (match) match.groups.forEach(function (grp) { if (grp.create) protect[grp.create.r * N + grp.create.c] = 1; });
    if (forced) (forced.noTrigger || []).forEach(function (id) { triggered[id] = 1; });
    if (match) match.groups.forEach(function (grp) { grp.cells.forEach(function (p) { addCell(p[0], p[1]); }); });
    if (forced) {
      (forced.cells || []).forEach(function (p) { addCell(p[0], p[1]); });
      (forced.effects || []).forEach(function (e) { effects.push(e); });
    }
    while (queue.length) {
      var p = queue.shift(), g = b.g[p[0]][p[1]], i;
      if (!g || !g.s || triggered[g.id]) continue;
      triggered[g.id] = 1; specials++;
      if (g.s === LINE_H) { effects.push({ k: 'row', r: p[0], c: p[1] }); for (i = 0; i < N; i++) addCell(p[0], i); }
      else if (g.s === LINE_V) { effects.push({ k: 'col', r: p[0], c: p[1] }); for (i = 0; i < N; i++) addCell(i, p[1]); }
      else if (g.s === BURST) {
        effects.push({ k: 'burst', r: p[0], c: p[1], rad: 1 });
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) addCell(p[0] + dr, p[1] + dc);
      } else if (g.s === PRISM) {
        var present = [], seen = {};
        for (var rr = 0; rr < N; rr++) for (var cc = 0; cc < N; cc++) {
          var q = b.g[rr][cc];
          if (q && q.t >= 0 && !seen[q.t]) { seen[q.t] = 1; present.push(q.t); }
        }
        if (present.length) {
          var col = present[rnd(b, present.length)], tg = [];
          for (var r2 = 0; r2 < N; r2++) for (var c2 = 0; c2 < N; c2++) if (cAt(b, r2, c2) === col) { tg.push([r2, c2]); addCell(r2, c2); }
          effects.push({ k: 'prism', r: p[0], c: p[1], targets: tg });
        }
      }
    }
    // stones: adjacent to cleared gems, or inside an effect area
    var keys = Object.keys(clear), cellsCleared = [];
    keys.forEach(function (key) {
      var r = Math.floor(key / N), c = key % N;
      cellsCleared.push([r, c]);
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var rr = r + d[0], cc = c + d[1];
        if (rr >= 0 && cc >= 0 && rr < N && cc < N && b.stone[rr][cc] > 0) hitStone[rr * N + cc] = 1;
      });
    });
    var brokenStones = [], hitList = [];
    Object.keys(hitStone).forEach(function (key) {
      var r = Math.floor(key / N), c = key % N;
      b.stone[r][c]--;
      hitList.push({ r: r, c: c, hp: b.stone[r][c] });
      if (b.stone[r][c] === 0) brokenStones.push({ r: r, c: c });
    });
    var clearedGems = [], tilesCleared = [], colorCounts = [0, 0, 0, 0, 0, 0];
    cellsCleared.forEach(function (p) {
      var g = b.g[p[0]][p[1]];
      clearedGems.push({ id: g.id, t: g.t, s: g.s, r: p[0], c: p[1] });
      if (g.t >= 0) colorCounts[g.t]++;
      if (b.tile[p[0]][p[1]]) { b.tile[p[0]][p[1]] = 0; tilesCleared.push({ r: p[0], c: p[1] }); }
      b.g[p[0]][p[1]] = null;
    });
    if (match) match.groups.forEach(function (grp) {
      if (!grp.create) return;
      var cr = grp.create, g = b.g[cr.r][cr.c];
      if (!g) return;
      g.s = cr.s; if (cr.s === PRISM) g.t = -1;
      created.push({ id: g.id, r: cr.r, c: cr.c, s: g.s, t: g.t });
      // a created special sitting on a tile does not clear it
    });
    var mult = 1 + 0.5 * chain;
    var points = Math.round((clearedGems.length * 10 + specials * 40) * mult);
    settle(b);
    return {
      chain: chain, cleared: clearedGems, created: created, effects: effects, stoneHits: hitList, stonesBroken: brokenStones,
      tilesCleared: tilesCleared, colorCounts: colorCounts, points: points, mult: mult, specials: specials, grid: snapshot(b)
    };
  }

  function resolveAll(b, swapCells, forced) {
    var waves = [], chain = 0, w;
    if (forced) { waves.push(processWave(b, null, forced, chain++)); }
    var guard = 0;
    while (guard++ < 60) {
      var m = findMatches(b, chain === 0 ? swapCells : null);
      if (!m.groups.length) break;
      waves.push(processWave(b, m, null, chain++));
    }
    return waves;
  }

  function isAdj(a, c) { return Math.abs(a[0] - c[0]) + Math.abs(a[1] - c[1]) === 1; }

  function swapCellsRaw(b, a, c) {
    var t = b.g[a[0]][a[1]]; b.g[a[0]][a[1]] = b.g[c[0]][c[1]]; b.g[c[0]][c[1]] = t;
  }

  function cellsWhere(b, fn) {
    var out = [];
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) { var g = b.g[r][c]; if (g && fn(g)) out.push([r, c]); }
    return out;
  }

  // Build forced effect for a swap involving specials. a,c = cells (gems already swapped). Returns forced|null.
  function comboFor(b, a, c) {
    var ga = b.g[a[0]][a[1]], gc = b.g[c[0]][c[1]];
    var i, cells = [], eff = [];
    function add(r, cc) { if (r >= 0 && cc >= 0 && r < N && cc < N) cells.push([r, cc]); }
    if (ga.s && gc.s) {
      var both = [ga.id, gc.id];
      if (ga.s === PRISM && gc.s === PRISM) {
        for (i = 0; i < N * N; i++) add(Math.floor(i / N), i % N);
        return { cells: cells, noTrigger: both, effects: [{ k: 'all', r: c[0], c: c[1] }] };
      }
      if (ga.s === PRISM || gc.s === PRISM) {
        var pr = ga.s === PRISM ? ga : gc, ot = ga.s === PRISM ? gc : ga, pp = ga.s === PRISM ? a : c;
        var targets = cellsWhere(b, function (g) { return g.t === ot.t && g.t >= 0; });
        var k = 0;
        targets.forEach(function (p) {
          var g = b.g[p[0]][p[1]];
          if (ot.s === BURST) g.s = BURST; else if (ot.s === LINE_H || ot.s === LINE_V) g.s = (k++ % 2) ? LINE_V : LINE_H;
          add(p[0], p[1]);
        });
        add(pp[0], pp[1]);
        eff.push({ k: 'prism', r: pp[0], c: pp[1], targets: targets });
        return { cells: cells, noTrigger: [pr.id], effects: eff };
      }
      var isLine = function (g) { return g.s === LINE_H || g.s === LINE_V; };
      if (isLine(ga) && isLine(gc)) {
        for (i = 0; i < N; i++) { add(c[0], i); add(i, c[1]); }
        return { cells: cells, noTrigger: both, effects: [{ k: 'row', r: c[0], c: c[1] }, { k: 'col', r: c[0], c: c[1] }] };
      }
      if (ga.s === BURST && gc.s === BURST) {
        for (var dr = -2; dr <= 2; dr++) for (var dc = -2; dc <= 2; dc++) add(c[0] + dr, c[1] + dc);
        return { cells: cells, noTrigger: both, effects: [{ k: 'burst', r: c[0], c: c[1], rad: 2 }] };
      }
      // line + burst: three rows and three columns
      for (var d = -1; d <= 1; d++) for (i = 0; i < N; i++) { add(c[0] + d, i); add(i, c[1] + d); }
      for (var e = -1; e <= 1; e++) { eff.push({ k: 'row', r: c[0] + e, c: c[1] }); eff.push({ k: 'col', r: c[0], c: c[1] + e }); }
      return { cells: cells, noTrigger: both, effects: eff };
    }
    if (ga.s === PRISM || gc.s === PRISM) {
      var pz = ga.s === PRISM ? ga : gc, pz2 = ga.s === PRISM ? gc : ga, pzp = ga.s === PRISM ? a : c;
      var tg = cellsWhere(b, function (g) { return g.t === pz2.t && g.t >= 0; });
      tg.forEach(function (p) { add(p[0], p[1]); });
      add(pzp[0], pzp[1]);
      return { cells: cells, noTrigger: [pz.id], effects: [{ k: 'prism', r: pzp[0], c: pzp[1], targets: tg }] };
    }
    return null;
  }

  // Attempt a swap. Mutates the board only if valid. Returns {valid, waves, swap:{a,b,idA,idB}}
  function trySwap(b, a, c) {
    if (!isAdj(a, c)) return { valid: false };
    var ga = b.g[a[0]][a[1]], gc = b.g[c[0]][c[1]];
    if (!ga || !gc) return { valid: false };
    var info = { a: a, b: c, idA: ga.id, idB: gc.id };
    swapCellsRaw(b, a, c);
    var forced = null;
    if (ga.s && gc.s || ga.s === PRISM || gc.s === PRISM) forced = comboFor(b, a, c);
    if (forced) return { valid: true, waves: resolveAll(b, [a, c], forced), swap: info };
    if (hasMatch(b)) return { valid: true, waves: resolveAll(b, [a, c], null), swap: info };
    if (ga.s || gc.s) {
      // special swapped with a plain gem and no match: it simply activates
      var sp = ga.s ? c : a;   // position of the special after the swap
      var sg = b.g[sp[0]][sp[1]];
      return { valid: true, waves: resolveAll(b, [a, c], { cells: [sp], noTrigger: [], effects: [] }), swap: info };
    }
    swapCellsRaw(b, a, c);
    return { valid: false, swap: info };
  }

  function allMoves(b) {
    var out = [], r, c;
    for (r = 0; r < N; r++) for (c = 0; c < N; c++) {
      var g = b.g[r][c]; if (!g) continue;
      [[0, 1], [1, 0]].forEach(function (d) {
        var r2 = r + d[0], c2 = c + d[1];
        if (r2 >= N || c2 >= N) return;
        var h = b.g[r2][c2]; if (!h) return;
        if (g.s || h.s) { out.push({ a: [r, c], b: [r2, c2] }); return; }
        swapCellsRaw(b, [r, c], [r2, c2]);
        if (hasMatch(b)) out.push({ a: [r, c], b: [r2, c2] });
        swapCellsRaw(b, [r, c], [r2, c2]);
      });
    }
    return out;
  }
  function findMove(b) {
    var m = allMoves(b);
    return m.length ? m[rnd(b, m.length)] : null;
  }

  // Reshuffle if no move remains. Returns true if a shuffle happened.
  function ensureMoves(b) {
    if (!hasMatch(b) && allMoves(b).length) return false;
    var cells = [], gems = [], r, c, tries = 0;
    for (r = 0; r < N; r++) for (c = 0; c < N; c++) if (b.g[r][c]) { cells.push([r, c]); gems.push(b.g[r][c]); }
    while (tries++ < 400) {
      for (var i = gems.length - 1; i > 0; i--) { var j = rnd(b, i + 1), t = gems[i]; gems[i] = gems[j]; gems[j] = t; }
      cells.forEach(function (p, k) { b.g[p[0]][p[1]] = gems[k]; });
      if (!hasMatch(b) && allMoves(b).length) return true;
    }
    // fallback: recolour plain gems from scratch until the board is playable
    for (var n = 0; n < 200; n++) {
      cells.forEach(function (p) { var g = b.g[p[0]][p[1]]; if (!g.s) b.g[p[0]][p[1]] = null; });
      var keepIds = {};
      fillInitial(b);
      if (!hasMatch(b) && allMoves(b).length) return true;
    }
    return true;
  }

  function counts(b) {
    var s = 0, t = 0, g = 0;
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) { if (b.stone[r][c] > 0) s++; if (b.tile[r][c]) t++; if (b.g[r][c]) g++; }
    return { stones: s, tiles: t, gems: g };
  }

  function serialize(b) {
    return {
      colors: b.colors,
      g: b.g.map(function (row) { return row.map(function (g) { return g ? [g.t, g.s] : 0; }); }),
      stone: b.stone.map(function (r) { return r.slice(); }),
      tile: b.tile.map(function (r) { return r.slice(); })
    };
  }
  function deserialize(d) {
    var b = { n: N, colors: d.colors, g: grid(null), stone: grid(0), tile: grid(0), rng: null };
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      b.stone[r][c] = d.stone[r][c] | 0; b.tile[r][c] = d.tile[r][c] ? 1 : 0;
      var x = d.g[r][c];
      if (x && !b.stone[r][c]) b.g[r][c] = newGem(x[0], x[1]);
    }
    return b;
  }
  function valid(d) {
    try {
      if (!d || d.g.length !== N || d.stone.length !== N || d.tile.length !== N) return false;
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
        var x = d.g[r][c];
        if (x && !(typeof x[0] === 'number' && x[0] >= -1 && x[0] < 6 && x[1] >= 0 && x[1] <= 4)) return false;
        if (!x && !(d.stone[r][c] > 0)) return false;
      }
      return d.colors >= 3 && d.colors <= 6;
    } catch (e) { return false; }
  }

  /* ---------------- Levels ---------------- */
  var PAT = {
    sA: ['........', '..S..S..', '........', '........', '........', '........', '..S..S..', '........'],
    sB: ['........', '.S....S.', '........', '...SS...', '...SS...', '........', '.S....S.', '........'],
    sC: ['S......S', '........', '..S..S..', '.S....S.', '.S....S.', '..S..S..', '........', 'S......S'],
    sD: ['S......S', '........', '..H..H..', '........', '........', '..H..H..', '........', 'S......S'],
    sE: ['........', '.S.HH.S.', '........', 'S......S', 'S......S', '........', '.S.SS.S.', '........'],
    tA: ['........', '........', '........', '........', '........', '........', 'TTTTTTTT', 'TTTTTTTT'],
    tB: ['........', '........', '..TTTT..', '..TTTT..', '..TTTT..', '..TTTT..', '........', '........'],
    tC: ['........', '........', '..T.T.T.', '...T.T.T', '..T.T.T.', '...T.T.T', '........', '........'],
    tD: ['TT....TT', 'TT....TT', '........', '...TT...', '...TT...', '........', 'TT....TT', 'TT....TT'],
    tG: ['........', '........', '...TT...', 'TTTTTTTT', 'TTTTTTTT', '...TT...', '........', '........'],
    tH: ['........', '........', '........', '..TTTT..', '..TTTT..', '........', '........', '........'],
    tF: ['........', '.TTTTTT.', '.T....T.', '.T....T.', '.T....T.', '.T....T.', '.TTTTTT.', '........']
  };
  function parse(name, chars) {
    var out = [], p = PAT[name];
    if (!p) return out;
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      var ch = p[r].charAt(c);
      if (chars === 'S') { if (ch === 'S') out.push([r, c, 1]); else if (ch === 'H') out.push([r, c, 2]); }
      else if (ch === 'T') out.push([r, c]);
    }
    return out;
  }

  // [colors, moves, goal, stonePattern, tilePattern]
  var TABLE = [
    [4, 25, { score: 600 }],
    [4, 25, { score: 900 }],
    [4, 24, { collect: { 0: 12 } }],
    [4, 25, { tiles: 1 }, null, 'tA'],
    [5, 25, { score: 1200 }],
    [5, 25, { collect: { 1: 12, 2: 12 } }],
    [5, 26, { stones: 1 }, 'sA'],
    [5, 26, { tiles: 1 }, null, 'tB'],
    [5, 25, { score: 1600 }],
    [5, 24, { collect: { 3: 14, 4: 12 } }],
    [5, 26, { stones: 1 }, 'sB'],
    [5, 27, { tiles: 1 }, null, 'tC'],
    [5, 25, { score: 1900 }],
    [5, 25, { collect: { 0: 14, 3: 14 } }],
    [5, 30, { stones: 1 }, 'sC'],
    [5, 38, { tiles: 1 }, null, 'tG'],
    [5, 30, { stones: 1, tiles: 1 }, 'sA', 'tH'],
    [5, 26, { score: 2300 }],
    [5, 26, { collect: { 1: 16, 2: 12, 4: 10 } }],
    [5, 38, { stones: 1 }, 'sD'],
    [6, 35, { tiles: 1 }, null, 'tB'],
    [6, 37, { score: 2500 }],
    [6, 26, { collect: { 0: 14, 1: 14 } }],
    [6, 35, { stones: 1 }, 'sE'],
    [6, 32, { stones: 1, tiles: 1 }, 'sA', 'tH'],
    [6, 39, { score: 2800 }],
    [6, 28, { collect: { 2: 14, 3: 14, 5: 12 } }],
    [6, 49, { tiles: 1 }, null, 'tC'],
    [6, 38, { stones: 1, tiles: 1 }, 'sC', 'tB'],
    [6, 40, { score: 3000 }],
    [6, 28, { collect: { 0: 16, 4: 16 } }],
    [6, 48, { stones: 1, tiles: 1 }, 'sE', 'tH'],
    [6, 51, { stones: 1, tiles: 1 }, 'sC', 'tH'],
    [6, 41, { score: 3300 }],
    [6, 32, { collect: { 1: 16, 3: 16, 5: 12 } }],
    [6, 39, { stones: 1, tiles: 1 }, 'sD', 'tH'],
    [6, 38, { stones: 1, tiles: 1 }, 'sA', 'tB'],
    [6, 44, { score: 3600 }],
    [6, 32, { collect: { 0: 16, 2: 16, 4: 16 } }],
    [6, 41, { stones: 1, tiles: 1 }, 'sE', 'tB']
  ];

  var BONUS_PER_MOVE = 60;

  function levelCount() { return TABLE.length; }
  function level(n) {
    var e = TABLE[n - 1];
    if (!e) return null;
    var stones = e[3] ? parse(e[3], 'S') : [], tiles = e[4] ? parse(e[4], 'T') : [];
    var goal = e[2], par = goal.score || 0;
    if (!par) {
      par = e[1] * 70 + (goal.tiles ? 300 : 0) + (goal.stones ? 300 : 0);
    }
    // stars: 1 = goal complete; 2 and 3 by final score (including leftover-move bonus)
    var s2 = Math.round((par * 0.8 + e[1] * 12) / 50) * 50, s3 = Math.round((par + e[1] * 30) / 50) * 50;
    return { n: n, colors: e[0], moves: e[1], goal: goal, stones: stones, tiles: tiles, s2: s2, s3: s3 };
  }
  function makeBoard(lv, rng) {
    return create({ colors: lv.colors, stones: lv.stones, tiles: lv.tiles, rng: rng });
  }
  function starsFor(lv, finalScore) { return finalScore >= lv.s3 ? 3 : finalScore >= lv.s2 ? 2 : 1; }
  function goalMet(lv, b, st) {
    var g = lv.goal, k;
    if (g.score && st.score < g.score) return false;
    if (g.collect) for (k in g.collect) if ((st.collected[k] | 0) < g.collect[k]) return false;
    if (g.stones || g.tiles) { var cn = counts(b); if (g.stones && cn.stones) return false; if (g.tiles && cn.tiles) return false; }
    return true;
  }

  return {
    N: N, NONE: NONE, LINE_H: LINE_H, LINE_V: LINE_V, BURST: BURST, PRISM: PRISM,
    create: create, fillInitial: fillInitial, findMatches: findMatches, hasMatch: hasMatch, trySwap: trySwap,
    allMoves: allMoves, findMove: findMove, ensureMoves: ensureMoves, counts: counts, serialize: serialize,
    deserialize: deserialize, valid: valid, levelCount: levelCount, level: level, makeBoard: makeBoard,
    starsFor: starsFor, goalMet: goalMet, newGem: newGem, settle: settle, BONUS_PER_MOVE: BONUS_PER_MOVE
  };
})();

/* ================= UI ================= */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = GemLogic, N = L.N;
  var KEY_PROG = 'fg-gems-progress-v1', KEY_SAVE = 'fg-gems-save-v1', KEY_SET = 'fg-gems-settings-v1';
  var COLOR_NAMES = ['Ruby', 'Sapphire', 'Emerald', 'Topaz', 'Amethyst', 'Amber'];

  function $(id) { return document.getElementById(id); }
  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }
  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

  var prog = load(KEY_PROG, null);
  if (!prog || typeof prog !== 'object' || typeof prog.stars !== 'object' || !prog.stars) prog = { stars: {}, best: 0 };
  var settings = load(KEY_SET, null) || {};
  if (settings.hint === undefined) settings.hint = true;
  if (settings.sound === undefined) settings.sound = false;

  var boardEl = $('board'), gemLayer = $('gems'), stoneLayer = $('stones'), tileLayer = $('tiles'), fxLayer = $('fx');
  var mode = null, lv = null, board = null, st = null, disp = null;
  var els = {};              // gem id -> element
  var stoneEls = {}, tileEls = {};
  var cell = 60, busy = false, sel = null, hintTimer = null, hintEls = [], gameOver = false;

  /* ---------- sound (WebAudio, off by default) ---------- */
  var actx = null;
  function tone(freq, dur, type, vol, delay) {
    if (!settings.sound) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      var t0 = actx.currentTime + (delay || 0), o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) { /* audio unavailable */ }
  }
  var SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
  function sndMatch(chain) { tone(SCALE[Math.min(chain, 7)], 0.22, 'triangle', 0.14); tone(SCALE[Math.min(chain + 2, 7)], 0.22, 'sine', 0.08, 0.05); }
  function sndSwap() { tone(330, 0.08, 'sine', 0.07); }
  function sndBad() { tone(180, 0.18, 'sine', 0.1); }
  function sndWin() { [0, 2, 4, 7].forEach(function (i, k) { tone(SCALE[i], 0.35, 'triangle', 0.14, k * 0.12); }); }

  /* ---------- layout ---------- */
  function layout() {
    var game = $('game'), stage = $('stage');
    var w = game.clientWidth, h = game.clientHeight;
    game.className = w > h * 1.1 ? 'land' : 'port';
    var bs = Math.floor(Math.min(stage.clientWidth, stage.clientHeight));
    bs = Math.max(160, bs - bs % N);
    boardEl.style.width = boardEl.style.height = bs + 'px';
    cell = bs / N;
    boardEl.style.setProperty('--cell', cell + 'px');
    if (board) positionAll(true);
  }
  function posX(c) { return c * cell; }
  function posY(r) { return r * cell; }
  function place(el, r, c) { el.style.transform = 'translate(' + posX(c) + 'px,' + posY(r) + 'px)'; }
  function positionAll(instant) {
    Object.keys(els).forEach(function (id) { var e = els[id]; if (e._r === undefined) return; if (instant) e.style.transition = 'none'; place(e, e._r, e._c); });
    Object.keys(stoneEls).forEach(function (k) { var e = stoneEls[k]; place(e, e._r, e._c); });
    Object.keys(tileEls).forEach(function (k) { var e = tileEls[k]; place(e, e._r, e._c); });
    if (instant) { void boardEl.offsetWidth; Object.keys(els).forEach(function (id) { els[id].style.transition = ''; }); }
  }

  /* ---------- gem elements ---------- */
  var SVGNS = 'http://www.w3.org/2000/svg';
  function useSvg(id, cls) {
    var s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('viewBox', '0 0 100 100'); if (cls) s.setAttribute('class', cls);
    var u = document.createElementNS(SVGNS, 'use'); u.setAttribute('href', '#' + id); s.appendChild(u); return s;
  }
  function paintGem(el, g) {
    var inner = el.firstChild;
    while (inner.firstChild) inner.removeChild(inner.firstChild);
    el.className = 'gem' + (g.s ? ' sp' + g.s : '');
    if (g.s === L.PRISM) inner.appendChild(useSvg('prism'));
    else {
      inner.appendChild(useSvg('gem' + g.t));
      if (g.s === L.LINE_H) inner.appendChild(useSvg('spH', 'ov'));
      else if (g.s === L.LINE_V) inner.appendChild(useSvg('spV', 'ov'));
      else if (g.s === L.BURST) inner.appendChild(useSvg('spB', 'ov'));
    }
    el._t = g.t; el._s = g.s;
  }
  function makeGemEl(g) {
    var el = document.createElement('div'); var inner = document.createElement('div'); inner.className = 'gi';
    el.appendChild(inner); paintGem(el, g);
    el.setAttribute('role', 'img');
    gemLayer.appendChild(el); return el;
  }
  function fallTime(d) { return d <= 0 ? 0 : 150 + 55 * d; }
  var EASE = typeof Motion !== 'undefined' ? Motion.EASE : 'cubic-bezier(.32,.72,0,1)';
  function moveGem(el, r, c, ms, delay) {
    if (ms && typeof Motion !== 'undefined' && Motion.reduced()) ms = 0;
    var dl = delay ? ' ' + delay + 'ms' : '';
    el.style.transition = ms ? 'transform ' + ms + 'ms ' + EASE + dl + ', opacity 260ms ' + EASE + dl : 'none';
    el._r = r; el._c = c; place(el, r, c);
  }

  function buildStatic() {
    stoneLayer.innerHTML = ''; tileLayer.innerHTML = ''; stoneEls = {}; tileEls = {};
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      if (board.tile[r][c]) { var t = document.createElement('div'); t.className = 'tile'; t._r = r; t._c = c; place(t, r, c); tileLayer.appendChild(t); tileEls[r * N + c] = t; }
      if (board.stone[r][c] > 0) { var s = document.createElement('div'); s.className = 'stone hp' + board.stone[r][c]; s._r = r; s._c = c; place(s, r, c); stoneLayer.appendChild(s); stoneEls[r * N + c] = s; }
    }
  }
  function buildGems() {
    gemLayer.innerHTML = ''; els = {};
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      var g = board.g[r][c]; if (!g) continue;
      var el = makeGemEl(g); els[g.id] = el; moveGem(el, r, c, 0);
    }
  }

  /* ---------- HUD ---------- */
  function gemIcon(t) { var d = document.createElement('span'); d.className = 'icon'; d.appendChild(useSvg('gem' + t)); return d; }
  function chip(iconNode, label, done) {
    var d = document.createElement('div'); d.className = 'chip' + (done ? ' done' : '');
    d.appendChild(iconNode); var s = document.createElement('span'); s.className = 'ct'; s.textContent = label; d.appendChild(s);
    return d;
  }
  function plainIcon(cls) { var d = document.createElement('span'); d.className = 'icon ' + cls; return d; }
  var goalDone = null;
  function renderGoals() {
    var box = $('goals'); box.innerHTML = '';
    var prev = goalDone, now = []; goalDone = now;
    function add(el, done) {
      var i = now.length; now.push(!!done); box.appendChild(el);
      if (done && prev && !prev[i] && typeof Motion !== 'undefined') Motion.pulse(el);
    }
    if (mode === 'endless') { box.appendChild(chip(plainIcon('i-star'), 'Best ' + prog.best, false)); return; }
    var g = lv.goal;
    if (g.score) add(chip(plainIcon('i-star'), 'Score ' + Math.min(disp.score, g.score) + ' / ' + g.score, disp.score >= g.score), disp.score >= g.score);
    if (g.collect) Object.keys(g.collect).forEach(function (k) {
      var have = Math.min(disp.collected[k] | 0, g.collect[k]);
      add(chip(gemIcon(+k), have + ' / ' + g.collect[k], have >= g.collect[k]), have >= g.collect[k]);
    });
    if (g.stones) add(chip(plainIcon('i-stone'), 'Stones ' + disp.stones, disp.stones === 0), disp.stones === 0);
    if (g.tiles) add(chip(plainIcon('i-tile'), 'Tiles ' + disp.tiles, disp.tiles === 0), disp.tiles === 0);
  }
  function renderHud() {
    $('score').textContent = disp.score;
    $('moves').textContent = mode === 'endless' ? '∞' : disp.moves;
    $('lvl-title').textContent = mode === 'endless' ? 'Endless' : 'Level ' + lv.n;
    $('round-info').textContent = mode === 'endless' ? 'Endless' : 'Level ' + lv.n;
    var sb = $('starbar');
    if (mode === 'endless') { sb.hidden = true; } else {
      sb.hidden = false;
      var stars = sb.children;
      for (var i = 0; i < 3; i++) stars[i].classList.toggle('on', i === 0 ? L.goalMet(lv, board, { score: disp.score, collected: disp.collected }) && disp.stones === 0 && disp.tiles === 0 : disp.score >= (i === 1 ? lv.s2 : lv.s3));
    }
    renderGoals();
  }
  function syncDisp() {
    var cn = L.counts(board);
    disp = { score: st.score, moves: st.movesLeft, collected: st.collected.slice(), stones: cn.stones, tiles: cn.tiles };
  }

  /* ---------- effects ---------- */
  function cx(c) { return posX(c) + cell / 2; }
  function cy(r) { return posY(r) + cell / 2; }
  function sparkle(r, c) {
    var n = document.createElement('i'); n.className = 'ring';
    n.style.left = cx(c) + 'px'; n.style.top = cy(r) + 'px';
    fxLayer.appendChild(n);
    setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 520);
  }
  function beam(cls, x, y, w, h) {
    var b = document.createElement('div'); b.className = 'beam ' + cls;
    b.style.left = x + 'px'; b.style.top = y + 'px'; b.style.width = w + 'px'; b.style.height = h + 'px';
    fxLayer.appendChild(b); setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 460);
  }
  function showEffect(e) {
    var bs = cell * N;
    if (e.k === 'row') beam('h', 0, posY(e.r), bs, cell);
    else if (e.k === 'col') beam('v', posX(e.c), 0, cell, bs);
    else if (e.k === 'burst') { var m = e.rad || 1; beam('b', posX(e.c - m), posY(e.r - m), cell * (2 * m + 1), cell * (2 * m + 1)); }
    else if (e.k === 'all') beam('b', 0, 0, bs, bs);
    else if (e.k === 'prism') (e.targets || []).forEach(function (p) { beam('z', posX(p[1]), posY(p[0]), cell, cell); });
  }
  function popText(text, r, c, cls) {
    var p = document.createElement('div'); p.className = 'pop ' + (cls || '');
    p.textContent = text; p.style.left = cx(c) + 'px'; p.style.top = cy(r) + 'px';
    fxLayer.appendChild(p); setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, 900);
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1500);
  }
  var CHEERS = ['', '', 'Nice!', 'Sweet!', 'Brilliant!', 'Dazzling!', 'Spectacular!'];

  /* ---------- playing a result ---------- */
  async function playWaves(res, collectedBefore) {
    var chainMax = 0;
    for (var wi = 0; wi < res.waves.length; wi++) {
      var w = res.waves[wi];
      w.effects.forEach(showEffect);
      var cr = 0, cc = 0;
      w.cleared.forEach(function (g) {
        var e = els[g.id];
        if (e) { e.classList.add('clearing'); }
        sparkle(g.r, g.c, g.t); cr += g.r; cc += g.c;
      });
      w.stoneHits.forEach(function (h) {
        var e = stoneEls[h.r * N + h.c]; if (!e) return;
        if (h.hp > 0) { e.className = 'stone hp' + h.hp + ' hit'; setTimeout(function () { e.classList.remove('hit'); }, 200); }
        else { e.classList.add('breaking'); (function (k) { setTimeout(function () { if (stoneEls[k]) { stoneEls[k].remove(); delete stoneEls[k]; } }, 320); })(h.r * N + h.c); sparkle(h.r, h.c, -1); }
      });
      w.tilesCleared.forEach(function (t) { var e = tileEls[t.r * N + t.c]; if (e) { e.classList.add('lit'); (function (k) { setTimeout(function () { if (tileEls[k]) { tileEls[k].remove(); delete tileEls[k]; } }, 400); })(t.r * N + t.c); } });
      sndMatch(w.chain);
      chainMax = Math.max(chainMax, w.chain);
      var n = w.cleared.length || 1;
      popText('+' + w.points, cr / n, cc / n, w.chain ? 'big' : '');
      if (w.chain >= 2) toast(CHEERS[Math.min(w.chain, 6)] + '  Combo x' + w.mult);
      // HUD progress
      disp.score += w.points;
      for (var k = 0; k < 6; k++) disp.collected[k] = (disp.collected[k] | 0) + w.colorCounts[k];
      disp.stones -= w.stonesBroken.length; disp.tiles -= w.tilesCleared.length;
      renderHud();
      await sleep(w.effects.length ? 300 : 240);
      w.cleared.forEach(function (g) { var e = els[g.id]; if (e) { e.remove(); delete els[g.id]; } });
      w.created.forEach(function (g) {
        var e = els[g.id]; if (!e) return;
        paintGem(e, g); e.classList.add('born'); (function (x) { setTimeout(function () { x.classList.remove('born'); }, 400); })(e);
      });
      var maxd = 0, maxdel = 0;
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
        var s = w.grid[r][c]; if (!s) continue;
        var el = els[s.id];
        if (!el) { el = makeGemEl(s); els[s.id] = el; el.classList.add('fresh'); moveGem(el, s.fr, c, 0); void el.offsetWidth; }
        var from = el._r === undefined ? s.fr : el._r, d = r - from;
        if (d > maxd) maxd = d;
        if (d !== 0) {
          var near = 99;
          w.cleared.forEach(function (g) { near = Math.min(near, Math.max(Math.abs(g.r - r), Math.abs(g.c - c))); });
          var dl = near === 99 ? 0 : Math.min(near, 4) * 30;
          if (dl > maxdel) maxdel = dl;
          moveGem(el, r, c, fallTime(d), dl);
        }
        if (s.fr !== null) { (function (x) { requestAnimationFrame(function () { x.classList.remove('fresh'); }); })(el); }
      }
      await sleep(fallTime(maxd) + maxdel + 40);
    }
  }

  function shuffleAnim() {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
      var g = board.g[r][c]; if (!g) continue; var e = els[g.id]; if (e) moveGem(e, r, c, 420);
    }
  }

  function dispToLive() { /* disp is advanced by waves; make sure it ends equal to st */ syncDisp(); renderHud(); }

  /* ---------- game flow ---------- */
  function saveGame() {
    if (!board || gameOver || !mode) return;
    store(KEY_SAVE, { v: 1, mode: mode, level: lv ? lv.n : 0, st: { movesLeft: st.movesLeft, score: st.score, collected: st.collected }, board: L.serialize(board) });
  }
  function clearSave() { try { localStorage.removeItem(KEY_SAVE); } catch (e) { /* ignore */ } }
  function saveProg() { store(KEY_PROG, prog); }

  function startGame(m, n) {
    mode = m; gameOver = false; busy = false; sel = null;
    lv = null;
    if (m === 'level') lv = L.level(n);
    board = m === 'level' ? L.makeBoard(lv) : L.create({ colors: 5 });
    st = { movesLeft: m === 'level' ? lv.moves : 0, score: 0, collected: [0, 0, 0, 0, 0, 0] };
    begin();
    saveGame();
  }
  function begin() {
    goalDone = null; hideAll(); buildStatic(); buildGems(); syncDisp(); renderHud(); layout(); resetHint();
    if (mode === 'endless') {}
  }
  function resumeFrom(sv) {
    mode = sv.mode; gameOver = false; busy = false; sel = null;
    lv = mode === 'level' ? L.level(sv.level) : null;
    board = L.deserialize(sv.board);
    st = { movesLeft: sv.st.movesLeft | 0, score: sv.st.score | 0, collected: (sv.st.collected || []).slice(0, 6) };
    while (st.collected.length < 6) st.collected.push(0);
    begin();
  }

  async function doMove(a, b) {
    if (busy || gameOver) return;
    busy = true; clearHint(); setSel(null);
    var ga = board.g[a[0]][a[1]], gb = board.g[b[0]][b[1]];
    if (!ga || !gb) { busy = false; resetHint(); return; }
    var ea = els[ga.id], eb = els[gb.id];
    var res = L.trySwap(board, a, b);
    sndSwap();
    moveGem(ea, b[0], b[1], 200); moveGem(eb, a[0], a[1], 200);
    await sleep(210);
    if (!res.valid) {
      sndBad();
      ea.classList.add('shake'); eb.classList.add('shake');
      moveGem(ea, a[0], a[1], 200); moveGem(eb, b[0], b[1], 200);
      await sleep(220);
      ea.classList.remove('shake'); eb.classList.remove('shake');
      busy = false; resetHint(); return;
    }
    // apply state immediately so a mid-animation save is consistent
    if (mode === 'level') st.movesLeft--;
    res.waves.forEach(function (w) {
      st.score += w.points;
      for (var k = 0; k < 6; k++) st.collected[k] = (st.collected[k] | 0) + w.colorCounts[k];
    });
    var won = false, lost = false;
    if (mode === 'level') {
      won = L.goalMet(lv, board, st);
      lost = !won && st.movesLeft <= 0;
    }
    if (mode === 'endless' && st.score > prog.best) { prog.best = st.score; saveProg(); }
    var shuffled = false;
    if (!won && !lost) { shuffled = L.ensureMoves(board); }
    if (!gameOver && !won && !lost) saveGame();
    await playWaves(res);
    syncDisp(); renderHud();
    if (shuffled) { toast('No moves left. Shuffling!'); await sleep(350); shuffleAnim(); await sleep(480); saveGame(); }
    if (won || lost) { gameOver = true; clearSave(); await sleep(450); showEnd(won); busy = false; return; }
    busy = false; resetHint();
  }

  function showEnd(won) {
    var title = $('end-title'), sub = $('end-sub'), starsEl = $('end-stars'), next = $('btn-next');
    if (won) {
      var bonus = st.movesLeft * L.BONUS_PER_MOVE, fin = st.score + bonus, stars = L.starsFor(lv, fin);
      var old = prog.stars[lv.n] | 0;
      if (stars > old) prog.stars[lv.n] = stars;
      saveProg();
      title.textContent = 'Level ' + lv.n + ' complete!';
      sub.textContent = 'Score ' + st.score + (bonus ? ' + ' + bonus + ' bonus for ' + st.movesLeft + ' spare moves' : '') + ' = ' + fin;
      starsEl.hidden = false; starsEl.innerHTML = '';
      for (var i = 0; i < 3; i++) { var s = document.createElement('span'); s.className = 'bigstar' + (i < stars ? ' on' : ''); s.style.animationDelay = (0.15 * i) + 's'; s.textContent = '★'; starsEl.appendChild(s); }
      next.hidden = lv.n >= L.levelCount();
      sndWin();
    } else {
      title.textContent = 'Out of moves';
      sub.textContent = 'So close! Give it another go whenever you like.';
      starsEl.hidden = true; next.hidden = true;
    }
    $('over').hidden = false;
  }

  /* ---------- input ---------- */
  function setSel(p) {
    if (sel) { var g = board.g[sel[0]][sel[1]]; if (g && els[g.id]) els[g.id].classList.remove('sel'); }
    sel = p;
    if (sel) { var g2 = board.g[sel[0]][sel[1]]; if (g2 && els[g2.id]) els[g2.id].classList.add('sel'); }
  }
  function cellAt(e) {
    var rect = boardEl.getBoundingClientRect();
    var c = Math.floor((e.clientX - rect.left) / cell), r = Math.floor((e.clientY - rect.top) / cell);
    return (r < 0 || c < 0 || r >= N || c >= N) ? null : [r, c];
  }
  var drag = null;
  boardEl.addEventListener('pointerdown', function (e) {
    if (busy || gameOver || !board) return;
    var p = cellAt(e); if (!p) return;
    e.preventDefault();
    try { boardEl.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    drag = { p: p, x: e.clientX, y: e.clientY, id: e.pointerId, done: false };
    clearHint();
  });
  boardEl.addEventListener('pointermove', function (e) {
    if (!drag || drag.done || e.pointerId !== drag.id || busy) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y, th = cell * 0.32;
    if (Math.abs(dx) < th && Math.abs(dy) < th) return;
    drag.done = true;
    var q = Math.abs(dx) > Math.abs(dy) ? [drag.p[0], drag.p[1] + (dx > 0 ? 1 : -1)] : [drag.p[0] + (dy > 0 ? 1 : -1), drag.p[1]];
    if (q[0] < 0 || q[1] < 0 || q[0] >= N || q[1] >= N) return;
    if (!board.g[drag.p[0]][drag.p[1]] || !board.g[q[0]][q[1]]) return;
    doMove(drag.p, q);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    if (d.done || busy || gameOver) { if (!busy) resetHint(); return; }
    if (e.type === 'pointercancel') { resetHint(); return; }
    var p = d.p;
    if (!board.g[p[0]][p[1]]) { resetHint(); return; }
    if (sel && sel[0] === p[0] && sel[1] === p[1]) { setSel(null); resetHint(); return; }
    if (sel && Math.abs(sel[0] - p[0]) + Math.abs(sel[1] - p[1]) === 1) { doMove(sel, p); return; }
    setSel(p); resetHint();
  }
  boardEl.addEventListener('pointerup', endDrag);
  boardEl.addEventListener('pointercancel', endDrag);
  boardEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- hint ---------- */
  function clearHint() {
    clearTimeout(hintTimer); hintTimer = null;
    hintEls.forEach(function (e) { e.classList.remove('hint'); }); hintEls = [];
  }
  function resetHint() {
    clearHint();
    if (!settings.hint || !board || gameOver || busy) return;
    hintTimer = setTimeout(function () {
      if (busy || gameOver) return;
      var m = L.findMove(board); if (!m) return;
      [m.a, m.b].forEach(function (p) { var g = board.g[p[0]][p[1]]; var e = g && els[g.id]; if (e) { e.classList.add('hint'); hintEls.push(e); } });
    }, 8000);
  }

  /* ---------- screens ---------- */
  function hideAll() { ['menu', 'levels', 'settings', 'over'].forEach(function (id) { $(id).hidden = true; }); }
  function showMenu() {
    hideAll();
    var sv = load(KEY_SAVE, null);
    var cont = $('btn-continue');
    cont.hidden = !(board && !gameOver);
    $('btn-restart').hidden = !(board && !gameOver);
    $('menu-best').textContent = prog.best ? 'Endless best: ' + prog.best : '';
    $('menu').hidden = false;
  }
  function totalStars() { var n = 0; Object.keys(prog.stars).forEach(function (k) { n += prog.stars[k] | 0; }); return n; }
  function unlocked(n) { return n === 1 || (prog.stars[n - 1] | 0) > 0; }
  function showLevels() {
    hideAll();
    var box = $('level-grid'); box.innerHTML = '';
    $('lvl-total').textContent = totalStars() + ' / ' + (L.levelCount() * 3) + ' stars';
    for (var n = 1; n <= L.levelCount(); n++) {
      var b = document.createElement('button'), s = prog.stars[n] | 0, open = unlocked(n);
      b.className = 'lv' + (open ? '' : ' locked') + (s ? ' done' : '');
      b.disabled = !open;
      b.setAttribute('aria-label', 'Level ' + n + (open ? ', ' + s + ' stars' : ', locked'));
      var num = document.createElement('span'); num.className = 'num'; num.textContent = open ? n : '🔒';
      var stars = document.createElement('span'); stars.className = 'sts';
      for (var i = 0; i < 3; i++) { var x = document.createElement('i'); x.className = i < s ? 'on' : ''; x.textContent = '★'; stars.appendChild(x); }
      b.appendChild(num); b.appendChild(stars);
      (function (k) { b.addEventListener('click', function () { startGame('level', k); }); })(n);
      box.appendChild(b);
    }
    $('levels').hidden = false;
    if (typeof Motion !== 'undefined') Motion.ripple(box.children, box.firstChild, 30, function (el, d) { Motion.enter(el, Math.min(d, 450), 8); });
    var cur = box.querySelector('.lv:not(.locked):not(.done)');
    if (cur) cur.scrollIntoView({ block: 'center' });
  }
  function showSettings() {
    hideAll();
    $('set-hint').classList.toggle('on', settings.hint); $('set-hint').textContent = settings.hint ? 'On' : 'Off';
    $('set-sound').classList.toggle('on', settings.sound); $('set-sound').textContent = settings.sound ? 'On' : 'Off';
    $('btn-reset-prog').textContent = 'Reset progress'; $('btn-reset-prog')._armed = false;
    $('settings').hidden = false;
  }
  function closeOverlay() {
    hideAll(); if (!board) showMenu(); else resetHint();
  }

  $('btn-new').addEventListener('click', showMenu);
  $('btn-settings').addEventListener('click', showSettings);
  $('btn-close-settings').addEventListener('click', closeOverlay);
  $('btn-continue').addEventListener('click', closeOverlay);
  $('btn-restart').addEventListener('click', function () { if (mode === 'level') startGame('level', lv.n); else startGame('endless'); });
  $('btn-play').addEventListener('click', showLevels);
  $('btn-endless').addEventListener('click', function () { startGame('endless'); });
  $('btn-levels-back').addEventListener('click', function () { if (board && !gameOver) closeOverlay(); else showMenu(); });
  $('btn-retry').addEventListener('click', function () { startGame('level', lv.n); });
  $('btn-next').addEventListener('click', function () { startGame('level', lv.n + 1); });
  $('btn-over-levels').addEventListener('click', showLevels);
  $('set-hint').addEventListener('click', function () { settings.hint = !settings.hint; store(KEY_SET, settings); showSettings(); });
  $('set-sound').addEventListener('click', function () { settings.sound = !settings.sound; store(KEY_SET, settings); showSettings(); if (settings.sound) sndMatch(2); });
  $('btn-reset-prog').addEventListener('click', function () {
    var b = $('btn-reset-prog');
    if (!b._armed) { b._armed = true; b.textContent = 'Tap again to erase all stars'; return; }
    prog = { stars: {}, best: 0 }; saveProg(); clearSave(); b._armed = false; b.textContent = 'Progress erased';
  });

  /* ---------- lifecycle ---------- */
  window.addEventListener('resize', function () { requestAnimationFrame(layout); });
  window.addEventListener('orientationchange', function () { setTimeout(layout, 120); });
  window.addEventListener('pagehide', saveGame);
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveGame(); });

  layout();
  var sv = load(KEY_SAVE, null);
  var resumed = false;
  try {
    if (sv && sv.v === 1 && L.valid(sv.board) && (sv.mode === 'endless' || (sv.mode === 'level' && L.level(sv.level)))) {
      resumeFrom(sv); resumed = true;
      if (mode === 'level' && L.goalMet(lv, board, st) || (mode === 'level' && st.movesLeft <= 0)) { resumed = false; board = null; }
    }
  } catch (e) { resumed = false; board = null; }
  if (!resumed) { board = null; showMenu(); }

  // test hook for debugging in a browser
  window.__gems = { get board() { return board; }, get st() { return st; }, start: startGame };
})();
