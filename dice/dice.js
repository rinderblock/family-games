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

  return { CATS: CATS, BONUS_AT: BONUS_AT, BONUS: BONUS, EXTRA: EXTRA, newCard: newCard, score: score, allowed: allowed,
           apply: apply, totals: totals, isFull: isFull, isFive: isFive, jokerActive: jokerActive };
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
  var stats = load(KEY_STATS, { played: 0, best: 0 });
  var S = null, busy = false, timer = null, pendingN = settings.n, mode = 'settings';
  var M = typeof Motion !== 'undefined' ? Motion : null;
  var lastKey = null, justScored = null, overShown = false;

  function pname(i) { var n = (settings.names[i] || '').trim(); return n || 'Player ' + (i + 1); }

  function randDie() {
    var b = new Uint8Array(1);
    do { crypto.getRandomValues(b); } while (b[0] >= 252); // rejection sampling: no modulo bias
    return (b[0] % 6) + 1;
  }

  function fresh(n) {
    var cards = [];
    for (var i = 0; i < n; i++) cards.push(F.newCard());
    return { n: n, cards: cards, cur: 0, dice: [0, 0, 0, 0, 0], held: [false, false, false, false, false], rollsLeft: 3, over: false, undo: null, newBest: false, results: null };
  }
  function valid(g) {
    return g && g.n >= 1 && g.n <= 4 && Array.isArray(g.cards) && g.cards.length === g.n && g.cur >= 0 && g.cur < g.n &&
      g.cards.every(function (c) { return c && Array.isArray(c.s) && c.s.length === 13 && typeof c.extra === 'number'; }) &&
      Array.isArray(g.dice) && g.dice.length === 5 && Array.isArray(g.held) && g.held.length === 5 && g.rollsLeft >= 0 && g.rollsLeft <= 3;
  }
  function save() { store(KEY_GAME, S); }

  function newGame(n) {
    if (timer) { clearTimeout(timer); timer = null; }
    busy = false;
    settings.n = n; store(KEY_SET, settings);
    S = fresh(n); viewP = null; save();
    $('over').hidden = true;
    renderAll();
  }

  function rolled() { return S.rollsLeft < 3; }
  function canAct() { return !busy && !S.over; }

  /* ---------- actions ---------- */
  function roll() {
    if (!canAct() || S.rollsLeft <= 0) return;
    var rolling = [];
    for (var i = 0; i < 5; i++) if (!S.held[i]) { S.dice[i] = randDie(); rolling.push(i); }
    S.rollsLeft--; S.undo = null; save();
    busy = true; renderControls();
    var ms = toss(rolling);
    renderDice();
    timer = setTimeout(function () { timer = null; busy = false; renderAll(); }, ms);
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
    if (S.cards.every(F.isFull)) {
      finish();
    } else {
      S.undo = snap;
      S.cur = (S.cur + 1) % S.n; viewP = null;
      S.dice = [0, 0, 0, 0, 0]; S.held = [false, false, false, false, false]; S.rollsLeft = 3;
    }
    save(); renderAll();
  }

  function undo() {
    if (!canAct() || !S.undo) return;
    S = S.undo; S.undo = null; save(); renderAll();
  }

  function finish() {
    S.over = true; S.undo = null;
    S.results = S.cards.map(function (c, i) { return { name: pname(i), score: F.totals(c).grand }; });
    var top = Math.max.apply(null, S.results.map(function (r) { return r.score; }));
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
    var r = $('btn-roll');
    r.textContent = 'Roll (' + S.rollsLeft + ' left)';
    r.disabled = busy || S.over || S.rollsLeft <= 0;
    $('btn-undo').disabled = busy || !S.undo;
    $('banner').textContent = S.over ? 'Game over' : pname(S.cur) + "'s turn";
    $('round-info').textContent = S.over ? '' : 'Round ' + (S.cards[S.cur].s.filter(function (v) { return v !== null; }).length + 1) + ' of 13';
    var h = $('hint'); h.className = '';
    if (S.over) h.textContent = 'All rounds complete.';
    else if (!rolled()) h.textContent = 'Roll the dice to start your turn.';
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
    var ready = mine && rolled() && !busy, card = S.cards[P];
    var ok = ready ? F.allowed(card, S.dice) : [], joker = ready && F.jokerActive(card, S.dice);
    var T = S.cards.map(F.totals), t = T[P], h = '';
    if (S.n > 1) {
      h += '<div class="chips">';
      for (var p = 0; p < S.n; p++)
        h += '<button type="button" class="chip' + (p === S.cur && !S.over ? ' cur' : '') + (p === P ? ' view' : '') + '" data-p="' + p + '">' +
             '<span class="nm">' + esc(pname(p)) + '</span><b>' + T[p].grand + '</b></button>';
      h += '</div>';
      if (!mine && !S.over) h += '<p class="viewing">Looking at ' + esc(pname(P)) + "'s card &middot; tap " + esc(pname(S.cur)) + ' to go back</p>';
    }
    function tile(c) {
      var v = card.s[c.id], can = ok.indexOf(c.id) >= 0, cls = 'tile', num = '';
      if (v !== null) { cls += ' done'; num = '<b class="val">' + v + '</b>'; }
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
    else $('over-title').textContent = winners.length > 1 ? "It's a tie!" : winners[0].name + ' wins!';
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
    mode = m; pendingN = m === 'new' ? settings.n : S.n;
    $('set-title').textContent = m === 'new' ? 'New Game' : 'Settings';
    $('set-note').hidden = m === 'new';
    $('set-note').textContent = 'Changing the number of players starts a new game.';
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
      seg.appendChild(b);
    }
    var box = $('names'); box.innerHTML = '';
    for (var i = 0; i < pendingN; i++) {
      var inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 16; inp.dataset.i = i;
      inp.placeholder = 'Player ' + (i + 1); inp.value = settings.names[i] || '';
      inp.setAttribute('aria-label', 'Name of player ' + (i + 1));
      box.appendChild(inp);
    }
  }
  function closeDialog() {
    $('settings').hidden = true;
    if (mode === 'new' || pendingN !== S.n) newGame(pendingN); else renderAll();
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
  $('btn-again').addEventListener('click', function () { newGame(S.n); });
  $('btn-view').addEventListener('click', function () { S.showOver = false; save(); renderOver(); });
  $('seg-players').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    pendingN = +b.dataset.n; buildPlayers();
  });
  $('names').addEventListener('input', function (e) {
    var i = +e.target.dataset.i; settings.names[i] = e.target.value; store(KEY_SET, settings);
    if (S && i < S.n) { renderControls(); $('card').innerHTML = cardHTML(); }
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
  S = valid(saved) ? saved : fresh(settings.n);
  if (S.undo && !valid(S.undo)) S.undo = null;
  renderAll();
})();
