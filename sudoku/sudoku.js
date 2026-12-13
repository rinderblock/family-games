(function () {
  'use strict';
  var E = SudokuEngine, PEERS = E.PEERS, ROW = E.ROW, COL = E.COL, BOX = E.BOX;
  var KEY_GAME = 'fg-sudoku-game-v1', KEY_SET = 'fg-sudoku-settings-v1', KEY_STATS = 'fg-sudoku-stats-v1';

  function $(id) { return document.getElementById(id); }
  function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ } }
  function zeros(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }
  function fmt(ms) {
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? h + ':' + (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r : m + ':' + (r < 10 ? '0' : '') + r;
  }
  function todayStr() {
    var d = new Date(), m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  var settings = load(KEY_SET, null);
  if (!settings || typeof settings !== 'object') settings = {};
  if (typeof settings.mist !== 'boolean') settings.mist = true;
  if (typeof settings.auto !== 'boolean') settings.auto = true;
  if (typeof settings.same !== 'boolean') settings.same = true;
  var stats = load(KEY_STATS, null);
  if (!stats || !Array.isArray(stats.solved) || stats.solved.length !== 4 || !Array.isArray(stats.best)) stats = { solved: [0, 0, 0, 0], best: [null, null, null, null], hints: 0, mistakes: 0, dailyDone: '' };
  if (typeof stats.hints !== 'number') stats.hints = 0;

  var S = null, busy = false, cells = [], keys = [], last = 0, genToken = 0, confirmFn = null;

  /* ---------- state ---------- */
  function valid(g) {
    return g && typeof g.p === 'string' && g.p.length === 81 && typeof g.s === 'string' && g.s.length === 81 &&
      g.lv >= 1 && g.lv <= 4 && Array.isArray(g.v) && g.v.length === 81 && Array.isArray(g.n) && g.n.length === 81 &&
      Array.isArray(g.undo) && typeof g.t === 'number';
  }
  function fresh(r, daily) {
    return { p: r.puzzle, s: r.solution, lv: r.level >= 1 && r.level <= 4 ? r.level : 2, daily: daily || '', v: zeros(81), n: zeros(81), undo: [],
             t: 0, mist: 0, hints: 0, over: false, sel: -1, nm: false, newBest: false };
  }
  function given(c) { return S.p.charAt(c) !== '0'; }
  function val(c) { return given(c) ? +S.p.charAt(c) : S.v[c]; }
  function sol(c) { return +S.s.charAt(c); }

  function accrue() { var now = Date.now(); if (last) { S.t += now - last; last = now; } }
  function anyOverlay() {
    var o = document.querySelectorAll('.overlay');
    for (var i = 0; i < o.length; i++) if (!o[i].hidden) return true;
    return false;
  }
  function syncClock() {
    var run = S && !S.over && !busy && !document.hidden && !anyOverlay();
    if (run && !last) last = Date.now();
    else if (!run && last) { accrue(); last = 0; }
  }
  function save() { if (!S) return; accrue(); store(KEY_GAME, S); }
  function saveStats() { store(KEY_STATS, stats); }

  /* ---------- building the UI ---------- */
  function build() {
    var b = $('board'), i;
    for (i = 0; i < 81; i++) {
      var el = document.createElement('div');
      el.setAttribute('role', 'gridcell');
      el.dataset.c = i;
      el._cls = ''; el._sig = null;
      b.appendChild(el); cells.push(el);
    }
    var pad = $('pad');
    for (i = 1; i <= 9; i++) {
      var k = document.createElement('button');
      k.className = 'key'; k.textContent = i; k.dataset.d = i;
      pad.appendChild(k); keys.push(k);
    }
  }

  /* ---------- motion helpers (presentation only) ---------- */
  function M() { return typeof Motion !== 'undefined'; }
  function fade(el) {
    if (el && M() && !Motion.reduced() && el.animate) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: Motion.EASE });
  }
  /* one background sweep (line -> clear) over els, staggered by distance from originEl; returns the longest delay */
  function sweep(els, originEl, step) {
    var max = 0;
    if (!M() || Motion.reduced()) return 0;
    var col = getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#e0e0e4';
    Motion.ripple(els, originEl, step, function (el, d) {
      if (d > max) max = d;
      el.animate([{ backgroundColor: col }, { backgroundColor: 'rgba(0,0,0,0)' }], { duration: Motion.DUR, easing: Motion.EASE, delay: d, fill: 'backwards' });
    });
    return max;
  }
  function unitCells(c) {
    var R = [], C = [], B = [], k;
    for (k = 0; k < 81; k++) {
      if (ROW[k] === ROW[c]) R.push(cells[k]);
      if (COL[k] === COL[c]) C.push(cells[k]);
      if (BOX[k] === BOX[c]) B.push(cells[k]);
    }
    return [R, C, B];
  }
  function doneUnits(c) {
    return unitCells(c).map(function (u) { return u.every(function (el) { var k = +el.dataset.c; return val(k) === sol(k); }); });
  }

  function render(opt) {
    if (!S) return;
    opt = opt || {};
    var sel = S.sel, selV = sel >= 0 ? val(sel) : 0, counts = zeros(10), c, i, rd = null;
    if (opt.rip && sel >= 0 && M()) {
      rd = [];
      Motion.ripple(cells, cells[sel], 25, function (el, d) { rd.push(Math.min(d, 250)); });
    }
    for (c = 0; c < 81; c++) {
      var el = cells[c], g = given(c), v = val(c), cls = 'cell';
      if (rd) { el.style.setProperty('--td', rd[c] + 'ms'); el._td = 1; }
      else if (el._td) { el.style.removeProperty('--td'); el._td = 0; }
      if (COL[c] === 2 || COL[c] === 5) cls += ' rt';
      if (ROW[c] === 2 || ROW[c] === 5) cls += ' bb';
      if (COL[c] === 8) cls += ' c8';
      if (ROW[c] === 8) cls += ' r8';
      if (g) cls += ' g'; else if (v) cls += ' e';
      if (v) counts[v]++;
      if (c === sel) cls += ' sel';
      else if (sel >= 0 && (ROW[c] === ROW[sel] || COL[c] === COL[sel] || BOX[c] === BOX[sel])) cls += ' rel';
      if (settings.same && selV && v === selV && c !== sel) cls += ' same';
      if (!g && v && settings.mist && v !== sol(c)) cls += ' bad';
      if (el._cls !== cls) { el.className = cls; el._cls = cls; }
      var hl = settings.same ? selV : 0, sig = v ? 'v' + v : 'n' + S.n[c] + '/' + (S.n[c] ? hl : 0);
      if (el._sig !== sig) {
        el._sig = sig;
        if (v) {
          el.innerHTML = '<span class="dg">' + v + '</span>';
          if (opt.rise && opt.rise.indexOf(c) >= 0 && M()) Motion.enter(el.firstChild, 0, 8);
        } else if (!S.n[c]) el.textContent = '';
        else {
          var h = '<div class="notes">';
          for (i = 1; i <= 9; i++) h += (S.n[c] & (1 << (i - 1))) ? '<i' + (hl === i ? ' class="hl"' : '') + '>' + i + '</i>' : '<i></i>';
          el.innerHTML = h + '</div>';
          if (opt.notes === c) fade(el.firstChild);
        }
      }
    }
    for (i = 0; i < 9; i++) keys[i].classList.toggle('done', counts[i + 1] >= 9);
    $('btn-notes').textContent = 'Notes: ' + (S.nm ? 'On' : 'Off');
    $('btn-notes').classList.toggle('on', S.nm);
    $('btn-undo').disabled = !S.undo.length || S.over;
    $('btn-erase').disabled = S.over; $('btn-hint').disabled = S.over;
    $('st-level').textContent = E.LEVELS[S.lv - 1] + (S.daily ? ' (Daily)' : '');
    $('st-mist').textContent = 'Mistakes: ' + S.mist;
    showTime();
  }
  function showTime() { if (S) $('st-time').textContent = fmt(S.t + (last ? Date.now() - last : 0)); }

  /* ---------- actions ---------- */
  function editor() {
    var step = [], seen = {};
    return {
      step: step,
      touch: function (c) { if (!seen[c]) { seen[c] = 1; step.push([c, S.v[c], S.n[c]]); } }
    };
  }
  /* after a digit lands: win, or a pulse round any row/column/box it just completed */
  function checkWin(c, before) {
    for (var k = 0; k < 81; k++) if (val(k) !== sol(k)) {
      if (c != null && before && M()) {
        var after = doneUnits(c), us = unitCells(c);
        for (var u = 0; u < 3; u++) if (after[u] && !before[u]) sweep(us[u], cells[c], 30);
      }
      return;
    }
    win(c);
  }
  function setDigit(c, d) {
    var ed = editor(), bit = 1 << (d - 1), i;
    ed.touch(c); S.v[c] = d; S.n[c] = 0;
    if (settings.auto) for (i = 0; i < 20; i++) { var p = PEERS[c][i]; if (S.n[p] & bit) { ed.touch(p); S.n[p] &= ~bit; } }
    S.undo.push(ed.step);
  }
  function inputDigit(d) {
    if (!S || S.over || busy) return;
    var c = S.sel, opt = {}, before = null, bad = false;
    if (c < 0 || given(c)) return;
    if (S.nm) {
      if (S.v[c]) return;
      var ed = editor(); ed.touch(c); S.n[c] ^= 1 << (d - 1); S.undo.push(ed.step);
      opt.notes = c;
    } else if (S.v[c] === d) {
      var ed2 = editor(); ed2.touch(c); S.v[c] = 0; S.undo.push(ed2.step);
    } else {
      before = doneUnits(c);
      setDigit(c, d);
      opt.rise = [c];
      if (d !== sol(c)) { S.mist++; stats.mistakes = (stats.mistakes || 0) + 1; saveStats(); bad = settings.mist; }
    }
    save(); render(opt);
    if (bad && M()) Motion.nope(cells[c]);
    checkWin(c, before);
  }
  function erase() {
    if (!S || S.over || busy) return;
    var c = S.sel;
    if (c < 0 || given(c) || (!S.v[c] && !S.n[c])) return;
    var ed = editor(); ed.touch(c); S.v[c] = 0; S.n[c] = 0; S.undo.push(ed.step);
    save(); render();
  }
  function undo() {
    if (!S || S.over || busy || !S.undo.length) return;
    var step = S.undo.pop();
    for (var i = 0; i < step.length; i++) { S.v[step[i][0]] = step[i][1]; S.n[step[i][0]] = step[i][2]; }
    if (step.length) S.sel = step[0][0];
    save(); render();
  }
  function hint() {
    if (!S || S.over || busy) return;
    var vals = [], c, wrong = [];
    for (c = 0; c < 81; c++) {
      var v = val(c);
      vals.push(v === sol(c) ? v : 0);
      if (v !== sol(c)) wrong.push(c);
    }
    if (!wrong.length) return;
    var singles = E.hintSingles(vals), pick = -1, i;
    if (singles.length) {
      for (i = 0; i < singles.length; i++) if (singles[i].cell === S.sel) pick = S.sel;
      if (pick < 0) pick = singles[Math.floor(Math.random() * singles.length)].cell;
    } else pick = wrong.indexOf(S.sel) >= 0 ? S.sel : wrong[Math.floor(Math.random() * wrong.length)];
    S.sel = pick;
    var before = doneUnits(pick);
    setDigit(pick, sol(pick));
    S.hints++; stats.hints++; saveStats();
    save(); render({ rise: [pick] });
    if (M()) Motion.draw(cells[pick], { radius: 0 });
    checkWin(pick, before);
  }
  function select(c) { if (!S || busy) return; S.sel = c; render({ rip: true }); }
  function toggleNotes() { if (!S) return; S.nm = !S.nm; save(); render(); }

  function restart() {
    S.v = zeros(81); S.n = zeros(81); S.undo = []; S.t = 0; S.mist = 0; S.hints = 0; S.over = false; S.newBest = false;
    last = 0; hideOv('over'); hideOv('settings'); save(); render(); syncClock();
  }

  /* ---------- win ---------- */
  function win(c) {
    accrue(); last = 0; S.over = true;
    var i = S.lv - 1, t = S.t;
    stats.solved[i]++;
    S.newBest = stats.best[i] === null || t < stats.best[i];
    if (S.newBest) stats.best[i] = t;
    if (S.daily && S.daily === todayStr()) stats.dailyDone = S.daily;
    saveStats(); save(); render();
    $('over-info').textContent = E.LEVELS[i] + (S.daily ? ' daily' : '') + ' - ' + fmt(t);
    $('over-best').hidden = !S.newBest;
    $('over-stats').innerHTML = 'Mistakes: ' + S.mist + ' &middot; Hints: ' + S.hints + '<br>Best ' + E.LEVELS[i] + ' time: ' + fmt(stats.best[i]);
    var s = S, wait = c != null && M() ? sweep(cells, cells[c], 30) + 250 : 0;
    if (!wait) showOv('over');
    else setTimeout(function () { if (S === s && S.over && !anyOverlay()) showOv('over'); }, wait);
  }

  /* ---------- overlays ---------- */
  function showOv(id) { $(id).hidden = false; syncClock(); }
  function hideOv(id) { $(id).hidden = true; syncClock(); }
  function ask(title, text, okLabel, fn) {
    $('cf-title').textContent = title; $('cf-text').textContent = text; $('cf-yes').textContent = okLabel; confirmFn = fn;
    showOv('ov-confirm');
  }

  function openNew() {
    var h = '', i, today = todayStr();
    for (i = 0; i < 4; i++) h += '<button data-lv="' + (i + 1) + '"><span>' + E.LEVELS[i] + '</span><small>solved ' + stats.solved[i] + (stats.best[i] !== null ? ' &middot; best ' + fmt(stats.best[i]) : '') + '</small></button>';
    h += '<button data-daily="1"><span>Daily puzzle</span><small>' + (stats.dailyDone === today ? 'done today' : 'Medium &middot; ' + today) + '</small></button>';
    $('new-list').innerHTML = h;
    $('btn-new-cancel').hidden = !S;
    showOv('ov-new');
  }

  function startGame(level, daily) {
    var token = ++genToken, rng, gen;
    if (daily && S && S.daily === daily && !S.over) { hideOv('ov-new'); return; }
    hideOv('ov-new'); hideOv('over'); hideOv('settings');
    busy = true; showOv('ov-busy');
    rng = daily ? E.rngFromSeed('fg-sudoku-daily:' + daily) : E.cryptoRng();
    gen = E.generator(daily ? 2 : level, rng);
    function step() {
      if (token !== genToken) return;
      var t0 = Date.now(), r = null;
      do { r = gen.step(); } while (!r && Date.now() - t0 < 40);
      if (!r) { setTimeout(step, 0); return; }
      busy = false; S = fresh(r, daily); S.lv = daily ? 2 : level;
      hideOv('ov-busy'); save(); render(); syncClock();
      if (M()) Motion.ripple(cells.filter(function (el) { return given(+el.dataset.c); }), cells[40], 25, function (el, d) { Motion.enter(el.firstChild, d, 8); });
    }
    setTimeout(step, 50);
  }

  function openSettings() {
    var t = document.querySelectorAll('.toggle'), i;
    for (i = 0; i < t.length; i++) t[i].classList.toggle('on', !!settings[t[i].dataset.key]);
    var h = '<tr><th></th><th>Solved</th><th>Best</th></tr>';
    for (i = 0; i < 4; i++) h += '<tr><td>' + E.LEVELS[i] + '</td><td>' + stats.solved[i] + '</td><td>' + (stats.best[i] !== null ? fmt(stats.best[i]) : '-') + '</td></tr>';
    $('stats-table').innerHTML = h;
    $('stats-extra').innerHTML = 'Hints used: ' + stats.hints + ' &middot; Mistakes made: ' + (stats.mistakes || 0);
    showOv('settings');
  }

  /* ---------- wiring ---------- */
  function layout() {
    var r = document.documentElement.style;
    r.setProperty('--ah', window.innerHeight + 'px'); r.setProperty('--aw', window.innerWidth + 'px');
  }

  function wire() {
    $('board').addEventListener('pointerdown', function (e) {
      var el = e.target.closest ? e.target.closest('.cell') : null;
      if (el) { e.preventDefault(); select(+el.dataset.c); }
    });
    $('pad').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.key') : null;
      if (b) inputDigit(+b.dataset.d);
    });
    $('btn-notes').addEventListener('click', toggleNotes);
    $('btn-erase').addEventListener('click', erase);
    $('btn-hint').addEventListener('click', hint);
    $('btn-undo').addEventListener('click', undo);
    $('btn-new').addEventListener('click', openNew);
    $('btn-settings').addEventListener('click', openSettings);
    $('btn-close-settings').addEventListener('click', function () { hideOv('settings'); });
    $('btn-new-cancel').addEventListener('click', function () { hideOv('ov-new'); });
    $('new-list').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      if (b.dataset.daily) startGame(2, todayStr()); else startGame(+b.dataset.lv, '');
    });
    $('btn-restart').addEventListener('click', function () {
      hideOv('settings');
      ask('Restart puzzle?', 'All your entries, notes and the timer will be reset.', 'Restart', restart);
    });
    $('btn-reset-stats').addEventListener('click', function () {
      ask('Reset stats?', 'Best times and solved counts will be cleared.', 'Reset', function () {
        stats = { solved: [0, 0, 0, 0], best: [null, null, null, null], hints: 0, mistakes: 0, dailyDone: stats.dailyDone };
        saveStats(); hideOv('ov-confirm'); openSettings();
      });
    });
    $('cf-no').addEventListener('click', function () { confirmFn = null; hideOv('ov-confirm'); });
    $('cf-yes').addEventListener('click', function () { var f = confirmFn; confirmFn = null; hideOv('ov-confirm'); if (f) f(); });
    $('btn-view').addEventListener('click', function () { hideOv('over'); });
    $('btn-again').addEventListener('click', function () {
      hideOv('over');
      if (S && S.daily) startGame(2, ''); else startGame(S ? S.lv : 1, '');
    });
    var tg = document.querySelectorAll('.toggle'), i;
    for (i = 0; i < tg.length; i++) tg[i].addEventListener('click', function () {
      var k = this.dataset.key; settings[k] = !settings[k]; store(KEY_SET, settings);
      this.classList.toggle('on', settings[k]); render();
    });

    document.addEventListener('keydown', function (e) {
      if (anyOverlay() || !S || e.altKey) return;
      var k = e.key;
      if ((e.metaKey || e.ctrlKey) && (k === 'z' || k === 'Z')) { e.preventDefault(); undo(); return; }
      if (e.metaKey || e.ctrlKey) return;
      if (k >= '1' && k <= '9') { e.preventDefault(); inputDigit(+k); }
      else if (k === 'Backspace' || k === 'Delete' || k === '0') { e.preventDefault(); erase(); }
      else if (k === 'n' || k === 'N') toggleNotes();
      else if (k.indexOf('Arrow') === 0) {
        e.preventDefault();
        var s = S.sel < 0 ? 40 : S.sel, r = ROW[s], c = COL[s];
        if (S.sel >= 0) {
          if (k === 'ArrowUp') r = (r + 8) % 9; else if (k === 'ArrowDown') r = (r + 1) % 9;
          else if (k === 'ArrowLeft') c = (c + 8) % 9; else c = (c + 1) % 9;
        }
        select(r * 9 + c);
      }
    });

    document.addEventListener('visibilitychange', function () { if (document.hidden) save(); syncClock(); });
    window.addEventListener('pagehide', function () { save(); });
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', function () { setTimeout(layout, 100); });
    setInterval(function () { if (S && last) showTime(); }, 500);
    setInterval(function () { if (S && last) save(); }, 10000);
  }

  layout(); build(); wire();
  var saved = load(KEY_GAME, null);
  if (valid(saved)) { S = saved; render(); syncClock(); }
  else openNew();
})();
