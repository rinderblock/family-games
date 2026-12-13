/* Spades: UI-free rules + AI (SpadesCore), then the UI. Needs common/cards.js (Cards).
 * Seats: 0 = You (bottom), 1 = West (left), 2 = North (top, your partner), 3 = East (right); play passes 0 -> 1 -> 2 -> 3.
 * Teams: team 0 = seats 0 + 2 (You & North), team 1 = seats 1 + 3 (West & East). Spades are trump. */
var SpadesCore = (function () {
  'use strict';
  var C = Cards, SP = C.SPADES;
  var suitOf = C.suitOf, rankOf = C.rankOf;
  var teamOf = function (p) { return p % 2; };
  function minBy(a, f) { var b = a[0], i; for (i = 1; i < a.length; i++) if (f(a[i]) < f(b)) b = a[i]; return b; }
  function maxBy(a, f) { var b = a[0], i; for (i = 1; i < a.length; i++) if (f(a[i]) > f(b)) b = a[i]; return b; }
  function sum(a, f) { var t = 0; for (var i = 0; i < a.length; i++) t += f ? f(a[i]) : a[i]; return t; }

  // ---------- setup ----------
  function newGame(target, blindNil, rng) {
    var S = { v: 1, target: target || 500, blindNil: !!blindNil, handNo: 0, dealer: C.randInt(4, rng),
      scores: [0, 0], bags: [0, 0], winner: -1, counted: false, lastHand: null };
    deal(S, rng);
    return S;
  }
  function deal(S, rng) {
    var d = C.shuffle(C.newDeck(), rng), p;
    S.hands = [[], [], [], []];
    for (p = 0; p < 4; p++) S.hands[p] = C.sortHand(d.slice(p * 13, p * 13 + 13));
    S.taken = [[], [], [], []];
    S.tricks = [0, 0, 0, 0];
    S.bids = [null, null, null, null];
    S.blind = [false, false, false, false];
    S.voids = [[false, false, false, false], [false, false, false, false], [false, false, false, false], [false, false, false, false]];
    S.nbid = 0; S.blindAsked = false;
    S.trick = []; S.trickNo = 0; S.broken = false;
    S.phase = 'bid'; S.leader = -1; S.turn = (S.dealer + 1) % 4;
    return S;
  }
  function nextHand(S, rng) { S.handNo++; S.dealer = (S.dealer + 1) % 4; return deal(S, rng); }

  // ---------- bidding ----------
  function blindEligible(S, p) {
    return !!S.blindNil && S.scores[teamOf(p)] <= S.scores[1 - teamOf(p)] - 100;
  }
  function placeBid(S, p, bid, blind) {
    if (S.phase !== 'bid' || S.turn !== p) throw new Error('not your bid');
    if (typeof bid !== 'number' || bid % 1 !== 0 || bid < 0 || bid > 13) throw new Error('bid out of range');
    if (blind) { if (bid !== 0 || !blindEligible(S, p)) throw new Error('blind nil not allowed'); }
    S.bids[p] = bid; S.blind[p] = !!blind; S.nbid++;
    if (S.nbid === 4) { S.phase = 'play'; S.leader = S.turn = (S.dealer + 1) % 4; }
    else S.turn = (p + 1) % 4;
  }

  // Estimated tricks and "nil danger" for a hand.
  function evalHand(hand) {
    var by = [[], [], [], []], est = 0, danger = 0, s, i;
    hand.forEach(function (c) { by[suitOf(c)].push(rankOf(c)); });
    by.forEach(function (a) { a.sort(function (x, y) { return y - x; }); });
    function has(a, r) { return a.indexOf(r) >= 0; }
    var sp = by[SP], ns = sp.length;
    if (has(sp, 14)) est += 1;
    if (has(sp, 13)) est += ns >= 2 ? 1 : 0.4;
    if (has(sp, 12)) est += ns >= 3 ? 0.9 : (ns === 2 ? 0.3 : 0);
    if (has(sp, 11)) est += ns >= 4 ? 0.5 : 0;
    if (has(sp, 10)) est += ns >= 5 ? 0.4 : 0;
    if (ns > 3) est += (ns - 3) * 0.55;
    for (s = 1; s < 4; s++) {
      var a = by[s], n = a.length, A = has(a, 14), K = has(a, 13), Q = has(a, 12);
      if (A) est += 1;
      if (K) est += A ? (n >= 2 ? 1 : 0) : (n >= 3 ? 0.8 : (n === 2 ? 0.45 : 0.1));
      if (Q && (A || K) && n >= 3) est += 0.5; else if (Q && n >= 4) est += 0.2;
      if (ns >= 3) {
        var f = Math.min(1, (ns - 2) / 2);
        if (n === 0) est += 1.2 * f; else if (n === 1 && !A) est += 0.8 * f; else if (n === 2 && !A && !K) est += 0.3 * f;
      }
      for (i = 0; i < n; i++) {
        var r = a[i];
        if (r === 14) danger += 2.5; else if (r === 13) danger += n <= 2 ? 2 : 1.2;
        else if (r === 12) danger += n <= 1 ? 1.5 : 0.6; else if (r === 11) danger += 0.3;
      }
    }
    var spD = { 14: 3, 13: 2.5, 12: 2, 11: 1.5, 10: 1, 9: 0.6, 8: 0.3 };
    sp.forEach(function (r) { danger += spD[r] || 0; });
    if (ns > 3) danger += (ns - 3);
    return { est: est, danger: danger, ns: ns };
  }
  function aiBid(S, p, rng) {
    var team = teamOf(p), partner = (p + 2) % 4, pb = S.bids[partner];
    var behind = S.scores[1 - team] - S.scores[team];
    if (blindEligible(S, p) && behind >= 150 && pb !== 0) {
      var r = rng ? rng() : Math.random();
      if (r < 0.3) return { bid: 0, blind: true };
    }
    var e = evalHand(S.hands[p]), bid = Math.floor(e.est + 0.6);
    var th = 2.0 + (pb !== null && pb >= 4 ? 0.5 : 0) + (behind >= 100 ? 0.4 : 0);
    if (pb !== 0 && e.danger <= th && e.est <= 1.4) return { bid: 0, blind: false };
    if (pb > 0 && pb + bid >= 12) bid -= 1;
    if (pb > 0 && pb + bid >= 12) bid -= 1;
    if (S.nbid === 3) {
      var others = sum(S.bids.filter(function (b, i) { return i !== p && b !== null; }));
      if (others + bid <= 9 && e.est % 1 >= 0.2) bid += 1;
      else if (others + bid >= 14) bid -= 1;
    }
    return { bid: Math.max(1, Math.min(13, bid)), blind: false };
  }

  // ---------- play rules ----------
  function legalPlays(S, p) {
    var hand = S.hands[p], tr = S.trick;
    if (!tr.length) {
      var ns = hand.filter(function (c) { return suitOf(c) !== SP; });
      return (S.broken || !ns.length) ? hand.slice() : ns;
    }
    var lead = suitOf(tr[0].c);
    var follow = hand.filter(function (c) { return suitOf(c) === lead; });
    return follow.length ? follow : hand.slice();
  }
  function playCard(S, p, id) {
    if (S.phase !== 'play' || S.turn !== p || S.trick.length >= 4) throw new Error('not your turn');
    if (legalPlays(S, p).indexOf(id) < 0) throw new Error('illegal play ' + C.label(id));
    if (S.trick.length && suitOf(id) !== suitOf(S.trick[0].c)) S.voids[p][suitOf(S.trick[0].c)] = true;
    S.hands[p].splice(S.hands[p].indexOf(id), 1);
    S.trick.push({ p: p, c: id });
    if (suitOf(id) === SP) S.broken = true;
    S.turn = S.trick.length === 4 ? -1 : (p + 1) % 4;
  }
  // Call once the 4th card is down. Returns the winner's seat.
  function resolveTrick(S) {
    if (S.trick.length !== 4) throw new Error('trick incomplete');
    var w = S.trick[C.trickWinner(S.trick, SP)].p;
    S.trick.forEach(function (t) { S.taken[w].push(t.c); });
    S.tricks[w]++;
    S.trick = []; S.trickNo++;
    if (S.trickNo === 13) finishHand(S);
    else S.leader = S.turn = w;
    return w;
  }

  // ---------- scoring ----------
  // One team's hand result. bids/blind/tricks are per-seat arrays; bagsPrev = team's bags before this hand.
  function scoreTeam(t, bids, blind, tricks, bagsPrev) {
    var r = { bid: 0, took: 0, nilTricks: 0, nils: [], contractPts: 0, made: null, over: 0, bagsAdd: 0, penalty: 0, nilPts: 0 };
    [t, t + 2].forEach(function (x) {
      if (bids[x] === 0) {
        var ok = tricks[x] === 0, pts = (blind[x] ? 200 : 100) * (ok ? 1 : -1);
        r.nils.push({ p: x, blind: !!blind[x], ok: ok, pts: pts, tricks: tricks[x] });
        r.nilPts += pts; r.nilTricks += tricks[x];
      } else { r.bid += bids[x]; r.took += tricks[x]; }
    });
    if (r.bid > 0) {
      r.made = r.took >= r.bid;
      r.contractPts = r.made ? 10 * r.bid : -10 * r.bid;
      r.over = r.made ? r.took - r.bid : 0;
    }
    r.bagsAdd = r.over + r.nilTricks;
    var bags = bagsPrev + r.bagsAdd;
    while (bags >= 10) { bags -= 10; r.penalty -= 100; }
    r.bagsAfter = bags;
    r.total = r.nilPts + r.contractPts + r.bagsAdd + r.penalty;
    return r;
  }
  // Returns 0/1 for the winning team, or null if the game continues.
  function gameResult(scores, target) {
    var lost0 = scores[0] <= -200, lost1 = scores[1] <= -200;
    if (lost0 && lost1) return scores[0] === scores[1] ? null : (scores[0] > scores[1] ? 0 : 1);
    if (lost0) return 1;
    if (lost1) return 0;
    if (scores[0] >= target || scores[1] >= target) return scores[0] === scores[1] ? null : (scores[0] > scores[1] ? 0 : 1);
    return null;
  }
  function finishHand(S) {
    var res = [0, 1].map(function (t) { return scoreTeam(t, S.bids, S.blind, S.tricks, S.bags[t]); });
    for (var t = 0; t < 2; t++) { S.scores[t] += res[t].total; S.bags[t] = res[t].bagsAfter; }
    S.lastHand = { team: res, bids: S.bids.slice(), tricks: S.tricks.slice() };
    var w = gameResult(S.scores, S.target);
    S.turn = -1; S.leader = -1;
    if (w !== null) { S.winner = w; S.phase = 'gameover'; } else S.phase = 'handover';
  }

  // ---------- AI play ----------
  function playedMask(S) {
    var m = {};
    S.taken.forEach(function (a) { a.forEach(function (c) { m[c] = true; }); });
    S.trick.forEach(function (t) { m[t.c] = true; });
    return m;
  }
  function aiPlay(S, p) {
    var L = legalPlays(S, p);
    if (L.length === 1) return L[0];
    var hand = S.hands[p], tr = S.trick, played = playedMask(S);
    var team = teamOf(p), q = (p + 2) % 4, opp1 = (p + 1) % 4, opp2 = (p + 3) % 4;
    var cnt = [0, 0, 0, 0];
    hand.forEach(function (c) { cnt[suitOf(c)]++; });
    function unseenAbove(c) { // is any card of c's suit above c neither played nor mine?
      var s = suitOf(c), r;
      for (r = rankOf(c) + 1; r <= 14; r++) { var id = C.make(s, r); if (!played[id] && hand.indexOf(id) < 0) return true; }
      return false;
    }
    var isTop = function (c) { return !unseenAbove(c); };
    function oppVoid(s) { return S.voids[opp1][s] || S.voids[opp2][s]; }
    function nilAlive(x) { return S.bids[x] === 0 && S.tricks[x] === 0; }
    var meNil = nilAlive(p), partnerNil = nilAlive(q);
    var oppNil = nilAlive(opp1) ? opp1 : (nilAlive(opp2) ? opp2 : -1);
    var B = 0, ct = 0, failedNilTricks = 0;
    [team, team + 2].forEach(function (x) {
      if (S.bids[x] === 0) failedNilTricks += S.tricks[x]; else { B += S.bids[x]; ct += S.tricks[x]; }
    });
    var need = B - ct, satisfied = B > 0 ? need <= 0 : true;
    var bagsProj = S.bags[team] + (B > 0 ? Math.max(0, ct - B) : 0) + failedNilTricks;
    var myFailedNil = S.bids[p] === 0 && S.tricks[p] > 0;
    var duckMode = meNil || myFailedNil || (satisfied && B > 0 && bagsProj >= 6 && !partnerNil);
    var rk = rankOf;
    var danger = function (c) { return rk(c) + (suitOf(c) === SP ? 20 : 0); };

    function discard(cards) { // choose the cheapest card to throw away from `cards`
      var ns = cards.filter(function (c) { return suitOf(c) !== SP; });
      if (!ns.length) return minBy(cards, rk);
      return minBy(ns, function (c) {
        var s = suitOf(c), v = rk(c);
        if (v === 14) v += 25; else if (v === 13) v += 12;
        if (cnt[s] <= 2) v -= 3; if (cnt[s] >= 5) v -= 2;
        return v;
      });
    }
    // play as low as possible without taking the trick (nil / duck)
    function duck(cards, follow, beats) {
      var safe = cards.filter(function (c) { return !beats(c); });
      if (safe.length) return follow ? maxBy(safe, rk) : maxBy(safe, danger);
      return minBy(cards, function (c) { return danger(c); });
    }

    // ----- leading -----
    if (!tr.length) {
      var nonSp = L.filter(function (c) { return suitOf(c) !== SP; });
      if (meNil || myFailedNil || (duckMode && !partnerNil)) {
        return nonSp.length ? minBy(nonSp, rk) : minBy(L, rk);
      }
      if (partnerNil) { // lead high to take tricks and cover partner
        if (nonSp.length) {
          var tops0 = nonSp.filter(isTop);
          return tops0.length ? maxBy(tops0, rk) : maxBy(nonSp, rk);
        }
        return maxBy(L, rk);
      }
      if (oppNil >= 0) { // lead low, in suits the nil bidder is not void in
        var pool = nonSp.filter(function (c) { return !S.voids[oppNil][suitOf(c)]; });
        if (!pool.length) pool = nonSp;
        return pool.length ? minBy(pool, rk) : minBy(L, rk);
      }
      var tops = nonSp.filter(function (c) { return isTop(c) && !oppVoid(suitOf(c)); });
      if (tops.length) return maxBy(tops, rk);
      var spL = L.filter(function (c) { return suitOf(c) === SP; });
      var spUnseen = false, r;
      for (r = 2; r <= 14; r++) { var sid = C.make(SP, r); if (!played[sid] && hand.indexOf(sid) < 0) spUnseen = true; }
      if (spL.length >= 3 && S.broken && spUnseen && need > 0) {
        var topSp = spL.filter(isTop); if (topSp.length) return maxBy(topSp, rk);
      }
      if (cnt[SP] >= 2 && need > 0) {
        var singles = nonSp.filter(function (c) { return cnt[suitOf(c)] === 1; });
        if (singles.length) return minBy(singles, rk);
      }
      if (nonSp.length) return minBy(nonSp, function (c) { return rk(c) + (cnt[suitOf(c)] >= 5 ? 1 : 0); });
      var tp = L.filter(isTop); return tp.length ? maxBy(tp, rk) : minBy(L, rk);
    }

    // ----- following -----
    var lead = suitOf(tr[0].c), last = tr.length === 3;
    var wi = C.trickWinner(tr, SP), wc = tr[wi].c, ws = tr[wi].p;
    var hasFollow = suitOf(L[0]) === lead;
    function beats(c) {
      var s = suitOf(c), w = suitOf(wc);
      if (s === w) return rk(c) > rk(wc);
      return s === SP;
    }
    var winners = L.filter(beats);
    function cheap(cards) { return hasFollow ? minBy(cards, rk) : discard(cards); }
    var playedBy = function (x) { return tr.some(function (t) { return t.p === x; }); };

    if (meNil || myFailedNil) return duck(L, hasFollow, beats);
    if (oppNil >= 0) {
      if (playedBy(oppNil)) { if (ws === oppNil) return duck(L, hasFollow, beats); }
      else return hasFollow ? minBy(L, rk) : discard(L.filter(function (c) { return !beats(c); }).length ? L.filter(function (c) { return !beats(c); }) : L);
    }
    if (partnerNil) {
      if (playedBy(q)) {
        if (ws === q) {
          if (winners.length) {
            var same = winners.filter(function (c) { return suitOf(c) === suitOf(wc); });
            if (same.length) return last ? minBy(same, rk) : maxBy(same, rk);
            return minBy(winners, rk);
          }
          return cheap(L);
        }
      } else {
        if (winners.length) {
          var sw = winners.filter(function (c) { return suitOf(c) === lead; });
          return sw.length ? maxBy(sw, rk) : minBy(winners, rk);
        }
        return cheap(L);
      }
    }
    if (duckMode) return duck(L, hasFollow, beats);

    var partnerWinning = ws === q, secure = false;
    if (partnerWinning) {
      if (last) secure = true;
      else {
        var later = [];
        for (var k = tr.length; k < 4; k++) later.push((tr[0].p + k) % 4);
        secure = !unseenAbove(wc) && !(suitOf(wc) !== SP && later.some(function (x) { return S.voids[x][lead]; }));
        if (!unseenAbove(wc) && suitOf(wc) !== SP && lead !== SP) {
          // a later opponent might still trump in; weigh only known voids
        }
      }
    }
    if (partnerWinning && secure) return cheap(L);
    if (hasFollow) {
      if (!winners.length) return minBy(L, rk);
      if (last) return minBy(winners, rk);
      var sure = winners.filter(isTop);
      if (tr.length === 1) return (sure.length && need > 0 && !oppVoid(lead)) ? minBy(sure, rk) : minBy(L, rk);
      if (partnerWinning) return (sure.length && need > 0) ? minBy(sure, rk) : minBy(L, rk);
      return maxBy(winners, rk);
    }
    // void in the led suit
    if (winners.length && !partnerWinning) return minBy(winners, rk);
    return discard(L);
  }

  return {
    teamOf: teamOf, newGame: newGame, deal: deal, nextHand: nextHand, blindEligible: blindEligible,
    placeBid: placeBid, aiBid: aiBid, evalHand: evalHand, legalPlays: legalPlays, playCard: playCard,
    resolveTrick: resolveTrick, scoreTeam: scoreTeam, gameResult: gameResult, finishHand: finishHand, aiPlay: aiPlay
  };
})();

