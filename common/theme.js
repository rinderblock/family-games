/* Family Games — theme choice: auto (follow iPad), light, dark. Load synchronously in <head>. */
(function () {
  var KEY = 'fg-theme', COLORS = { light: '#ffffff', dark: '#08090a' };
  var root = document.documentElement;
  function read() {
    try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; }
  }
  function apply(v) {
    if (v === 'light' || v === 'dark') root.setAttribute('data-theme', v); else root.removeAttribute('data-theme');
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      var m = metas[i];
      if (!m.hasAttribute('data-orig')) m.setAttribute('data-orig', m.getAttribute('content') || '');
      m.setAttribute('content', COLORS[v] || m.getAttribute('data-orig'));
      // an explicit choice must win over the media query on the meta
      if (COLORS[v]) { if (m.media) { m.setAttribute('data-media', m.media); m.removeAttribute('media'); } }
      else if (m.hasAttribute('data-media')) { m.setAttribute('media', m.getAttribute('data-media')); }
    }
    // with an explicit choice only one meta may remain effective: the first wins, so make later ones identical (done above)
  }
  function set(v) {
    try { if (v === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch (e) {}
    apply(v); sync();
  }
  var OPTS = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
  function mount(box) {
    if (box.getAttribute('data-ready')) return;
    box.setAttribute('data-ready', '1');
    box.className = (box.className + ' fg-theme').trim();
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'Appearance');
    OPTS.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn fg-opt'; b.setAttribute('role', 'radio');
      b.setAttribute('data-v', o[0]); b.textContent = o[1];
      b.addEventListener('click', function () { set(o[0]); });
      box.appendChild(b);
    });
    if (!box.hasAttribute('data-hint-off')) {
      var h = document.createElement('div'); h.className = 'fg-theme-hint hl-label';
      h.textContent = 'Auto follows your iPad';
      box.appendChild(h);
    }
  }
  function sync() {
    var v = read(), btns = document.querySelectorAll('.fg-theme .fg-opt');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-v') === v;
      btns[i].classList.toggle('on', on); btns[i].setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }
  function init() {
    var boxes = document.querySelectorAll('[data-theme-switch]');
    for (var i = 0; i < boxes.length; i++) mount(boxes[i]);
    sync();
  }
  window.FGTheme = { get: read, set: set, mount: init };
  apply(read());
  window.addEventListener('storage', function (e) { if (e.key === KEY) { apply(read()); sync(); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
