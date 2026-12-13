/* Hearts: UI-free rules + AI (HeartsCore), then the UI. Needs common/cards.js (Cards).
 * Seats: 0 = You (bottom), 1 = West (left), 2 = North (top), 3 = East (right); play passes 0 -> 1 -> 2 -> 3 (clockwise).
 * "Pass left" sends cards to seat+1, "right" to seat+3, "across" to seat+2. */
var HeartsCore = (function () {
  'use strict';
  var C = Cards;
  var QS = C.make(C.SPADES, 12), C2 = C.make(C.CLUBS, 2);
  var PASS_NAMES = ['left', 'right', 'across', 'hold'];
  var PASS_OFFSET = [1, 3, 2, 0];

  var suitOf = C.suitOf, rankOf = C.rankOf;
  var isHeart = function (id) { return suitOf(id) === C.HEARTS; };
  function points(id) { return id === QS ? 13 : (isHeart(id) ? 1 : 0); }
  function sum(a, f) { var t = 0; for (var i = 0; i < a.length; i++) t += f(a[i]); return t; }
  function maxBy(a, f) { var b = a[0], i; for (i = 1; i < a.length; i++) if (f(a[i]) > f(b)) b = a[i]; return b; }
  function minBy(a, f) { var b = a[0], i; for (i = 1; i < a.length; i++) if (f(a[i]) < f(b)) b = a[i]; return b; }

  // ---------- game / hand setup ----------
  function newGame(endScore, rng) {
    var S = { v: 1, endScore: endScore || 100, handNo: 0, scores: [0, 0, 0, 0], winners: [], counted: false };
    deal(S, rng);
    return S;
  }
  function deal(S, rng) {
    var d = C.shuffle(C.newDeck(), rng), p;
    S.hands = [[], [], [], []];
    for (p = 0; p < 4; p++) S.hands[p] = C.sortHand(d.slice(p * 13, p * 13 + 13));
    S.taken = [[], [], [], []];
    S.handPts = [0, 0, 0, 0];
    S.trick = []; S.trickNo = 0; S.broken = false;
    S.received = []; S.passSel = []; S.passed = null;
    S.lastHand = null;
    S.passDir = S.handNo % 4;
    S.leader = S.turn = -1;
    if (S.passDir === 3) startPlay(S); else S.phase = 'pass';
    return S;
  }
  function startPlay(S) {
    var p;
    for (p = 0; p < 4; p++) if (S.hands[p].indexOf(C2) >= 0) break;
    S.phase = 'play'; S.leader = S.turn = p;
  }
  function nextHand(S, rng) { S.handNo++; return deal(S, rng); }

  // ---------- passing ----------
  function aiPass(S, p) {
    var hand = S.hands[p], cnt = [0, 0, 0, 0], lowSp = 0, i;
    hand.forEach(function (c) { cnt[suitOf(c)]++; if (suitOf(c) === C.SPADES && rankOf(c) < 12) lowSp++; });
    var keepQ = hand.indexOf(QS) >= 0 && lowSp >= 4;
    var guarded = lowSp >= 5;
    function bad(c) {
      var s = suitOf(c), r = rankOf(c), v;
      if (c === QS) return keepQ ? 5 : 100;
      if (s === C.SPADES && r >= 13) return (keepQ || guarded) ? 0 : 70 + r;
      if (s === C.HEARTS) v = r >= 9 ? 40 + r : 8 + r;
      else v = r;
      if (s === C.SPADES) v = r < 12 ? r * 0.5 : v;
      if (s === C.CLUBS || s === C.DIAMONDS) v += Math.max(0, 4 - cnt[s]) * 7; // short suit: try to void it
      return v;
    }
    var sorted = hand.slice().sort(function (a, b) { return bad(b) - bad(a) || b - a; });
    return sorted.slice(0, 3);
  }
  // humanSel: 3 card ids chosen by seat 0 (or null to let AI choose). Moves the cards and starts play.
  function applyPass(S, humanSel) {
    if (S.phase !== 'pass') throw new Error('not passing');
    var off = PASS_OFFSET[S.passDir], sel = [], p, i;
    for (p = 0; p < 4; p++) {
      sel[p] = (p === 0 && humanSel) ? humanSel.slice() : aiPass(S, p);
      var uniq = {};
      sel[p].forEach(function (c) { uniq[c] = 1; });
      if (sel[p].length !== 3 || Object.keys(uniq).length !== 3 || !sel[p].every(function (c) { return S.hands[p].indexOf(c) >= 0; }))
        throw new Error('bad pass selection');
    }
    var nh = [];
    for (p = 0; p < 4; p++) nh[p] = S.hands[p].filter(function (c) { return sel[p].indexOf(c) < 0; });
    for (p = 0; p < 4; p++) nh[(p + off) % 4] = nh[(p + off) % 4].concat(sel[p]);
    for (p = 0; p < 4; p++) S.hands[p] = C.sortHand(nh[p]);
    S.passed = sel;
    S.received = sel[(4 - off) % 4].slice();
    S.passSel = [];
    startPlay(S);
  }

  // ---------- play rules ----------
  function legalPlays(S, p) {
    var hand = S.hands[p], tr = S.trick, i;
    if (!tr.length) {
      if (S.trickNo === 0 && hand.indexOf(C2) >= 0) return [C2];
      var nh = hand.filter(function (c) { return !isHeart(c); });
      return (S.broken || !nh.length) ? hand.slice() : nh;
    }
    var lead = suitOf(tr[0].c);
    var follow = hand.filter(function (c) { return suitOf(c) === lead; });
    if (follow.length) return follow;
    if (S.trickNo === 0) {
      var np = hand.filter(function (c) { return points(c) === 0; });
      if (np.length) return np;
    }
    return hand.slice();
  }
  function playCard(S, p, id) {
    if (S.phase !== 'play' || S.turn !== p || S.trick.length >= 4) throw new Error('not your turn');
    if (legalPlays(S, p).indexOf(id) < 0) throw new Error('illegal play ' + C.label(id));
    S.hands[p].splice(S.hands[p].indexOf(id), 1);
    S.trick.push({ p: p, c: id });
    if (isHeart(id)) S.broken = true;
    S.turn = S.trick.length === 4 ? -1 : (p + 1) % 4;
  }
  // Call once the 4th card is down. Returns the winner's seat.
  function resolveTrick(S) {
    if (S.trick.length !== 4) throw new Error('trick incomplete');
    var w = S.trick[C.trickWinner(S.trick, null)].p;
    S.trick.forEach(function (t) { S.taken[w].push(t.c); S.handPts[w] += points(t.c); });
    S.trick = []; S.trickNo++;
    S.leader = S.turn = w;
    if (S.trickNo === 13) finishHand(S);
    return w;
  }
  function finishHand(S) {
    var raw = S.handPts.slice(), moon = -1, p, delta;
    for (p = 0; p < 4; p++) if (raw[p] === 26) moon = p;
    delta = moon >= 0 ? raw.map(function (v, i) { return i === moon ? 0 : 26; }) : raw.slice();
    for (p = 0; p < 4; p++) S.scores[p] += delta[p];
    S.lastHand = { raw: raw, pts: delta, moon: moon };
    S.turn = -1;
    var max = Math.max.apply(null, S.scores), min = Math.min.apply(null, S.scores);
    var winners = [];
    for (p = 0; p < 4; p++) if (S.scores[p] === min) winners.push(p);
    if (max >= S.endScore && winners.length === 1) { S.phase = 'gameover'; S.winners = winners; }
    else S.phase = 'handover'; // a tie for lowest keeps the game going
  }

  // ---------- AI ----------
  function playedMask(S) {
    var m = [], i;
    for (i = 0; i < 52; i++) m[i] = 0;
    S.taken.forEach(function (t) { t.forEach(function (c) { m[c] = 1; }); });
    S.trick.forEach(function (t) { m[t.c] = 1; });
    return m;
  }
  // Someone else has taken every point so far (and a lot of them) and I have none: try to break the moon.
  function moonThreat(S, p) {
    if (S.handPts[p] > 0) return false;
    var total = sum(S.handPts, function (x) { return x; });
    for (var q = 0; q < 4; q++) if (q !== p && S.handPts[q] === total && total >= 10) return true;
    return false;
  }
  function aiLead(S, p, L, played) {
    var hand = S.hands[p], best = null, bestCost = 1e9, s, mine = [0, 0, 0, 0];
    hand.forEach(function (c) { mine[suitOf(c)]++; });
    var qOut = !played[QS] && hand.indexOf(QS) < 0;
    var qMine = hand.indexOf(QS) >= 0;
    for (s = 0; s < 4; s++) {
      var cards = L.filter(function (c) { return suitOf(c) === s; });
      if (!cards.length) continue;
      var low = minBy(cards, rankOf), r = rankOf(low), cost = r;
      var playedInSuit = 0;
      for (var k = 0; k < 13; k++) if (played[s * 13 + k]) playedInSuit++;
      var outstanding = 13 - playedInSuit - mine[s];
      if (s === C.SPADES) {
        if (low === QS) cost += 60;
        else if (r >= 13 && (qOut || qMine)) cost += 35;
        else if (qMine) cost += 12;
        else if (qOut) cost -= 2; // low spade flushes out the queen
      } else if (s === C.HEARTS) {
        cost += r <= 6 ? 12 : 30;
      } else {
        if (mine[s] <= 2) cost -= 3;
        if (outstanding < 3) cost += 9;
      }
      if (cost < bestCost) { bestCost = cost; best = low; }
    }
    return best;
  }
  function aiPlay(S, p) {
    var L = legalPlays(S, p);
    if (L.length === 1) return L[0];
    var hand = S.hands[p], played = playedMask(S), threat = moonThreat(S, p), tr = S.trick;
    if (!tr.length) return aiLead(S, p, L, played);
    var lead = suitOf(tr[0].c), trickPts = sum(tr, function (t) { return points(t.c); }), last = tr.length === 3;
    if (suitOf(L[0]) === lead) {
      var win = 0;
      tr.forEach(function (t) { if (suitOf(t.c) === lead && rankOf(t.c) > win) win = rankOf(t.c); });
      var lower = L.filter(function (c) { return rankOf(c) < win; });
      var higher = L.filter(function (c) { return rankOf(c) > win; });
      if (threat && trickPts > 0 && higher.length) return maxBy(higher, rankOf);
      if (lower.length) return maxBy(lower, rankOf);
      var cand = higher.filter(function (c) { return c !== QS; });
      if (!cand.length) cand = higher;
      return last ? maxBy(cand, rankOf) : minBy(cand, rankOf);
    }
    // void in the led suit: dump
    var pool = L;
    if (threat) { var safe = L.filter(function (c) { return points(c) === 0; }); if (safe.length) pool = safe; }
    if (pool.indexOf(QS) >= 0) return QS;
    if (!played[QS] && hand.indexOf(QS) < 0) {
      var danger = pool.filter(function (c) { return suitOf(c) === C.SPADES && rankOf(c) >= 13; });
      if (danger.length) return maxBy(danger, rankOf);
    }
    var hs = pool.filter(isHeart);
    if (hs.length) return maxBy(hs, rankOf);
    var cnt = [0, 0, 0, 0];
    hand.forEach(function (c) { cnt[suitOf(c)]++; });
    var top = maxBy(pool, function (c) { return rankOf(c) * 10 - cnt[suitOf(c)]; });
    return top;
  }

  return {
    QS: QS, C2: C2, PASS_NAMES: PASS_NAMES, PASS_OFFSET: PASS_OFFSET, points: points,
    newGame: newGame, deal: deal, nextHand: nextHand, startPlay: startPlay,
    aiPass: aiPass, applyPass: applyPass, legalPlays: legalPlays, playCard: playCard,
    resolveTrick: resolveTrick, aiPlay: aiPlay, finishHand: finishHand
  };
})();

