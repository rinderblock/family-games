/* Backgammon UI. Rules and computer player live in engine.js (BG). */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var KEY_GAME = 'fg-backgammon-game-v1', KEY_SET = 'fg-backgammon-settings-v1', KEY_STATS = 'fg-backgammon-stats-v1';
  var PIPS = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  var F = 0.25; // frame, in board units (u)

  function $(id) { return document.getElementById(id); }
  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }

  var settings = load(KEY_SET, null);
  if (!settings || [0, 3, 5, 7].indexOf(settings.match) < 0) settings = { match: 0, cube: true };
  settings.cube = settings.cube !== false;
  var stats = load(KEY_STATS, null);
  if (!stats || typeof stats.w !== 'number') stats = { w: 0, l: 0, mw: 0, ml: 0 };

  var S = null;            // persisted game state
  var gen = 0;             // bumped on new game to cancel stale timers
  var busy = false;        // input blocked (animations, computer thinking)
  var rolling = false, note = '', passing = false;
  var sel = null, dests = null, drag = null, hide = null, froms = {}, legal = [];
  var U = 50, ghostEl = null;
  var pending = [];        // checker moves waiting to glide after the next board render
  var shownSel = null, rollShown = false, doneShown = false, lastCube = null;
  var M = typeof Motion !== 'undefined' ? Motion : null;

  function later(fn, ms) { var g = gen; return setTimeout(function () { if (g === gen) fn(); }, ms); }
  function randDie() {
    var b = new Uint8Array(1);
    do { crypto.getRandomValues(b); } while (b[0] >= 252);
    return (b[0] % 6) + 1;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- state ---------- */
  function validState(g) {
    try {
      if (!g || g.v !== 1 || !g.bd || !Array.isArray(g.bd.b) || g.bd.b.length !== 26) return false;
      if (BG.count(g.bd, 0) !== 15 || BG.count(g.bd, 1) !== 15) return false;
      if (['open', 'roll', 'move', 'offer', 'over'].indexOf(g.phase) < 0) return false;
      if (g.cur !== 0 && g.cur !== 1) return false;
      if (!Array.isArray(g.rem) || !Array.isArray(g.dice) || !Array.isArray(g.moves) || !Array.isArray(g.snaps)) return false;
      if (!g.cube || !(g.cube.v >= 1) || [-1, 0, 1].indexOf(g.cube.own) < 0) return false;
      if (!Array.isArray(g.score) || g.score.length !== 2) return false;
      return true;
    } catch (e) { return false; }
  }
  function save() { store(KEY_GAME, S); }
  function saveStats() { store(KEY_STATS, stats); }

  function startGame(resetMatch) {
    gen++; busy = false; rolling = false; passing = false; sel = null; dests = null; drag = null; hide = null; note = '';
    var target, score, cdone;
    if (resetMatch || !S) { target = settings.match; score = [0, 0]; cdone = false; }
    else { target = S.target; score = S.score; cdone = S.crawfordDone; }
    var crawford = false;
    if (target > 0 && !cdone && (score[0] === target - 1 || score[1] === target - 1)) { crawford = true; cdone = true; }
    S = {
      v: 1, bd: BG.newBoard(), cur: 0, phase: 'open', dice: [], dcol: [], rem: [], moves: [], snaps: [],
      cube: { v: 1, own: -1 }, target: target, score: score, crawfordDone: cdone, crawford: crawford,
      res: null, showOver: false, offerBy: -1
    };
    save();
    $('over').hidden = true; $('offer').hidden = true;
    renderAll();
  }

  /* ---------- helpers ---------- */
  function canDouble(p) {
    if (!settings.cube || S.crawford || S.phase !== 'roll' || S.cur !== p) return false;
    if (S.cube.own !== -1 && S.cube.own !== p) return false;
    if (S.cube.v >= 64) return false;
    if (S.target > 0 && S.cube.v >= S.target - S.score[p]) return false; // dead cube
    return true;
  }
  function refreshLegal() {
    legal = []; froms = {};
    if (S.phase === 'move' && S.cur === 0) {
      legal = BG.legalMoves(S.bd, 0, S.rem);
      legal.forEach(function (m) { froms[m.f] = true; });
    }
    if (sel !== null && !froms[sel]) { sel = null; dests = null; }
    if (sel === null && froms[25] && !busy) selectPoint(25);
    else if (sel !== null) dests = BG.reach(S.bd, 0, S.rem, sel);
  }
  function selectPoint(f) { if (note.indexOf('hit') < 0) note = ''; sel = f; dests = BG.reach(S.bd, 0, S.rem, f); }
  function doneReady() { return S.phase === 'move' && S.cur === 0 && !busy && !passing && (S.rem.length === 0 || legal.length === 0) && S.moves.length > 0; }
  function humanCanMove() { return S.phase === 'move' && S.cur === 0 && !busy && !passing; }

  /* ---------- game flow ---------- */
  function applyMove(m) {
    noteMove(m);
    S.snaps.push({ bd: clone(S.bd), rem: S.rem.slice(), moves: S.moves.slice() });
    S.bd = BG.apply(S.bd, S.cur, m);
    var i = S.rem.indexOf(m.d); if (i >= 0) S.rem.splice(i, 1);
    S.moves.push(m);
    if (m.hit) note = (S.cur === 0 ? 'You hit' : 'Computer hit') + ' a blot!'; else if (note.indexOf('hit') > 0) note = '';
    var w = BG.winner(S.bd);
    if (w !== null) { finishGame(w, BG.resultMult(S.bd, w), false); return; }
    save();
  }

  function undo() {
    if (!humanCanMove() || !S.snaps.length) return;
    var sn = S.snaps.pop();
    S.bd = sn.bd; S.rem = sn.rem; S.moves = sn.moves; note = '';
    sel = null; dests = null; save(); renderAll();
  }

  function endTurn() {
    if (S.phase !== 'move') return;
    S.cur = 1 - S.cur; S.phase = 'roll'; S.rem = []; S.moves = []; S.snaps = [];
    sel = null; dests = null; note = ''; passing = false; busy = false;
    save(); renderAll();
    if (S.cur === 1) cpuTurn();
  }

  function rollAnim(cb) {
    busy = true; rolling = true; renderAll(); // the dice turn into view (see renderDice)
    later(function () { rolling = false; busy = false; renderAll(); if (cb) cb(); }, 520);
  }

  function setDice(a, b, c0, c1) {
    S.dice = a === b && c0 === c1 ? [a, a, a, a] : [a, b];
    S.dcol = S.dice.length === 4 ? [c0, c0, c0, c0] : [c0, c1];
  }

  function openingRoll() {
    if (busy || S.phase !== 'open') return;
    var a = randDie(), b = randDie();
    S.dice = [a, b]; S.dcol = [0, 1]; S.rem = []; S.moves = []; S.snaps = [];
    if (a === b) { note = 'Both rolled ' + a + ' - roll again.'; save(); rollAnim(null); return; }
    S.cur = a > b ? 0 : 1; S.phase = 'move'; S.rem = [a, b];
    note = 'You rolled ' + a + ', computer rolled ' + b + '. ' + (S.cur === 0 ? 'You go first.' : 'Computer goes first.');
    save();
    rollAnim(function () { beginMove(); });
  }

  function doRoll(p) {
    var a = randDie(), b = randDie();
    setDice(a, b, p, p);
    S.cur = p; S.phase = 'move'; S.rem = S.dice.slice(); S.moves = []; S.snaps = []; note = '';
    save();
    rollAnim(function () { beginMove(); });
  }

  function humanRoll() {
    if (busy || S.phase !== 'roll' || S.cur !== 0) return;
    doRoll(0);
  }

  function beginMove() {
    if (S.phase !== 'move') return;
    refreshLegal();
    // refreshLegal only fills `legal` for the human; compute it for whoever is on turn
    legal = BG.legalMoves(S.bd, S.cur, S.rem);
    if (S.cur === 0) {
      if (!legal.length && !S.moves.length) {
        passing = true; renderAll();
        later(function () { endTurn(); }, 1800);
      } else renderAll();
      return;
    }
    if (!legal.length) {
      passing = true; renderAll();
      later(function () { endTurn(); }, S.moves.length ? 600 : 1800);
    } else cpuMove();
  }

  /* doubling */
  function humanDouble() {
    if (busy || !canDouble(0)) return;
    var take = BG.shouldTake(S.bd, 1);
    if (take) {
      S.cube.v *= 2; S.cube.own = 1;
      note = 'Computer takes. The cube is now ' + S.cube.v + '.';
      save(); renderAll();
    } else {
      note = 'Computer drops the double.';
      finishGame(0, 1, true);
    }
  }
  function showOffer() {
    $('offer-text').textContent = 'The stakes would go from ' + S.cube.v + ' to ' + (S.cube.v * 2) + '. Take it, or drop and lose ' + S.cube.v + (S.cube.v === 1 ? ' point' : ' points') + '.';
    $('offer').hidden = false;
    if (M) M.pulse(document.querySelector('#dyn .cube'));
  }
  function takeOffer() {
    $('offer').hidden = true;
    S.cube.v *= 2; S.cube.own = 0; S.phase = 'roll'; S.offerBy = -1;
    note = 'You take. The cube is now ' + S.cube.v + '.';
    save(); renderAll();
    cpuTurn();
  }
  function dropOffer() {
    $('offer').hidden = true;
    S.phase = 'roll'; S.offerBy = -1;
    finishGame(1, 1, true);
  }

  function finishGame(w, mult, dropped) {
    var kind = mult === 3 ? 'backgammon' : (mult === 2 ? 'gammon' : 'single');
    var pts = S.cube.v * mult;
    S.res = { w: w, kind: kind, mult: mult, pts: pts, dropped: !!dropped, matchOver: false };
    if (S.target > 0) {
      S.score[w] += pts;
      if (S.score[w] >= S.target) { S.res.matchOver = true; if (w === 0) stats.mw++; else stats.ml++; }
    } else if (w === 0) stats.w++; else stats.l++;
    S.phase = 'over'; S.showOver = true; S.rem = [];
    sel = null; dests = null; busy = false; passing = false; hide = null;
    saveStats(); save(); renderAll();
    later(showOver, 600);
  }

  /* ---------- computer ---------- */
  function cpuTurn() {
    if (S.cur !== 1) return;
    if (S.phase === 'offer') { showOffer(); return; }
    if (S.phase === 'move') { beginMove(); return; }
    if (S.phase !== 'roll') return;
    busy = true; renderAll();
    later(function () {
      busy = false;
      if (canDouble(1) && BG.shouldDouble(S.bd, 1)) {
        S.phase = 'offer'; S.offerBy = 1; save(); renderAll(); showOffer();
      } else doRoll(1);
    }, 800);
  }

  function cpuMove() {
    busy = true; renderAll();
    later(function () {
      var seq = BG.chooseMoves(S.bd, 1, S.rem), i = 0;
      function step() {
        if (S.phase !== 'move') return;
        if (i >= seq.length) { later(function () { busy = false; endTurn(); }, 550); return; }
        var m = seq[i++];
        applyMove(m);
        renderAll(); // the checker glides (MOVE 420ms) while we wait
        if (S.phase === 'move') later(step, 480);
      }
      step();
    }, 350);
  }

  /* ---------- geometry ---------- */
  function ptInfo(x) {
    var top = x >= 13;
    return { top: top, col: top ? (x <= 18 ? x - 13 : x - 12) : (x >= 7 ? 12 - x : 13 - x) };
  }
  function slotAt(x, i, n) { // top-left px of checker i (0 = bottom of stack) on point x with n checkers
    var pi = ptInfo(x), sp = n <= 5 ? 0.92 : 4.4 / (n - 1), y;
    y = pi.top ? F + i * sp : 11.75 - 0.9 - i * sp;
    return { l: (F + pi.col + 0.05) * U, t: y * U };
  }
  function barSlot(color, i, n) {
    var sp = n <= 4 ? 0.92 : 3.6 / (n - 1), y;
    y = color === 'w' ? 6.1 + i * sp : 5.9 - 0.9 - i * sp;
    return { l: (F + 6 + 0.05) * U, t: y * U };
  }
  function offSlot(color, i) {
    return color === 'w' ? { l: 13.425 * U, t: (11.75 - 0.25 - i * 0.27) * U } : { l: 13.425 * U, t: (F + 0.01 + i * 0.27) * U };
  }
  function cubePos() {
    var y = S.cube.own === 0 ? 7.03 : (S.cube.own === 1 ? 4.97 : 6.0);
    return { l: 13.575 * U - 0.0, t: (y - 0.475) * U };
  }
  function hitTest(px, py) {
    var ux = px / U, uy = py / U;
    if (ux >= 13.3 && ux <= 15) return uy >= 6.0 ? 0 : null;
    if (ux >= 6.25 && ux < 7.25) return 25;
    var col = Math.floor(ux - F);
    if (col < 0 || col > 12 || uy < 0 || uy > 12) return null;
    var top = uy < 6.0;
    if (top) return col < 6 ? 13 + col : 12 + col;
    return col < 6 ? 12 - col : 13 - col;
  }

  /* ---------- rendering ---------- */
  function ckHTML(color, pos, cls, txt, data) {
    return '<div class="ck ' + color + (cls ? ' ' + cls : '') + '"' + (data || '') + ' style="left:' + pos.l.toFixed(1) + 'px;top:' + pos.t.toFixed(1) + 'px">' + (txt || '') + '</div>';
  }
  function buildStatic() {
    var h = '', x, pi;
    h += '<div class="half" style="left:' + F * U + 'px;top:' + F * U + 'px;width:' + 6 * U + 'px;height:' + 11.5 * U + 'px"></div>';
    h += '<div class="half" style="left:' + (F + 7) * U + 'px;top:' + F * U + 'px;width:' + 6 * U + 'px;height:' + 11.5 * U + 'px"></div>';
    h += '<div class="barcol" style="left:' + (F + 6) * U + 'px;top:' + F * U + 'px;width:' + U + 'px;height:' + 11.5 * U + 'px"></div>';
    h += '<div class="tray" id="trayD" style="left:' + 13.4 * U + 'px;top:' + F * U + 'px;width:' + 1.35 * U + 'px;height:' + 4.2 * U + 'px"></div>';
    h += '<div class="tray" id="trayW" style="left:' + 13.4 * U + 'px;top:' + 7.55 * U + 'px;width:' + 1.35 * U + 'px;height:' + 4.2 * U + 'px"></div>';
    for (x = 1; x <= 24; x++) {
      pi = ptInfo(x);
      h += '<div class="tri ' + (pi.col % 2 === 0 ? 'a' : 'b') + '" id="t' + x + '" style="left:' + (F + pi.col) * U + 'px;top:' +
        (pi.top ? F * U : (11.75 - 4.9) * U) + 'px;width:' + U + 'px;height:' + 4.9 * U + 'px;clip-path:' +
        (pi.top ? 'polygon(4% 0,96% 0,50% 100%)' : 'polygon(50% 0,96% 100%,4% 100%)') + '"></div>';
    }
    $('stat').innerHTML = h;
  }

  function renderBoard() {
    var bd = S.bd, h = '', x, n, i, c, color, pos, cls, t, m;
    var myTurn = humanCanMove();
    // reset triangle highlights
    for (x = 1; x <= 24; x++) {
      var el = $('t' + x); if (!el) continue;
      el.classList.remove('dest', 'hitd', 'src');
    }
    var trayOn = false, rings = '';
    if (dests && myTurn) {
      for (t in dests) {
        t = +t;
        var path = dests[t], hit = path.some(function (mm) { return mm.hit; });
        if (t === 0) { trayOn = true; continue; }
        $('t' + t).classList.add(hit ? 'hitd' : 'dest');
        var cnt = bd.b[t] > 0 ? bd.b[t] : 0; // an opposing blot is replaced
        pos = slotAt(t, cnt, cnt + 1);
        rings += '<div class="ring' + (hit ? ' hit' : '') + '" style="left:' + pos.l.toFixed(1) + 'px;top:' + pos.t.toFixed(1) + 'px"></div>';
      }
      if (sel !== null && sel >= 1 && sel <= 24) $('t' + sel).classList.add('src');
    }
    $('trayW').classList.toggle('dest', trayOn);
    // checkers on points
    for (x = 1; x <= 24; x++) {
      c = bd.b[x]; if (!c) continue;
      n = Math.abs(c); color = c > 0 ? 'w' : 'd';
      for (i = 0; i < n; i++) {
        if (hide && hide.pt === x && i === n - 1) continue;
        cls = '';
        if (i === n - 1 && myTurn && color === 'w' && froms[x]) cls = sel === x ? 'sel' : (sel === null ? 'can' : '');
        h += ckHTML(color, slotAt(x, i, n), cls, (n > 5 && i === n - 1) ? n : '', ' data-pt="' + x + '" data-i="' + i + '"');
      }
    }
    // bar
    ['w', 'd'].forEach(function (col, pidx) {
      var k = bd.bar[pidx];
      for (i = 0; i < k; i++) {
        if (hide && hide.pt === (pidx === 0 ? 25 : 0) && i === k - 1) continue;
        cls = (pidx === 0 && i === k - 1 && myTurn && froms[25]) ? (sel === 25 ? 'sel' : 'can') : '';
        h += ckHTML(col, barSlot(col, i, k), cls, '', ' data-bar="' + col + '" data-i="' + i + '"');
      }
    });
    // borne off
    ['w', 'd'].forEach(function (col, pidx) {
      for (i = 0; i < bd.off[pidx]; i++) {
        pos = offSlot(col, i);
        h += '<div class="off ' + col + '" data-off="' + col + '" data-i="' + i + '" style="left:' + pos.l.toFixed(1) + 'px;top:' + pos.t.toFixed(1) + 'px"></div>';
      }
    });
    h += rings;
    // cube
    if (settings.cube) {
      pos = cubePos();
      h += '<div class="cube' + (S.cube.v >= 16 ? ' small' : '') + '" style="left:' + pos.l.toFixed(1) + 'px;top:' + pos.t.toFixed(1) + 'px">' + S.cube.v + '</div>';
    }
    $('dyn').innerHTML = h;
    afterBoard();
  }

  function paintDie(el, v) {
    var pips = el.children, on = PIPS[v] || [];
    for (var k = 0; k < 9; k++) pips[k].className = on.indexOf(k) >= 0 ? 'on' : '';
  }
  function renderDice() {
    var box = $('dice'), avail = S.phase === 'move' ? S.rem.slice() : [], i, k, el;
    var fresh = rolling && !rollShown; rollShown = rolling;
    if (fresh || box.children.length !== S.dice.length) { // new roll: build the dice anew
      box.innerHTML = '';
      for (i = 0; i < S.dice.length; i++) {
        el = document.createElement('div');
        for (k = 0; k < 9; k++) el.appendChild(document.createElement('i'));
        box.appendChild(el);
      }
    }
    for (i = 0; i < S.dice.length; i++) { // otherwise update in place so used dice can fade
      el = box.children[i];
      var ai = avail.indexOf(S.dice[i]), used = ai < 0 && !rolling;
      if (ai >= 0) avail.splice(ai, 1);
      el.className = 'die' + (S.dcol[i] === 1 ? ' dk' : '') + (used ? ' used' : '');
      paintDie(el, S.dice[i]);
      el.setAttribute('aria-label', 'Die showing ' + S.dice[i]);
      if (fresh && M && !M.reduced()) {
        var d = i * 60;
        el.animate([{ opacity: 0, transform: 'translateY(8px) rotate(-90deg)' }, { opacity: 1, transform: 'none' }],
          { duration: M.DUR, easing: M.EASE, delay: d, fill: 'backwards' });
        Array.prototype.forEach.call(el.querySelectorAll('i.on'), function (p) {
          p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: M.DUR, easing: M.EASE, delay: d + 120, fill: 'backwards' });
        });
      }
    }
  }

  function statusText() {
    if (note) return note;
    var u = S.cur === 0;
    switch (S.phase) {
      case 'open': return 'Roll one die each. The higher roll moves first.';
      case 'roll': return u ? (canDouble(0) ? 'Your turn. Roll the dice, or double first.' : 'Your turn. Roll the dice.') : 'Computer is thinking...';
      case 'offer': return 'Computer offers a double.';
      case 'over': return S.res ? (S.res.w === 0 ? 'You won!' : 'Computer won.') : 'Game over.';
      case 'move':
        if (u) {
          if (passing) return 'No legal moves. Your turn passes.';
          if (doneReady()) return S.rem.length ? 'No more moves possible. Press Done.' : 'Press Done to finish your turn.';
          if (S.bd.bar[0] > 0) return 'You are on the bar. Tap a highlighted point to enter.';
          return sel === null ? 'Tap a checker to move, or drag it.' : 'Tap a highlighted spot (or drag there).';
        }
        return passing ? 'Computer has no legal moves.' : 'Computer is moving...';
    }
    return '';
  }

  function infoText() {
    var t = 'You ' + (S.target ? S.score[0] : stats.w) + ' – ' + (S.target ? S.score[1] : stats.l) + ' Computer';
    return S.target ? 'Match to ' + S.target + ': ' + t : t;
  }

  function renderPanel() {
    $('pip0').textContent = BG.pips(S.bd, 0);
    $('pip1').textContent = BG.pips(S.bd, 1);
    $('pipbox0').classList.toggle('turn', S.phase !== 'over' && S.phase !== 'open' && S.cur === 0);
    $('pipbox1').classList.toggle('turn', S.phase !== 'over' && S.phase !== 'open' && S.cur === 1);
    renderDice();
    $('msg').textContent = statusText();
    var sub = [];
    if (S.target) sub.push('Match to ' + S.target + (S.crawford ? ' · Crawford game (no doubling)' : ''));
    if (settings.cube && S.cube.v > 1) sub.push('Cube ' + S.cube.v + (S.cube.own === 0 ? ' (yours)' : S.cube.own === 1 ? ' (computer’s)' : ''));
    $('sub').textContent = sub.join(' · ');
    var r = $('btn-roll'), d = $('btn-double'), dn = $('btn-done');
    var showRoll = (S.phase === 'open') || (S.phase === 'roll' && S.cur === 0) || S.phase === 'over';
    r.hidden = !showRoll;
    r.textContent = S.phase === 'over' ? (S.res && S.res.matchOver ? 'New match' : (S.target ? 'Next game' : 'Play again')) : (S.phase === 'open' ? 'Roll to start' : 'Roll dice');
    r.disabled = S.phase !== 'over' && busy;
    d.hidden = !(S.phase === 'roll' && S.cur === 0 && canDouble(0));
    d.textContent = 'Double to ' + S.cube.v * 2;
    d.disabled = busy;
    var showDone = doneReady();
    dn.hidden = !showDone;
    if (showDone && !doneShown && M && !M.reduced()) // border and fill ease in when Done becomes available
      dn.animate([{ background: 'transparent', color: 'var(--ink)', borderColor: 'var(--line)' }, {}], { duration: 260, easing: M.EASE });
    doneShown = showDone;
    $('btn-undo').disabled = !(humanCanMove() && S.snaps.length > 0);
    $('info').textContent = infoText();
  }

  function renderAll() {
    if (!$('t1')) return; // board not built yet
    refreshLegal();
    renderBoard();
    renderPanel();
  }

  function layout() {
    var main = $('main'), mw = main.clientWidth - 12, mh = main.clientHeight - 8, land = mw > mh * 1.05, u, panelMin;
    var stage = $('stage');
    if (land) {
      var pw = Math.max(150, Math.min(250, mw * 0.2));
      u = Math.min((mw - pw - 14) / 15, mh / 12);
      stage.classList.add('land');
      $('panel').style.width = Math.max(130, mw - 15 * u - 14) + 'px';
      $('panel').style.height = '';
      $('dice').style.maxWidth = '';
      document.documentElement.style.setProperty('--die', Math.max(36, Math.min(66, (pw - 30) / 2.2, mh / 7)) + 'px');
    } else {
      panelMin = mh > 700 ? 230 : 170;
      u = Math.min(mw / 15, (mh - panelMin - 8) / 12);
      stage.classList.remove('land');
      $('panel').style.width = '100%';
      $('panel').style.height = Math.max(120, mh - 12 * u - 8) + 'px';
      document.documentElement.style.setProperty('--die', Math.max(34, Math.min(86, mw / 9, (mh - 12 * u) / 3.4)) + 'px');
    }
    U = Math.max(14, u);
    document.documentElement.style.setProperty('--u', U + 'px');
    buildStatic();
    if (S) renderAll();
  }

  /* ---------- checker motion ---------- */
  // Called before a move changes the board: remembers where the checker was (and any hit checker),
  // so afterBoard() can glide each one to its new spot. A multi-step path stays one glide.
  function noteMove(m) {
    var bd = S.bd, ci = S.cur, color = ci === 0 ? 'w' : 'd', other = ci === 0 ? 'd' : 'w', n, from, i, e;
    if ((ci === 0 && m.f === 25) || (ci === 1 && m.f === 0)) { n = bd.bar[ci]; from = barSlot(color, n - 1, n); }
    else { n = Math.abs(bd.b[m.f]); from = slotAt(m.f, n - 1, n); }
    var to = m.off ? { k: 'off', col: color } : { k: 'pt', x: m.t, col: color };
    if (m.hit) pending.push({ from: slotAt(m.t, 0, 1), to: { k: 'bar', col: other } });
    for (i = 0; i < pending.length; i++) {
      e = pending[i];
      if (e.to.k === 'pt' && e.to.col === color && e.to.x === m.f) { e.to = to; return; }
    }
    pending.push({ from: from, to: to });
  }
  function findChecker(to) {
    var bd = S.bd, idx = to.col === 'w' ? 0 : 1, n, q;
    if (to.k === 'pt') { n = Math.abs(bd.b[to.x]); q = '[data-pt="' + to.x + '"]'; }
    else if (to.k === 'bar') { n = bd.bar[idx]; q = '[data-bar="' + to.col + '"]'; }
    else { n = bd.off[idx]; q = '[data-off="' + to.col + '"]'; }
    return n ? $('dyn').querySelector(q + '[data-i="' + (n - 1) + '"]') : null;
  }
  // After the board is rebuilt: glide moved checkers, lift a newly selected one, ripple its destinations, pulse the cube.
  function afterBoard() {
    var list = pending, selEl = null, cube = document.querySelector('#dyn .cube');
    pending = [];
    var cubeNow = { v: S.cube.v, own: S.cube.own, pos: cubePos() };
    var prevCube = lastCube; lastCube = cubeNow;
    var newSel = sel !== shownSel; shownSel = sel;
    if (!M || M.reduced()) return;
    list.forEach(function (p) {
      var el = findChecker(p.to); if (!el) return;
      var dx = p.from.l - parseFloat(el.style.left), dy = p.from.t - parseFloat(el.style.top);
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      el.style.zIndex = 5;
      var a = el.animate([{ translate: dx + 'px ' + dy + 'px' }, { translate: '0px 0px' }], { duration: M.MOVE, easing: M.EASE, fill: 'backwards' });
      a.onfinish = a.oncancel = function () { el.style.zIndex = ''; };
    });
    if (newSel && sel !== null) {
      selEl = $('dyn').querySelector('.ck.sel');
      if (selEl) selEl.animate([{ translate: '0px 0px' }, { translate: '0px -4px' }], { duration: M.DUR, easing: M.EASE });
      var marks = Array.prototype.slice.call($('dyn').querySelectorAll('.ring')); // legal destinations fade/rise in, nearest first
      for (var x = 1; x <= 24; x++) { var t = $('t' + x); if (t.classList.contains('dest') || t.classList.contains('hitd')) marks.push(t); }
      M.ripple(marks, selEl || $('t' + sel), 35, function (el, d) {
        if (el.classList.contains('ring')) M.enter(el, d, 6);
        else el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: M.DUR, easing: M.EASE, delay: d, fill: 'backwards' });
      });
    }
    if (cube && prevCube && cubeNow.v > prevCube.v) { // the cube was doubled: it travels if it changed side, and pulses once
      var dy2 = prevCube.pos.t - cubeNow.pos.t;
      if (dy2) cube.animate([{ translate: '0px ' + dy2 + 'px' }, { translate: '0px 0px' }], { duration: M.MOVE, easing: M.EASE, fill: 'backwards' });
      M.pulse(cube);
    }
  }

  /* ---------- input ---------- */
  function boardPt(e) { var r = $('board').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  function doPath(path) {
    for (var i = 0; i < path.length; i++) {
      applyMove(path[i]);
      if (S.phase !== 'move') break;
    }
    sel = null; dests = null; renderAll();
  }

  function onDown(e) {
    if (!humanCanMove()) return;
    e.preventDefault();
    var p = boardPt(e), t = hitTest(p.x, p.y);
    if (sel !== null && dests && t !== null && t !== sel && dests[t]) { doPath(dests[t]); return; }
    if (t !== null && froms[t]) {
      var was = sel === t;
      selectPoint(t);
      drag = { from: t, x0: p.x, y0: p.y, started: false, was: was, id: e.pointerId };
      try { $('board').setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      renderBoard(); renderPanel();
    } else { sel = null; dests = null; renderBoard(); renderPanel(); }
  }
  function onMove(e) {
    if (!drag) return;
    var p = boardPt(e);
    if (!drag.started) {
      if (Math.abs(p.x - drag.x0) + Math.abs(p.y - drag.y0) < 9) return;
      drag.started = true;
      hide = { pt: drag.from };
      renderBoard();
      ghostEl = document.createElement('div');
      ghostEl.className = 'ck w ghost';
      $('fly').appendChild(ghostEl);
    }
    ghostEl.style.left = (p.x - U * 0.45) + 'px';
    ghostEl.style.top = (p.y - U * 0.45) + 'px';
  }
  function endDrag(e, cancel) {
    if (!drag) return;
    var d = drag; drag = null;
    if (ghostEl && ghostEl.parentNode) ghostEl.parentNode.removeChild(ghostEl);
    ghostEl = null; hide = null;
    var p = boardPt(e);
    if (d.started) {
      var t = hitTest(p.x, p.y);
      if (!cancel && t !== null && t !== d.from && dests && dests[t]) { doPath(dests[t]); return; }
    } else if (d.was && !cancel && S.bd.bar[0] === 0) { sel = null; dests = null; }
    renderBoard();
  }

  /* ---------- overlays ---------- */
  function showOver() {
    if (S.phase !== 'over' || !S.res || !S.showOver) return;
    var r = S.res, win = r.w === 0;
    $('over-title').textContent = win ? 'You win!' : 'Computer wins';
    $('over-title').className = win ? 'win' : '';
    $('over-kind').textContent = r.dropped ? (win ? 'Computer dropped the double' : 'You dropped the double') : (r.kind === 'single' ? 'Single game' : (r.kind === 'gammon' ? 'Gammon!' : 'Backgammon!'));
    $('over-pts').textContent = (win ? 'You score ' : 'Computer scores ') + r.pts + (r.pts === 1 ? ' point' : ' points') +
      (r.mult > 1 || S.cube.v > 1 ? ' (' + (r.mult > 1 ? r.mult + ' for the ' + r.kind + (S.cube.v > 1 ? ' × cube ' + S.cube.v : '') : 'cube ' + S.cube.v) + ')' : '') + '.';
    var sc;
    if (S.target > 0) sc = 'Match to ' + S.target + ': You ' + S.score[0] + ' – ' + S.score[1] + ' Computer' + (r.matchOver ? (win ? '<br><b>You won the match!</b>' : '<br><b>Computer won the match.</b>') : '');
    else sc = 'Tally: You ' + stats.w + ' – ' + stats.l + ' Computer';
    $('over-score').innerHTML = sc;
    $('btn-again').textContent = r.matchOver ? 'New match' : (S.target ? 'Next game' : 'Play again');
    $('over').hidden = false;
  }
  function playAgain() {
    var matchOver = S.res && S.res.matchOver;
    $('over').hidden = true;
    startGame(!S.target || !!matchOver);
  }
  function confirmDlg(title, text, yes, fn) {
    $('cf-title').textContent = title; $('cf-text').textContent = text; $('cf-yes').textContent = yes;
    $('confirm').hidden = false;
    $('cf-yes').onclick = function () { $('confirm').hidden = true; fn(); };
    $('cf-no').onclick = function () { $('confirm').hidden = true; };
  }
  function newGameClicked() {
    var started = S.phase !== 'open' && S.phase !== 'over';
    var txt = S.target ? 'This abandons the current match and its score.' : 'The current game will be abandoned.';
    if (!started && S.phase === 'open' && !S.target) { startGame(true); return; }
    if (S.phase === 'over' && !S.target) { startGame(true); return; }
    confirmDlg('Start a new game?', txt, 'New game', function () { startGame(true); });
  }

  function buildSettings() {
    var seg = $('seg-match'); seg.innerHTML = '';
    [[0, 'Single'], [3, '3'], [5, '5'], [7, '7']].forEach(function (o) {
      var b = document.createElement('button'); b.textContent = o[1]; b.type = 'button';
      if (settings.match === o[0]) b.className = 'sel';
      b.onclick = function () {
        if (settings.match === o[0]) return;
        var apply = function () { settings.match = o[0]; store(KEY_SET, settings); startGame(true); buildSettings(); };
        if (S.phase !== 'open' && S.phase !== 'over') {
          $('settings').hidden = true;
          confirmDlg('Change game type?', 'This starts a new game and abandons the current one.', 'Change', function () { apply(); });
        } else apply();
      };
      seg.appendChild(b);
    });
    var cs = $('seg-cube'); cs.innerHTML = '';
    [[true, 'On'], [false, 'Off']].forEach(function (o) {
      var b = document.createElement('button'); b.textContent = o[1]; b.type = 'button';
      if (settings.cube === o[0]) b.className = 'sel';
      b.onclick = function () { settings.cube = o[0]; store(KEY_SET, settings); buildSettings(); renderAll(); };
      cs.appendChild(b);
    });
    $('st-w').textContent = stats.w; $('st-l').textContent = stats.l; $('st-mw').textContent = stats.mw; $('st-ml').textContent = stats.ml;
  }

  /* ---------- init ---------- */
  function init() {
    var saved = load(KEY_GAME, null);
    if (validState(saved)) S = saved; else S = null;
    if (!S) startGame(true);
    // layout needs S for render
    layout();
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', function () { setTimeout(layout, 150); });
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });

    $('btn-roll').onclick = function () {
      if (S.phase === 'over') playAgain();
      else if (S.phase === 'open') openingRoll();
      else humanRoll();
    };
    $('btn-double').onclick = humanDouble;
    $('btn-done').onclick = function () { if (doneReady()) endTurn(); };
    $('btn-undo').onclick = undo;
    $('btn-new').onclick = newGameClicked;
    $('btn-settings').onclick = function () { buildSettings(); $('settings').hidden = false; };
    $('btn-close-settings').onclick = function () { $('settings').hidden = true; };
    $('btn-reset-stats').onclick = function () { stats = { w: 0, l: 0, mw: 0, ml: 0 }; saveStats(); buildSettings(); renderAll(); };
    $('btn-view').onclick = function () { S.showOver = false; save(); $('over').hidden = true; };
    $('btn-again').onclick = playAgain;
    $('btn-take').onclick = takeOffer;
    $('btn-drop').onclick = dropOffer;

    var b = $('board');
    b.addEventListener('pointerdown', onDown);
    b.addEventListener('pointermove', onMove);
    b.addEventListener('pointerup', function (e) { endDrag(e, false); });
    b.addEventListener('pointercancel', function (e) { endDrag(e, true); });

    // resume
    if (S.phase === 'over') { if (S.showOver) later(showOver, 300); }
    else if (S.phase === 'offer') { if (S.cur === 1) showOffer(); }
    else if (S.phase === 'roll' && S.cur === 1) cpuTurn();
    else if (S.phase === 'move') beginMove();
  }

  init();
})();
