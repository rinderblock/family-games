/* Five Dice: scoring rules (pure, testable) + UI. */
var FiveDice = (function () {
  'use strict';
  var CATS = [
    { id: 0, label: 'Ones' }, { id: 1, label: 'Twos' }, { id: 2, label: 'Threes' },
    { id: 3, label: 'Fours' }, { id: 4, label: 'Fives' }, { id: 5, label: 'Sixes' },
    { id: 6, label: 'Three of a Kind' }, { id: 7, label: 'Four of a Kind' }, { id: 8, label: 'Full House' },
    { id: 9, label: 'Small Straight' }, { id: 10, label: 'Large Straight' },
    { id: 11, label: 'Five of a Kind' }, { id: 12, label: 'Chance' }
  ];
  var FIVE = 11, BONUS_AT = 63, BONUS = 35, EXTRA = 100;

  function counts(d) { var c = [0, 0, 0, 0, 0, 0, 0]; for (var i = 0; i < d.length; i++) c[d[i]]++; return c; }
  function sum(d) { var s = 0; for (var i = 0; i < d.length; i++) s += d[i]; return s; }
  function isFive(d) { return d.length === 5 && counts(d).some(function (n) { return n === 5; }); }
  function hasRun(c, len) {
    for (var s = 1; s + len - 1 <= 6; s++) {
      var ok = true;
      for (var k = 0; k < len; k++) if (!c[s + k]) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }
  function newCard() { return { s: [null, null, null, null, null, null, null, null, null, null, null, null, null], extra: 0 }; }

  // Is the joker rule in force for these dice on this card? (five of a kind and Five of a Kind box already filled)
  function jokerActive(card, dice) { return isFive(dice) && card.s[FIVE] !== null; }

  // Points for putting dice in category cat. joker: Full House/Small/Large count as met.
  function score(cat, dice, joker) {
    var c = counts(dice), total = sum(dice), max = Math.max.apply(null, c);
    if (cat < 6) return c[cat + 1] * (cat + 1);
    switch (cat) {
      case 6: return max >= 3 ? total : 0;
      case 7: return max >= 4 ? total : 0;
      case 8: return joker ? 25 : (c.indexOf(3) > 0 && c.indexOf(2) > 0 ? 25 : 0);
      case 9: return joker || hasRun(c, 4) ? 30 : 0;
      case 10: return joker || hasRun(c, 5) ? 40 : 0;
      case 11: return max === 5 ? 50 : 0;
      default: return total;
    }
  }

  // Categories the player may choose for these dice (joker restrictions applied).
  function allowed(card, dice) {
    var empty = [], i;
    for (i = 0; i < 13; i++) if (card.s[i] === null) empty.push(i);
    if (!jokerActive(card, dice)) return empty;
    var up = dice[0] - 1;
    if (card.s[up] === null) return [up];
    var lower = empty.filter(function (x) { return x >= 6; });
    return lower.length ? lower : empty;
  }

  // Apply a score to card (mutates). Returns points or -1 if not allowed.
  function apply(card, cat, dice) {
    if (allowed(card, dice).indexOf(cat) < 0) return -1;
    var joker = jokerActive(card, dice);
    if (joker && card.s[FIVE] === 50) card.extra++;
    var pts = score(cat, dice, joker);
    card.s[cat] = pts;
    return pts;
  }

  function totals(card) {
    var up = 0, lo = 0, i;
    for (i = 0; i < 6; i++) up += card.s[i] || 0;
    for (i = 6; i < 13; i++) lo += card.s[i] || 0;
    var bonus = up >= BONUS_AT ? BONUS : 0, extra = card.extra * EXTRA;
    return { upper: up, bonus: bonus, upperTotal: up + bonus, lower: lo, extra: extra, lowerTotal: lo + extra, grand: up + bonus + lo + extra };
  }
  function isFull(card) { return card.s.every(function (v) { return v !== null; }); }

  /* ---------- computer player (pure; same dice as everyone, no peeking) ----------
     A box is worth its points minus what that box usually earns (BASE), so the computer doesn't
     spend Chance or Five of a Kind cheaply. Upper boxes lean toward 3 of each face while the
     63 bonus is still in reach. Holds are chosen by exact expectation over every reroll. */
  var BASE = [2.1, 5.3, 8.6, 12.2, 15.7, 19.2, 21.7, 13.1, 22.6, 29.5, 32.7, 16.9, 22.0];
  var P6 = [1, 6, 36, 216, 1296, 7776]; // dice are kept as counts packed base 6: key adds like counts
  function keyOf(d) { var k = 0; for (var i = 0; i < d.length; i++) k += P6[d[i] - 1]; return k; }
  var MS = (function () { // every multiset of k dice (k = 0..5) with its probability
    var out = [[], [], [], [], [], []], fact = [1, 1, 2, 6, 24, 120];
    function walk(k, from, d) {
      if (d.length === k) {
        var c = counts(d), m = fact[k];
        for (var f = 1; f <= 6; f++) m /= fact[c[f]];
        out[k].push({ key: keyOf(d), d: d.slice(), p: m / Math.pow(6, k) });
        return;
      }
      for (var v = from; v <= 6; v++) { d.push(v); walk(k, v, d); d.pop(); }
    }
    for (var k = 0; k <= 5; k++) walk(k, 1, []);
    return out;
  })();

  function boxValue(card, cat, dice, joker, up, live) {
    var pts = score(cat, dice, joker), v = pts - BASE[cat];
    if (cat < 6 && live) {
      v += (pts - 3 * (cat + 1)) * 0.6;
      if (up < BONUS_AT && up + pts >= BONUS_AT) v += 10;
    }
    return v;
  }
  function context(card) {
    var up = 0, room = 0;
    for (var i = 0; i < 6; i++) { if (card.s[i] === null) room += 5 * (i + 1); else up += card.s[i]; }
    return { up: up, live: up < BONUS_AT && up + room >= BONUS_AT };
  }
  function bestBox(card, dice, ctx) {
    var ok = allowed(card, dice), joker = jokerActive(card, dice), best = -1, bv = -Infinity;
    for (var i = 0; i < ok.length; i++) {
      var v = boxValue(card, ok[i], dice, joker, ctx.up, ctx.live);
      if (v > bv) { bv = v; best = ok[i]; }
    }
    if (joker && card.s[FIVE] === 50) bv += EXTRA;
    return { cat: best, v: bv };
  }

  // Expected-value tables for one card: E(r)(held key, dice left to roll).
  function planner(card) {
    var ctx = context(card), V0 = {}, E0 = {}, V1 = {}, E1 = {};
    MS[5].forEach(function (m) { V0[m.key] = bestBox(card, m.d, ctx).v; });
    function e0(h, k) {
      if (E0[h] === undefined) { var s = 0, L = MS[k]; for (var i = 0; i < L.length; i++) s += L[i].p * V0[h + L[i].key]; E0[h] = s; }
      return E0[h];
    }
    function v1(key) { // best hold from a full five with one roll left
      if (V1[key] === undefined) {
        var c = [], x = key, f, best = -Infinity;
        for (f = 0; f < 6; f++) { c.push(x % 6); x = Math.floor(x / 6); }
        (function sub(f, h, n) {
          if (f === 6) { var v = e0(h, 5 - n); if (v > best) best = v; return; }
          for (var t = 0; t <= c[f]; t++) sub(f + 1, h + t * P6[f], n + t);
        })(0, 0, 0);
        V1[key] = best;
      }
      return V1[key];
    }
    function e1(h, k) {
      if (E1[h] === undefined) { var s = 0, L = MS[k]; for (var i = 0; i < L.length; i++) s += L[i].p * v1(h + L[i].key); E1[h] = s; }
      return E1[h];
    }
    return { ctx: ctx, e: function (r, h, k) { return r >= 2 ? e1(h, k) : e0(h, k); } };
  }

  // Which dice to hold with rollsLeft rolls still to come. All true = stop and score now.
  function cpuHold(card, dice, rollsLeft) {
    var all = [true, true, true, true, true];
    if (rollsLeft <= 0) return all;
    var P = planner(card), best = null, bv = -Infinity, seen = {};
    for (var n = 5; n >= 0; n--) for (var m = 0; m < 32; m++) { // fuller holds first, so ties keep dice
      var held = [], bits = 0, h = 0;
      for (var i = 0; i < 5; i++) if (m & (1 << i)) { bits++; h += P6[dice[i] - 1]; held.push(true); } else held.push(false);
      if (bits !== n || seen[h]) continue;
      seen[h] = 1;
      var v = P.e(rollsLeft, h, 5 - n);
      if (v > bv + 1e-9) { bv = v; best = held; }
    }
    return best || all;
  }
  // Which box the computer scores these dice in.
  function cpuPick(card, dice) { return bestBox(card, dice, context(card)).cat; }

  return { CATS: CATS, BONUS_AT: BONUS_AT, BONUS: BONUS, EXTRA: EXTRA, newCard: newCard, score: score, allowed: allowed,
           apply: apply, totals: totals, isFull: isFull, isFive: isFive, jokerActive: jokerActive,
           cpuHold: cpuHold, cpuPick: cpuPick };
})();

(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var F = FiveDice;
  var KEY_GAME = 'fg-dice-game-v1', KEY_SET = 'fg-dice-settings-v1', KEY_STATS = 'fg-dice-stats-v1';
  var PIPS = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function $(id) { return document.getElementById(id); }
  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var settings = load(KEY_SET, null);
  if (!settings || !(settings.n >= 1 && settings.n <= 4) || !Array.isArray(settings.names)) settings = { n: 1, names: [] };
  settings.cpu = !!settings.cpu; // settings.n counts people; the computer, when on, sits after them
  if (settings.cpu && settings.n > 3) settings.n = 3;
  var stats = load(KEY_STATS, { played: 0, best: 0 });
  var S = null, busy = false, timer = null, cpuTimer = null, pendingN = settings.n, pendingCpu = settings.cpu, mode = 'settings';
  var M = typeof Motion !== 'undefined' ? Motion : null;
  var lastKey = null, justScored = null, overShown = false;

  function isCpu(i) { return !!(S && S.cpu && S.cpu[i]); }
  function cpuTurn() { return !S.over && isCpu(S.cur); }
  function people(g) { return g.cpu.filter(function (c) { return !c; }).length; }
  function hasCpu(g) { return g.cpu.indexOf(true) >= 0; }
  function pname(i) {
    if (isCpu(i)) return 'Computer';
    var n = (settings.names[i] || '').trim();
    return n || (S && S.n === 2 && hasCpu(S) ? 'You' : 'Player ' + (i + 1));
  }
  function whose(name) { return name === 'You' ? 'Your' : name + "'s"; }

  function randDie() {
    var b = new Uint8Array(1);
    do { crypto.getRandomValues(b); } while (b[0] >= 252); // rejection sampling: no modulo bias
    return (b[0] % 6) + 1;
  }

  function fresh(h, cpu) {
    var n = h + (cpu ? 1 : 0), cards = [], seats = [];
    for (var i = 0; i < n; i++) { cards.push(F.newCard()); seats.push(!!cpu && i === h); }
    return { n: n, cards: cards, cpu: seats, cur: 0, dice: [0, 0, 0, 0, 0], held: [false, false, false, false, false], rollsLeft: 3, over: false, undo: null, newBest: false, results: null };
  }
  // Which seats are the computer. Older saves have none: everyone is a person.
  function fixCpu(g) {
    var ok = Array.isArray(g.cpu) && g.cpu.length === g.n && g.cpu.every(function (c) { return typeof c === 'boolean'; }) && g.cpu.indexOf(false) >= 0;
    if (!ok) { g.cpu = []; for (var i = 0; i < g.n; i++) g.cpu.push(false); g.cpuDone = false; }
    return g;
  }
  function valid(g) {
    return g && g.n >= 1 && g.n <= 4 && Array.isArray(g.cards) && g.cards.length === g.n && g.cur >= 0 && g.cur < g.n &&
      g.cards.every(function (c) { return c && Array.isArray(c.s) && c.s.length === 13 && typeof c.extra === 'number'; }) &&
      Array.isArray(g.dice) && g.dice.length === 5 && Array.isArray(g.held) && g.held.length === 5 && g.rollsLeft >= 0 && g.rollsLeft <= 3;
  }
  function save() { store(KEY_GAME, S); }

  function newGame(h, cpu) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (cpuTimer) { clearTimeout(cpuTimer); cpuTimer = null; }
    busy = false;
    settings.n = h; settings.cpu = !!cpu; store(KEY_SET, settings);
    S = fresh(h, cpu); viewP = null; save();
    $('over').hidden = true;
    renderAll();
  }

  function rolled() { return S.rollsLeft < 3; }
  function canAct() { return !busy && !S.over && !isCpu(S.cur); } // people can't act on the computer's turn

  /* ---------- actions ---------- */
  function rollDice(then) {
    var rolling = [];
    for (var i = 0; i < 5; i++) if (!S.held[i]) { S.dice[i] = randDie(); rolling.push(i); }
    S.rollsLeft--; S.undo = null; save();
    busy = true; renderControls();
    var ms = toss(rolling);
    renderDice();
    timer = setTimeout(function () { timer = null; busy = false; renderAll(); if (then) then(); }, ms);
  }
  function roll() {
    if (!canAct() || S.rollsLeft <= 0) return;
    S.note = null; rollDice();
  }

  function toggleHold(i) {
    if (!canAct() || !rolled() || S.rollsLeft === 0) return;
    S.held[i] = !S.held[i]; save(); renderDice(); 
  }

  function score(cat) {
    if (!canAct() || !rolled()) return;
    var card = S.cards[S.cur];
    if (F.allowed(card, S.dice).indexOf(cat) < 0) return;
    justScored = { p: S.cur, cat: cat };
    var snap = JSON.parse(JSON.stringify(S)); snap.undo = null;
    F.apply(card, cat, S.dice);
    S.note = null;
    advance();
    if (!S.over) S.undo = snap;
    save(); renderAll(); kickCpu();
  }

  // After a score: end the game, or hand the dice to the next seat.
  function advance() {
    if (S.cards.every(F.isFull)) { finish(); return; }
    S.cur = (S.cur + 1) % S.n; viewP = null;
    S.dice = [0, 0, 0, 0, 0]; S.held = [false, false, false, false, false]; S.rollsLeft = 3;
  }

  /* ---------- the computer's turn ----------
     Roll, look, hold, roll again, then score; each step is saved, so a reload picks up where it was.
     S.cpuDone: it has scored and the box is being shown; next step passes the dice on. */
  function pause(long) { var r = !M || M.reduced(); return long ? (r ? 1100 : 1400) : (r ? 700 : 900); }
  function later(fn, ms) { cpuTimer = setTimeout(function () { cpuTimer = null; fn(); }, ms); }
  function kickCpu() {
    if (cpuTimer || busy || !S || !cpuTurn() || !$('settings').hidden) return;
    later(cpuStep, S.rollsLeft === 3 && !S.cpuDone ? 800 : 500);
  }
  function keptText(held) {
    var v = [];
    for (var i = 0; i < 5; i++) if (held[i]) v.push(S.dice[i]);
    if (!v.length) return 'Computer rolls all five again.';
    v.sort();
    if (v.every(function (x) { return x === v[0]; })) return 'Computer kept the ' + v[0] + (v.length > 1 ? 's.' : '.');
    return 'Computer kept ' + v.slice(0, -1).join(', ') + ' and ' + v[v.length - 1] + '.';
  }
  function cpuStep() {
    if (!S || busy || !cpuTurn()) return;
    if (!$('settings').hidden) return; // waits while the dialog is open; closing it starts again
    var card = S.cards[S.cur];
    if (S.cpuDone) {
      S.cpuDone = false; S.cpuCat = null; advance(); S.undo = null;
      save(); renderAll(); kickCpu(); return;
    }
    if (S.rollsLeft === 3) {
      S.held = [false, false, false, false, false]; S.note = 'Computer is rolling.';
      rollDice(function () { later(cpuStep, pause()); });
      return;
    }
    if (S.rollsLeft > 0) {
      var held = F.cpuHold(card, S.dice, S.rollsLeft);
      if (!held.every(Boolean)) {
        S.held = held; S.note = keptText(held); save(); renderAll();
        later(function () { if (cpuTurn() && !busy && $('settings').hidden) rollDice(function () { later(cpuStep, pause()); }); }, pause(true));
        return;
      }
    }
    var cat = F.cpuPick(card, S.dice), extra = F.jokerActive(card, S.dice) && card.s[11] === 50;
    var pts = F.apply(card, cat, S.dice);
    S.held = [false, false, false, false, false]; S.cpuDone = true; S.cpuCat = cat; S.undo = null;
    S.note = 'Computer scored ' + pts + ' in ' + F.CATS[cat].label + (extra ? ', plus the 100 bonus.' : '.');
    justScored = { p: S.cur, cat: cat }; viewP = null;
    save(); renderAll();
    later(cpuStep, pause(true) + 400);
  }

  function undo() {
    if (!canAct() || !S.undo) return;
    S = S.undo; S.undo = null; save(); renderAll();
  }

  function finish() {
    S.over = true; S.undo = null;
    S.results = S.cards.map(function (c, i) { return { name: pname(i), score: F.totals(c).grand, cpu: isCpu(i) }; });
    // personal best counts people only
    var top = Math.max.apply(null, S.results.filter(function (r) { return !r.cpu; }).map(function (r) { return r.score; }));
    S.newBest = top > stats.best;
    stats.played++; if (S.newBest) stats.best = top;
    store(KEY_STATS, stats);
    S.showOver = true;
  }

  /* ---------- rendering ---------- */
  /* 3D dice: each die is a cube of six thin-lined faces (opposite faces add to 7).
     ANG[v] turns the cube so face v looks at the player; TILT shows a little of the sides. */
  var FACE = ['front', 'top', 'right', 'left', 'bottom', 'back'], FACEV = [1, 2, 3, 4, 5, 6];
  var ANG = { 0: [0, 0], 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  var TILT = 'rotateX(-14deg) rotateY(16deg) ';
  var ang = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], shown = [-1, -1, -1, -1, -1], flying = [0, 0, 0, 0, 0];
  function rot(a) { return TILT + 'rotateX(' + a[0] + 'deg) rotateY(' + a[1] + 'deg) rotateZ(' + a[2] + 'deg)'; }

  function buildDice() {
    var box = $('dice'); box.innerHTML = '';
    for (var i = 0; i < 5; i++) {
      var b = document.createElement('button'); b.className = 'die'; b.dataset.i = i; b.type = 'button';
      var floor = document.createElement('span'); floor.className = 'floor'; b.appendChild(floor);
      var lift = document.createElement('span'); lift.className = 'lift'; b.appendChild(lift);
      var cube = document.createElement('span'); cube.className = 'cube'; lift.appendChild(cube);
      for (var f = 0; f < 6; f++) {
        var face = document.createElement('span'); face.className = 'face ' + FACE[f];
        var on = PIPS[FACEV[f]];
        for (var k = 0; k < 9; k++) { var pip = document.createElement('i'); if (on.indexOf(k) >= 0) pip.className = 'on'; face.appendChild(pip); }
        cube.appendChild(face);
      }
      box.appendChild(b);
    }
    shown = [-1, -1, -1, -1, -1];
  }

  /* Tosses the given dice: up, tumbling two or three turns, down under gravity, one small bounce.
     Starts nearest the Roll button and spreads out. Returns ms until every die has landed. */
  function toss(list) {
    var els = $('dice').children, reduced = !M || M.reduced(), end = 0;
    if (reduced) return 120;
    var btn = $('btn-roll').getBoundingClientRect();
    var bx = btn.left + btn.width / 2, by = btn.top + btn.height / 2;
    list.forEach(function (i) {
      var el = els[i], cube = el.querySelector('.cube'), lift = el.querySelector('.lift'), floor = el.querySelector('.floor');
      var r = el.getBoundingClientRect(), size = r.width;
      var dist = Math.hypot(r.left + r.width / 2 - bx, r.top + r.height / 2 - by) / size;
      var delay = Math.round(dist * 45), dur = 980 + Math.round(Math.random() * 160);
      var v = S.dice[i], to = ANG[v], from = ang[i].slice();
      var spinX = (Math.random() < .5 ? -1 : 1) * 360 * (1 + Math.floor(Math.random() * 2));
      var spinY = (Math.random() < .5 ? -1 : 1) * 360 * (1 + Math.floor(Math.random() * 2));
      var target = [to[0] + spinX, to[1] + spinY, (Math.random() < .5 ? -360 : 360)];
      // start from the current angles brought near the target so the spins read as whole turns
      var h = -size * (1.25 + Math.random() * .35), drift = (Math.random() - .5) * size * .35;
      var UP = 'cubic-bezier(.25,.6,.4,1)', DOWN = 'cubic-bezier(.6,0,.9,.5)', SETTLE = M.EASE;
      lift.animate([
        { transform: 'translate(0px,0px) scale(1)', easing: UP },
        { transform: 'translate(' + drift + 'px,' + h + 'px) scale(1.14)', offset: .42, easing: DOWN },
        { transform: 'translate(0px,0px) scale(1)', offset: .8, easing: UP },
        { transform: 'translate(0px,' + (h * .09) + 'px) scale(1.01)', offset: .89, easing: DOWN },
        { transform: 'translate(0px,0px) scale(1)' }
      ], { duration: dur, delay: delay, fill: 'backwards' });
      cube.animate([
        { transform: rot(from), easing: 'cubic-bezier(.3,.5,.5,1)' },
        { transform: rot(target), offset: .8, easing: SETTLE },
        { transform: rot(target) }
      ], { duration: dur, delay: delay, fill: 'backwards' });
      floor.animate([
        { transform: 'scale(1)', opacity: 1, easing: UP },
        { transform: 'scale(.55)', opacity: .35, offset: .42, easing: DOWN },
        { transform: 'scale(1)', opacity: 1, offset: .8 },
        { transform: 'scale(1)', opacity: 1 }
      ], { duration: dur, delay: delay, fill: 'backwards' });
      ang[i] = [to[0], to[1], 0]; shown[i] = v; flying[i] = 1;
      cube.style.transform = rot(target);
      setTimeout(function () { flying[i] = 0; cube.style.transform = rot(ang[i]); }, delay + dur + 20);
      end = Math.max(end, delay + dur);
    });
    return end;
  }

  function renderDice() {
    var els = $('dice').children;
    for (var i = 0; i < 5; i++) {
      var el = els[i], v = S.dice[i];
      if (v !== shown[i] && !flying[i]) {
        ang[i] = [ANG[v][0], ANG[v][1], 0]; shown[i] = v;
        el.querySelector('.cube').style.transform = rot(ang[i]);
      }
      el.classList.toggle('blank', !v);
      el.classList.toggle('held', !!(v && S.held[i] && S.rollsLeft > 0 && !S.over));
      el.setAttribute('aria-pressed', S.held[i] ? 'true' : 'false');
      el.setAttribute('aria-label', v ? 'Die showing ' + v + (S.held[i] ? ', held' : '') : 'Die, not rolled');
    }
  }
  function renderControls() {
    var r = $('btn-roll'), cpu = cpuTurn();
    r.textContent = cpu ? "Computer's turn" : 'Roll (' + S.rollsLeft + ' left)';
    r.disabled = busy || S.over || cpu || S.rollsLeft <= 0;
    $('btn-undo').disabled = busy || cpu || !S.undo;
    $('banner').textContent = S.over ? 'Game over' : whose(pname(S.cur)) + ' turn';
    $('round-info').textContent = S.over ? '' : 'Round ' + (S.cards[S.cur].s.filter(function (v) { return v !== null; }).length + (S.cpuDone ? 0 : 1)) + ' of 13';
    var h = $('hint'); h.className = '';
    if (S.over) h.textContent = 'All rounds complete.';
    else if (cpu) h.textContent = S.note || 'The computer is thinking.';
    else if (!rolled()) h.textContent = (S.note ? S.note + ' ' : '') + 'Roll the dice to start your turn.';
    else if (F.jokerActive(S.cards[S.cur], S.dice)) {
      h.className = 'joker';
      h.textContent = 'Another Five of a Kind!' + (S.cards[S.cur].s[11] === 50 ? ' +100 bonus. ' : ' ') + 'Choose a highlighted category.';
    }
    else if (S.rollsLeft > 0) h.textContent = 'Tap dice to hold them, roll again, or tap a category to score.';
    else h.textContent = 'No rolls left. Tap a category to score.';
  }

  /* ---------- score card: tiles ----------
     Upper: six number tiles + bonus + upper total. Lower: seven tiles + lower total. Then the grand total.
     With 2–4 players, a row of player chips shows each total; tap one to look at that player's card. */
  var HINT = ['', '', '', '', '', '', '3 alike · sum', '4 alike · sum', '3 + 2 · 25', 'run of 4 · 30', 'run of 5 · 40', '5 alike · 50', 'any · sum'];
  var viewP = null;
  function shownP() { return viewP !== null && viewP < S.n ? viewP : (S.over ? 0 : S.cur); }
  function face(n) {
    var on = PIPS[n], h = '<span class="mini" aria-hidden="true">';
    for (var k = 0; k < 9; k++) h += '<i' + (on.indexOf(k) >= 0 ? ' class="on"' : '') + '></i>';
    return h + '</span>';
  }
  function cardHTML() {
    var cats = F.CATS, P = shownP(), mine = P === S.cur && !S.over;
    var ready = mine && rolled() && !busy && !isCpu(P), card = S.cards[P];
    var ok = ready ? F.allowed(card, S.dice) : [], joker = ready && F.jokerActive(card, S.dice);
    var T = S.cards.map(F.totals), t = T[P], h = '';
    if (S.n > 1) {
      h += '<div class="chips">';
      for (var p = 0; p < S.n; p++)
        h += '<button type="button" class="chip' + (p === S.cur && !S.over ? ' cur' : '') + (p === P ? ' view' : '') + '" data-p="' + p + '">' +
             '<span class="nm">' + esc(pname(p)) + '</span><b>' + T[p].grand + '</b></button>';
      h += '</div>';
      if (!mine && !S.over) h += '<p class="viewing">Looking at ' + esc(whose(pname(P))) + ' card &middot; tap ' + esc(pname(S.cur)) + ' to go back</p>';
    }
    function tile(c) {
      var v = card.s[c.id], can = ok.indexOf(c.id) >= 0, cls = 'tile', num = '';
      if (v !== null) { cls += ' done' + (S.cpuDone && P === S.cur && S.cpuCat === c.id ? ' last' : ''); num = '<b class="val">' + v + '</b>'; }
      else if (can) {
        var pv = F.score(c.id, S.dice, joker);
        cls += ' pick' + (pv ? '' : ' zero'); num = '<b class="val prev">' + pv + '</b>';
      } else { cls += ready ? ' off' : ' open'; num = '<b class="val dash">&ndash;</b>'; }
      return '<button type="button" class="' + cls + '" data-id="' + c.id + '"' + (can ? ' data-cat="' + c.id + '"' : ' tabindex="-1"') + '>' +
        (c.id < 6 ? face(c.id + 1) : '<span class="hint">' + HINT[c.id] + '</span>') +
        '<span class="nm">' + c.label + '</span>' + num + '</button>';
    }
    var pct = Math.min(100, Math.round(t.upper / F.BONUS_AT * 100));
    h += '<div class="sect"><span>Upper</span><span class="hl-label">' + t.upper + ' / ' + F.BONUS_AT + ' for +' + F.BONUS + '</span></div>';
    h += '<div class="tiles">';
    for (var i = 0; i < 6; i++) h += tile(cats[i]);
    h += '<div class="tile sum bonus' + (t.bonus ? ' got' : '') + '"><span class="hint">bonus</span><span class="nm">+' + F.BONUS + ' at ' + F.BONUS_AT + '</span>' +
         '<span class="track"><span style="width:' + pct + '%"></span></span><b class="val">' + t.bonus + '</b></div>';
    h += '<div class="tile sum"><span class="hint">upper</span><span class="nm">Total</span><b class="val">' + t.upperTotal + '</b></div>';
    h += '</div><div class="sect"><span>Lower</span>' + (t.extra ? '<span class="hl-label">extra five of a kind +' + t.extra + '</span>' : '') + '</div><div class="tiles">';
    for (i = 6; i < 13; i++) h += tile(cats[i]);
    h += '<div class="tile sum"><span class="hint">lower' + (t.extra ? ' + extra' : '') + '</span><span class="nm">Total</span><b class="val">' + t.lowerTotal + '</b></div>';
    h += '</div><div class="grand"><span>' + (S.n > 1 ? esc(pname(P)) + ' &middot; ' : '') + 'Grand total</span><b class="val">' + t.grand + '</b></div>';
    return h;
  }

  function renderOver() {
    var o = $('over');
    if (!S.over || !S.showOver) { o.hidden = true; overShown = false; return; }
    var top = Math.max.apply(null, S.results.map(function (r) { return r.score; }));
    var winners = S.results.filter(function (r) { return r.score === top; });
    if (S.n === 1) $('over-title').textContent = 'Final score: ' + top;
    else $('over-title').textContent = winners.length > 1 ? "It's a tie!" : winners[0].name + (winners[0].name === 'You' ? ' win!' : ' wins!');
    var wasShown = overShown; overShown = true;
    $('over-scores').innerHTML = S.n === 1 ? '' : S.results.map(function (r) {
      return '<div class="' + (r.score === top ? 'win' : '') + '"><span>' + esc(r.name) + '</span><span>' + r.score + '</span></div>';
    }).join('');
    $('over-best').hidden = !S.newBest;
    $('over-stats').innerHTML = 'Best score: <b>' + stats.best + '</b><br>Games played: <b>' + stats.played + '</b>';
    o.hidden = false;
    if (M && !wasShown) // the final scores rise in one after another, 60ms apart
      Array.prototype.forEach.call($('over-scores').children, function (row, i) { M.enter(row, 200 + i * 60, 8); });
  }

  /* ---------- motion for the score card ---------- */
  function animateCard() {
    var card = $('card'), key = S.dice.join() + '|' + S.cur + '|' + S.rollsLeft + '|' + S.over + '|' + shownP();
    var changed = key !== lastKey; lastKey = key;
    if (!M || M.reduced()) { justScored = null; return; }
    if (justScored) { // the chosen tile pulses and its number rises in; the totals follow, spreading out from it
      var js = justScored, tile = card.querySelector('.tile[data-id="' + js.cat + '"]'); justScored = null;
      if (tile) { M.pulse(tile); M.enter(tile.querySelector('.val'), 0, 6); }
      M.ripple(card.querySelectorAll('.tile.sum .val, .grand .val, .chip b'), tile, 30, function (el, d) { M.enter(el, d, 6); });
    } else if (changed) { // new dice: previews rise in, spreading out from the best one
      var tiles = Array.prototype.slice.call(card.querySelectorAll('.tile.pick')), best = null, bv = -1;
      tiles.forEach(function (el) { var v = +el.querySelector('.val').textContent; if (v > bv) { bv = v; best = el; } });
      M.ripple(tiles.map(function (el) { return el.querySelector('.val'); }), best, 30, function (el, d) { M.enter(el, d, 6); });
    }
  }

  function renderAll() {
    renderDice(); renderControls();
    $('card').innerHTML = cardHTML();
    animateCard();
    renderOver();
  }

  /* ---------- settings / new game dialog ---------- */
  function openDialog(m) {
    mode = m; pendingN = m === 'new' ? settings.n : people(S); pendingCpu = m === 'new' ? settings.cpu : hasCpu(S);
    $('set-title').textContent = m === 'new' ? 'New Game' : 'Settings';
    $('set-note').hidden = m === 'new';
    $('set-note').textContent = 'Changing the players or the computer starts a new game.';
    $('set-stats').hidden = m === 'new';
    $('btn-reset-stats').hidden = m === 'new';
    $('btn-close-settings').textContent = m === 'new' ? 'Start game' : 'Close';
    buildPlayers();
    $('st-played').textContent = stats.played; $('st-best').textContent = stats.best;
    $('settings').hidden = false;
  }
  function buildPlayers() {
    var seg = $('seg-players'); seg.innerHTML = '';
    for (var n = 1; n <= 4; n++) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.dataset.n = n;
      if (n === pendingN) b.className = 'sel';
      if (pendingCpu && n === 4) b.disabled = true; // the computer takes the fourth seat
      seg.appendChild(b);
    }
    Array.prototype.forEach.call($('seg-cpu').children, function (b) { b.className = (b.dataset.c === '1') === pendingCpu ? 'sel' : ''; });
    $('cpu-note').textContent = pendingCpu ? 'The computer takes its turn after ' + (pendingN === 1 ? 'yours.' : 'the players.') : 'Turn on to play against the computer.';
    var box = $('names'); box.innerHTML = '';
    for (var i = 0; i < pendingN; i++) {
      var inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 16; inp.dataset.i = i;
      inp.placeholder = pendingN === 1 && pendingCpu ? 'Your name (optional)' : 'Player ' + (i + 1); inp.value = settings.names[i] || '';
      inp.setAttribute('aria-label', 'Name of player ' + (i + 1));
      box.appendChild(inp);
    }
  }
  function closeDialog() {
    $('settings').hidden = true;
    if (mode === 'new' || pendingN !== people(S) || pendingCpu !== hasCpu(S)) newGame(pendingN, pendingCpu); else { renderAll(); kickCpu(); }
  }

  /* ---------- wiring ---------- */
  $('dice').addEventListener('click', function (e) {
    var d = e.target.closest('.die'); if (d) toggleHold(+d.dataset.i);
  });
  $('card').addEventListener('click', function (e) {
    var c = e.target.closest('.chip');
    if (c) { var p = +c.dataset.p; viewP = (p === (S.over ? 0 : S.cur)) ? null : p; $('card').innerHTML = cardHTML(); animateCard(); return; }
    var r = e.target.closest('.tile[data-cat]'); if (r && shownP() === S.cur) score(+r.dataset.cat);
  });
  $('btn-roll').addEventListener('click', roll);
  $('btn-undo').addEventListener('click', undo);
  $('btn-new').addEventListener('click', function () { openDialog('new'); });
  $('btn-settings').addEventListener('click', function () { openDialog('settings'); });
  $('btn-close-settings').addEventListener('click', closeDialog);
  $('btn-again').addEventListener('click', function () { newGame(people(S), hasCpu(S)); });
  $('btn-view').addEventListener('click', function () { S.showOver = false; save(); renderOver(); });
  $('seg-players').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    pendingN = +b.dataset.n; buildPlayers();
  });
  $('seg-cpu').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    pendingCpu = b.dataset.c === '1'; if (pendingCpu && pendingN > 3) pendingN = 3;
    buildPlayers();
  });
  $('names').addEventListener('input', function (e) {
    var i = +e.target.dataset.i; settings.names[i] = e.target.value; store(KEY_SET, settings);
    if (S && i < S.n && !isCpu(i)) { renderControls(); $('card').innerHTML = cardHTML(); }
  });
  $('btn-reset-stats').addEventListener('click', function () {
    stats = { played: 0, best: 0 }; store(KEY_STATS, stats);
    $('st-played').textContent = 0; $('st-best').textContent = 0;
  });
  function flush() { if (S) save(); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);

  buildDice();
  var saved = load(KEY_GAME, null);
  S = valid(saved) ? fixCpu(saved) : fresh(settings.n, settings.cpu);
  if (S.undo && !valid(S.undo)) S.undo = null;
  if (S.undo) fixCpu(S.undo);
  if (!isCpu(S.cur)) S.cpuDone = false;
  renderAll();
  kickCpu(); // a reload on the computer's turn picks it back up
})();
