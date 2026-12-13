/* Tiến Lên (Thirteen). Core is UI-free (TienLenCore); the UI below is skipped when there is no document.
 * Card ids come from common/cards.js (0..51, suit = id/13|0: 0 spade, 1 heart, 2 diamond, 3 club, rank = id%13+2).
 * Tiến Lên order: ranks 3..K, A, 2 (low to high); suits spade < club < diamond < heart. */
var TienLenCore = (function () {
  'use strict';
  var SUIT_TL = [0, 3, 2, 1]; // Cards suit index -> Tiến Lên suit strength
  var C3S = 1;                // 3 of spades
  var KIND = ['', 'single', 'pair', 'triple', 'quad'];

  function rk(id) { var r = id % 13 + 2; return r === 2 ? 15 : r; }
  function str(id) { return rk(id) * 4 + SUIT_TL[(id / 13) | 0]; }
  function byStr(a, b) { return str(a) - str(b); }
  function bySuit(a, b) { return SUIT_TL[(a / 13) | 0] - SUIT_TL[(b / 13) | 0] || str(a) - str(b); }
  function sortHand(hand, mode) { return hand.sort(mode === 'suit' ? bySuit : byStr); }

  // ---- combinations ----
  // Returns {kind, n, len, top, cards(sorted)} or null. kind: single pair triple quad seq dseq.
  function analyze(cards) {
    var n = cards.length, i;
    if (!n) return null;
    var cs = cards.slice().sort(byStr);
    for (i = 0; i < n; i++) if (typeof cs[i] !== 'number' || cs[i] < 0 || cs[i] > 51 || cs[i] % 1) return null;
    for (i = 1; i < n; i++) if (cs[i] === cs[i - 1]) return null;
    var top = str(cs[n - 1]), same = true;
    for (i = 1; i < n; i++) if (rk(cs[i]) !== rk(cs[0])) same = false;
    if (n <= 4 && same) return { kind: KIND[n], n: n, len: 1, top: top, cards: cs };
    var ok, j;
    if (n >= 3) {
      ok = true;
      for (i = 0; i < n; i++) if (rk(cs[i]) !== rk(cs[0]) + i || rk(cs[i]) >= 15) ok = false;
      if (ok) return { kind: 'seq', n: n, len: n, top: top, cards: cs };
    }
    if (n >= 6 && n % 2 === 0) {
      ok = true;
      for (j = 0; j < n / 2; j++) {
        var a = cs[2 * j], b = cs[2 * j + 1];
        if (rk(a) !== rk(b) || rk(a) !== rk(cs[0]) + j || rk(a) >= 15) ok = false;
      }
      if (ok) return { kind: 'dseq', n: n, len: n / 2, top: top, cards: cs };
    }
    return null;
  }

  // Does `nw` beat the table combination `cur`? (cur null = leading, anything goes)
  function beats(cur, nw) {
    if (!cur) return true;
    if (cur.kind === nw.kind && cur.len === nw.len) return nw.top > cur.top;
    var two = rk(cur.cards[0]) === 15;
    if (cur.kind === 'single' && two) return nw.kind === 'quad' || (nw.kind === 'dseq' && nw.len === 3);
    if (cur.kind === 'pair' && two) return nw.kind === 'quad' || (nw.kind === 'dseq' && nw.len === 4);
    if (cur.kind === 'triple' && two) return nw.kind === 'dseq' && nw.len === 5;
    if (cur.kind === 'quad') return nw.kind === 'dseq' && nw.len >= 4;
    if (cur.kind === 'dseq' && cur.len === 3) return nw.kind === 'quad' || (nw.kind === 'dseq' && nw.len === 4);
    return false;
  }

  function describe(c) {
    switch (c.kind) {
      case 'single': return 'Single';
      case 'pair': return 'Pair';
      case 'triple': return 'Triple';
      case 'quad': return 'Four of a kind';
      case 'seq': return 'Sequence of ' + c.len;
      default: return c.len + '-pair sequence';
    }
  }

  function byRank(hand) {
    var by = {};
    hand.slice().sort(byStr).forEach(function (c) { (by[rk(c)] = by[rk(c)] || []).push(c); });
    return by;
  }

  // Candidate combinations in a hand. Sequences keep the lowest suits except for the top rank, which is
  // varied; this is exhaustive as far as "does a legal beating play exist" is concerned.
  function candidates(hand) {
    var by = byRank(hand), out = [], r, s, e, k, i, j;
    function add(cs) { var a = analyze(cs); if (a) out.push(a); }
    for (r = 3; r <= 15; r++) {
      var a = by[r]; if (!a) continue;
      for (i = 0; i < a.length; i++) {
        add([a[i]]);
        for (j = i + 1; j < a.length; j++) {
          add([a[i], a[j]]);
          for (k = j + 1; k < a.length; k++) {
            add([a[i], a[j], a[k]]);
          }
        }
      }
      if (a.length === 4) add([a[0], a[1], a[2], a[3]]);
    }
    for (s = 3; s <= 14; s++) {
      for (e = s; e <= 14 && by[e]; e++) {
        if (e - s + 1 < 3) continue;
        var base = [];
        for (r = s; r < e; r++) base.push(by[r][0]);
        for (i = 0; i < by[e].length; i++) add(base.concat(by[e][i]));
      }
      for (e = s; e <= 14 && by[e] && by[e].length >= 2; e++) {
        if (e - s + 1 < 3) continue;
        var b2 = [];
        for (r = s; r < e; r++) b2.push(by[r][0], by[r][1]);
        for (i = 0; i < by[e].length; i++) for (j = i + 1; j < by[e].length; j++) add(b2.concat(by[e][i], by[e][j]));
      }
    }
    return out;
  }

  // ---- state ----
  function shuffleDeck(rng) {
    var d = [], i;
    for (i = 0; i < 52; i++) d.push(i);
    if (typeof Cards !== 'undefined' && Cards.shuffle) return Cards.shuffle(d, rng);
    for (i = 51; i > 0; i--) { var j = Math.floor((rng || Math.random)() * (i + 1)), t = d[i]; d[i] = d[j]; d[j] = t; }
    return d;
  }
  function instantKind(hand) {
    var cnt = {}, r, pairs = 0, dragon = true;
    hand.forEach(function (c) { cnt[rk(c)] = (cnt[rk(c)] || 0) + 1; });
    if (cnt[15] === 4) return 'four 2s';
    for (r = 3; r <= 14; r++) if (!cnt[r]) dragon = false;
    if (dragon) return 'a dragon (3 to A)';
    for (r = 3; r <= 15; r++) pairs += Math.floor((cnt[r] || 0) / 2);
    if (pairs >= 6) return 'six pairs';
    return null;
  }

  function newMatch(opts, rng) {
    var S = {
      v: 1, opts: { instantWins: !!(opts && opts.instantWins), playToLast: !!(opts && opts.playToLast) },
      gameNo: 0, wins: [0, 0, 0, 0], pen: [0, 0, 0, 0], lastWinner: -1
    };
    deal(S, rng);
    return S;
  }
  function deal(S, rng) {
    var d = shuffleDeck(rng), p;
    S.hands = [d.slice(0, 13), d.slice(13, 26), d.slice(26, 39), d.slice(39, 52)];
    S.pile = []; S.cur = null; S.passed = [false, false, false, false]; S.out = [false, false, false, false];
    S.finish = []; S.roundOver = false; S.round = 1; S.plays = 0; S.result = null; S.counted = false; S.instant = null;
    S.mustInclude3 = S.lastWinner < 0;
    S.turn = S.lastWinner >= 0 ? S.lastWinner : 0;
    if (S.lastWinner < 0) for (p = 0; p < 4; p++) if (S.hands[p].indexOf(C3S) >= 0) S.turn = p;
    S.phase = 'play';
    if (S.opts.instantWins) {
      for (var i = 0; i < 4; i++) {
        var q = (S.turn + i) % 4, k = instantKind(S.hands[q]);
        if (k) { S.instant = { p: q, kind: k }; S.finish = [q]; endGame(S); break; }
      }
    }
    return S;
  }
  function nextGame(S, rng) {
    if (S.phase !== 'gameover') return S;
    S.gameNo++;
    return deal(S, rng);
  }
  function endGame(S) {
    var order = S.finish.slice(), rest = [], p;
    if (S.instant) { for (p = 1; p < 4; p++) rest.push((S.instant.p + p) % 4); }
    else {
      for (p = 0; p < 4; p++) if (order.indexOf(p) < 0) rest.push(p);
      rest.sort(function (a, b) { return S.hands[a].length - S.hands[b].length || a - b; });
    }
    order = order.concat(rest);
    var left = S.hands.map(function (h) { return h.length; });
    for (p = 0; p < 4; p++) S.pen[p] += left[p];
    S.wins[order[0]]++;
    S.lastWinner = order[0];
    S.result = { order: order, left: left, instant: S.instant };
    S.phase = 'gameover';
  }

  function legalMoves(S, p) {
    var cs = candidates(S.hands[p]);
    if (S.cur) return cs.filter(function (c) { return beats(S.cur, c); });
    if (S.mustInclude3) return cs.filter(function (c) { return c.cards.indexOf(C3S) >= 0; });
    return cs;
  }
  function isLegal(S, p, ids) {
    if (S.phase !== 'play' || S.roundOver || S.turn !== p || !Array.isArray(ids)) return false;
    var hand = S.hands[p], i;
    for (i = 0; i < ids.length; i++) if (hand.indexOf(ids[i]) < 0) return false;
    var comb = analyze(ids);
    if (!comb) return false;
    if (!S.cur) return !S.mustInclude3 || ids.indexOf(C3S) >= 0;
    return beats(S.cur, comb);
  }
  function activeCount(S) { return S.out.filter(function (o) { return !o; }).length; }
  // Pick the next player who can still act this round, or end the round.
  function advance(S, actor) {
    var cp = S.cur.p, i;
    for (i = 1; i <= 4; i++) {
      var q = (actor + i) % 4;
      if (q !== cp && !S.out[q] && !S.passed[q]) { S.turn = q; return; }
    }
    S.roundOver = true; S.turn = cp;
  }
  function playCards(S, p, ids) {
    if (!isLegal(S, p, ids)) throw new Error('illegal play');
    var comb = analyze(ids), prev = S.cur, hand = S.hands[p];
    comb.cards.forEach(function (c) { hand.splice(hand.indexOf(c), 1); S.pile.push(c); });
    comb.p = p;
    comb.chop = !!prev && !(prev.kind === comb.kind && prev.len === comb.len);
    S.cur = comb; S.plays++; S.mustInclude3 = false;
    if (!hand.length) {
      S.out[p] = true; S.finish.push(p);
      var act = activeCount(S);
      if (!S.opts.playToLast || act <= 1) { endGame(S); return comb; }
    }
    advance(S, p);
    return comb;
  }
  function passTurn(S, p) {
    if (S.phase !== 'play' || S.roundOver || S.turn !== p || !S.cur) throw new Error('illegal pass');
    S.passed[p] = true;
    advance(S, p);
  }
  // After roundOver: the last player to play leads; if they are out, the next active player clockwise.
  function resolveRound(S) {
    if (S.phase !== 'play' || !S.roundOver) return;
    var w = S.cur.p, i;
    if (S.out[w]) for (i = 1; i <= 4; i++) { var q = (w + i) % 4; if (!S.out[q]) { w = q; break; } }
    S.cur = null; S.roundOver = false; S.passed = [false, false, false, false]; S.round++; S.turn = w;
  }

  // ---- AI ----
  function build(byIn, mode) {
    var by = {}, r, groups = [], maxc = mode === 1 ? 3 : 1;
    for (r = 3; r <= 15; r++) if (byIn[r]) by[r] = byIn[r].slice();
    if (mode) {
      for (;;) {
        var bs = 0, bl = 0, s, e;
        for (s = 3; s <= 12; s++) {
          for (e = s; e <= 14 && by[e] && by[e].length >= 1 && by[e].length <= maxc; e++) { /* extend run */ }
          if (e - s >= 3 && e - s > bl) { bl = e - s; bs = s; }
        }
        if (!bl) break;
        var g = [];
        for (r = bs; r < bs + bl; r++) g.push(by[r].shift());
        groups.push({ kind: 'seq', cards: g });
      }
    }
    for (r = 3; r <= 15; r++) if (by[r] && by[r].length) groups.push({ kind: KIND[by[r].length], cards: by[r] });
    return groups;
  }
  // Split a hand into the fewest plausible plays (sequences, pairs, triples, quads, singles).
  function partition(hand) {
    var by = byRank(hand), best = null;
    [2, 1, 0].forEach(function (m) { var g = build(by, m); if (!best || g.length < best.length) best = g; });
    return best;
  }

  // Returns an array of card ids to play, or null to pass.
  function aiMove(S, p) {
    var hand = S.hands[p], n = hand.length, cur = S.cur, i;
    var cands = legalMoves(S, p);
    if (!cands.length) return null;
    for (i = 0; i < cands.length; i++) if (cands[i].n === n) return cands[i].cards.slice();
    var minOpp = 99, oneLeft = false, oneLeftLive = false;
    for (i = 0; i < 4; i++) {
      if (i === p || S.out[i]) continue;
      var len = S.hands[i].length;
      if (len < minOpp) minOpp = len;
      if (len === 1) { oneLeft = true; if (!S.passed[i]) oneLeftLive = true; }
    }
    var P = partition(hand);
    if (!cur) {
      var g;
      if (S.mustInclude3) { for (i = 0; i < P.length; i++) if (P[i].cards.indexOf(C3S) >= 0) return P[i].cards.slice(); }
      var key = function (gr) {
        var a = analyze(gr.cards), k = a.top;
        if (a.cards.some(function (x) { return rk(x) === 15; })) k += 100;
        if (gr.kind === 'quad') k += 60;
        return k - (gr.cards.length - 1) * 3;
      };
      var pool = P;
      if (oneLeft) {
        var ns = P.filter(function (x) { return x.kind !== 'single'; });
        if (ns.length) pool = ns;
        else { var hi = hand.slice().sort(byStr).pop(); return [hi]; }
      }
      var bestG = null, bk = 1e9;
      pool.forEach(function (x) { var k = key(x); if (k < bk) { bk = k; bestG = x; } });
      return bestG.cards.slice();
    }
    var crit = minOpp <= 2 || n <= 5;
    if (cur.kind === 'single' && oneLeftLive) {
      var bs1 = null;
      cands.forEach(function (c) { if (c.kind === 'single' && (!bs1 || c.top > bs1.top)) bs1 = c; });
      if (bs1) return bs1.cards.slice();
    }
    var before = P.length, bestC = null, bestCost = 1e9;
    cands.forEach(function (c) {
      var rest = hand.filter(function (x) { return c.cards.indexOf(x) < 0; });
      var after = rest.length ? partition(rest).length : 0;
      var extra = Math.max(0, after - (before - 1));
      var chop = c.kind !== cur.kind || c.len !== cur.len;
      var cost = extra * 22, pen = 0;
      if (!chop) cost += (c.top - cur.top) / 4;
      var hasTwo = c.cards.some(function (x) { return rk(x) === 15; });
      if (hasTwo && !chop) pen += n > 6 ? 18 : 6;
      if (chop) pen += (rk(cur.cards[0]) === 15 && cur.kind !== 'quad' && cur.kind !== 'dseq') ? 8 : 25;
      else if (c.kind === 'quad' || c.kind === 'dseq') pen += 20;
      if (c.kind === 'single') { var r = rk(c.cards[0]); if (r >= 13 && r < 15) pen += (r - 12) * 4; }
      if (crit) pen /= 4;
      cost += pen;
      if (cost < bestCost) { bestCost = cost; bestC = c; }
    });
    if (!crit && bestCost > 36) return null;
    return bestC.cards.slice();
  }

  return {
    C3S: C3S, rk: rk, str: str, sortHand: sortHand, analyze: analyze, beats: beats, describe: describe,
    candidates: candidates, partition: partition, instantKind: instantKind,
    newMatch: newMatch, deal: deal, nextGame: nextGame, endGame: endGame, legalMoves: legalMoves, isLegal: isLegal,
    playCards: playCards, passTurn: passTurn, resolveRound: resolveRound, aiMove: aiMove
  };
})();

