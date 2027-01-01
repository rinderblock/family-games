/* Cribbage: UI-free rules + AI (CribCore), then the UI. Needs common/cards.js (Cards).
 * Seats: 0 = You, 1 = Computer. Card ids per Cards (rank 2..14, ace high); in cribbage the ace is LOW.
 * Phases: cut -> discard -> cutstarter -> play -> show -> (next deal: discard ...) ; gameover at 121 at any moment. */
var CribCore = (function () {
  'use strict';
  var C = Cards;
  var WIN = 121;
  var rankOf = C.rankOf, suitOf = C.suitOf;
  var WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twenty-one', 'twenty-two', 'twenty-three', 'twenty-four', 'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine'];
  function word(n) { return n < WORDS.length ? WORDS[n] : String(n); }
  function cv(id) { var r = rankOf(id); return r === 14 ? 1 : (r >= 11 ? 10 : r); }   // counting value
  function cr(id) { var r = rankOf(id); return r === 14 ? 1 : r; }                    // run rank (ace low)
  // Sort a hand for display: ace low to king, whatever the suit (suit only breaks ties: spades, hearts, clubs, diamonds).
  var SUITS = [0, 1, 3, 2];
  function sortHand(h) { return h.sort(function (a, b) { return cr(a) - cr(b) || SUITS[suitOf(a)] - SUITS[suitOf(b)]; }); }

  // ---------- hand scoring (the show) ----------
  // cards: the 4 hand cards (crib: the 4 crib cards). Returns {total, items:[{pts,text,cards,run}]}.
  function scoreHand(cards, starter, isCrib) {
    var all = cards.concat([starter]), items = [], i, j, mask;
    for (mask = 1; mask < 32; mask++) {
      var sum = 0, mem = [];
      for (i = 0; i < 5; i++) if (mask & (1 << i)) { sum += cv(all[i]); mem.push(all[i]); }
      if (sum === 15) items.push({ pts: 2, text: 'Fifteen', cards: mem });
    }
    var byRank = {};
    all.forEach(function (c) { (byRank[rankOf(c)] = byRank[rankOf(c)] || []).push(c); });
    Object.keys(byRank).forEach(function (r) {
      var g = byRank[r];
      if (g.length === 2) items.push({ pts: 2, text: 'A pair', cards: g });
      else if (g.length === 3) items.push({ pts: 6, text: 'Three of a kind', cards: g });
      else if (g.length === 4) items.push({ pts: 12, text: 'Four of a kind', cards: g });
    });
    var cnt = {}, rep = {};
    all.forEach(function (c) { var k = cr(c); cnt[k] = (cnt[k] || 0) + 1; rep[k] = rep[k] || c; });
    for (i = 1; i <= 13; i++) {
      if (!cnt[i]) continue;
      j = i; while (cnt[j + 1]) j++;
      var len = j - i + 1;
      if (len >= 3) {
        var mult = 1, rc = [], k;
        for (k = i; k <= j; k++) { mult *= cnt[k]; rc.push(rep[k]); }
        var nm = len === 3 ? 'three' : (len === 4 ? 'four' : 'five');
        var kind = mult === 1 ? 'A run of ' : (mult === 2 ? 'A double run of ' : (mult === 3 ? 'A triple run of ' : 'A double double run of '));
        items.push({ pts: len * mult, text: kind + nm, cards: rc });
      }
      i = j;
    }
    var hs = suitOf(cards[0]);
    if (cards.every(function (c) { return suitOf(c) === hs; })) {
      if (suitOf(starter) === hs) items.push({ pts: 5, text: 'A flush of five', cards: all });
      else if (!isCrib) items.push({ pts: 4, text: 'A flush of four', cards: cards.slice() });
    }
    for (i = 0; i < cards.length; i++) if (rankOf(cards[i]) === 11 && suitOf(cards[i]) === suitOf(starter)) items.push({ pts: 1, text: 'His nobs', cards: [cards[i]] });
    var total = 0;
    items.forEach(function (it) { total += it.pts; it.run = total; });
    return { total: total, items: items };
  }

  // ---------- pegging score for the card just added to pile ----------
  function pegScore(pile) {
    var items = [], n = pile.length, count = 0, i;
    for (i = 0; i < n; i++) count += cv(pile[i]);
    if (count === 15) items.push({ pts: 2, text: 'Fifteen' });
    if (count === 31) items.push({ pts: 2, text: 'Thirty-one' });
    var k = 1;
    while (k < n && rankOf(pile[n - 1 - k]) === rankOf(pile[n - 1])) k++;
    if (k === 2) items.push({ pts: 2, text: 'Pair' });
    else if (k === 3) items.push({ pts: 6, text: 'Pair royal' });
    else if (k >= 4) items.push({ pts: 12, text: 'Double pair royal' });
    for (var len = n; len >= 3; len--) {
      var rs = pile.slice(n - len).map(cr).sort(function (a, b) { return a - b; }), ok = true;
      for (i = 1; i < len; i++) if (rs[i] !== rs[i - 1] + 1) { ok = false; break; }
      if (ok) { items.push({ pts: len, text: 'Run of ' + len }); break; }
    }
    var pts = 0; items.forEach(function (it) { pts += it.pts; });
    return { pts: pts, items: items, count: count };
  }

  // ---------- state ----------
  function blankState() {
    return { v: 1, scores: [0, 0], pegs: [[0, 0], [0, 0]], dealer: 0, handNo: 0, phase: 'cut', cut: null,
      hands: [[], []], played: [[], []], crib: [], deck: [], starter: -1, discarded: [false, false],
      play: null, show: null, goBy: -1, ev: null, evn: 0, result: null, counted: false };
  }
  function newGame(rng) {
    var S = blankState(), a, b, d;
    do { d = C.shuffle(C.newDeck(), rng); a = d[0]; b = d[1]; } while (cr(a) === cr(b));
    S.cut = [a, b]; S.dealer = cr(a) < cr(b) ? 0 : 1;   // low card deals
    return S;
  }
  function deal(S, rng) {
    var d = C.shuffle(C.newDeck(), rng);
    S.hands = [sortHand(d.slice(0, 6)), sortHand(d.slice(6, 12))];
    S.deck = d.slice(12);
    S.played = [[], []]; S.crib = []; S.starter = -1; S.discarded = [false, false];
    S.play = null; S.show = null; S.goBy = -1; S.ev = null; S.phase = 'discard';
    return S;
  }
  function addPoints(S, p, n, text) {
    if (S.phase === 'gameover' || n <= 0) return false;
    var old = S.scores[p];
    S.scores[p] = Math.min(WIN, old + n);
    S.pegs[p] = [S.pegs[p][1], S.scores[p]];
    S.ev = { p: p, pts: S.scores[p] - old, text: text }; S.evn++;
    if (S.scores[p] >= WIN) {
      var o = S.scores[1 - p];
      S.phase = 'gameover';
      S.result = { winner: p, loserScore: o, skunk: o < 61 ? 2 : (o < 91 ? 1 : 0) };
      return true;
    }
    return false;
  }
  function nonDealer(S) { return 1 - S.dealer; }

  function discard(S, p, ids) {
    if (S.phase !== 'discard' || S.discarded[p] || ids.length !== 2 || ids[0] === ids[1]) throw new Error('bad discard');
    ids.forEach(function (id) {
      var i = S.hands[p].indexOf(id);
      if (i < 0) throw new Error('card not in hand');
      S.hands[p].splice(i, 1); S.crib.push(id);
    });
    S.discarded[p] = true;
    if (S.discarded[0] && S.discarded[1]) S.phase = 'cutstarter';
  }
  function cutStarter(S, rng) {
    if (S.phase !== 'cutstarter') throw new Error('not cut time');
    var i = C.randInt(S.deck.length, rng);
    S.starter = S.deck.splice(i, 1)[0];
    S.play = { count: 0, pile: [], turn: nonDealer(S), clear: false };
    S.phase = 'play'; S.ev = null; S.goBy = -1;
    if (rankOf(S.starter) === 11) addPoints(S, S.dealer, 2, 'His heels');
  }

  // ---------- pegging ----------
  function legalPlays(S, p) {
    if (S.phase !== 'play' || !S.play || S.play.clear || S.play.turn !== p) return [];
    var c = S.play.count;
    return S.hands[p].filter(function (x) { return c + cv(x) <= 31; });
  }
  function canPlay(S, p) { var c = S.play.count; return S.hands[p].some(function (x) { return c + cv(x) <= 31; }); }
  function nextLeader(S, p) { return S.hands[1 - p].length ? 1 - p : p; }
  function playCard(S, p, id) {
    var P = S.play;
    if (S.phase !== 'play' || P.clear || P.turn !== p) throw new Error('not your turn');
    var i = S.hands[p].indexOf(id);
    if (i < 0 || P.count + cv(id) > 31) throw new Error('illegal card');
    S.hands[p].splice(i, 1); S.played[p].push(id); P.pile.push(id); P.count += cv(id);
    S.goBy = -1; S.ev = null;
    var r = pegScore(P.pile);
    if (r.pts) {
      addPoints(S, p, r.pts, r.items.map(function (it) { return it.text; }).join(', '));
      if (S.phase === 'gameover') return r;
    }
    if (P.count === 31) { P.clear = true; P.turn = nextLeader(S, p); return r; }
    advance(S, p);
    return r;
  }
  function advance(S, p) {
    var o = 1 - p, P = S.play;
    if (canPlay(S, o)) { P.turn = o; return; }
    if (S.hands[o].length) S.goBy = o;                 // o has cards but none fit: automatic "Go"
    if (canPlay(S, p)) { P.turn = p; return; }
    var last = S.hands[0].length + S.hands[1].length === 0;
    addPoints(S, p, 1, last ? 'Last card' : 'Go');
    if (S.phase === 'gameover') return;
    P.clear = true; P.turn = nextLeader(S, p);
  }
  function clearPile(S) {
    var P = S.play;
    if (S.phase !== 'play' || !P.clear) throw new Error('nothing to clear');
    P.pile = []; P.count = 0; P.clear = false; S.goBy = -1; S.ev = null;
    if (!S.hands[0].length && !S.hands[1].length) { S.phase = 'show'; S.show = { stage: 0, claimed: null }; }
  }

  // ---------- the show ----------
  function showInfo(S) {
    var st = S.show.stage, owner = st === 0 ? nonDealer(S) : S.dealer, isCrib = st === 2;
    var cards = sortHand((isCrib ? S.crib : S.played[owner]).slice());
    return { stage: st, owner: owner, isCrib: isCrib, cards: cards, res: scoreHand(cards, S.starter, isCrib) };
  }
  function awardShow(S, rng) {
    var info = showInfo(S);
    S.ev = null;
    addPoints(S, info.owner, info.res.total, info.isCrib ? 'Crib' : 'Hand');
    if (S.phase === 'gameover') return;
    S.show.stage++; S.show.claimed = null;
    if (S.show.stage >= 3) { S.dealer = 1 - S.dealer; S.handNo++; deal(S, rng); }
  }

  // ---------- AI ----------
  function cribValue(a, b) {
    var ca = cr(a), cb = cr(b), va = cv(a), vb = cv(b), v = 0;
    if (ca === cb) v += 2;
    if (va + vb === 15) v += 2;
    if (va === 5 || vb === 5) v += 1.1;
    var d = Math.abs(ca - cb);
    if (d === 1) v += 1.0; else if (d === 2) v += 0.55;
    if (suitOf(a) === suitOf(b)) v += 0.2;
    if (va === 10 && vb === 10 && ca !== cb) v -= 0.2;
    return v;
  }
  function aiDiscard(S, p) {
    var hand = S.hands[p], mine = S.dealer === p, seen = {}, unseen = [], i, j, k;
    hand.forEach(function (c) { seen[c] = 1; });
    for (i = 0; i < 52; i++) if (!seen[i]) unseen.push(i);
    var best = null, bv = -1e9;
    for (i = 0; i < hand.length; i++) for (j = i + 1; j < hand.length; j++) {
      var keep = hand.filter(function (c, x) { return x !== i && x !== j; }), ev = 0;
      for (k = 0; k < unseen.length; k++) ev += scoreHand(keep, unseen[k], false).total;
      ev /= unseen.length;
      var cvv = cribValue(hand[i], hand[j]), val = ev + (mine ? cvv : -cvv);
      if (val > bv) { bv = val; best = [hand[i], hand[j]]; }
    }
    return best;
  }
  function unseenFor(S, p) {
    var seen = {}, out = [], i;
    S.hands[p].forEach(function (c) { seen[c] = 1; });
    S.played[0].concat(S.played[1]).forEach(function (c) { seen[c] = 1; });
    if (S.starter >= 0) seen[S.starter] = 1;
    for (i = 0; i < 52; i++) if (!seen[i]) out.push(i);
    return out;
  }
  // Expected best immediate score the opponent could make after `pile`, given its unknown cards.
  function oppThreat(pile, count, unseen, nOpp) {
    if (!nOpp || !unseen.length) return 0;
    var q = Math.min(1, nOpp / unseen.length), groups = {}, i;
    for (i = 0; i < unseen.length; i++) {
      var c = unseen[i];
      if (count + cv(c) > 31) continue;
      var pts = pegScore(pile.concat([c])).pts;
      if (pts > 0) groups[pts] = (groups[pts] || 0) + 1;
    }
    var keys = Object.keys(groups).map(Number).sort(function (a, b) { return b - a; }), e = 0, none = 1;
    keys.forEach(function (k) { var g = 1 - Math.pow(1 - q, groups[k]); e += k * g * none; none *= (1 - g); });
    return e;
  }
  function aiPlay(S, p) {
    var P = S.play, legal = legalPlays(S, p);
    if (legal.length === 1) return legal[0];
    var unseen = unseenFor(S, p), nOpp = S.hands[1 - p].length, best = legal[0], bv = -1e9;
    legal.forEach(function (c) {
      var pile = P.pile.concat([c]), r = pegScore(pile), nc = P.count + cv(c);
      var val = r.pts - (nc === 31 ? 0 : oppThreat(pile, nc, unseen, nOpp)) - 0.02 * cv(c);
      // keep pairs / run material for later is a minor effect; prefer shedding when it cannot hurt
      if (val > bv + 1e-9) { bv = val; best = c; }
    });
    return best;
  }

  return {
    WIN: WIN, cv: cv, cr: cr, word: word, scoreHand: scoreHand, pegScore: pegScore,
    newGame: newGame, deal: deal, discard: discard, cutStarter: cutStarter, legalPlays: legalPlays, playCard: playCard,
    clearPile: clearPile, showInfo: showInfo, awardShow: awardShow, addPoints: addPoints,
    aiDiscard: aiDiscard, aiPlay: aiPlay, cribValue: cribValue, nonDealer: nonDealer
  };
})();