/* ---------------- UI ---------------- */
(function () {
  'use strict';
  if (typeof document === 'undefined') return; // headless tests load only SpadesCore
  var H = SpadesCore, C = Cards;
  var KEY_GAME = 'fg-spades-game-v1', KEY_SET = 'fg-spades-settings-v1', KEY_STATS = 'fg-spades-stats-v1';
  var AI_DELAY = 500, TRICK_PAUSE = 1000, SWEEP_MS = 540; // sweep: 420ms travel + up to 120ms stagger
  var M = typeof Motion !== 'undefined' ? Motion : null;
  var dealt = false, flyFrom = null; // one-shot hints for the next render
  var DEFAULT_NAMES = ['West', 'North', 'East'];
  var $ = function (id) { return document.getElementById(id); };

  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }

  var settings = Object.assign({ target: 500, blindNil: false, names: DEFAULT_NAMES.slice() }, load(KEY_SET, {}));
  if (settings.target !== 300 && settings.target !== 500) settings.target = 500;
  settings.blindNil = !!settings.blindNil;
  if (!Array.isArray(settings.names)) settings.names = DEFAULT_NAMES.slice();
  var stats = Object.assign({ played: 0, won: 0 }, load(KEY_STATS, {}));
  var S = null, timer = null, justPlayed = -1, sweeping = false, bidSel = -1;

  function pname(p) {
    if (p === 0) return 'You';
    var n = String(settings.names[p - 1] || '').trim();
    return n || DEFAULT_NAMES[p - 1];
  }
  function teamName(t) { return t === 0 ? 'You & ' + pname(2) : pname(1) + ' & ' + pname(3); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function sgn(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n); }

  // ---------- persistence ----------
  function validState(s) {
    if (!s || s.v !== 1 || !Array.isArray(s.hands) || s.hands.length !== 4 || !Array.isArray(s.taken) || s.taken.length !== 4) return false;
    if (!Array.isArray(s.scores) || s.scores.length !== 2 || !Array.isArray(s.bags) || s.bags.length !== 2) return false;
    if (!Array.isArray(s.bids) || s.bids.length !== 4 || !Array.isArray(s.tricks) || s.tricks.length !== 4 || !Array.isArray(s.trick)) return false;
    if (!Array.isArray(s.blind) || !Array.isArray(s.voids) || s.voids.length !== 4) return false;
    if (['bid', 'play', 'handover', 'gameover'].indexOf(s.phase) < 0) return false;
    if (s.phase !== 'bid' && s.phase !== 'play' && !s.lastHand) return false;
    var seen = {}, n = 0, ok = true;
    function add(c) { if (typeof c !== 'number' || c < 0 || c > 51 || seen[c]) ok = false; else { seen[c] = 1; n++; } }
    s.hands.forEach(function (h) { h.forEach(add); });
    s.taken.forEach(function (h) { h.forEach(add); });
    s.trick.forEach(function (t) { add(t.c); });
    return ok && n === 52;
  }
  function save() { if (S) store(KEY_GAME, S); }
  function saveStats() { store(KEY_STATS, stats); }

  // ---------- game control ----------
  function startNew() {
    clearTimeout(timer);
    S = H.newGame(settings.target, settings.blindNil);
    justPlayed = -1; sweeping = false; bidSel = -1; dealt = true;
    save(); step();
  }
  function afterResolve() {
    if (S.phase === 'gameover' && !S.counted) {
      S.counted = true; stats.played++;
      if (S.winner === 0) stats.won++;
      saveStats();
    }
  }
  function humanBlindPending() {
    return S.phase === 'bid' && !S.blindAsked && S.bids[0] === null && H.blindEligible(S, 0);
  }
  function step() {
    clearTimeout(timer); timer = null;
    render();
    if (!S) return;
    if (S.phase === 'bid') {
      if (S.turn !== 0) timer = setTimeout(aiBid, AI_DELAY);
    } else if (S.phase === 'play') {
      if (S.trick.length === 4) timer = setTimeout(sweep, TRICK_PAUSE);
      else if (S.turn !== 0) timer = setTimeout(aiMove, AI_DELAY);
    }
  }
  function aiBid() {
    timer = null;
    var p = S.turn, b = H.aiBid(S, p);
    H.placeBid(S, p, b.bid, b.blind);
    bidSel = -1; save(); step();
  }
  function aiMove() {
    timer = null;
    var p = S.turn;
    var card = H.aiPlay(S, p), seatBack = $('seat' + p).querySelector('.back');
    flyFrom = { id: card, rect: seatBack.getBoundingClientRect() };
    H.playCard(S, p, card);
    justPlayed = p; save(); step();
  }
  function sweep() {
    var w = S.trick[C.trickWinner(S.trick, C.SPADES)].p;
    sweeping = true;
    var cards = $('trick').querySelectorAll('.card');
    sweepTo(cards, w);
    $('msg').textContent = pname(w) + (w === 0 ? ' take the trick' : ' takes the trick');
    timer = setTimeout(function () {
      timer = null; sweeping = false;
      H.resolveTrick(S); afterResolve(); save(); step();
    }, SWEEP_MS);
  }
  // The four trick cards glide to the winner's seat, nearest first (40ms apart), fading out at the end.
  function sweepTo(cards, w) {
    var dest = (w === 0 ? $('hand') : $('seat' + w)).getBoundingClientRect(), tx = dest.left + dest.width / 2, ty = dest.top + dest.height / 2;
    var list = Array.prototype.map.call(cards, function (el) {
      var r = el.getBoundingClientRect(), dx = tx - (r.left + r.width / 2), dy = ty - (r.top + r.height / 2);
      return { el: el, dx: dx, dy: dy, d: Math.hypot(dx, dy) };
    }).sort(function (a, b) { return a.d - b.d; });
    list.forEach(function (o, n) {
      var d = M && !M.reduced() ? M.delay(n, 0, 40) : 0;
      o.el.style.transitionDelay = d + 'ms, ' + (d + 200) + 'ms';
      o.el.style.transform = 'translate(' + o.dx + 'px,' + o.dy + 'px)';
      o.el.style.opacity = 0;
    });
  }
  function humanPlay(id) {
    var src = handEl.querySelector('.card[data-id="' + id + '"]');
    if (src) flyFrom = { id: id, rect: src.getBoundingClientRect() };
    H.playCard(S, 0, id);
    justPlayed = 0; save(); step();
  }
  function onHandTap(e) {
    var el = e.target.closest ? e.target.closest('.card') : null;
    if (!el || !S || !el.dataset.id) return;
    var id = +el.dataset.id;
    if (S.phase === 'play' && S.turn === 0 && S.trick.length < 4 && !sweeping) {
      if (H.legalPlays(S, 0).indexOf(id) >= 0) humanPlay(id);
      else if (M) M.nope(el);
    }
  }
  function doBid(bid, blind) {
    if (!S || S.phase !== 'bid' || S.turn !== 0) return;
    S.blindAsked = true;
    H.placeBid(S, 0, bid, blind);
    bidSel = -1; save(); step();
  }

  // A card that was just played flies from where it was (hand card or seat) to its place in the trick.
  function flyIn(el, from) {
    if (!M || M.reduced() || !el.animate) return;
    var r = el.getBoundingClientRect(), f = from.rect;
    var dx = f.left + f.width / 2 - (r.left + r.width / 2), dy = f.top + f.height / 2 - (r.top + r.height / 2);
    el.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0px 0px' }], { duration: M.MOVE, easing: M.EASE, fill: 'backwards' });
  }

  // ---------- rendering ----------
  var handEl = $('hand');
  function layoutHand() {
    var kids = handEl.children, n = kids.length;
    if (!n) return;
    var cw = kids[0].offsetWidth, avail = handEl.clientWidth;
    var step_ = n > 1 ? Math.min(cw * 0.7, (avail - cw) / (n - 1)) : 0;
    var total = cw + step_ * (n - 1), off = Math.max(0, (avail - total) / 2);
    for (var i = 0; i < n; i++) { kids[i].style.left = (off + i * step_) + 'px'; kids[i].style.zIndex = i + 1; }
  }
  function renderHand() {
    var key = function (el) { return el.dataset.id; };
    var before = M ? M.snap(handEl.children, key) : null;
    handEl.textContent = '';
    var hidden = humanBlindPending();
    var myTurn = S.phase === 'play' && S.turn === 0 && S.trick.length < 4 && !sweeping;
    var legal = myTurn ? H.legalPlays(S, 0) : null;
    S.hands[0].forEach(function (id) {
      var el = hidden ? C.el(id, { down: true }) : C.el(id);
      el.classList.add('hc');
      if (!hidden) { el.dataset.id = id; if (legal && legal.indexOf(id) < 0) el.classList.add('dim'); }
      handEl.appendChild(el);
    });
    layoutHand();
    if (!M) { dealt = false; return; }
    var kids = Array.prototype.slice.call(handEl.children), mid = (kids.length - 1) / 2;
    if (dealt) kids.forEach(function (el, i) { M.enter(el, M.delay(i, mid, 40)); }); // new hand: rise in from the middle card outward
    else M.glide(kids, before, key); // the remaining cards slide to close the gap
    dealt = false;
  }
  function renderTrick() {
    var box = $('trick');
    box.textContent = '';
    S.trick.forEach(function (t, i) {
      var el = C.el(t.c);
      el.classList.add('tc', 'pos' + t.p);
      el.style.zIndex = i + 1;
      box.appendChild(el);
      if (flyFrom && flyFrom.id === t.c) flyIn(el, flyFrom);
    });
    flyFrom = null;
    justPlayed = -1;
  }
  function bidText(p, withTook) {
    var b = S.bids[p];
    if (b === null) return S.phase === 'bid' && S.turn === p ? 'Bidding…' : '';
    var t = b === 0 ? (S.blind[p] ? 'Blind Nil' : 'Nil') : 'Bid ' + b;
    if (withTook && S.phase !== 'bid') t += ' · Took ' + S.tricks[p];
    return t;
  }
  function renderSeats() {
    for (var p = 1; p < 4; p++) {
      var seat = $('seat' + p), n = S.hands[p].length;
      seat.querySelector('.nm').textContent = pname(p);
      seat.querySelector('.cnt').textContent = n;
      seat.querySelector('.hp').textContent = bidText(p, true);
      seat.classList.toggle('turn', (S.phase === 'play' || S.phase === 'bid') && S.turn === p);
      seat.classList.toggle('empty', n === 0);
    }
    $('mystat').textContent = bidText(0, true);
  }
  function renderScorebar() {
    var chips = document.querySelectorAll('#scorebar .chip');
    for (var t = 0; t < 2; t++) {
      var c = chips[t], B = 0, took = 0, any = false;
      [t, t + 2].forEach(function (x) { if (S.bids[x] !== null) { any = true; if (S.bids[x] > 0) { B += S.bids[x]; } } });
      [t, t + 2].forEach(function (x) { if (S.bids[x] !== 0) took += S.tricks[x]; });
      c.querySelector('b').textContent = teamName(t);
      c.querySelector('.tot').textContent = S.scores[t];
      var txt = 'Bags ' + S.bags[t];
      if (any && S.phase !== 'handover' && S.phase !== 'gameover') txt += ' · Bid ' + B + ' · Took ' + took;
      c.querySelector('small').textContent = txt;
      c.classList.toggle('turn', (S.phase === 'play' || S.phase === 'bid') && S.turn >= 0 && H.teamOf(S.turn) === t);
    }
    $('handinfo').textContent = 'Hand ' + (S.handNo + 1) + ' · To ' + S.target;
    var br = $('broken');
    br.textContent = S.broken ? '♠ Spades broken' : '♠ Not broken';
    br.classList.toggle('on', S.broken);
  }
  function renderMsg() {
    var msg = $('msg');
    if (S.phase === 'bid') {
      msg.textContent = S.turn === 0 ? '' : pname(S.turn) + ' is bidding…';
    } else if (S.phase === 'play') {
      if (sweeping) return;
      if (S.trick.length === 4) msg.textContent = '';
      else if (S.turn === 0) msg.textContent = (S.trickNo === 0 && !S.trick.length) ? 'Your turn - lead a card' : 'Your turn';
      else msg.textContent = pname(S.turn) + ' is playing…';
    } else msg.textContent = '';
  }
  function renderBidpad() {
    var pad = $('bidpad'), show = S.phase === 'bid' && S.turn === 0;
    pad.hidden = !show;
    $('trick').hidden = show;
    if (!show) return;
    var pend = humanBlindPending();
    $('bp-blind').hidden = !pend;
    $('bp-main').hidden = pend;
    $('bp-title').textContent = pend ? 'Blind Nil?' : 'Your bid';
    var parts = [], partner = S.bids[2];
    [1, 2, 3].forEach(function (p) { parts.push(esc(pname(p)) + ': <b>' + (S.bids[p] === null ? '—' : (S.bids[p] === 0 ? (S.blind[p] ? 'Blind Nil' : 'Nil') : S.bids[p])) + '</b>'); });
    var sum = pend ? '' : parts.join(' &nbsp; ');
    if (!pend) {
      if (partner === null) sum += '<br>Your partner ' + esc(pname(2)) + ' bids after you.';
      else sum += '<br>Partner bid <b>' + (partner === 0 ? 'Nil' : partner) + '</b>' + (partner > 0 ? ' · team total so far ' + partner : '');
    }
    $('bp-sum').innerHTML = sum;
    var nums = $('bp-nums');
    if (!nums.children.length) {
      for (var i = 0; i <= 13; i++) {
        var b = document.createElement('button');
        b.className = 'bnum'; b.dataset.v = i; b.textContent = i === 0 ? 'Nil' : i;
        nums.appendChild(b);
      }
    }
    Array.prototype.forEach.call(nums.children, function (b) { b.classList.toggle('on', +b.dataset.v === bidSel); });
    var bb = $('btn-bid');
    bb.disabled = bidSel < 0;
    var tot = bidSel > 0 && partner > 0 ? ' (team ' + (bidSel + partner) + ')' : '';
    bb.textContent = bidSel < 0 ? 'Choose a bid' : (bidSel === 0 ? 'Bid Nil' : 'Bid ' + bidSel + tot);
  }
  function resultCell(r) {
    var html = '';
    if (r.bid > 0) html += '<div>Bid ' + r.bid + ', took ' + r.took + ' <b class="' + (r.made ? 'pos' : 'neg') + '">' + sgn(r.contractPts) + '</b></div>';
    r.nils.forEach(function (n) {
      html += '<div>' + esc(pname(n.p)) + (n.blind ? ' blind nil' : ' nil') + (n.ok ? ' made' : ' failed (' + n.tricks + ')') + ' <b class="' + (n.ok ? 'pos' : 'neg') + '">' + sgn(n.pts) + '</b></div>';
    });
    return html;
  }
  function tableHtml() {
    var lh = S.lastHand, T = lh.team, over = S.phase === 'gameover';
    var html = '<table class="score"><tr><th></th><th>' + esc(teamName(0)) + '</th><th>' + esc(teamName(1)) + '</th></tr>';
    html += '<tr><td>Contract</td><td>' + resultCell(T[0]) + '</td><td>' + resultCell(T[1]) + '</td></tr>';
    html += '<tr><td>Bags</td>' + T.map(function (r) {
      return '<td>' + (r.bagsAdd ? '+' + r.bagsAdd + (r.nilTricks ? ' <small>(' + r.nilTricks + ' from nil)</small>' : '') : '0') + '</td>';
    }).join('') + '</tr>';
    html += '<tr><td>Bag penalty</td>' + T.map(function (r) { return '<td>' + (r.penalty ? '<b class="neg">' + sgn(r.penalty) + '</b> <small>(10 bags)</small>' : '0') + '</td>'; }).join('') + '</tr>';
    html += '<tr class="sub"><td>This hand</td>' + T.map(function (r) { return '<td><b>' + sgn(r.total) + (r.total === 0 ? '' : '') + '</b></td>'; }).join('') + '</tr>';
    html += '<tr class="tot"><td>Total</td>' + [0, 1].map(function (t) {
      return '<td class="' + (over && S.winner === t ? 'win' : '') + '"><b>' + S.scores[t] + '</b> <small>bags ' + S.bags[t] + '</small></td>';
    }).join('') + '</tr></table>';
    return html;
  }
  function renderOverlays() {
    var ho = S.phase === 'handover', go = S.phase === 'gameover';
    $('handover').hidden = !ho; $('gameover').hidden = !go;
    if (ho) {
      $('ho-title').textContent = 'Hand ' + (S.handNo + 1) + ' complete';
      var tied = S.scores[0] === S.scores[1] && (S.scores[0] >= S.target || S.scores[0] <= -200);
      $('ho-note').textContent = tied ? 'Tied at the finish - another hand will be played.' : '';
      $('ho-table').innerHTML = tableHtml();
    }
    if (go) {
      $('go-title').textContent = S.winner === 0 ? 'You win!' : teamName(S.winner) + ' win';
      var lose = S.scores[1 - S.winner] <= -200 ? teamName(1 - S.winner) + ' fell to -200 or below. ' : '';
      $('go-note').textContent = lose + 'Game to ' + S.target + '.';
      $('go-table').innerHTML = tableHtml();
    }
  }
  function render() {
    if (!S) return;
    renderScorebar(); renderSeats(); renderTrick(); renderHand(); renderMsg(); renderBidpad(); renderOverlays();
  }

  // ---------- dialogs ----------
  function fillSettings() {
    for (var i = 0; i < 3; i++) $('nm' + i).value = settings.names[i] || '';
    $('seg-end').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', +b.dataset.v === settings.target); });
    $('seg-blind').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', !!+b.dataset.v === settings.blindNil); });
    $('st-played').textContent = stats.played; $('st-won').textContent = stats.won;
  }
  $('btn-settings').addEventListener('click', function () { fillSettings(); $('settings').hidden = false; });
  $('btn-close-settings').addEventListener('click', function () { $('settings').hidden = true; });
  [0, 1, 2].forEach(function (i) {
    $('nm' + i).addEventListener('input', function (e) {
      settings.names[i] = e.target.value; store(KEY_SET, settings); if (S) render();
    });
  });
  $('seg-end').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    settings.target = +b.dataset.v; store(KEY_SET, settings);
    if (S && S.phase !== 'gameover') { S.target = settings.target; save(); render(); }
    fillSettings();
  });
  $('seg-blind').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    settings.blindNil = !!+b.dataset.v; store(KEY_SET, settings);
    if (S && S.phase === 'bid' && S.nbid === 0 && S.bids[0] === null) { S.blindNil = settings.blindNil; save(); render(); }
    else if (S && S.phase !== 'gameover') S.blindNil = settings.blindNil; // applies from the next hand
    fillSettings();
  });
  $('btn-reset-stats').addEventListener('click', function () { stats = { played: 0, won: 0 }; saveStats(); fillSettings(); });
  $('btn-new').addEventListener('click', function () {
    if (!S || S.phase === 'gameover') startNew(); else $('confirm').hidden = false;
  });
  $('btn-cancel-new').addEventListener('click', function () { $('confirm').hidden = true; });
  $('btn-confirm-new').addEventListener('click', function () { $('confirm').hidden = true; startNew(); });
  $('btn-next').addEventListener('click', function () {
    if (S.phase !== 'handover') return;
    S.blindNil = settings.blindNil; S.target = settings.target;
    dealt = true; H.nextHand(S); bidSel = -1; save(); step();
  });
  $('btn-again').addEventListener('click', startNew);
  $('bp-nums').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !S || S.phase !== 'bid') return;
    bidSel = +b.dataset.v; renderBidpad();
  });
  $('btn-bid').addEventListener('click', function () { if (bidSel >= 0) doBid(bidSel, false); });
  $('btn-blind').addEventListener('click', function () { doBlind(); });
  function doBlind() {
    if (!S || S.phase !== 'bid' || S.turn !== 0 || !humanBlindPending()) return;
    doBid(0, true);
  }
  $('btn-look').addEventListener('click', function () { if (!S) return; S.blindAsked = true; save(); render(); });
  handEl.addEventListener('click', onHandTap);

  window.addEventListener('resize', function () { if (S) layoutHand(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { if (S) layoutHand(); }, 200); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);

  // ---------- boot ----------
  var saved = load(KEY_GAME, null);
  if (validState(saved)) { S = saved; if (S.phase !== 'gameover') { S.target = settings.target; } }
  else { S = H.newGame(settings.target, settings.blindNil); dealt = true; }
  save();
  step();
})();
