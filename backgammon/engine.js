/* Backgammon engine: pure rules + computer player. No DOM. Used by backgammon.js and by headless tests.
 *
 * Board: s.b[1..24] signed counts (white/human = player 0 = positive, dark/computer = player 1 = negative).
 * White moves 24 -> 1 (home 1..6), dark moves 1 -> 24 (home 19..24).
 * Virtual points: white bar = 25, dark bar = 0; white off = 0, dark off = 25.
 * s.bar[p], s.off[p] hold the counts.
 * A move is {f, t, d, off, hit}: from point, to point, die used, bearing off?, hits a blot?
 */
var BG = (function () {
  'use strict';

  function sg(p) { return p === 0 ? 1 : -1; }
  function barPt(p) { return p === 0 ? 25 : 0; }
  function offPt(p) { return p === 0 ? 0 : 25; }
  function pipOf(f, p) { return p === 0 ? f : 25 - f; }

  function newBoard() {
    var b = [], i;
    for (i = 0; i <= 25; i++) b.push(0);
    b[24] = 2; b[13] = 5; b[8] = 3; b[6] = 5;
    b[1] = -2; b[12] = -5; b[17] = -3; b[19] = -5;
    return { b: b, bar: [0, 0], off: [0, 0] };
  }
  // Test helper: spec = {w:{24:2,...}, d:{1:2,...}, bar:[0,0], off:[0,0]}
  function fromSpec(spec) {
    var s = { b: [], bar: (spec.bar || [0, 0]).slice(), off: (spec.off || [0, 0]).slice() }, i;
    for (i = 0; i <= 25; i++) s.b.push(0);
    for (i in (spec.w || {})) s.b[+i] = spec.w[i];
    for (i in (spec.d || {})) s.b[+i] = -spec.d[i];
    return s;
  }
  function clone(s) { return { b: s.b.slice(), bar: s.bar.slice(), off: s.off.slice() }; }
  function key(s) { return s.b.join(',') + '|' + s.bar[0] + s.bar[1] + '|' + s.off[0] + s.off[1]; }
  function count(s, p) { // total checkers of p
    var n = s.bar[p] + s.off[p], i, sgn = sg(p);
    for (i = 1; i <= 24; i++) if (s.b[i] * sgn > 0) n += s.b[i] * sgn;
    return n;
  }
  function pips(s, p) {
    var n = s.bar[p] * 25, i, sgn = sg(p), c;
    for (i = 1; i <= 24; i++) { c = s.b[i] * sgn; if (c > 0) n += c * pipOf(i, p); }
    return n;
  }
  function allHome(s, p) {
    if (s.bar[p] > 0) return false;
    var i, sgn = sg(p);
    for (i = 1; i <= 24; i++) {
      if (s.b[i] * sgn > 0 && (p === 0 ? i > 6 : i < 19)) return false;
    }
    return true;
  }
  function hasContact(s) {
    var maxW = s.bar[0] > 0 ? 25 : 0, minD = s.bar[1] > 0 ? 0 : 99, i;
    for (i = 1; i <= 24; i++) {
      if (s.b[i] > 0 && i > maxW) maxW = i;
      if (s.b[i] < 0 && i < minD) minD = i;
    }
    return maxW > minD;
  }

  function distinct(a) { var r = [], i; for (i = 0; i < a.length; i++) if (r.indexOf(a[i]) < 0) r.push(a[i]); return r; }
  function without(a, d) { var r = a.slice(), i = r.indexOf(d); if (i >= 0) r.splice(i, 1); return r; }

  // Single-die moves for player p with die d (ignores the must-use-both-dice rule).
  function singleMoves(s, p, d) {
    var res = [], sgn = sg(p), dir = -sgn, f, t, c, opp;
    if (s.bar[p] > 0) {
      f = barPt(p); t = f + dir * d; opp = -s.b[t] * sgn;
      if (opp < 2) res.push({ f: f, t: t, d: d, off: false, hit: opp === 1 });
      return res;
    }
    var home = allHome(s, p), maxPip = 0, pf;
    if (home) for (f = 1; f <= 24; f++) if (s.b[f] * sgn > 0 && pipOf(f, p) > maxPip) maxPip = pipOf(f, p);
    for (f = 1; f <= 24; f++) {
      if (s.b[f] * sgn <= 0) continue;
      t = f + dir * d;
      if (t >= 1 && t <= 24) {
        opp = -s.b[t] * sgn;
        if (opp < 2) res.push({ f: f, t: t, d: d, off: false, hit: opp === 1 });
      } else if (home) {
        pf = pipOf(f, p);
        if (pf === d || (pf < d && pf === maxPip)) res.push({ f: f, t: offPt(p), d: d, off: true, hit: false });
      }
    }
    return res;
  }
  function applyIn(s, p, m) {
    var sgn = sg(p);
    if (m.f === barPt(p)) s.bar[p]--; else s.b[m.f] -= sgn;
    if (m.off) s.off[p]++;
    else {
      if (s.b[m.t] * sgn === -1) { s.b[m.t] = 0; s.bar[1 - p]++; }
      s.b[m.t] += sgn;
    }
  }
  function apply(s, p, m) { var c = clone(s); applyIn(c, p, m); return c; }

  function maxDepth(s, p, rem, memo) {
    if (!rem.length) return 0;
    var k = key(s) + '#' + rem.join(''), v = memo[k];
    if (v !== undefined) return v;
    var best = 0, ds = distinct(rem), i, j, ms, n;
    for (i = 0; i < ds.length && best < rem.length; i++) {
      ms = singleMoves(s, p, ds[i]);
      for (j = 0; j < ms.length; j++) {
        n = 1 + maxDepth(apply(s, p, ms[j]), p, without(rem, ds[i]), memo);
        if (n > best) best = n;
        if (best === rem.length) break;
      }
    }
    memo[k] = best;
    return best;
  }

  // Legal next single moves given remaining dice, honoring max-dice and larger-die rules.
  function legalMoves(s, p, rem) {
    var memo = {}, M = maxDepth(s, p, rem, memo);
    if (M === 0) return [];
    var out = [], ds = distinct(rem), i, j, ms;
    for (i = 0; i < ds.length; i++) {
      ms = singleMoves(s, p, ds[i]);
      for (j = 0; j < ms.length; j++) {
        if (1 + maxDepth(apply(s, p, ms[j]), p, without(rem, ds[i]), memo) === M) out.push(ms[j]);
      }
    }
    if (M === 1 && ds.length === 2) {
      var big = Math.max(ds[0], ds[1]), bigOnly = out.filter(function (m) { return m.d === big; });
      if (bigOnly.length) out = bigOnly;
    }
    return out;
  }

  // Destinations reachable by one checker from f using one or more remaining dice: {t: [moves]} (shortest path).
  function reach(s, p, rem, f) {
    var res = {};
    (function rec(st, r, from, path) {
      var ms = legalMoves(st, p, r), i, m, p2;
      for (i = 0; i < ms.length; i++) {
        m = ms[i];
        if (m.f !== from) continue;
        p2 = path.concat([m]);
        if (!res[m.t] || res[m.t].length > p2.length) res[m.t] = p2;
        if (!m.off) rec(apply(st, p, m), without(r, m.d), m.t, p2);
      }
    })(s, rem, f, []);
    return res;
  }

  // All legal complete turns (deduplicated by final position): [{moves, state}]
  function sequences(s, p, dice) {
    var seen = {}, out = {}, best = 0, rem0 = dice.slice().sort(function (a, b) { return b - a; });
    (function rec(st, rem, moves) {
      var k = key(st) + '#' + rem.join('');
      if (seen[k]) return;
      seen[k] = 1;
      var any = false, ds = distinct(rem), i, j, ms;
      for (i = 0; i < ds.length; i++) {
        ms = singleMoves(st, p, ds[i]);
        for (j = 0; j < ms.length; j++) {
          any = true;
          rec(apply(st, p, ms[j]), without(rem, ds[i]), moves.concat([ms[j]]));
        }
      }
      if (!any && moves.length >= best) {
        if (moves.length > best) { best = moves.length; out = {}; }
        var fk = key(st);
        if (!out[fk]) out[fk] = { moves: moves, state: st };
      }
    })(s, rem0, []);
    var list = [], k2;
    if (best === 0) return list;
    for (k2 in out) list.push(out[k2]);
    var ds0 = distinct(rem0);
    if (best === 1 && ds0.length === 2) {
      var big = rem0[0], bo = list.filter(function (e) { return e.moves[0].d === big; });
      if (bo.length) list = bo;
    }
    return list;
  }

  /* ---------- result ---------- */
  function winner(s) { return s.off[0] === 15 ? 0 : (s.off[1] === 15 ? 1 : null); }
  // 1 single, 2 gammon, 3 backgammon
  function resultMult(s, w) {
    var l = 1 - w, i;
    if (s.off[l] > 0) return 1;
    if (s.bar[l] > 0) return 3;
    for (i = 1; i <= 24; i++) {
      if (w === 0 && i <= 6 && s.b[i] < 0) return 3;
      if (w === 1 && i >= 19 && s.b[i] > 0) return 3;
    }
    return 2;
  }

  /* ---------- evaluation ---------- */
  var BACKW = 2.5, BACKD = 6;
  var PV = [0, 0.5, 1, 2.5, 5, 7, 5.5, 6, 4, 2.5, 2, 1.5, 1, 1.5, 0.5, 0.5, 0.5, 0.5, 2, 2, 4, 2.5, 1, 0.5, 1];

  // Number of the 36 rolls with which player (1-p) can hit a blot of p on point x.
  function shots(s, p, x) {
    var o = 1 - p, od = o === 0 ? -1 : 1, osg = sg(o), psg = sg(p), ys = [], y, a, b, hit, i, dist, cnt = 0, w, k, n, ok;
    if (s.bar[o] > 0) ys.push(barPt(o));
    else for (y = 1; y <= 24; y++) if (s.b[y] * osg > 0) ys.push(y);
    var combos = s.bar[o] < 2;
    function open(pt) { return s.b[pt] * psg < 2; }
    for (a = 1; a <= 6; a++) for (b = a; b <= 6; b++) {
      w = a === b ? 1 : 2; hit = false;
      for (i = 0; i < ys.length && !hit; i++) {
        y = ys[i]; dist = (x - y) * od;
        if (dist < 1) continue;
        if (a === b) {
          if (dist % a === 0 && dist / a <= (combos ? 4 : 1)) {
            n = dist / a; ok = true;
            for (k = 1; k < n; k++) if (!open(y + od * a * k)) { ok = false; break; }
            if (ok) hit = true;
          }
        } else if (dist === a || dist === b) hit = true;
        else if (combos && dist === a + b && (open(y + od * a) || open(y + od * b))) hit = true;
      }
      if (hit) cnt += w;
    }
    return cnt;
  }

  function evaluate(s, p) {
    var o = 1 - p, sgn = sg(p), osgn = sg(o), v = pips(s, o) - pips(s, p), q, pt, c, i;
    if (!hasContact(s)) {
      var home = 0;
      for (i = 1; i <= 24; i++) { c = s.b[i] * sgn; if (c > 0 && (p === 0 ? i <= 6 : i >= 19)) home += c; }
      return v + 1.0 * home + 1.5 * s.off[p];
    }
    var oppHome = 0, myHome = 0, run = 0;
    for (q = 1; q <= 6; q++) { if (s.b[p === 0 ? 25 - q : q] * osgn >= 2) oppHome++; } // opp home points made (opp's q = my 25-q)
    for (q = 1; q <= 6; q++) { if (s.b[p === 0 ? q : 25 - q] * sgn >= 2) myHome++; }
    v += 2 * s.bar[o] - 4 * s.bar[p];
    v += s.bar[o] * 3 * myHome;
    v -= s.bar[p] * 3 * oppHome;
    var behind = Math.max(0, pips(s, p) - pips(s, o)), back = 0;
    for (q = 24; q >= 1; q--) {
      pt = p === 0 ? q : 25 - q; c = s.b[pt] * sgn;
      if (c > 0 && q >= 19) back += c;
      if (c >= 2) {
        v += PV[q]; run++;
        if (c > 3) v -= 1.5 * (c - 3);
        if (run >= 3) v += run * 0.9;
      } else {
        run = 0;
        if (c === 1) v -= shots(s, p, pt) / 36 * ((25 - q) + 10 + 2 * oppHome) * 2.2;
      }
    }
    v -= back * (BACKW + behind / BACKD);
    return v;
  }

  function chooseMoves(s, p, dice) {
    var seqs = sequences(s, p, dice), best = -1e9, pick = null, i, sc;
    for (i = 0; i < seqs.length; i++) {
      sc = evaluate(seqs[i].state, p) + Math.random() * 0.6;
      if (sc > best) { best = sc; pick = seqs[i]; }
    }
    return pick ? pick.moves : [];
  }

  /* ---------- cube ---------- */
  function logistic(z) { return 1 / (1 + Math.exp(-1.702 * z)); }
  // Estimated probability that p wins from this position.
  function winProb(s, p, onRoll) {
    var o = 1 - p, M = pips(s, p), O = pips(s, o), avg = (M + O) / 2 || 1, z;
    if (!hasContact(s)) {
      z = (O - M + (onRoll ? 4 : -4)) / (1.6 * Math.sqrt(avg));
    } else {
      z = ((evaluate(s, p) - evaluate(s, o)) / 2 + (onRoll ? 8 : -8)) / (25 + 0.1 * avg);
    }
    return logistic(z);
  }
  function shouldDouble(s, p) {
    var wp = winProb(s, p, true), contact = hasContact(s);
    return wp >= 0.70 && wp <= (contact ? 0.86 : 0.93);
  }
  // taker = player deciding whether to accept a double (the doubler is about to roll).
  function shouldTake(s, taker) {
    var wp = winProb(s, taker, false);
    return wp >= (hasContact(s) ? 0.26 : 0.24);
  }

  return {
    newBoard: newBoard, fromSpec: fromSpec, clone: clone, key: key, count: count, pips: pips, allHome: allHome,
    hasContact: hasContact, singleMoves: singleMoves, apply: apply, legalMoves: legalMoves, reach: reach,
    sequences: sequences, winner: winner, resultMult: resultMult, evaluate: evaluate, shots: shots,
    chooseMoves: chooseMoves, winProb: winProb, shouldDouble: shouldDouble, shouldTake: shouldTake,
    barPt: barPt, offPt: offPt, pipOf: pipOf
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BG;