/* ---------------- UI ---------------- */
(function () {
  'use strict';
  if (typeof document === 'undefined') return; // headless tests load only CribCore
  var H = CribCore, C = Cards;
  var KEY_GAME = 'fg-cribbage-game-v1', KEY_SET = 'fg-cribbage-settings-v1', KEY_STATS = 'fg-cribbage-stats-v1';
  var AI_DELAY = 700, CLEAR_PAUSE = 1100, FADE_MS = 350, HOLD_MS = 1000;
  var $ = function (id) { return document.getElementById(id); };
  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }

  var settings = Object.assign({ countOwn: false }, load(KEY_SET, {}));
  settings.countOwn = !!settings.countOwn;
  var stats = Object.assign({ played: 0, won: 0, skunks: 0, skunked: 0 }, load(KEY_STATS, {}));
  var S = null, timer = null, dealAnim = false, justPlayed = -1, fading = false, holding = false, holdTimer = null;
  var pname = function (p) { return p === 0 ? 'You' : 'Computer'; };
  var M = typeof Motion !== 'undefined' ? Motion : null;
  var handBefore = null, handKey = '', lastCount = null, cutAnim = false, discardFly = null, showKey = '';
  function idKey(el) { return el.dataset ? el.dataset.id : null; }
  // slide an element in from the centre of another element's box (a hand, the opponent's cards)
  function flyFrom(el, rect, delay) {
    if (!M || M.reduced() || !rect || !el.animate) return;
    var r = el.getBoundingClientRect();
    el.animate([{ translate: (rect.left + rect.width / 2 - r.left - r.width / 2) + 'px ' + (rect.top + rect.height / 2 - r.top - r.height / 2) + 'px', opacity: .4 }, { translate: '0px 0px', opacity: 1 }],
      { duration: M.MOVE, easing: M.EASE, delay: delay || 0, fill: 'backwards' });
  }

  // ---------- persistence ----------
  function validState(s) {
    if (!s || s.v !== 1 || !Array.isArray(s.hands) || s.hands.length !== 2 || !Array.isArray(s.played) || s.played.length !== 2) return false;
    if (['cut', 'discard', 'cutstarter', 'play', 'show', 'gameover'].indexOf(s.phase) < 0) return false;
    if (!Array.isArray(s.scores) || !Array.isArray(s.pegs) || !Array.isArray(s.crib) || !Array.isArray(s.deck)) return false;
    if (s.phase === 'cut') return Array.isArray(s.cut) && s.cut.length === 2;
    var seen = {}, n = 0, ok = true;
    function add(c) { if (typeof c !== 'number' || c < 0 || c > 51 || seen[c]) ok = false; else { seen[c] = 1; n++; } }
    s.hands.forEach(function (h) { h.forEach(add); });
    s.played.forEach(function (h) { h.forEach(add); });
    s.crib.forEach(add); s.deck.forEach(add);
    if (s.starter >= 0) add(s.starter);
    if (s.phase === 'play' && (!s.play || !Array.isArray(s.play.pile))) ok = false;
    if (s.phase === 'show' && !s.show) ok = false;
    return ok && n === 52;
  }
  function save() { if (S) store(KEY_GAME, S); }
  function saveStats() { store(KEY_STATS, stats); }

  // ---------- control ----------
  function hold(ms) {
    holding = true; clearTimeout(holdTimer);
    holdTimer = setTimeout(function () { holding = false; renderOverlays(); }, ms);
  }
  function startNew() {
    S = H.newGame();
    justPlayed = -1; fading = false; holding = false; clearTimeout(holdTimer);
    save(); step();
  }
  function afterAction() {
    if (S.phase === 'discard' && !S.discarded[1]) H.discard(S, 1, H.aiDiscard(S, 1));
    if (S.phase === 'gameover') {
      if (!S.counted) {
        S.counted = true; stats.played++;
        if (S.result.winner === 0) { stats.won++; if (S.result.skunk) stats.skunks++; }
        else if (S.result.skunk) stats.skunked++;
        saveStats(); hold(1500);
      }
    }
    save(); step();
  }
  function cutter() { return H.nonDealer(S); }
  function step() {
    clearTimeout(timer); timer = null;
    render();
    if (!S) return;
    if (S.phase === 'cutstarter' && cutter() === 1) timer = setTimeout(doCut, AI_DELAY);
    else if (S.phase === 'play') {
      if (S.play.clear) timer = setTimeout(doClear, CLEAR_PAUSE);
      else if (S.play.turn === 1) timer = setTimeout(aiMove, AI_DELAY);
    }
  }
  function doDeal() {
    if (S.phase !== 'cut') return;
    H.deal(S); S.selected = [];
    dealAnim = true; afterAction();
  }
  function doDiscard() {
    if (S.phase !== 'discard' || !S.selected || S.selected.length !== 2) return;
    var chosen = [];
    $('hand').querySelectorAll('.card').forEach(function (el) { if (S.selected.indexOf(+el.dataset.id) >= 0) chosen.push(el.getBoundingClientRect()); });
    discardFly = { from: S.crib.length, mine: chosen, opp: $('oppcards').getBoundingClientRect() };
    H.discard(S, 0, S.selected.slice()); S.selected = [];
    afterAction();
  }
  function doCut() {
    timer = null;
    if (S.phase !== 'cutstarter') return;
    H.cutStarter(S); justPlayed = -2; cutAnim = true; afterAction();
  }
  function aiMove() {
    timer = null;
    if (S.phase !== 'play' || S.play.clear || S.play.turn !== 1) return;
    H.playCard(S, 1, H.aiPlay(S, 1));
    justPlayed = 1; afterAction();
  }
  function doClear() {
    timer = null;
    if (S.phase !== 'play' || !S.play.clear) return;
    fading = true;
    var cards = $('pile').querySelectorAll('.card');
    for (var i = 0; i < cards.length; i++) cards[i].classList.add('fade');
    timer = setTimeout(function () {
      timer = null; fading = false;
      H.clearPile(S); afterAction();
    }, FADE_MS);
  }
  function humanPlay(id) {
    H.playCard(S, 0, id); justPlayed = 0; afterAction();
  }
  function onHandTap(e) {
    var el = e.target.closest ? e.target.closest('.card') : null;
    if (!el || !S) return;
    var id = +el.dataset.id;
    if (S.phase === 'discard' && !S.discarded[0]) {
      var sel = S.selected || (S.selected = []), i = sel.indexOf(id);
      if (i >= 0) sel.splice(i, 1); else if (sel.length < 2) sel.push(id);
      save(); render();
    } else if (S.phase === 'play' && S.play.turn === 0 && !S.play.clear && !fading) {
      if (H.legalPlays(S, 0).indexOf(id) >= 0) humanPlay(id);
      else if (M) M.nope(el);
    }
  }
  function onAction() {
    if (!S) return;
    if (S.phase === 'cut') doDeal();
    else if (S.phase === 'discard') doDiscard();
    else if (S.phase === 'cutstarter' && cutter() === 0) doCut();
  }
  function onShowOk() {
    if (!S || S.phase !== 'show') return;
    var info = H.showInfo(S);
    var needClaim = settings.countOwn && info.owner === 0 && S.show.claimed === null;
    if (needClaim) return;
    H.awardShow(S);
    if (S.phase === 'gameover') { afterAction(); return; }
    if (S.phase === 'show') hold(HOLD_MS);
    if (S.phase === 'discard') dealAnim = true;
    afterAction();
  }

  // ---------- rendering helpers ----------
  function layoutRow(box, factor) {
    var kids = box.children, n = kids.length;
    if (!n) return;
    var cw = kids[0].offsetWidth, avail = box.clientWidth;
    if (!cw || !avail) return;
    var st = n > 1 ? Math.min(cw * factor, (avail - cw) / (n - 1)) : 0;
    var total = cw + st * (n - 1), off = Math.max(0, (avail - total) / 2);
    for (var i = 0; i < n; i++) { kids[i].style.left = (off + i * st) + 'px'; kids[i].style.zIndex = i + 1; }
  }
  function layoutAll() { layoutRow($('hand'), 0.7); layoutRow($('oppcards'), 0.45); layoutRow($('pile'), 0.5); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function cardLabel(id) { return '<span class="cl ' + (C.isRed(id) ? 'r' : 'k') + '">' + esc(C.label(id)) + '</span>'; }

  // ---------- board ----------
  var NS = 'http://www.w3.org/2000/svg', BX = 22, HS = 10, GG = 3, ROWH = 32, TOP = 10, LANE = 11;
  var LANE_STYLE = ['fill:var(--ink);stroke:var(--ground);stroke-width:1.5', 'fill:var(--ground);stroke:var(--ink);stroke-width:2'];
  var pegEls = [null, null], pegPos = [[-1, -1], [-1, -1]], boardInit = false;
  function holeXY(lane, n) {
    var row, col;
    if (n <= 0) { row = 0; col = null; }
    else if (n >= 121) { row = 3; col = null; }
    else { row = Math.floor((n - 1) / 30); var idx = (n - 1) % 30; col = row % 2 ? 29 - idx : idx; }
    var x = col === null ? BX - 12 : BX + col * HS + Math.floor(col / 5) * GG;
    return { x: x, y: TOP + row * ROWH + lane * LANE };
  }
  function svg(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function buildBoard() {
    var b = $('board'), lane, n;
    b.textContent = '';
    svg('rect', { x: 1, y: 1, width: 338, height: 128, rx: 11, style: 'fill:var(--sunk);stroke:var(--edge);stroke-width:1' }, b);
    for (lane = 0; lane < 2; lane++) {
      for (n = 0; n <= 121; n++) {
        var p = holeXY(lane, n), big = n === 0 || n === 121;
        svg('circle', { cx: p.x, cy: p.y, r: big ? 3.2 : 2.1, style: big ? 'fill:none;stroke:' + (n === 121 ? 'var(--ink)' : 'var(--edge)') + ';stroke-width:1' : 'fill:var(--mid);stroke:none' }, b);
      }
    }
    for (lane = 0; lane < 2; lane++) {
      pegEls[lane] = [0, 1].map(function () {
        var gg = svg('g', { 'class': 'peg' }, b);
        svg('circle', { cx: 0, cy: 0, r: 4.3, style: LANE_STYLE[lane] }, gg);
        return gg;
      });
      pegPos[lane] = [-1, -1];
    }
    boardInit = false;
  }
  function setPeg(el, lane, pos, from) {
    var p = holeXY(lane, pos);
    if (el._stop) { el._stop(); el._stop = null; }
    if (!M || M.reduced() || from == null || from === pos) { el.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)'; return; }
    // travel hole by hole along the track on the shared ease curve; the leaping peg rises a little so it reads as passing over
    var t = 0, DUR = M.DUR / 1000, circ = el.firstChild;
    if (circ.animate) circ.animate([{ scale: 1 }, { scale: 1.6 }, { scale: 1 }], { duration: M.DUR, easing: M.EASE });
    el._stop = M.loop(function (dt) {
      t = Math.min(1, t + dt / DUR);
      var f = from + (pos - from) * bezier(t), lo = Math.floor(f), a = holeXY(lane, lo), b = holeXY(lane, lo + 1), k = f - lo;
      if (t >= 1) { a = p; b = p; }
      el.style.transform = 'translate(' + (a.x + (b.x - a.x) * k) + 'px,' + (a.y + (b.y - a.y) * k) + 'px)';
      if (t >= 1) { el._stop = null; return false; }
    });
  }
  // cubic-bezier(.32,.72,0,1) solved for y at progress x
  function bezier(x) {
    var lo = 0, hi = 1, s = x, i;
    for (i = 0; i < 24; i++) { s = (lo + hi) / 2; var sx = 3 * (1 - s) * (1 - s) * s * .32 + s * s * s; if (sx < x) lo = s; else hi = s; }
    return 3 * (1 - s) * (1 - s) * s * .72 + 3 * (1 - s) * s * s + s * s * s;
  }
  function renderBoard() {
    if (!pegEls[0]) buildBoard();
    var first = !boardInit;
    if (first) $('board').classList.add('nt');
    for (var lane = 0; lane < 2; lane++) {
      var want = S.pegs[lane], pp = pegPos[lane], els = pegEls[lane];
      if (pp[0] === want[0] && pp[1] === want[1]) { /* a and b already at back/front (either order) */ }
      var ia = -1;
      if (pp[0] === want[0]) ia = 0; else if (pp[1] === want[0]) ia = 1;
      if (pp[0] < 0 || ia < 0) { pp[0] = want[0]; pp[1] = want[1]; setPeg(els[0], lane, pp[0]); setPeg(els[1], lane, pp[1]); }
      else {
        var ib = 1 - ia;
        if (pp[ib] !== want[1]) { var was = pp[ib]; pp[ib] = want[1]; setPeg(els[ib], lane, pp[ib], first ? null : was); }
      }
      // keep the front peg on top
      var fi = pp[0] === want[1] && pp[1] !== want[1] ? 0 : (pp[1] === want[1] ? 1 : 0);
      $('board').appendChild(els[1 - fi]); $('board').appendChild(els[fi]);
    }
    if (first) { boardInit = true; setTimeout(function () { $('board').classList.remove('nt'); }, 60); }
  }

  // ---------- main table ----------
  function renderScorebar() {
    for (var p = 0; p < 2; p++) {
      var c = $('chip' + p);
      c.querySelector('.tot').textContent = S.scores[p];
      c.querySelector('small').textContent = S.phase !== 'cut' && S.dealer === p ? 'dealer' : '';
      var turn = (S.phase === 'play' && !S.play.clear && S.play.turn === p);
      c.classList.toggle('turn', turn);
    }
    $('dealinfo').textContent = S.phase === 'cut' ? 'Cut for deal' : 'Hand ' + (S.handNo + 1) + ' · ' + (S.dealer === 0 ? 'Your crib' : "Computer's crib");
  }
  function stackHtml(n) {
    var box = document.createDocumentFragment();
    for (var i = 0; i < n; i++) { var d = C.el(0, { down: true }); d.classList.add('sc'); d.style.left = (i * 3) + 'px'; d.style.top = (-i * 2) + 'px'; box.appendChild(d); }
    return box;
  }
  function renderMid() {
    var cribBox = $('crib'), st = $('starter'), pile = $('pile'), count = $('count');
    cribBox.textContent = ''; st.textContent = ''; pile.textContent = '';
    $('cribname').textContent = S.phase === 'cut' ? 'Crib' : (S.dealer === 0 ? 'Your crib' : "Computer's crib");
    if (S.phase !== 'cut') cribBox.appendChild(stackHtml(S.crib.length));
    if (discardFly) { // the cards just sent: mine from the hand, then the computer's from its cards
      var df = discardFly; discardFly = null;
      Array.prototype.forEach.call(cribBox.querySelectorAll('.sc'), function (el, i) {
        if (i < df.from) return;
        var k = i - df.from;
        flyFrom(el, k < df.mine.length ? df.mine[k] : df.opp, k * 40);
      });
    }
    if (S.starter >= 0) {
      var sc = C.el(S.starter); sc.classList.add('sc'); st.appendChild(sc);
      if (cutAnim && M) M.enter(sc, 0, 16);
    }
    else if (S.phase === 'cutstarter' || S.phase === 'discard') { var d = C.el(0, { down: true }); d.classList.add('sc'); st.appendChild(d); }
    cutAnim = false;
    st.classList.toggle('tap', S.phase === 'cutstarter' && cutter() === 0);
    if (S.phase === 'cut') {
      count.textContent = '';
      [0, 1].forEach(function (p) {
        var el = C.el(S.cut[p]); el.classList.add('tc'); el.classList.add('cut' + p);
        var lab = document.createElement('div'); lab.className = 'cutlbl'; lab.textContent = pname(p);
        el.appendChild(lab); pile.appendChild(el);
      });
    } else if (S.phase === 'play' || (S.phase === 'gameover' && S.play && S.play.pile)) {
      var P = S.play;
      count.textContent = P.count;
      count.classList.toggle('c15', P.count === 15 || P.count === 31);
      if (M && lastCount !== null && lastCount !== P.count) {
        M.enter(count, 0, 8);
        if (P.count === 15 || P.count === 31) M.pulse(count);
      }
      lastCount = P.count;
      P.pile.forEach(function (id, i) {
        var el = C.el(id); el.classList.add('tc');
        pile.appendChild(el);
        if (M && justPlayed >= 0 && i === P.pile.length - 1) {
          layoutRow(pile, 0.5);
          if (justPlayed === 0) M.glide([el], handBefore, idKey, { dur: M.MOVE });
          else flyFrom(el, $('oppcards').getBoundingClientRect(), 0);
        }
      });
      if (justPlayed >= 0) justPlayed = -1;
    } else { count.textContent = ''; lastCount = null; }
  }
  function renderOpp() {
    var box = $('oppcards'), n = S.hands[1].length;
    box.textContent = '';
    for (var i = 0; i < n; i++) { var d = C.el(0, { down: true }); d.classList.add('oc'); box.appendChild(d); }
    $('opp').classList.toggle('turn', S.phase === 'play' && !S.play.clear && S.play.turn === 1);
  }
  function renderHand() {
    var box = $('hand');
    var legal = (S.phase === 'play' && S.play.turn === 0 && !S.play.clear && !fading) ? H.legalPlays(S, 0) : null;
    var hand = S.hands[0], old = {}, key = hand.join(',');
    Array.prototype.forEach.call(box.children, function (el) { old[el.dataset.id] = el; });
    var before = M && key !== handKey ? M.snap(box.children, idKey) : null;
    var keep = {};
    hand.forEach(function (id, k) {
      var el = old[id] || C.el(id); keep[id] = 1;
      el.classList.add('hc');
      el.classList.toggle('sel', S.phase === 'discard' && !S.discarded[0] && !!S.selected && S.selected.indexOf(id) >= 0);
      el.classList.toggle('dim', !!legal && legal.indexOf(id) < 0);
      if (box.children[k] !== el) box.insertBefore(el, box.children[k] || null);
    });
    Object.keys(old).forEach(function (id) { if (!keep[id] && old[id].parentNode === box) box.removeChild(old[id]); });
    layoutRow(box, 0.7);
    if (M && before && !dealAnim) M.glide(box.children, before, idKey);
    handKey = key;
    if (dealAnim && M) { // once per deal: the hand rises in from the middle outward
      var mid = (hand.length - 1) / 2;
      Array.prototype.forEach.call(box.children, function (el, k) { M.enter(el, Math.round(Math.abs(k - mid) * 40), 18); });
    }
    dealAnim = false;
  }
  function renderMsg() {
    var m1 = '', m2 = '', btn = $('btn-act'), act = $('actions'), showBtn = false, dis = false;
    if (S.ev && S.phase !== 'show') m1 = pname(S.ev.p) + (S.ev.p === 0 ? ' score ' : ' scores ') + S.ev.pts + ': ' + S.ev.text;
    switch (S.phase) {
      case 'cut':
        m2 = 'You cut ' + C.label(S.cut[0]) + ', Computer cut ' + C.label(S.cut[1]) + '. Low card deals: ' + (S.dealer === 0 ? 'you deal.' : 'Computer deals.');
        showBtn = true; btn.textContent = 'Deal'; break;
      case 'discard':
        var k = (S.selected || []).length;
        m2 = 'Choose 2 cards for ' + (S.dealer === 0 ? 'your' : "the Computer's") + ' crib (' + k + '/2)';
        showBtn = true; btn.textContent = 'Send to crib'; dis = k !== 2; break;
      case 'cutstarter':
        if (cutter() === 0) { m2 = 'Cut the deck for the starter card'; showBtn = true; btn.textContent = 'Cut the deck'; }
        else m2 = 'Computer is cutting…';
        break;
      case 'play':
        if (S.goBy >= 0) m1 = (m1 ? m1 + '  ·  ' : '') + pname(S.goBy) + (S.goBy === 0 ? ' say "Go"' : ' says "Go"');
        if (S.play.clear) m2 = 'Count resets…';
        else if (S.play.turn === 0) m2 = 'Your turn - play a card';
        else m2 = 'Computer is playing…';
        break;
      case 'show': m2 = 'Counting the hands…'; break;
      case 'gameover': m2 = S.result.winner === 0 ? 'You win!' : 'Computer wins'; break;
    }
    if (S.phase === 'discard' && S.ev) m1 = '';
    $('msg').textContent = m1; $('msg2').textContent = m2;
    act.hidden = !showBtn; btn.disabled = dis;
  }
  function renderShow() {
    var ov = $('show');
    if (S.phase !== 'show' || holding) { ov.hidden = true; showKey = ''; return; }
    var info = H.showInfo(S), res = info.res, who = info.owner;
    ov.hidden = false;
    $('sh-title').textContent = info.isCrib ? (who === 0 ? 'Your crib' : "Computer's crib") : (who === 0 ? 'Your hand' : "Computer's hand");
    var ch = '';
    info.cards.forEach(function (id) { ch += '<span class="cwrap">' + C.el(id).outerHTML + '</span>'; });
    ch += '<span class="cwrap starter"><small>starter</small>' + C.el(S.starter).outerHTML + '</span>';
    $('sh-cards').innerHTML = ch;
    var claimNeeded = settings.countOwn && who === 0 && S.show.claimed === null;
    $('sh-picker').hidden = !claimNeeded; $('sh-result').hidden = claimNeeded; $('btn-showok').hidden = claimNeeded;
    if (claimNeeded) {
      var g = '';
      for (var n = 0; n <= 29; n++) g += '<button class="num" data-n="' + n + '">' + n + '</button>';
      $('sh-grid').innerHTML = g;
      return;
    }
    var html = '', say = [], run = 0;
    res.items.forEach(function (it) {
      run = it.run;
      html += '<li><span class="what">' + esc(it.text) + '</span><span class="cds">' + it.cards.map(cardLabel).join(' ') + '</span><span class="pts">+' + it.pts + '</span><span class="run">' + it.run + '</span></li>';
      say.push(it.text === 'Fifteen' ? 'fifteen ' + H.word(it.run) : it.text.toLowerCase() + ' is ' + H.word(it.run));
    });
    if (!res.items.length) html = '<li><span class="what">No points</span></li>';
    $('sh-list').innerHTML = html;
    $('sh-total').textContent = res.total + (res.total === 1 ? ' point' : ' points') + ' to ' + (who === 0 ? 'you' : 'Computer');
    $('sh-say').textContent = res.items.length ? say.join(', ').replace(/^./, function (c) { return c.toUpperCase(); }) + '.' : 'Nineteen! (That is cribbage for zero.)';
    var note = '';
    if (settings.countOwn && who === 0) note = S.show.claimed === res.total ? 'You counted ' + S.show.claimed + ' - exactly right!' : 'You counted ' + S.show.claimed + '. The correct score is ' + res.total + ', and that is what you get.';
    $('sh-note').textContent = note;
    $('btn-showok').hidden = false;
    var sk = S.handNo + ':' + info.stage;
    if (M && sk !== showKey) { // the hand, then each score line, rise in one after another
      var bits = Array.prototype.slice.call($('sh-cards').children).concat(Array.prototype.slice.call($('sh-list').children));
      bits.forEach(function (el, i) { M.enter(el, i * 60, 10); });
    }
    showKey = sk;
    $('btn-showok').textContent = info.stage < 2 ? 'Continue' : 'Next hand';
  }
  function renderGameover() {
    var go = S.phase === 'gameover' && !holding;
    $('gameover').hidden = !go;
    if (!go) return;
    var r = S.result;
    $('go-title').textContent = r.winner === 0 ? 'You win!' : 'Computer wins';
    $('go-note').textContent = r.skunk === 2 ? (r.winner === 0 ? 'Double skunk! Computer finished under 61.' : 'Double skunk. You finished under 61.')
      : r.skunk === 1 ? (r.winner === 0 ? 'Skunk! Computer finished under 91.' : 'Skunk. You finished under 91.') : 'Final score, to 121.';
    $('go-table').innerHTML = '<table class="score"><tr><th></th><th>Score</th><th>Games won</th></tr>' +
      '<tr class="me' + (r.winner === 0 ? ' win' : '') + '"><td>You</td><td>' + S.scores[0] + '</td><td><b>' + stats.won + '</b></td></tr>' +
      '<tr' + (r.winner === 1 ? ' class="win"' : '') + '><td>Computer</td><td>' + S.scores[1] + '</td><td><b>' + (stats.played - stats.won) + '</b></td></tr></table>';
  }
  function renderOverlays() { if (S) { renderShow(); renderGameover(); } }
  function render() {
    if (!S) return;
    handBefore = M ? M.snap($('hand').children, idKey) : null;
    renderScorebar(); renderBoard(); renderOpp(); renderMid(); renderHand(); renderMsg(); renderOverlays();
    layoutAll();
  }

  // ---------- dialogs ----------
  function fillSettings() {
    $('seg-count').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', (+b.dataset.v === 1) === settings.countOwn); });
    $('st-played').textContent = stats.played; $('st-won').textContent = stats.won;
    $('st-skunk').textContent = stats.skunks; $('st-skunked').textContent = stats.skunked;
  }
  $('btn-settings').addEventListener('click', function () { fillSettings(); $('settings').hidden = false; });
  $('btn-close-settings').addEventListener('click', function () { $('settings').hidden = true; if (S) render(); });
  $('seg-count').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    settings.countOwn = +b.dataset.v === 1; store(KEY_SET, settings); fillSettings();
  });
  $('btn-reset-stats').addEventListener('click', function () { stats = { played: 0, won: 0, skunks: 0, skunked: 0 }; saveStats(); fillSettings(); });
  $('btn-new').addEventListener('click', function () {
    if (!S || S.phase === 'gameover') startNew(); else $('confirm').hidden = false;
  });
  $('btn-cancel-new').addEventListener('click', function () { $('confirm').hidden = true; });
  $('btn-confirm-new').addEventListener('click', function () { $('confirm').hidden = true; startNew(); });
  $('btn-again').addEventListener('click', startNew);
  $('btn-act').addEventListener('click', onAction);
  $('starter').addEventListener('click', function () { if (S && S.phase === 'cutstarter' && cutter() === 0) doCut(); });
  $('btn-showok').addEventListener('click', onShowOk);
  $('sh-grid').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !S || S.phase !== 'show') return;
    S.show.claimed = +b.dataset.n; save(); renderShow();
  });
  $('hand').addEventListener('click', onHandTap);

  window.addEventListener('resize', function () { if (S) layoutAll(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { if (S) layoutAll(); }, 200); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);

  // ---------- boot ----------
  var saved = load(KEY_GAME, null);
  if (validState(saved)) { S = saved; if (!Array.isArray(S.selected)) S.selected = []; }
  else S = H.newGame();
  if (S.phase === 'play' && S.play.clear) { /* resumes: pause then clear */ }
  save();
  step();
})();