/* ---------------- UI ---------------- */
(function () {
  'use strict';
  if (typeof document === 'undefined') return; // headless tests load only TienLenCore
  var H = TienLenCore, C = Cards;
  var KEY_GAME = 'fg-tienlen-game-v1', KEY_SET = 'fg-tienlen-settings-v1', KEY_STATS = 'fg-tienlen-stats-v1';
  var AI_DELAY = 700, ROUND_PAUSE = 1000, SWEEP_MS = 420, AUTO_PASS = 900;
  var DEFAULT_NAMES = ['West', 'North', 'East'];
  var PLACES = ['1st', '2nd', '3rd', '4th'];
  var $ = function (id) { return document.getElementById(id); };

  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }

  var settings = Object.assign({ names: DEFAULT_NAMES.slice(), instantWins: false, playToLast: false, sort: 'rank' }, load(KEY_SET, {}));
  if (!Array.isArray(settings.names)) settings.names = DEFAULT_NAMES.slice();
  if (settings.sort !== 'suit') settings.sort = 'rank';
  var stats = Object.assign({ played: 0, won: 0 }, load(KEY_STATS, {}));
  var S = null, timer = null, justPlayed = -1, sweeping = false, holdOver = false, sel = [];
  var M = typeof Motion !== 'undefined' ? Motion : null;
  var dealPending = true, tapIdx = -1, trickKey = '', handKey = '', prevPassed = null;
  function idKey(el) { return el.dataset ? el.dataset.id : null; }

  function pname(p) {
    if (p === 0) return 'You';
    var n = String(settings.names[p - 1] || '').trim();
    return n || DEFAULT_NAMES[p - 1];
  }
  function opts() { return { instantWins: !!settings.instantWins, playToLast: !!settings.playToLast }; }

  // ---------- persistence ----------
  function validState(s) {
    if (!s || s.v !== 1 || !Array.isArray(s.hands) || s.hands.length !== 4 || !Array.isArray(s.pile)) return false;
    if (['play', 'gameover'].indexOf(s.phase) < 0 || !s.opts) return false;
    ['wins', 'pen', 'passed', 'out'].forEach(function (k) { if (!Array.isArray(s[k]) || s[k].length !== 4) s.bad = true; });
    if (s.bad || !Array.isArray(s.finish) || typeof s.turn !== 'number' || s.turn < 0 || s.turn > 3) return false;
    if (s.cur !== null && (!s.cur || !Array.isArray(s.cur.cards) || typeof s.cur.p !== 'number' || !H.analyze(s.cur.cards))) return false;
    var seen = {}, n = 0, ok = true;
    function add(c) { if (typeof c !== 'number' || c < 0 || c > 51 || seen[c]) ok = false; else { seen[c] = 1; n++; } }
    s.hands.forEach(function (h) { if (!Array.isArray(h)) ok = false; else h.forEach(add); });
    s.pile.forEach(add);
    return ok && n === 52;
  }
  function save() { if (S) store(KEY_GAME, S); }
  function saveStats() { store(KEY_STATS, stats); }

  // ---------- game control ----------
  function startNew() {
    S = H.newMatch(opts());
    resetUi(); post(); save(); step();
  }
  function resetUi() { justPlayed = -1; sweeping = false; sel = []; holdOver = false; dealPending = true; prevPassed = null; }
  function nextGame() {
    S.opts = opts();
    H.nextGame(S);
    resetUi(); post(); save(); step();
  }
  function post() {
    if (S.phase === 'gameover' && !S.counted) {
      S.counted = true; stats.played++;
      if (S.result.order[0] === 0) stats.won++;
      saveStats();
    }
  }
  function myTurn() { return S.phase === 'play' && !S.roundOver && S.turn === 0 && !sweeping; }
  function step() {
    clearTimeout(timer); timer = null;
    if (S && S.phase === 'gameover' && justPlayed >= 0 && !S.instant) {
      holdOver = true;
      timer = setTimeout(function () { timer = null; holdOver = false; render(); }, 1000);
    }
    render();
    if (!S || S.phase !== 'play') return;
    if (S.roundOver) { timer = setTimeout(sweep, ROUND_PAUSE); return; }
    if (S.turn !== 0) timer = setTimeout(aiMove, S.out[0] ? 350 : AI_DELAY);
    else if (!H.legalMoves(S, 0).length && S.cur) timer = setTimeout(autoPass, AUTO_PASS);
  }
  function aiMove() {
    timer = null;
    var p = S.turn, m = H.aiMove(S, p);
    if (m) H.playCards(S, p, m); else H.passTurn(S, p);
    justPlayed = m ? p : -1;
    post(); save(); step();
  }
  function autoPass() {
    timer = null;
    if (!myTurn()) return;
    H.passTurn(S, 0); sel = []; save(); step();
  }
  function sweep() {
    var w = S.cur.p;
    sweeping = true;
    $('cards').classList.add('sweep' + w);
    timer = setTimeout(function () {
      timer = null; sweeping = false;
      H.resolveRound(S); save(); step();
    }, SWEEP_MS);
  }
  function doPlay() {
    if (!myTurn()) return;
    if (!H.isLegal(S, 0, sel)) return;
    H.playCards(S, 0, sel);
    sel = []; justPlayed = 0; post(); save(); step();
  }
  function doPass() {
    if (!myTurn() || !S.cur) return;
    H.passTurn(S, 0); sel = []; save(); step();
  }
  function onHandTap(e) {
    var el = e.target.closest ? e.target.closest('.card') : null;
    if (!el || !S || S.phase !== 'play' || sweeping) return;
    var id = +el.dataset.id, i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1); else sel.push(id);
    tapIdx = Array.prototype.indexOf.call(handEl.children, el);
    render();
  }

  // ---------- rendering ----------
  var handEl = $('hand');
  function layoutFan(box, ratio) {
    var kids = box.children, n = kids.length;
    if (!n) return;
    var cw = kids[0].offsetWidth, avail = box.clientWidth;
    var st = n > 1 ? Math.min(cw * ratio, (avail - cw) / (n - 1)) : 0;
    var total = cw + st * (n - 1), off = Math.max(0, (avail - total) / 2);
    for (var i = 0; i < n; i++) { kids[i].style.left = (off + i * st) + 'px'; kids[i].style.zIndex = i + 1; }
  }
  function renderHand() {
    sel = sel.filter(function (c) { return S.hands[0].indexOf(c) >= 0; });
    var old = {}, order = H.sortHand(S.hands[0], settings.sort), key = order.join(',');
    Array.prototype.forEach.call(handEl.children, function (el) { old[el.dataset.id] = el; });
    var before = M && key !== handKey ? M.snap(handEl.children, idKey) : null;
    // origin of the lift stagger: the tapped card, else the middle of the cards that change
    var changed = [], i;
    order.forEach(function (id, k) { var e = old[id]; if (e && e.classList.contains('sel') !== (sel.indexOf(id) >= 0)) changed.push(k); });
    var origin = tapIdx >= 0 && tapIdx < order.length ? tapIdx : (changed.length ? changed[changed.length >> 1] : -1);
    tapIdx = -1;
    var keep = {};
    order.forEach(function (id, k) {
      var el = old[id] || C.el(id);
      keep[id] = 1;
      el.classList.add('hc');
      el.style.transitionDelay = M && changed.indexOf(k) >= 0 ? M.delay(k, origin, 40) + 'ms' : '';
      el.classList.toggle('sel', sel.indexOf(id) >= 0);
      if (handEl.children[k] !== el) handEl.insertBefore(el, handEl.children[k] || null);
    });
    Object.keys(old).forEach(function (id) { if (!keep[id] && old[id].parentNode === handEl) handEl.removeChild(old[id]); });
    layoutFan(handEl, 0.7);
    if (M && before && !dealPending) M.glide(handEl.children, before, idKey);
    handKey = key;
    if (M && dealPending && order.length) {
      dealPending = false;
      var mid = (order.length - 1) / 2;
      Array.prototype.forEach.call(handEl.children, function (el, k) { M.enter(el, Math.round(Math.abs(k - mid) * 40), 18); });
    }
  }
  // a played combination glides from where the cards were (hand) or from the seat that played them
  function glideTrick(box, before, fromSeat) {
    if (!M || M.reduced()) return;
    if (before && before.size) { M.glide(box.children, before, idKey, { origin: 0, step: 40, dur: M.MOVE }); return; }
    if (!fromSeat || !fromSeat.getBoundingClientRect) return;
    var s = fromSeat.getBoundingClientRect(), sx = s.left + s.width / 2, sy = s.top + s.height / 2;
    Array.prototype.forEach.call(box.children, function (el, i) {
      if (!el.animate) return;
      var r = el.getBoundingClientRect();
      el.animate([{ translate: (sx - r.left - r.width / 2) + 'px ' + (sy - r.top - r.height / 2) + 'px', opacity: .3 }, { translate: '0px 0px', opacity: 1 }],
        { duration: M.MOVE, easing: M.EASE, delay: i * 40, fill: 'backwards' });
    });
  }
  var handBefore = null;
  function renderTrick() {
    var box = $('cards'), label = $('combo-label');
    var key = S.cur ? S.cur.cards.join(',') : '';
    if (S.cur && key === trickKey) { // same pile as before: leave the cards (and any animation) alone
      label.textContent = pname(S.cur.p) + ' - ' + H.describe(S.cur) + (S.cur.chop ? ' (chop!)' : '');
      return;
    }
    var wasKey = trickKey, ghosts = [];
    trickKey = key;
    if (M && S.cur && wasKey && !sweeping) ghosts = Array.prototype.slice.call(box.children);
    box.textContent = ''; box.className = '';
    if (!S.cur) {
      if (M && wasKey && !holdOver) M.draw(box, { radius: 10 });
      label.textContent = S.phase === 'gameover' ? '' : (S.round > 1 || S.plays ? 'New round - ' : '') + pname(S.turn) + (S.turn === 0 ? ' lead' : ' leads');
      return;
    }
    var cur = S.cur;
    label.textContent = pname(cur.p) + ' - ' + H.describe(cur) + (cur.chop ? ' (chop!)' : '');
    cur.cards.forEach(function (id, i) {
      var el = C.el(id);
      el.classList.add('tc', 'pos' + cur.p);
      if (cur.chop) el.classList.add('chop');
      box.appendChild(el);
    });
    var fromSeat = justPlayed === cur.p && cur.p > 0 ? $('seat' + cur.p) : null;
    justPlayed = -1;
    layoutFan(box, 0.62);
    glideTrick(box, cur.p === 0 ? handBefore : null, fromSeat);
    // the previous pile eases down and fades out beneath the new cards
    ghosts.forEach(function (g) {
      g.style.zIndex = 0; g.style.pointerEvents = 'none'; box.appendChild(g);
      if (!g.animate) { g.remove(); return; }
      var a = g.animate([{ opacity: 1, translate: '0px 0px' }, { opacity: 0, translate: '0px 10px' }], { duration: M.MOVE, easing: M.EASE, fill: 'forwards' });
      a.onfinish = function () { g.remove(); };
    });
  }
  function tagFor(p) {
    if (S.out[p]) return PLACES[S.finish.indexOf(p)] ? ' ' + PLACES[S.finish.indexOf(p)] : ' Out';
    if (S.passed[p]) return ' Pass';
    return '';
  }
  function renderSeats() {
    for (var p = 1; p < 4; p++) {
      var seat = $('seat' + p), n = S.hands[p].length;
      seat.querySelector('.nm').textContent = pname(p);
      seat.querySelector('.cnt').textContent = n;
      var hp = seat.querySelector('.hp');
      if (S.out[p]) hp.textContent = 'Out (' + PLACES[S.finish.indexOf(p)] + ')';
      else if (S.passed[p]) hp.textContent = 'Pass';
      else if (n === 1) hp.textContent = '1 card left!';
      else hp.textContent = '';
      seat.classList.toggle('turn', S.phase === 'play' && !S.roundOver && S.turn === p);
      if (M && prevPassed && S.passed[p] && !prevPassed[p]) M.pulse(seat);
      seat.classList.toggle('last', !!S.cur && S.cur.p === p);
      seat.classList.toggle('passed', !!S.passed[p]);
      seat.classList.toggle('warn', n === 1 && S.phase === 'play');
      seat.classList.toggle('empty', n === 0);
    }
  }
  function renderScorebar() {
    var firstPass = prevPassed;
    var chips = document.querySelectorAll('#scorebar .chip');
    for (var p = 0; p < 4; p++) {
      var c = chips[p];
      c.querySelector('b').textContent = pname(p);
      c.querySelector('.tot').textContent = S.wins[p] + (S.wins[p] === 1 ? ' win' : ' wins');
      c.querySelector('small').textContent = S.pen[p] + ' pts';
      var tag = S.out[p] ? tagFor(p) : (S.passed[p] ? ' Pass' : '');
      if (S.hands[p].length === 1 && S.phase === 'play') tag = ' 1 card!';
      if (tag) c.dataset.tag = tag.trim(); else delete c.dataset.tag;
      c.classList.toggle('turn', S.phase === 'play' && !S.roundOver && S.turn === p);
      if (M && firstPass && S.passed[p] && !firstPass[p] && S.phase === 'play') M.pulse(c);
      c.classList.toggle('passed', !!S.passed[p]);
      c.classList.toggle('warn', S.hands[p].length === 1 && S.phase === 'play');
    }
    $('gameinfo').textContent = 'Game ' + (S.gameNo + 1) + ' - Round ' + S.round;
  }
  function renderMsg() {
    var msg = $('msg');
    var mine = myTurn(), legal = mine && H.isLegal(S, 0, sel);
    $('btn-play').disabled = !legal;
    $('btn-pass').disabled = !(mine && S.cur);
    $('btn-clear').disabled = !sel.length;
    $('btn-sort').textContent = 'Sort: ' + (settings.sort === 'suit' ? 'Suit' : 'Rank');
    if (S.phase === 'gameover') msg.textContent = '';
    else if (S.roundOver) msg.textContent = pname(S.cur.p) + (S.cur.p === 0 ? ' win' : ' wins') + ' the round';
    else if (S.turn === 0) {
      if (!S.cur) msg.textContent = S.mustInclude3 ? 'Your lead - include the 3♠' : 'Your lead - play anything';
      else if (!H.legalMoves(S, 0).length) msg.textContent = 'Nothing beats that - you pass';
      else msg.textContent = 'Your turn - beat it or pass';
    } else msg.textContent = pname(S.turn) + ' is playing…';
    if (S.phase === 'play' && S.out[0]) msg.textContent = 'You are out - ' + msg.textContent;
  }
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function renderOverlay() {
    var go = S.phase === 'gameover' && !holdOver;
    $('gameover').hidden = !go;
    if (!go) return;
    var r = S.result, w = r.order[0];
    $('go-title').textContent = w === 0 ? 'You win!' : pname(w) + ' wins';
    $('go-note').textContent = r.instant ? pname(w) + (w === 0 ? ' were' : ' was') + ' dealt ' + r.instant.kind + ' - instant win.'
      : 'Cards left are added to Pts (lower is better).';
    var html = '<table class="score"><tr><th></th><th>Player</th><th>Left</th><th>Wins</th><th>Pts</th></tr>';
    r.order.forEach(function (p, i) {
      html += '<tr class="' + (p === 0 ? 'me ' : '') + (i === 0 ? 'win' : '') + '"><td>' + PLACES[i] + '</td><td>' + esc(pname(p)) +
        '</td><td>' + r.left[p] + '</td><td>' + S.wins[p] + '</td><td>' + S.pen[p] + '</td></tr>';
    });
    $('go-table').innerHTML = html + '</table>';
  }
  function render() {
    if (!S) return;
    // remember where my cards are before they are rebuilt, so a played combination can glide from them
    handBefore = M ? M.snap(handEl.children, idKey) : null;
    renderScorebar(); renderSeats(); renderTrick(); renderHand(); renderMsg(); renderOverlay();
    prevPassed = S.passed.slice();
  }

  // ---------- dialogs ----------
  function fillSettings() {
    for (var i = 0; i < 3; i++) $('nm' + i).value = settings.names[i] || '';
    function seg(id, v) { $(id).querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', (b.dataset.v === '1') === !!v); }); }
    seg('seg-instant', settings.instantWins); seg('seg-last', settings.playToLast);
    $('st-played').textContent = stats.played; $('st-won').textContent = stats.won;
  }
  $('btn-settings').addEventListener('click', function () { fillSettings(); $('settings').hidden = false; });
  $('btn-close-settings').addEventListener('click', function () { $('settings').hidden = true; });
  [0, 1, 2].forEach(function (i) {
    $('nm' + i).addEventListener('input', function (e) {
      settings.names[i] = e.target.value; store(KEY_SET, settings); if (S) render();
    });
  });
  function bindSeg(id, key) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      settings[key] = b.dataset.v === '1'; store(KEY_SET, settings); fillSettings();
    });
  }
  bindSeg('seg-instant', 'instantWins'); bindSeg('seg-last', 'playToLast');
  $('btn-reset-stats').addEventListener('click', function () { stats = { played: 0, won: 0 }; saveStats(); fillSettings(); });
  $('btn-new').addEventListener('click', function () {
    var fresh = S && !S.plays && S.wins.every(function (w) { return !w; });
    if (!S || fresh) startNew(); else $('confirm').hidden = false;
  });
  $('btn-cancel-new').addEventListener('click', function () { $('confirm').hidden = true; });
  $('btn-confirm-new').addEventListener('click', function () { $('confirm').hidden = true; startNew(); });
  $('btn-again').addEventListener('click', nextGame);
  $('btn-play').addEventListener('click', doPlay);
  $('btn-pass').addEventListener('click', doPass);
  $('btn-clear').addEventListener('click', function () { sel = []; render(); });
  $('btn-sort').addEventListener('click', function () {
    settings.sort = settings.sort === 'rank' ? 'suit' : 'rank'; store(KEY_SET, settings); render();
  });
  handEl.addEventListener('click', onHandTap);

  function relayout() { if (S) { layoutFan(handEl, 0.7); layoutFan($('cards'), 0.62); } }
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', function () { setTimeout(relayout, 200); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);

  // ---------- boot ----------
  var saved = load(KEY_GAME, null);
  if (validState(saved)) S = saved; else S = H.newMatch(opts());
  post(); save();
  step();
})();