/* ---------------- UI ---------------- */
(function () {
  'use strict';
  if (typeof document === 'undefined') return; // headless tests load only HeartsCore
  var H = HeartsCore, C = Cards;
  var KEY_GAME = 'fg-hearts-game-v1', KEY_SET = 'fg-hearts-settings-v1', KEY_STATS = 'fg-hearts-stats-v1';
  var AI_DELAY = 500, TRICK_PAUSE = 1000, SWEEP_MS = 540; // sweep: 420ms travel + up to 120ms stagger
  var M = typeof Motion !== 'undefined' ? Motion : null;
  var dealt = false, flyFrom = null, justPassed = false; // one-shot hints for the next render
  var DEFAULT_NAMES = ['West', 'North', 'East'];
  var $ = function (id) { return document.getElementById(id); };

  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }

  var settings = Object.assign({ endScore: 100, names: DEFAULT_NAMES.slice() }, load(KEY_SET, {}));
  if (settings.endScore !== 50 && settings.endScore !== 100) settings.endScore = 100;
  if (!Array.isArray(settings.names)) settings.names = DEFAULT_NAMES.slice();
  var stats = Object.assign({ played: 0, won: 0 }, load(KEY_STATS, {}));
  var S = null, timer = null, justPlayed = -1, sweeping = false;

  function pname(p) {
    if (p === 0) return 'You';
    var n = String(settings.names[p - 1] || '').trim();
    return n || DEFAULT_NAMES[p - 1];
  }

  // ---------- persistence ----------
  function validState(s) {
    if (!s || s.v !== 1 || !Array.isArray(s.hands) || s.hands.length !== 4 || !Array.isArray(s.taken) || s.taken.length !== 4) return false;
    if (!Array.isArray(s.scores) || s.scores.length !== 4 || !Array.isArray(s.handPts) || !Array.isArray(s.trick)) return false;
    if (['pass', 'play', 'handover', 'gameover'].indexOf(s.phase) < 0) return false;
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
    S = H.newGame(settings.endScore);
    justPlayed = -1; sweeping = false; dealt = true;
    save(); step();
  }
  function afterResolve() {
    if (S.phase === 'gameover' && !S.counted) {
      S.counted = true; stats.played++;
      if (S.winners.indexOf(0) >= 0) stats.won++;
      saveStats();
    }
  }
  function step() {
    clearTimeout(timer); timer = null;
    render();
    if (!S || S.phase !== 'play') return;
    if (S.trick.length === 4) { timer = setTimeout(sweep, TRICK_PAUSE); }
    else if (S.turn !== 0) { timer = setTimeout(aiMove, AI_DELAY); }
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
    var w = S.trick[C.trickWinner(S.trick)].p;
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
    if (!el || !S) return;
    var id = +el.dataset.id;
    if (S.phase === 'pass') {
      var i = S.passSel.indexOf(id);
      if (i >= 0) S.passSel.splice(i, 1); else if (S.passSel.length < 3) S.passSel.push(id);
      el.classList.toggle('sel', S.passSel.indexOf(id) >= 0); // toggled in place so the lift transitions
      save(); renderMsg();
    } else if (S.phase === 'play' && S.turn === 0 && S.trick.length < 4 && !sweeping) {
      if (H.legalPlays(S, 0).indexOf(id) >= 0) humanPlay(id);
      else if (M) M.nope(el);
    }
  }
  function doPass() {
    if (!S || S.phase !== 'pass' || S.passSel.length !== 3) return;
    var recv = H.PASS_OFFSET[S.passDir], seat = $('seat' + recv).getBoundingClientRect();
    var out = S.passSel.map(function (id) { return { id: id, rect: handEl.querySelector('.card[data-id="' + id + '"]').getBoundingClientRect() }; });
    H.applyPass(S, S.passSel);
    justPassed = true;
    save(); step();
    flyOut(out, seat);
  }

  // Passed cards glide out toward the receiving seat on copies of themselves, then disappear.
  function flyOut(out, seat) {
    if (!M || M.reduced()) return;
    out.forEach(function (o, n) {
      var el = C.el(o.id);
      el.style.cssText = 'position:fixed;z-index:4000;pointer-events:none;margin:0;left:' + o.rect.left + 'px;top:' + o.rect.top + 'px;width:' + o.rect.width + 'px;height:' + o.rect.height + 'px';
      document.body.appendChild(el);
      var dx = seat.left + seat.width / 2 - (o.rect.left + o.rect.width / 2), dy = seat.top + seat.height / 2 - (o.rect.top + o.rect.height / 2);
      var a = el.animate([{ translate: '0px 0px', opacity: 1 }, { translate: dx + 'px ' + dy + 'px', opacity: 0 }],
        { duration: M.MOVE + 80, delay: n * 40, easing: M.EASE, fill: 'both' });
      a.onfinish = function () { el.remove(); };
    });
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
    var myTurn = S.phase === 'play' && S.turn === 0 && S.trick.length < 4 && !sweeping;
    var legal = myTurn ? H.legalPlays(S, 0) : null;
    S.hands[0].forEach(function (id) {
      var el = C.el(id);
      el.classList.add('hc');
      if (S.phase === 'pass' && S.passSel.indexOf(id) >= 0) el.classList.add('sel');
      if (S.phase === 'play' && S.trickNo === 0 && S.received.indexOf(id) >= 0) el.classList.add('recv');
      if (legal && legal.indexOf(id) < 0) el.classList.add('dim');
      handEl.appendChild(el);
    });
    layoutHand();
    if (!M) { dealt = justPassed = false; return; }
    var kids = Array.prototype.slice.call(handEl.children), mid = (kids.length - 1) / 2;
    if (dealt) kids.forEach(function (el, i) { M.enter(el, M.delay(i, mid, 40)); }); // new hand: rise in from the middle card outward
    else {
      M.glide(kids, before, key); // the remaining cards slide to close the gap
      if (justPassed) kids.filter(function (el) { return el.classList.contains('recv'); }).forEach(function (el, n) { M.enter(el, 200 + n * 60); });
    }
    dealt = justPassed = false;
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
  function renderSeats() {
    for (var p = 1; p < 4; p++) {
      var seat = $('seat' + p), n = S.hands[p].length;
      seat.querySelector('.nm').textContent = pname(p);
      seat.querySelector('.cnt').textContent = n;
      seat.querySelector('.hp').textContent = S.handPts[p] ? S.handPts[p] + ' pt' + (S.handPts[p] === 1 ? '' : 's') : '';
      seat.classList.toggle('turn', S.phase === 'play' && S.turn === p);
      seat.classList.toggle('empty', n === 0);
    }
  }
  function renderScorebar() {
    var chips = document.querySelectorAll('#scorebar .chip');
    for (var p = 0; p < 4; p++) {
      var c = chips[p];
      c.querySelector('b').textContent = pname(p);
      c.querySelector('.tot').textContent = S.scores[p];
      var hp = S.phase === 'play' || S.phase === 'pass' ? S.handPts[p] : 0;
      c.querySelector('small').textContent = hp ? '+' + hp : '';
      c.classList.toggle('turn', S.phase === 'play' && S.turn === p);
    }
    $('passinfo').textContent = S.passDir === 3 ? 'Hold (no pass)' : 'Pass ' + H.PASS_NAMES[S.passDir];
    var br = $('broken');
    br.textContent = S.broken ? '♥ Hearts broken' : '♥ Not broken';
    br.classList.toggle('on', S.broken);
  }
  function renderMsg() {
    var msg = $('msg'), act = $('actions');
    act.hidden = S.phase !== 'pass';
    if (S.phase === 'pass') {
      var k = S.passSel.length;
      msg.textContent = 'Pick 3 cards to pass ' + H.PASS_NAMES[S.passDir] + ' (' + k + '/3)';
      $('btn-pass').disabled = k !== 3;
    } else if (S.phase === 'play') {
      if (sweeping) return;
      if (S.trick.length === 4) msg.textContent = '';
      else if (S.turn === 0) msg.textContent = (S.trickNo === 0 && !S.trick.length) ? 'Your turn - lead the 2♣' : 'Your turn';
      else msg.textContent = pname(S.turn) + ' is playing…';
    } else msg.textContent = '';
  }
  function tableHtml() {
    var lh = S.lastHand, html = '<table class="score"><tr><th></th><th>This hand</th><th>Total</th></tr>';
    for (var p = 0; p < 4; p++) {
      var win = S.phase === 'gameover' && S.winners.indexOf(p) >= 0;
      html += '<tr class="' + (p === 0 ? 'me ' : '') + (win ? 'win' : '') + '"><td>' + esc(pname(p)) + '</td><td>' +
        (lh.moon >= 0 && lh.moon !== p ? '+26' : (lh.pts[p] ? '+' + lh.pts[p] : '0')) + '</td><td><b>' + S.scores[p] + '</b></td></tr>';
    }
    return html + '</table>';
  }
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function renderOverlays() {
    var ho = S.phase === 'handover', go = S.phase === 'gameover';
    $('handover').hidden = !ho; $('gameover').hidden = !go;
    if (ho) {
      var lh = S.lastHand;
      $('ho-title').textContent = 'Hand ' + (S.handNo + 1) + ' complete';
      $('ho-note').textContent = lh.moon >= 0 ? pname(lh.moon) + ' shot the moon! Everyone else gets +26.' : '';
      $('ho-table').innerHTML = tableHtml();
    }
    if (go) {
      var lh2 = S.lastHand, w = S.winners;
      var names = w.map(pname);
      $('go-title').textContent = w.indexOf(0) >= 0 ? 'You win!' : names.join(' & ') + ' wins';
      $('go-note').textContent = (lh2.moon >= 0 ? pname(lh2.moon) + ' shot the moon on the last hand. ' : '') + 'Game to ' + S.endScore + '. Lowest score wins.';
      $('go-table').innerHTML = tableHtml();
    }
  }
  function render() {
    if (!S) return;
    renderScorebar(); renderSeats(); renderTrick(); renderHand(); renderMsg(); renderOverlays();
  }

  // ---------- dialogs ----------
  function fillSettings() {
    for (var i = 0; i < 3; i++) $('nm' + i).value = settings.names[i] || '';
    $('seg-end').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', +b.dataset.v === settings.endScore); });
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
    settings.endScore = +b.dataset.v; store(KEY_SET, settings);
    if (S && S.phase !== 'gameover') { S.endScore = settings.endScore; save(); }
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
    dealt = true; H.nextHand(S); save(); step();
  });
  $('btn-again').addEventListener('click', startNew);
  $('btn-pass').addEventListener('click', doPass);
  handEl.addEventListener('click', onHandTap);

  window.addEventListener('resize', function () { if (S) layoutHand(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { if (S) layoutHand(); }, 200); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);

  // ---------- boot ----------
  var saved = load(KEY_GAME, null);
  if (validState(saved)) { S = saved; S.endScore = settings.endScore; if (!Array.isArray(S.passSel)) S.passSel = []; if (!Array.isArray(S.received)) S.received = []; }
  else { S = H.newGame(settings.endScore); dealt = true; }
  save();
  step();
})();
