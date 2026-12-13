/* Sudoku engine: UI-free solver, human-style grader and puzzle generator. */
var SudokuEngine = (function () {
  'use strict';
  var LEVELS = ['Easy', 'Medium', 'Hard', 'Expert'];
  var RANGES = { 1: [38, 44], 2: [30, 35], 3: [26, 29], 4: [22, 25] };
  var MAX_ATTEMPTS = 400;

  var ROW = [], COL = [], BOX = [], UNITS = [], PEERS = [], ISPEER = new Uint8Array(81 * 81);
  var PC = new Uint8Array(512), LOWDIG = new Int8Array(512);
  (function init() {
    var i, j, k;
    for (i = 0; i < 81; i++) { ROW[i] = (i / 9) | 0; COL[i] = i % 9; BOX[i] = ((ROW[i] / 3) | 0) * 3 + ((COL[i] / 3) | 0); }
    for (i = 0; i < 27; i++) UNITS.push([]);
    for (i = 0; i < 81; i++) { UNITS[ROW[i]].push(i); UNITS[9 + COL[i]].push(i); UNITS[18 + BOX[i]].push(i); }
    for (i = 0; i < 81; i++) {
      var p = [];
      for (j = 0; j < 81; j++) if (j !== i && (ROW[i] === ROW[j] || COL[i] === COL[j] || BOX[i] === BOX[j])) { p.push(j); ISPEER[i * 81 + j] = 1; }
      PEERS.push(p);
    }
    for (i = 1; i < 512; i++) { PC[i] = PC[i >> 1] + (i & 1); }
    for (k = 0; k < 9; k++) LOWDIG[1 << k] = k + 1;
  })();

  /* ---------- random numbers ---------- */
  function sfc32(a, b, c, d) {
    var r = function () {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      var t = (a + b) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0; t = (t + d) | 0; c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
    for (var i = 0; i < 15; i++) r();
    return r;
  }
  function hash128(str) {
    var h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (var i = 0; i < str.length; i++) {
      var k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
  }
  function rngFromSeed(str) { var h = hash128(String(str)); return sfc32(h[0], h[1], h[2], h[3]); }
  function cryptoRng() {
    var w = [0, 0, 0, 0], i;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) { var a = new Uint32Array(4); crypto.getRandomValues(a); for (i = 0; i < 4; i++) w[i] = a[i]; }
    else for (i = 0; i < 4; i++) w[i] = Math.floor(Math.random() * 4294967296);
    return sfc32(w[0], w[1], w[2], w[3]);
  }
  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }

  /* ---------- solver (bitmask backtracking, MRV) ---------- */
  // grid: array-like of 81 ints (0 = empty). Returns {count (up to limit), solution (first found, array) or null}.
  function solve(grid, limit, rng) {
    var g = new Int8Array(81), rows = new Int16Array(9), cols = new Int16Array(9), boxes = new Int16Array(9), i, empt = [];
    for (i = 0; i < 81; i++) {
      var d = grid[i] | 0;
      if (d) {
        var b = 1 << (d - 1);
        if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & b) return { count: 0, solution: null };
        rows[ROW[i]] |= b; cols[COL[i]] |= b; boxes[BOX[i]] |= b; g[i] = d;
      } else empt.push(i);
    }
    var n = empt.length, count = 0, sol = null;
    function rec(k) {
      if (k === n) { count++; if (!sol) sol = Array.prototype.slice.call(g); return count >= limit; }
      var best = k, bm = 0, bn = 10, j, c, m, pn;
      for (j = k; j < n; j++) {
        c = empt[j]; m = ~(rows[ROW[c]] | cols[COL[c]] | boxes[BOX[c]]) & 511; pn = PC[m];
        if (pn < bn) { bn = pn; best = j; bm = m; if (pn <= 1) break; }
      }
      if (bn === 0) return false;
      c = empt[best]; empt[best] = empt[k]; empt[k] = c;
      var bits = [], x;
      for (x = 1; x < 512; x <<= 1) if (bm & x) bits.push(x);
      if (rng && bits.length > 1) shuffle(bits, rng);
      var r = ROW[c], cc = COL[c], bb = BOX[c];
      for (j = 0; j < bits.length; j++) {
        x = bits[j];
        rows[r] |= x; cols[cc] |= x; boxes[bb] |= x; g[c] = LOWDIG[x];
        if (rec(k + 1)) return true;
        rows[r] &= ~x; cols[cc] &= ~x; boxes[bb] &= ~x; g[c] = 0;
      }
      return false;
    }
    rec(0);
    return { count: count, solution: sol };
  }
  function countSolutions(grid, limit) { return solve(grid, limit || 2).count; }
  function randomSolution(rng) { return solve(new Array(81).fill(0), 1, rng).solution; }

  function isValidSolution(g) {
    if (!g || g.length !== 81) return false;
    for (var u = 0; u < 27; u++) {
      var m = 0;
      for (var k = 0; k < 9; k++) { var d = g[UNITS[u][k]] | 0; if (d < 1 || d > 9) return false; m |= 1 << (d - 1); }
      if (m !== 511) return false;
    }
    return true;
  }

  /* ---------- candidates / human-style grader ---------- */
  // Returns Int16Array of candidate masks (0 for solved cells) from a values array (0 = empty).
  function candidates(vals) {
    var cand = new Int16Array(81), i, k;
    for (i = 0; i < 81; i++) cand[i] = vals[i] ? 0 : 511;
    for (i = 0; i < 81; i++) if (vals[i]) { var b = ~(1 << (vals[i] - 1)), p = PEERS[i]; for (k = 0; k < 20; k++) cand[p[k]] &= b; }
    return cand;
  }

  // Singles available for the position (vals: 0 = empty): [{cell, digit, type}]
  function hintSingles(vals) {
    var cand = candidates(vals), out = [], seen = {}, c, u, d, k;
    for (c = 0; c < 81; c++) if (!vals[c] && PC[cand[c]] === 1) { out.push({ cell: c, digit: LOWDIG[cand[c]], type: 'naked' }); seen[c] = 1; }
    for (u = 0; u < 27; u++) for (d = 0; d < 9; d++) {
      var cnt = 0, pos = -1, b = 1 << d;
      for (k = 0; k < 9; k++) { c = UNITS[u][k]; if (cand[c] & b) { cnt++; pos = c; } }
      if (cnt === 1 && !seen[pos]) { seen[pos] = 1; out.push({ cell: pos, digit: d + 1, type: 'hidden' }); }
    }
    return out;
  }

  // Grade by applying human techniques. level: 1 singles; 2 pointing/claiming, naked pairs;
  // 3 hidden pairs, naked triples, X-wing; 4 swordfish, XY-wing, hidden triples. stuck=true if none applies (needs guessing) -> level 4.
  function grade(puz) {
    var val = new Int8Array(81), cand = new Int16Array(81), remaining = 81, i, level = 0, stuck = false, steps = 0;
    for (i = 0; i < 81; i++) cand[i] = 511;
    function place(c, d) {
      val[c] = d; cand[c] = 0; remaining--;
      var b = ~(1 << (d - 1)), p = PEERS[c];
      for (var k = 0; k < 20; k++) cand[p[k]] &= b;
    }
    function elim(c, mask) { if (cand[c] & mask) { cand[c] &= ~mask; return true; } return false; }
    for (i = 0; i < 81; i++) if (puz[i]) place(i, puz[i] | 0);

    function nakedSingle() {
      var did = false;
      for (var c = 0; c < 81; c++) if (!val[c] && PC[cand[c]] === 1) { place(c, LOWDIG[cand[c]]); did = true; }
      return did;
    }
    function hiddenSingle() {
      for (var u = 0; u < 27; u++) for (var d = 0; d < 9; d++) {
        var b = 1 << d, cnt = 0, pos = -1, cells = UNITS[u];
        for (var k = 0; k < 9; k++) if (cand[cells[k]] & b) { cnt++; pos = cells[k]; }
        if (cnt === 1) { place(pos, d + 1); return true; }
      }
      return false;
    }
    function pointingClaiming() {
      var bx, d, k, c, did = false, cells, b, rows, cols, u, boxes, x;
      for (bx = 0; bx < 9; bx++) {
        cells = UNITS[18 + bx];
        for (d = 0; d < 9; d++) {
          b = 1 << d; rows = 0; cols = 0;
          for (k = 0; k < 9; k++) { c = cells[k]; if (cand[c] & b) { rows |= 1 << ROW[c]; cols |= 1 << COL[c]; } }
          if (rows && PC[rows] === 1) {
            var line = UNITS[LOWDIG[rows] - 1];
            for (k = 0; k < 9; k++) { x = line[k]; if (BOX[x] !== bx && elim(x, b)) did = true; }
            if (did) return true;
          }
          if (cols && PC[cols] === 1) {
            var line2 = UNITS[9 + LOWDIG[cols] - 1];
            for (k = 0; k < 9; k++) { x = line2[k]; if (BOX[x] !== bx && elim(x, b)) did = true; }
            if (did) return true;
          }
        }
      }
      for (u = 0; u < 18; u++) {
        cells = UNITS[u];
        for (d = 0; d < 9; d++) {
          b = 1 << d; boxes = 0;
          for (k = 0; k < 9; k++) { c = cells[k]; if (cand[c] & b) boxes |= 1 << BOX[c]; }
          if (boxes && PC[boxes] === 1) {
            var bc = UNITS[18 + LOWDIG[boxes] - 1];
            for (k = 0; k < 9; k++) {
              x = bc[k];
              if ((u < 9 ? ROW[x] !== u : COL[x] !== u - 9) && elim(x, b)) did = true;
            }
            if (did) return true;
          }
        }
      }
      return false;
    }
    function nakedSubset(n) {
      for (var u = 0; u < 27; u++) {
        var cells = UNITS[u], list = [], k, a, b, c;
        for (k = 0; k < 9; k++) { var pc = PC[cand[cells[k]]]; if (!val[cells[k]] && pc >= 2 && pc <= n) list.push(cells[k]); }
        var L = list.length;
        for (a = 0; a < L; a++) for (b = a + 1; b < L; b++) {
          if (n === 2) {
            var m2 = cand[list[a]] | cand[list[b]];
            if (PC[m2] === 2) {
              var d2 = false;
              for (k = 0; k < 9; k++) { c = cells[k]; if (!val[c] && c !== list[a] && c !== list[b] && elim(c, m2)) d2 = true; }
              if (d2) return true;
            }
          } else {
            for (c = b + 1; c < L; c++) {
              var m3 = cand[list[a]] | cand[list[b]] | cand[list[c]];
              if (PC[m3] === 3) {
                var d3 = false;
                for (k = 0; k < 9; k++) { var x = cells[k]; if (!val[x] && x !== list[a] && x !== list[b] && x !== list[c] && elim(x, m3)) d3 = true; }
                if (d3) return true;
              }
            }
          }
        }
      }
      return false;
    }
    function hiddenSubset(n) {
      for (var u = 0; u < 27; u++) {
        var cells = UNITS[u], pos = [], ds = [], d, k;
        for (d = 0; d < 9; d++) {
          var m = 0, b = 1 << d;
          for (k = 0; k < 9; k++) if (cand[cells[k]] & b) m |= 1 << k;
          pos[d] = m;
          if (PC[m] >= 2 && PC[m] <= n) ds.push(d);
        }
        var L = ds.length, a, bb, c;
        for (a = 0; a < L; a++) for (bb = a + 1; bb < L; bb++) {
          if (n === 2) {
            if (PC[pos[ds[a]] | pos[ds[bb]]] === 2) { if (hiddenApply(cells, pos[ds[a]] | pos[ds[bb]], (1 << ds[a]) | (1 << ds[bb]))) return true; }
          } else {
            for (c = bb + 1; c < L; c++) {
              var pm = pos[ds[a]] | pos[ds[bb]] | pos[ds[c]];
              if (PC[pm] === 3 && hiddenApply(cells, pm, (1 << ds[a]) | (1 << ds[bb]) | (1 << ds[c]))) return true;
            }
          }
        }
      }
      return false;
    }
    function hiddenApply(cells, posMask, keep) {
      var did = false;
      for (var k = 0; k < 9; k++) if ((posMask >> k) & 1) { var c = cells[k]; if (cand[c] & ~keep) { cand[c] &= keep; did = true; } }
      return did;
    }
    function fish(n) {
      for (var d = 0; d < 9; d++) {
        var b = 1 << d;
        for (var orient = 0; orient < 2; orient++) {
          var lines = [], masks = [], line, cover;
          for (line = 0; line < 9; line++) {
            var m = 0, solved = false;
            for (cover = 0; cover < 9; cover++) {
              var c = orient ? cover * 9 + line : line * 9 + cover;
              if (val[c] === d + 1) solved = true;
              if (cand[c] & b) m |= 1 << cover;
            }
            if (!solved && PC[m] >= 2 && PC[m] <= n) { lines.push(line); masks.push(m); }
          }
          var L = lines.length, i, j, k;
          for (i = 0; i < L; i++) for (j = i + 1; j < L; j++) {
            if (n === 2) { if (PC[masks[i] | masks[j]] === 2 && fishApply(b, orient, [lines[i], lines[j]], masks[i] | masks[j])) return true; }
            else for (k = j + 1; k < L; k++) {
              var um = masks[i] | masks[j] | masks[k];
              if (PC[um] === 3 && fishApply(b, orient, [lines[i], lines[j], lines[k]], um)) return true;
            }
          }
        }
      }
      return false;
    }
    function fishApply(b, orient, base, um) {
      var did = false;
      for (var cover = 0; cover < 9; cover++) if ((um >> cover) & 1) {
        for (var line = 0; line < 9; line++) {
          if (base.indexOf(line) >= 0) continue;
          var c = orient ? cover * 9 + line : line * 9 + cover;
          if (elim(c, b)) did = true;
        }
      }
      return did;
    }
    function xyWing() {
      for (var p = 0; p < 81; p++) {
        if (val[p] || PC[cand[p]] !== 2) continue;
        var pp = PEERS[p], k, l;
        for (k = 0; k < 20; k++) {
          var q = pp[k];
          if (val[q] || PC[cand[q]] !== 2 || PC[cand[p] & cand[q]] !== 1) continue;
          var cz = cand[q] & ~cand[p], want = (cand[p] & ~cand[q]) | cz;
          for (l = 0; l < 20; l++) {
            var r = pp[l];
            if (r === q || val[r] || cand[r] !== want) continue;
            var did = false;
            for (var x = 0; x < 81; x++) if (!val[x] && ISPEER[q * 81 + x] && ISPEER[r * 81 + x] && x !== p && elim(x, cz)) did = true;
            if (did) return true;
          }
        }
      }
      return false;
    }

    while (remaining > 0) {
      steps++;
      if (nakedSingle() || hiddenSingle()) { if (level < 1) level = 1; continue; }
      if (pointingClaiming() || nakedSubset(2)) { if (level < 2) level = 2; continue; }
      if (hiddenSubset(2) || nakedSubset(3) || fish(2)) { if (level < 3) level = 3; continue; }
      if (fish(3) || xyWing() || hiddenSubset(3)) { if (level < 4) level = 4; continue; }
      stuck = true; level = 4; break;
    }
    return { level: level || 1, stuck: stuck, steps: steps };
  }

  /* ---------- generator ---------- */
  function toStr(a) { var s = ''; for (var i = 0; i < 81; i++) s += a[i]; return s; }

  function attemptOnce(level, rng) {
    var sol = randomSolution(rng), rg = RANGES[level];
    var target = rg[0] + Math.floor(rng() * (rg[1] - rg[0] + 1));
    var puz = sol.slice(), order = [], i, clues = 81;
    for (i = 0; i < 81; i++) order.push(i);
    shuffle(order, rng);
    for (i = 0; i < 81 && clues > target; i++) {
      var c = order[i], d = puz[c];
      puz[c] = 0;
      if (solve(puz, 2).count !== 1) puz[c] = d; else clues--;
    }
    var gr = grade(puz);
    return { puzzle: toStr(puz), solution: toStr(sol), level: gr.level, stuck: gr.stuck, clues: clues, range: rg };
  }

  // Incremental generator: call step() repeatedly (one attempt each) until it returns a puzzle.
  function generator(level, rng) {
    var attempts = 0, best = null, bestScore = 1e9;
    return {
      step: function () {
        attempts++;
        var p = attemptOnce(level, rng), rg = RANGES[level];
        var okClues = p.clues <= rg[1] + 2;
        if (p.level === level && okClues) { p.attempts = attempts; p.approx = false; return p; }
        var score = Math.abs(p.level - level) * 100 + Math.max(0, p.clues - rg[1]);
        if (score < bestScore) { bestScore = score; best = p; }
        if (attempts >= MAX_ATTEMPTS) { best.attempts = attempts; best.approx = true; return best; }
        return null;
      }
    };
  }
  function generate(level, rng) {
    var g = generator(level, rng || cryptoRng()), r;
    while (!(r = g.step())) { /* keep trying */ }
    return r;
  }
  function daily(dateStr) { return generate(2, rngFromSeed('fg-sudoku-daily:' + dateStr)); }

  return {
    LEVELS: LEVELS, RANGES: RANGES, PEERS: PEERS, ROW: ROW, COL: COL, BOX: BOX, UNITS: UNITS, PC: PC,
    solve: solve, countSolutions: countSolutions, randomSolution: randomSolution, isValidSolution: isValidSolution,
    candidates: candidates, hintSingles: hintSingles, grade: grade,
    generator: generator, generate: generate, daily: daily, rngFromSeed: rngFromSeed, cryptoRng: cryptoRng
  };
})();
