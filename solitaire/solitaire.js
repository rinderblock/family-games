/* Klondike Solitaire - vanilla JS, no dependencies.
 * Card = {id, up}; id = suit*13 + (rank-1). Suits: 0 spade, 1 heart, 2 diamond, 3 club. */
(function () {
  'use strict';

  var SUITS = ['♠', '♥', '♦', '♣'];
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var KEY_GAME = 'fg-solitaire-game-v1', KEY_SET = 'fg-solitaire-settings-v1', KEY_STATS = 'fg-solitaire-stats-v1';
  var MAX_UNDO = 300;

  var $ = function (id) { return document.getElementById(id); };
  var board = $('board');

  var suitOf = function (c) { return (c.id / 13) | 0; };
  var rankOf = function (c) { return c.id % 13 + 1; };
  var isRed = function (c) { var s = suitOf(c); return s === 1 || s === 2; };

  // ---------- storage ----------
  function load(key, def) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function store(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ }
  }

  var settings = Object.assign({ draw3: false }, load(KEY_SET, {}));
  var stats = Object.assign({ played: 0, won: 0 }, load(KEY_STATS, {}));
  var S = null;          // game state: {tab, found, stock, waste, moves, secs, seed, won}
  var undoStack = [];    // compact string snapshots
  var busy = false;      // true during auto-finish animation

  // ---------- seeded shuffle ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function randomSeed() {
    if (window.crypto && crypto.getRandomValues) return crypto.getRandomValues(new Uint32Array(1))[0];
    return Math.floor(Math.random() * 4294967296);
  }
  function shuffledDeck(seed) {
    var rng = mulberry32(seed), d = [], i, j, t;
    for (i = 0; i < 52; i++) d.push(i);
    for (i = 51; i > 0; i--) { j = Math.floor(rng() * (i + 1)); t = d[i]; d[i] = d[j]; d[j] = t; } // Fisher-Yates
    return d;
  }

  // ---------- state helpers ----------
  function newState() {
    var seed = randomSeed(), deck = shuffledDeck(seed), tab = [], i, j;
    for (i = 0; i < 7; i++) {
      var pile = [];
      for (j = 0; j <= i; j++) pile.push({ id: deck.pop(), up: j === i });
      tab.push(pile);
    }
    return {
      tab: tab, found: [[], [], [], []], waste: [], moves: 0, secs: 0, seed: seed, won: false,
      stock: deck.map(function (id) { return { id: id, up: false }; })
    };
  }
  var enc = function (c) { return c.id | (c.up ? 64 : 0); };
  var dec = function (n) { return { id: n & 63, up: !!(n & 64) }; };

  // Compact snapshot of everything that undo must restore.
  function snap() {
    return JSON.stringify([S.tab.map(function (p) { return p.map(enc); }), S.found.map(function (p) { return p.map(enc); }),
      S.stock.map(enc), S.waste.map(enc), S.moves]);
  }
  function restore(str) {
    var a = JSON.parse(str);
    S.tab = a[0].map(function (p) { return p.map(dec); });
    S.found = a[1].map(function (p) { return p.map(dec); });
    S.stock = a[2].map(dec); S.waste = a[3].map(dec); S.moves = a[4];
  }
  function pushUndo() {
    undoStack.push(snap());
    if (undoStack.length > MAX_UNDO) undoStack.shift();
  }

  function saveGame() {
    S.undo = undoStack.slice(-200);
    store(KEY_GAME, {
      v: 1, seed: S.seed, moves: S.moves, secs: S.secs, won: S.won, undo: S.undo,
      tab: S.tab.map(function (p) { return p.map(enc); }), found: S.found.map(function (p) { return p.map(enc); }),
      stock: S.stock.map(enc), waste: S.waste.map(enc)
    });
    delete S.undo;
  }
  function loadGame() {
    var g = load(KEY_GAME, null);
    if (!g || g.v !== 1 || !Array.isArray(g.tab) || g.tab.length !== 7 || !Array.isArray(g.found) || g.found.length !== 4) return null;
    var s = {
      tab: g.tab.map(function (p) { return p.map(dec); }), found: g.found.map(function (p) { return p.map(dec); }),
      stock: g.stock.map(dec), waste: g.waste.map(dec), moves: g.moves | 0, secs: g.secs | 0, seed: g.seed, won: !!g.won
    };
    var seen = {}, n = 0;
    [].concat(s.tab, s.found, [s.stock, s.waste]).forEach(function (p) {
      p.forEach(function (c) { if (c.id >= 0 && c.id < 52 && !seen[c.id]) { seen[c.id] = 1; n++; } });
    });
    if (n !== 52) return null;
    undoStack = Array.isArray(g.undo) ? g.undo : [];
    return s;
  }

  // ---------- rules ----------
  var pileOf = function (l) {
    return l.t === 'tab' ? S.tab[l.i] : l.t === 'found' ? S.found[l.i] : l.t === 'waste' ? S.waste : S.stock;
  };
  function findCard(id) {
    var i, k, p;
    for (i = 0; i < 7; i++) { p = S.tab[i]; for (k = 0; k < p.length; k++) if (p[k].id === id) return { t: 'tab', i: i, k: k }; }
    for (i = 0; i < 4; i++) { p = S.found[i]; for (k = 0; k < p.length; k++) if (p[k].id === id) return { t: 'found', i: i, k: k }; }
    for (k = 0; k < S.waste.length; k++) if (S.waste[k].id === id) return { t: 'waste', i: 0, k: k };
    for (k = 0; k < S.stock.length; k++) if (S.stock[k].id === id) return { t: 'stock', i: 0, k: k };
    return null;
  }
  // Tableau: alternating colour, descending rank; only Kings on empty piles.
  function canTab(card, pile) {
    if (!pile.length) return rankOf(card) === 13;
    var top = pile[pile.length - 1];
    return top.up && rankOf(top) === rankOf(card) + 1 && isRed(top) !== isRed(card);
  }
  // Foundation: same suit, ascending from Ace.
  function canFound(card, pile) {
    if (!pile.length) return rankOf(card) === 1;
    var top = pile[pile.length - 1];
    return suitOf(top) === suitOf(card) && rankOf(card) === rankOf(top) + 1;
  }
  function legal(src, count, dst) {
    if (src.t === dst.t && src.i === dst.i) return false;
    var p = pileOf(src), card = p[p.length - count];
    if (dst.t === 'found') return count === 1 && canFound(card, S.found[dst.i]);
    if (dst.t === 'tab') return canTab(card, S.tab[dst.i]);
    return false;
  }
  // Best destination for a tap: foundation first, then tableau (non-empty piles before empty).
  function bestDest(src, count) {
    var p = pileOf(src), card = p[p.length - count], i;
    if (count === 1 && src.t !== 'found') {
      for (i = 0; i < 4; i++) if (S.found[i].length && canFound(card, S.found[i])) return { t: 'found', i: i };
      if (rankOf(card) === 1) {
        for (i = 0; i < 4; i++) if (!S.found[i].length) return { t: 'found', i: i };
      }
    }
    var empty = -1;
    for (i = 0; i < 7; i++) {
      if (src.t === 'tab' && src.i === i) continue;
      var t = S.tab[i];
      if (!t.length) {
        // skip pointless King moves from the bottom of a pile
        if (empty < 0 && rankOf(card) === 13 && !(src.t === 'tab' && p.length === count)) empty = i;
      } else if (canTab(card, t)) return { t: 'tab', i: i };
    }
    return empty >= 0 ? { t: 'tab', i: empty } : null;
  }

  // ---------- actions ----------
  function moveCards(src, count, dst, noUndo) {
    if (!noUndo) pushUndo();
    var p = pileOf(src), cards = p.splice(p.length - count, count);
    Array.prototype.push.apply(pileOf(dst), cards);
    if (src.t === 'tab' && p.length && !p[p.length - 1].up) p[p.length - 1].up = true; // auto-flip
    S.moves++;
    afterMove();
  }
  function draw() {
    if (S.stock.length) {
      pushUndo();
      for (var n = settings.draw3 ? 3 : 1; n > 0 && S.stock.length; n--) {
        var c = S.stock.pop(); c.up = true; S.waste.push(c);
      }
    } else if (S.waste.length) { // recycle waste back into stock (unlimited)
      pushUndo();
      while (S.waste.length) { var w = S.waste.pop(); w.up = false; S.stock.push(w); }
    } else return;
    S.moves++;
    afterMove();
  }
  function undo() {
    if (busy || !undoStack.length || S.won) return;
    restore(undoStack.pop());
    render(); saveGame(); updateUI();
  }
  function afterMove() {
    render(); checkWin(); saveGame(); updateUI();
  }
  function checkWin() {
    if (S.won) return;
    if (S.found.reduce(function (a, p) { return a + p.length; }, 0) === 52) {
      S.won = true; stats.won++; store(KEY_STATS, stats);
      showWin();
    }
  }
  function canAutoFinish() {
    return !S.won && !S.stock.length && !S.waste.length &&
      S.tab.every(function (p) { return p.every(function (c) { return c.up; }); });
  }
  function autoFinish() {
    if (busy || !canAutoFinish()) return;
    busy = true; pushUndo(); updateUI();
    (function step() {
      var moved = false;
      for (var i = 0; i < 7 && !moved; i++) {
        var p = S.tab[i];
        if (!p.length) continue;
        var card = p[p.length - 1];
        for (var f = 0; f < 4; f++) {
          if (canFound(card, S.found[f])) { moveCards({ t: 'tab', i: i }, 1, { t: 'found', i: f }, true); moved = true; break; }
        }
      }
      if (moved && !S.won) setTimeout(step, 100); else { busy = false; updateUI(); }
    })();
  }
  function newGame(force) {
    if (!force && S && S.moves > 0 && !S.won && !confirm('Start a new game? The current game will be lost.')) return;
    S = newState(); undoStack = [];
    stats.played++; store(KEY_STATS, stats);
    $('win').hidden = true;
    dealAnimation(); saveGame(); updateUI();
  }

  // ---------- layout & rendering ----------
  var els = [], slotEls = {}, L = {}, pos = {};

  function buildDom() {
    var i, el;
    function slot(name, cls, text) {
      el = document.createElement('div'); el.className = 'slot ' + (cls || ''); el.dataset.slot = name;
      if (text) el.textContent = text; board.appendChild(el); slotEls[name] = el;
    }
    slot('stock', 'stock', '↻');
    for (i = 0; i < 4; i++) slot('f' + i, '', 'A');
    for (i = 0; i < 7; i++) slot('t' + i, '', '');
    for (i = 0; i < 52; i++) {
      var c = { id: i }, s = suitOf(c);
      el = document.createElement('div');
      el.className = 'card ' + (isRed(c) ? 'red' : 'black');
      el.dataset.id = i;
      el.innerHTML = '<span class="idx">' + RANKS[rankOf(c) - 1] + SUITS[s] + '</span><span class="pip">' + SUITS[s] + '</span>';
      board.appendChild(el); els[i] = el;
    }
  }

  function computeLayout() {
    var W = board.clientWidth, H = board.clientHeight;
    var gap = Math.max(4, Math.round(W * 0.014));
    var cw = Math.floor((W - 6 * gap) / 7);
    cw = Math.max(30, Math.min(cw, 150, Math.floor(H * 0.2)));
    var ch = Math.round(cw * 1.4);
    L = { W: W, H: H, gap: gap, cw: cw, ch: ch, x0: Math.round((W - (7 * cw + 6 * gap)) / 2), tabTop: ch + Math.round(gap * 1.6) };
    board.style.setProperty('--cw', cw + 'px');
  }
  var colX = function (c) { return L.x0 + c * (L.cw + L.gap); };

  function computePositions(deal) {
    var p = {}, i, k;
    S.stock.forEach(function (c, idx) { p[c.id] = { x: colX(0), y: 0, z: 1 + idx }; });
    var n = S.waste.length;
    S.waste.forEach(function (c, idx) {
      var off = settings.draw3 ? Math.max(0, idx - (n - 3)) : 0; // fan the last 3 in draw-3 mode
      p[c.id] = { x: colX(1) + off * L.cw * 0.22, y: 0, z: 1 + idx };
    });
    for (i = 0; i < 4; i++) S.found[i].forEach(function (c, idx) { p[c.id] = { x: colX(3 + i), y: 0, z: 1 + idx }; });
    var avail = L.H - L.tabTop - L.ch;
    for (i = 0; i < 7; i++) {
      var pile = S.tab[i], total = 0, DN = L.ch * 0.13, UP = L.ch * 0.3;
      for (k = 0; k < pile.length - 1; k++) total += pile[k].up ? UP : DN;
      var scale = total > avail ? Math.max(0.3, avail / total) : 1, y = L.tabTop;
      for (k = 0; k < pile.length; k++) {
        p[pile[k].id] = { x: colX(i), y: y, z: 1 + k };
        y += (pile[k].up ? UP : DN) * scale;
      }
    }
    if (deal) for (var id in p) p[id] = { x: colX(0), y: 0, z: p[id].z };
    return p;
  }

  function render(deal) {
    computeLayout();
    var i;
    slotEls.stock.style.transform = 'translate(' + colX(0) + 'px,0)';
    for (i = 0; i < 4; i++) slotEls['f' + i].style.transform = 'translate(' + colX(3 + i) + 'px,0)';
    for (i = 0; i < 7; i++) slotEls['t' + i].style.transform = 'translate(' + colX(i) + 'px,' + L.tabTop + 'px)';
    pos = computePositions(deal);
    S.tab.concat(S.found, [S.stock, S.waste]).forEach(function (pile) {
      pile.forEach(function (c) {
        var el = els[c.id], q = pos[c.id];
        el.style.transform = 'translate(' + q.x + 'px,' + q.y + 'px)';
        el.style.zIndex = q.z;
        el.classList.toggle('down', !c.up);
        el.classList.remove('dragging');
      });
    });
  }
  function dealAnimation() {
    board.classList.add('notrans');
    render(true);
    void board.offsetWidth; // commit start positions
    board.classList.remove('notrans');
    render();
  }

  // ---------- input (Pointer Events: touch + mouse) ----------
  var ptr = null; // {kind:'stock'|'card', pid, sx, sy, loc, count, ids, dragging, dx, dy}

  board.addEventListener('pointerdown', function (e) {
    if (busy || ptr || S.won) return;
    var t = e.target.closest('.card,.slot');
    if (!t) return;
    var p = { pid: e.pointerId, sx: e.clientX, sy: e.clientY, dragging: false, dx: 0, dy: 0 };
    if (t.classList.contains('slot')) {
      if (t.dataset.slot !== 'stock') return;
      p.kind = 'stock';
    } else {
      var loc = findCard(+t.dataset.id);
      if (!loc) return;
      if (loc.t === 'stock') p.kind = 'stock';
      else {
        var pile = pileOf(loc), card = pile[loc.k];
        if (!card.up) return;
        if (loc.t !== 'tab' && loc.k !== pile.length - 1) return; // only top of waste/foundation
        p.kind = 'card'; p.loc = loc; p.count = pile.length - loc.k;
        p.ids = pile.slice(loc.k).map(function (c) { return c.id; });
      }
    }
    ptr = p;
    try { board.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });

  board.addEventListener('pointermove', function (e) {
    if (!ptr || e.pointerId !== ptr.pid || ptr.kind !== 'card') return;
    ptr.dx = e.clientX - ptr.sx; ptr.dy = e.clientY - ptr.sy;
    if (!ptr.dragging && Math.hypot(ptr.dx, ptr.dy) > 6) {
      ptr.dragging = true;
      ptr.ids.forEach(function (id, n) { els[id].classList.add('dragging'); els[id].style.zIndex = 1000 + n; });
    }
    if (ptr.dragging) {
      ptr.ids.forEach(function (id) {
        els[id].style.transform = 'translate(' + (pos[id].x + ptr.dx) + 'px,' + (pos[id].y + ptr.dy) + 'px)';
      });
    }
  });

  function endPointer(e, cancelled) {
    if (!ptr || e.pointerId !== ptr.pid) return;
    var p = ptr; ptr = null;
    try { board.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (cancelled) { render(); return; }
    if (p.kind === 'stock') { draw(); return; }
    if (!p.dragging) { // tap: auto-move
      var dst = bestDest(p.loc, p.count);
      if (dst) moveCards(p.loc, p.count, dst);
      else { var el = els[p.ids[0]]; el.classList.add('nope'); setTimeout(function () { el.classList.remove('nope'); }, 300); }
      return;
    }
    var target = findDrop(p);
    if (target) moveCards(p.loc, p.count, target); else render(); // snap back
  }
  board.addEventListener('pointerup', function (e) { endPointer(e, false); });
  board.addEventListener('pointercancel', function (e) { endPointer(e, true); });

  // Pick the legal target whose area overlaps the dragged stack's first card the most.
  function findDrop(p) {
    var q = pos[p.ids[0]], x = q.x + p.dx, y = q.y + p.dy, best = null, bestA = L.cw * L.ch * 0.12, i;
    function overlap(tx, ty) {
      var ox = Math.min(x + L.cw, tx + L.cw) - Math.max(x, tx), oy = Math.min(y + L.ch, ty + L.ch) - Math.max(y, ty);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    }
    for (i = 0; i < 7; i++) {
      var pile = S.tab[i], ty = pile.length ? pos[pile[pile.length - 1].id].y : L.tabTop, d = { t: 'tab', i: i };
      if (!legal(p.loc, p.count, d)) continue;
      var a = overlap(colX(i), ty);
      if (a > bestA) { bestA = a; best = d; }
    }
    if (p.count === 1) {
      for (i = 0; i < 4; i++) {
        var fd = { t: 'found', i: i };
        if (!legal(p.loc, 1, fd)) continue;
        var fa = overlap(colX(3 + i), 0);
        if (fa > bestA) { bestA = fa; best = fd; }
      }
    }
    return best;
  }

  // ---------- UI ----------
  function fmtTime(s) { return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function updateUI() {
    $('moves').textContent = S.moves;
    $('time').textContent = fmtTime(S.secs);
    $('btn-undo').disabled = busy || S.won || !undoStack.length;
    $('btn-auto').hidden = busy || !canAutoFinish();
  }
  function showWin() {
    $('win-text').textContent = 'Solved in ' + S.moves + ' moves, ' + fmtTime(S.secs) + '.';
    var box = $('confetti'), colors = ['var(--red)', 'var(--ink)', 'var(--edge)', 'var(--mid)', 'var(--muted)'];
    box.innerHTML = '';
    for (var i = 0; i < 50; i++) {
      var s = document.createElement('span');
      s.style.left = Math.random() * 100 + '%';
      s.style.background = colors[i % colors.length];
      s.style.animationDuration = 2.5 + Math.random() * 3 + 's';
      s.style.animationDelay = -Math.random() * 5 + 's';
      box.appendChild(s);
    }
    $('win').hidden = false;
  }
  function openSettings() {
    $('opt-draw3').checked = settings.draw3;
    $('st-played').textContent = stats.played; $('st-won').textContent = stats.won;
    $('settings').hidden = false;
  }

  $('btn-new').addEventListener('click', function () { newGame(false); });
  $('btn-undo').addEventListener('click', undo);
  $('btn-auto').addEventListener('click', autoFinish);
  $('btn-again').addEventListener('click', function () { newGame(true); });
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-close-settings').addEventListener('click', function () { $('settings').hidden = true; });
  $('opt-draw3').addEventListener('change', function (e) {
    settings.draw3 = e.target.checked; store(KEY_SET, settings); render();
  });
  $('btn-reset-stats').addEventListener('click', function () {
    stats = { played: 0, won: 0 }; store(KEY_STATS, stats);
    $('st-played').textContent = 0; $('st-won').textContent = 0;
  });

  // Re-layout on resize / rotation without animating.
  function relayout() {
    if (!S) return;
    board.classList.add('notrans'); render();
    requestAnimationFrame(function () { requestAnimationFrame(function () { board.classList.remove('notrans'); }); });
  }
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', relayout);

  // Informational timer; runs only while the page is visible and a move has been made.
  setInterval(function () {
    if (document.hidden || !S || S.won || S.moves < 1) return;
    S.secs++; updateUI();
    if (S.secs % 5 === 0) saveGame();
  }, 1000);
  document.addEventListener('visibilitychange', function () { if (document.hidden && S) saveGame(); });
  window.addEventListener('pagehide', function () { if (S) saveGame(); });

  // ---------- start ----------
  buildDom();
  S = loadGame();
  if (S) {
    board.classList.add('notrans'); render();
    requestAnimationFrame(function () { board.classList.remove('notrans'); });
    if (S.won) showWin();
    updateUI();
  } else {
    newGame(true);
  }
})();
