(function () {
  // mobile nav
  var t = document.querySelector('.nav-toggle'), n = document.getElementById('nav');
  if (t && n) {
    t.addEventListener('click', function () {
      var open = n.classList.toggle('open');
      t.setAttribute('aria-expanded', open);
    });
    n.addEventListener('click', function (e) { // close after jumping to a section
      if (e.target.closest('a') && n.classList.contains('open')) { n.classList.remove('open'); t.setAttribute('aria-expanded', false); }
    });
  }

  // light / dark toggle: follows the system until you pick one, then remembers it
  var tt = document.querySelector('.theme-toggle'), root = document.documentElement;
  function theme() { return root.getAttribute('data-theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); }
  function syncTheme() {
    var cur = theme();
    if (tt) tt.setAttribute('aria-label', cur === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', cur === 'dark' ? '#0c2a4a' : '#f8fafc');
  }
  if (tt) tt.addEventListener('click', function () {
    var next = theme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) {}
    syncTheme(); window.dispatchEvent(new Event('themechange'));
  });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () { syncTheme(); window.dispatchEvent(new Event('themechange')); });
  syncTheme();

  // project tag filter
  var f = document.querySelector('[data-filters]');
  if (f) f.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    f.querySelectorAll('button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
    var tag = b.dataset.tag;
    document.querySelectorAll('[data-grid] .card').forEach(function (c) {
      var tags = (c.dataset.tags || '').split(',');
      c.classList.toggle('hide', !!tag && tags.indexOf(tag) === -1);
    });
  });

  // click-to-load video embeds (YouTube / Google Drive): nothing third-party loads until played
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.video-play'); if (!btn) return;
    var v = btn.closest('.video[data-embed]'); if (!v) return;
    var i = document.createElement('iframe');
    i.src = v.dataset.embed;
    i.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    i.allowFullscreen = true; i.title = 'Demo video';
    v.replaceChild(i, btn);
  });

  // home: a robot that drives along the page as you scroll, with a waypoint per section
  var route = document.querySelector('.route-track');
  var stops = [].slice.call(document.querySelectorAll('[data-waypoint]'));
  if (route && stops.length) {
    var done = route.querySelector('.route-done'), bot = route.querySelector('.route-bot'), dots = [];
    stops.forEach(function (s) {
      var d = document.createElement('span'); d.className = 'wp'; d.title = s.dataset.waypoint;
      d.addEventListener('click', function () { s.scrollIntoView({ behavior: 'smooth' }); });
      route.appendChild(d); dots.push(d);
    });
    var marks = [];
    function layout() {
      var max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      marks = stops.map(function (s, i) {
        var p = Math.min(1, Math.max(0, (s.getBoundingClientRect().top + scrollY - 100) / max));
        dots[i].style.left = (p * 100) + '%'; return p;
      });
      update();
    }
    function update() {
      var max = Math.max(1, document.documentElement.scrollHeight - innerHeight), p = Math.min(1, Math.max(0, scrollY / max));
      done.style.width = (p * 100) + '%'; bot.style.left = (p * 100) + '%';
      dots.forEach(function (d, i) { d.classList.toggle('hit', marks[i] <= p + .002); });
    }
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', layout);
    addEventListener('load', layout);
    layout();
  }

  // home: highlight the nav item for the section in view
  var links = n ? [].slice.call(n.querySelectorAll('a[href*="#"]')) : [];
  if (document.body.classList.contains('home') && links.length && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) {
          if (a.hash === '#' + en.target.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    links.forEach(function (a) { var s = a.hash && document.getElementById(a.hash.slice(1)); if (s) io.observe(s); });
  }

  // CAD cursor and hover dimensions (mouse/trackpad only)
  if (window.matchMedia && matchMedia('(pointer:fine)').matches) {
    var MM = 25.4 / 96; // CSS px to mm
    var cad = document.createElement('div'); cad.className = 'cad'; cad.setAttribute('aria-hidden', 'true');
    cad.innerHTML = '<i class="h1"></i><i class="h2"></i><i class="v1"></i><i class="v2"></i><b></b><span></span>';
    document.body.appendChild(cad);
    var cadTxt = cad.querySelector('span'), pend = null;
    addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      pend = e;
      if (cadTxt._raf) return;
      cadTxt._raf = requestAnimationFrame(function () {
        cadTxt._raf = 0; var ev = pend;
        cad.style.transform = 'translate(' + ev.clientX + 'px,' + ev.clientY + 'px)';
        cadTxt.textContent = 'X ' + (ev.pageX * MM).toFixed(1) + '  Y ' + (ev.pageY * MM).toFixed(1) + ' mm';
        cad.classList.add('on');
      });
    }, { passive: true });
    document.addEventListener('pointerleave', function () { cad.classList.remove('on'); });
    document.documentElement.addEventListener('mouseleave', function () { cad.classList.remove('on'); });

    var dh = document.createElement('div'), dv = document.createElement('div');
    dh.className = 'dim dim-h'; dv.className = 'dim dim-v';
    dh.innerHTML = '<span></span>'; dv.innerHTML = '<span></span>';
    dh.setAttribute('aria-hidden', 'true'); dv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(dh); document.body.appendChild(dv);
    function measure(el) {
      var r = el.getBoundingClientRect(), x = r.left + scrollX, y = r.top + scrollY;
      dh.style.left = x + 'px'; dh.style.top = (y - 18) + 'px'; dh.style.width = r.width + 'px';
      dh.firstChild.textContent = (r.width * MM).toFixed(1);
      var room = innerWidth - r.right > 30;
      dv.style.display = room ? '' : 'none';
      dv.style.left = (r.right + scrollX + 8) + 'px'; dv.style.top = y + 'px'; dv.style.height = r.height + 'px';
      dv.firstChild.textContent = (r.height * MM).toFixed(1);
      dh.classList.add('on'); dv.classList.add('on');
    }
    document.querySelectorAll('.mission, .card, .layer, .cta-card, .proof').forEach(function (el) {
      el.addEventListener('mouseenter', function () { measure(el); });
      el.addEventListener('mouseleave', function () { dh.classList.remove('on'); dv.classList.remove('on'); });
    });
  }

  // image lightbox
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-lightbox]'); if (!a) return;
    e.preventDefault();
    var o = document.createElement('div'); o.className = 'lightbox';
    var im = document.createElement('img'); im.src = a.href; im.alt = (a.querySelector('img') || {}).alt || '';
    o.appendChild(im); document.body.appendChild(o);
    function close() { o.remove(); document.removeEventListener('keydown', k); }
    function k(ev) { if (ev.key === 'Escape') close(); }
    o.addEventListener('click', close); document.addEventListener('keydown', k);
  });
})();
