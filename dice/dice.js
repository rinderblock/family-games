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
    if (timer) { clearInterval(timer); timer = null; }
    busy = false;
    settings.n = n; store(KEY_SET, settings);
    S = fresh(n); save();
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
    var els = $('dice').children;
    rolling.forEach(function (i) { els[i].classList.add('rolling'); });
    var ticks = 0;
    timer = setInterval(function () {
      ticks++;
      rolling.forEach(function (i) { paint(els[i], 1 + Math.floor(Math.random() * 6)); });
      if (ticks >= 7) { clearInterval(timer); timer = null; busy = false; renderAll(); }
    }, 58);
  }

  function toggleHold(i) {
    if (!canAct() || !rolled() || S.rollsLeft === 0) return;
    S.held[i] = !S.held[i]; save(); renderDice(); 
  }

  function score(cat) {
    if (!canAct() || !rolled()) return;
    var card = S.cards[S.cur];
    if (F.allowed(card, S.dice).indexOf(cat) < 0) return;
    var snap = JSON.parse(JSON.stringify(S)); snap.undo = null;
    F.apply(card, cat, S.dice);
    if (S.cards.every(F.isFull)) {
      finish();
    } else {
      S.undo = snap;
      S.cur = (S.cur + 1) % S.n;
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
  function paint(el, v) {
    var pips = el.children, on = PIPS[v] || [];
    for (var k = 0; k < 9; k++) pips[k].className = on.indexOf(k) >= 0 ? 'on' : '';
  }
  function buildDice() {
    var box = $('dice'); box.innerHTML = '';
    for (var i = 0; i < 5; i++) {
      var b = document.createElement('button'); b.className = 'die'; b.dataset.i = i; b.type = 'button';
      for (var k = 0; k < 9; k++) b.appendChild(document.createElement('i'));
      box.appendChild(b);
    }
  }
  function renderDice() {
    var els = $('dice').children;
    for (var i = 0; i < 5; i++) {
      var el = els[i], v = S.dice[i];
      paint(el, v);
      el.classList.remove('rolling');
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

  function cardHTML() {
    var cats = F.CATS, ready = rolled() && !S.over && !busy, ok = ready ? F.allowed(S.cards[S.cur], S.dice) : [];
    var T = S.cards.map(F.totals);
    var h = '<thead><tr><th class="lab"></th>';
    for (var p = 0; p < S.n; p++) h += '<th class="' + (p === S.cur && !S.over ? 'cur' : '') + '">' + esc(pname(p)) + '</th>';
    h += '</tr></thead><tbody>';
    function cells(fn, cls) {
      var s = '';
      for (var p = 0; p < S.n; p++) s += '<td class="' + (p === S.cur && !S.over ? 'cur ' : '') + (cls || '') + '">' + fn(p) + '</td>';
      return s;
    }
    function catRow(c, extraCls) {
      var can = ok.indexOf(c.id) >= 0;
      var row = '<tr class="' + (can ? 'pick ' : '') + (ready && !can && S.cards[S.cur].s[c.id] === null ? 'off ' : '') + (extraCls || '') + '"' + (can ? ' data-cat="' + c.id + '"' : '') + '><td class="lab">' + c.label + '</td>';
      row += cells(function (p) {
        var v = S.cards[p].s[c.id];
        if (v !== null) return v;
        if (p === S.cur && can) return '<span class="prev">' + F.score(c.id, S.dice, F.jokerActive(S.cards[p], S.dice)) + '</span>';
        return '';
      });
      return row + '</tr>';
    }
    function sumRow(label, fn, cls) { return '<tr class="' + cls + '"><td class="lab">' + label + '</td>' + cells(fn) + '</tr>'; }
    for (var i = 0; i < 6; i++) h += catRow(cats[i]);
    h += sumRow('Upper subtotal', function (p) { return T[p].upper + ' / ' + F.BONUS_AT; }, 'sec');
    h += sumRow('Bonus (+' + F.BONUS + ' at ' + F.BONUS_AT + ')', function (p) { return T[p].bonus || '0'; }, 'sec');
    h += sumRow('Upper total', function (p) { return T[p].upperTotal; }, 'tot');
    for (i = 6; i < 13; i++) h += catRow(cats[i], i === 6 ? 'sep' : '');
    h += sumRow('Extra Five of a Kind (+' + F.EXTRA + ')', function (p) { return T[p].extra; }, 'sec');
    h += sumRow('Lower total', function (p) { return T[p].lowerTotal; }, 'tot');
    h += sumRow('Grand total', function (p) { return T[p].grand; }, 'tot sep');
    return h + '</tbody>';
  }

  function renderOver() {
    var o = $('over');
    if (!S.over || !S.showOver) { o.hidden = true; return; }
    var top = Math.max.apply(null, S.results.map(function (r) { return r.score; }));
    var winners = S.results.filter(function (r) { return r.score === top; });
    if (S.n === 1) $('over-title').textContent = 'Final score: ' + top;
    else $('over-title').textContent = winners.length > 1 ? "It's a tie!" : winners[0].name + ' wins!';
    $('over-scores').innerHTML = S.n === 1 ? '' : S.results.map(function (r) {
      return '<div class="' + (r.score === top ? 'win' : '') + '"><span>' + esc(r.name) + '</span><span>' + r.score + '</span></div>';
    }).join('');
    $('over-best').hidden = !S.newBest;
    $('over-stats').innerHTML = 'Best score: <b>' + stats.best + '</b><br>Games played: <b>' + stats.played + '</b>';
    o.hidden = false;
  }

  function renderAll() {
    renderDice(); renderControls();
    $('card').innerHTML = cardHTML();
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
    var r = e.target.closest('tr[data-cat]'); if (r) score(+r.dataset.cat);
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
