/* Live multi-robot scenes for the Experience section, one per role:
     auction  (LexxPluss)  robots bid their marginal route cost for each new task; lowest bid wins.
                           Telemetry flows peer to peer, the way a Zenoh pub-sub mesh does.
     swarm    (NewSpace)   fixed-wings and multicopters share airspace and avoid each other with
                           sampling-based Reciprocal Velocity Obstacles; your cursor is an intruder.
     sorting  (Unbox)      AMRs run a pick / drop / charge state machine on a chute grid, with a
                           predictive battery check before every new job.
   Each scene only runs while it is on screen, and draws one still frame under reduced motion. */
(function () {
  var W = 480, H = 300, TAU = Math.PI * 2;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace';
  var C = {}, mounted = [];

  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(n, d) { return (cs.getPropertyValue(n) || '').trim() || d; }
    C = { card: v('--card', '#121a23'), line: v('--line', '#1f2a36'), bg: v('--bg', '#0b0f14'), bg2: v('--bg2', '#10161d'),
          muted: v('--muted', '#8b9aab'), text: v('--text', '#e6edf3'), a: v('--accent', '#3fe0b0'), b: v('--accent2', '#5aa9ff'),
          w: v('--warn', '#ffb454'), red: '#ff6b7d', pur: '#c792ea', sky: '#7fd1ff', box: '#c9a06a' };
    C.pal = [C.a, C.b, C.w, C.pur, C.red, C.sky];
  }
  readColors();

  // ---------- helpers ----------
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function wrapAng(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function floor(ctx, cell) {
    ctx.fillStyle = C.card; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = C.line; ctx.globalAlpha = .5; ctx.lineWidth = 1; ctx.beginPath();
    for (var x = cell; x < W; x += cell) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); }
    for (var y = cell; y < H; y += cell) { ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  function label(ctx, txt, x, y, fg, bg, border) {
    ctx.font = '500 9px ' + MONO; var w = ctx.measureText(txt).width + 8;
    rr(ctx, x - w / 2, y - 7, w, 14, 4); ctx.fillStyle = bg; ctx.fill();
    if (border) { ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x, y + .5);
  }
  function amr(ctx, x, y, h, c, s) { // top view of a small wheeled robot
    s = s || 1; ctx.save(); ctx.translate(x, y); ctx.rotate(h); ctx.scale(s, s);
    ctx.fillStyle = C.text; ctx.globalAlpha = .55; ctx.fillRect(-6, -9, 9, 2.4); ctx.fillRect(-6, 6.6, 9, 2.4); ctx.globalAlpha = 1;
    rr(ctx, -9, -7, 18, 14, 4); ctx.fillStyle = c; ctx.fill();
    ctx.fillStyle = C.card; ctx.beginPath(); ctx.arc(4.5, 0, 2.6, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // ---------- scene: auction-based task allocation ----------
  function auction(api) {
    var VMAX = 64, robots = [], tasks = [], auctions = [], packets = [], bursts = [];
    var done = 0, nextTask = .4, nextId = 1;
    var home = [[70, 70], [410, 70], [240, 150], [70, 230], [410, 230]];
    home.forEach(function (p, i) { robots.push({ id: i, x: p[0], y: p[1], hx: p[0], hy: p[1], vx: 0, vy: 0, h: rnd(-3, 3), q: [], pub: rnd(0, 1) }); });

    function route(r, extra) { // length of the robot's queued route (plus an extra task if given)
      var x = r.x, y = r.y, L = 0;
      r.q.forEach(function (t) { L += Math.hypot(t.x - x, t.y - y); x = t.x; y = t.y; });
      if (extra) L += Math.hypot(extra.x - x, extra.y - y);
      return L;
    }
    function post(x, y) {
      if (tasks.length >= 8) return;
      var t = { id: nextId++, x: clamp(x, 18, W - 18), y: clamp(y, 18, H - 18), owner: null, age: 0 };
      tasks.push(t);
      // every robot bids its marginal cost: how much longer its route gets if it takes this task
      var bids = robots.map(function (r) { return { r: r, cost: (route(r, t) - route(r)) / 10 }; });
      var win = bids.reduce(function (a, b) { return b.cost < a.cost ? b : a; });
      auctions.push({ t: t, bids: bids, win: win, age: 0 });
    }
    function step(dt) {
      nextTask -= dt;
      if (nextTask <= 0) { nextTask = rnd(1.7, 2.8); if (tasks.length < 5) post(rnd(30, W - 30), rnd(30, H - 30)); }
      auctions.forEach(function (a) { a.age += dt; if (a.age >= 1.25 && !a.t.owner) { a.t.owner = a.win.r; a.win.r.q.push(a.t); } });
      auctions = auctions.filter(function (a) { return a.age < 1.7; });
      tasks.forEach(function (t) { t.age += dt; });
      robots.forEach(function (r) {
        var vx = 0, vy = 0, dx, dy, d;
        if (r.q.length) {
          var t = r.q[0]; dx = t.x - r.x; dy = t.y - r.y; d = Math.hypot(dx, dy);
          if (d < 6) {
            r.q.shift(); tasks.splice(tasks.indexOf(t), 1);
            bursts.push({ x: t.x, y: t.y, c: C.pal[r.id], t: 0 }); api.stat(++done);
          } else { var sp = Math.min(VMAX, d * 2.4); vx = dx / d * sp; vy = dy / d * sp; }
        } else {
          dx = r.hx - r.x; dy = r.hy - r.y; d = Math.hypot(dx, dy);
          if (d > 30) { vx = dx / d * 22; vy = dy / d * 22; }
        }
        robots.forEach(function (o) { // keep a little personal space, sliding to one side
          if (o === r) return; var rx = r.x - o.x, ry = r.y - o.y, dd = Math.hypot(rx, ry) || 1;
          if (dd < 34) { var k = (34 - dd) / 34 * VMAX * 1.6; vx += (rx - ry * .5) / dd * k; vy += (ry + rx * .5) / dd * k; }
        });
        r.vx += (vx - r.vx) * Math.min(1, dt * 5); r.vy += (vy - r.vy) * Math.min(1, dt * 5);
        r.x = clamp(r.x + r.vx * dt, 12, W - 12); r.y = clamp(r.y + r.vy * dt, 12, H - 12);
        if (Math.hypot(r.vx, r.vy) > 5) r.h += wrapAng(Math.atan2(r.vy, r.vx) - r.h) * Math.min(1, dt * 8);
        r.pub -= dt; // publish telemetry to every peer in range
        if (r.pub <= 0) {
          r.pub = rnd(.8, 1.2);
          robots.forEach(function (o) { if (o !== r && Math.hypot(o.x - r.x, o.y - r.y) < 240) packets.push({ a: r, b: o, t: 0 }); });
        }
      });
      packets.forEach(function (p) { p.t += dt * 1.7; }); packets = packets.filter(function (p) { return p.t < 1; });
      bursts.forEach(function (b) { b.t += dt; }); bursts = bursts.filter(function (b) { return b.t < .7; });
    }
    function draw(ctx) {
      floor(ctx, 30);
      packets.forEach(function (p) {
        ctx.globalAlpha = .55 * (1 - p.t * .5); ctx.fillStyle = C.pal[p.a.id];
        ctx.beginPath(); ctx.arc(p.a.x + (p.b.x - p.a.x) * p.t, p.a.y + (p.b.y - p.a.y) * p.t, 1.7, 0, TAU); ctx.fill();
      });
      ctx.globalAlpha = 1;
      robots.forEach(function (r) { // committed routes
        if (!r.q.length) return;
        ctx.strokeStyle = C.pal[r.id]; ctx.globalAlpha = .4; ctx.lineWidth = 1.5; ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.moveTo(r.x, r.y); r.q.forEach(function (t) { ctx.lineTo(t.x, t.y); }); ctx.stroke();
      });
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      auctions.forEach(function (a) {
        var t = a.t, decided = a.age > .6;
        if (!decided) { ctx.strokeStyle = C.text; ctx.globalAlpha = .35; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(t.x, t.y, 12 + (a.age * 40) % 26, 0, TAU); ctx.stroke(); }
        a.bids.forEach(function (b) {
          var r = b.r, g = clamp((a.age - r.id * .06) / .4, 0, 1); if (g <= 0) return;
          var win = b === a.win;
          var alpha = !decided ? 1 : win ? clamp(1 - (a.age - 1.25) / .45, 0, 1) : clamp(1 - (a.age - .6) / .4, 0, 1);
          if (alpha <= 0) return;
          var ex = r.x + (t.x - r.x) * g, ey = r.y + (t.y - r.y) * g;
          ctx.globalAlpha = alpha * (win && decided ? .95 : .6); ctx.strokeStyle = C.pal[r.id];
          ctx.lineWidth = win && decided ? 2 : 1; ctx.setLineDash(win && decided ? [] : [3, 3]);
          ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]);
          if (g >= 1) {
            var mx = r.x + (t.x - r.x) * .42, my = r.y + (t.y - r.y) * .42;
            ctx.globalAlpha = alpha;
            if (win && decided) label(ctx, b.cost.toFixed(1) + ' ✓ win', mx, my, C.card, C.pal[r.id]);
            else label(ctx, b.cost.toFixed(1), mx, my, C.pal[r.id], C.card, C.pal[r.id]);
          }
        });
        ctx.globalAlpha = 1;
      });
      tasks.forEach(function (t) {
        var c = t.owner ? C.pal[t.owner.id] : C.text, s = 7 * Math.min(1, t.age * 4);
        ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = c; ctx.globalAlpha = t.owner ? .25 : .12; ctx.fillRect(-s, -s, s * 2, s * 2);
        ctx.globalAlpha = 1; ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.strokeRect(-s, -s, s * 2, s * 2); ctx.restore();
        ctx.font = '500 8px ' + MONO; ctx.fillStyle = C.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('T' + t.id, t.x, t.y - 16);
      });
      bursts.forEach(function (b) {
        ctx.globalAlpha = 1 - b.t / .7; ctx.strokeStyle = b.c; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, 6 + b.t * 34, 0, TAU); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      robots.forEach(function (r) { amr(ctx, r.x, r.y, r.h, C.pal[r.id]); });
    }
    return { step: step, draw: draw, click: function (p) { post(p.x, p.y); } };
  }

  // ---------- scene: heterogeneous swarm with RVO ----------
  function swarm(api) {
    var agents = [], fx = [], drops = 0, intr = null, last = null, contours = null;
    var orbits = [{ cx: 150, cy: 115, r: 72, dir: 1 }, { cx: 330, cy: 185, r: 78, dir: -1 }, { cx: 240, cy: 150, r: 118, dir: 1 }];
    orbits.forEach(function (o, i) {
      var a = rnd(0, TAU);
      agents.push({ fw: true, id: i, x: o.cx + Math.cos(a) * o.r, y: o.cy + Math.sin(a) * o.r, h: a + o.dir * Math.PI / 2, s: 44,
                    vx: 0, vy: 0, r: 10, vmin: 34, vmax: 56, orbit: o, trail: [], think: 0, want: null });
    });
    for (var i = 0; i < 4; i++) agents.push({ fw: false, id: 3 + i, x: rnd(40, W - 40), y: rnd(40, H - 40), h: 0, vx: 0, vy: 0, r: 8,
                    vmax: 46, wp: null, hover: 0, trail: [], think: 0, want: null, spin: 0 });
    agents.forEach(function (a) { a.vx = Math.cos(a.h) * (a.s || 0); a.vy = Math.sin(a.h) * (a.s || 0); });

    function height(x, y) { // procedural terrain for the topo background
      function g(cx, cy, s, k) { var dx = x - cx, dy = y - cy; return k * Math.exp(-(dx * dx + dy * dy) / (2 * s * s)); }
      return g(110, 90, 70, 1) + g(370, 215, 85, .95) + g(270, 55, 48, .55) + g(70, 255, 60, .5) + .07 * Math.sin(x / 37) * Math.cos(y / 29);
    }
    function buildContours() { // marching squares, cached as one Path2D
      if (!window.Path2D) return null;
      var S = 6, nx = Math.ceil(W / S) + 1, ny = Math.ceil(H / S) + 1, hv = [], p = new Path2D();
      for (var j = 0; j < ny; j++) { hv[j] = []; for (var i = 0; i < nx; i++) hv[j][i] = height(i * S, j * S); }
      for (var L = .12; L < 1.1; L += .12) {
        for (j = 0; j < ny - 1; j++) for (i = 0; i < nx - 1; i++) {
          var a = hv[j][i], b = hv[j][i + 1], c = hv[j + 1][i + 1], d = hv[j + 1][i], pts = [];
          function e(v1, v2, x1, y1, x2, y2) { if ((v1 < L) !== (v2 < L)) { var t = (L - v1) / (v2 - v1); pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]); } }
          var x0 = i * S, y0 = j * S;
          e(a, b, x0, y0, x0 + S, y0); e(b, c, x0 + S, y0, x0 + S, y0 + S); e(c, d, x0 + S, y0 + S, x0, y0 + S); e(d, a, x0, y0 + S, x0, y0);
          for (var k = 0; k + 1 < pts.length; k += 2) { p.moveTo(pts[k][0], pts[k][1]); p.lineTo(pts[k + 1][0], pts[k + 1][1]); }
        }
      }
      return p;
    }
    contours = buildContours();

    function ttc(px, py, vx, vy, r) { // time until relative velocity v brings us within r of offset p
      var c = px * px + py * py - r * r, b = px * vx + py * vy;
      if (c < 0) return b > 0 ? 0 : Infinity;
      var a = vx * vx + vy * vy; if (a < 1e-6 || b <= 0) return Infinity;
      var disc = b * b - a * c; if (disc < 0) return Infinity;
      return (b - Math.sqrt(disc)) / a;
    }
    function prefVel(a) {
      if (a.fw) { // fly the loiter orbit: tangent plus a correction toward the circle
        var o = a.orbit, dx = a.x - o.cx, dy = a.y - o.cy, d = Math.hypot(dx, dy) || 1;
        var tx = -dy / d * o.dir, ty = dx / d * o.dir, k = clamp((d - o.r) / 40, -1, 1);
        var vx = tx - dx / d * k, vy = ty - dy / d * k, n = Math.hypot(vx, vy); return [vx / n * 46, vy / n * 46];
      }
      if (!a.wp) a.wp = [rnd(30, W - 30), rnd(30, H - 30)];
      var ex = a.wp[0] - a.x, ey = a.wp[1] - a.y, dd = Math.hypot(ex, ey);
      if (dd < 5 || a.hover > 0) return [0, 0];
      var sp = Math.min(a.vmax, dd * 1.4); return [ex / dd * sp, ey / dd * sp];
    }
    function choose(a, pref) { // sampling-based RVO: minimise deviation from preferred velocity + collision penalty
      var cands = [], best = pref, bestCost = Infinity, i;
      if (a.fw) {
        [-.9, -.6, -.35, -.15, 0, .15, .35, .6, .9].forEach(function (dh) {
          [a.vmin, (a.vmin + a.vmax) / 2, a.vmax].forEach(function (s) { cands.push([Math.cos(a.h + dh) * s, Math.sin(a.h + dh) * s]); });
        });
      } else {
        cands.push(pref, [0, 0], [a.vx, a.vy]);
        for (i = 0; i < 44; i++) { var an = rnd(0, TAU), s = Math.sqrt(Math.random()) * a.vmax; cands.push([Math.cos(an) * s, Math.sin(an) * s]); }
      }
      cands.forEach(function (v) {
        var tc = Infinity;
        agents.forEach(function (b) {
          if (b === a) return; // reciprocal: each agent takes half the avoidance, so test 2v - v_current
          tc = Math.min(tc, ttc(b.x - a.x, b.y - a.y, 2 * v[0] - a.vx - b.vx, 2 * v[1] - a.vy - b.vy, a.r + b.r + 6));
        });
        if (intr) tc = Math.min(tc, ttc(intr.x - a.x, intr.y - a.y, v[0] - intr.vx, v[1] - intr.vy, a.r + intr.r + 8)); // intruder doesn't cooperate
        var fx2 = a.x + v[0] * 1.1, fy2 = a.y + v[1] * 1.1;
        var cost = (tc < 3 ? 80 / Math.max(tc, .04) : 0) + Math.hypot(v[0] - pref[0], v[1] - pref[1]) +
                   (fx2 < 10 || fx2 > W - 10 || fy2 < 10 || fy2 > H - 10 ? 150 : 0);
        if (cost < bestCost) { bestCost = cost; best = v; }
      });
      return best;
    }
    function step(dt) {
      agents.forEach(function (a) {
        var pref = prefVel(a);
        a.think -= dt; if (a.think <= 0 || !a.want) { a.want = choose(a, pref); a.think = .07; }
        if (a.fw) {
          var hd = Math.atan2(a.want[1], a.want[0]), sd = clamp(Math.hypot(a.want[0], a.want[1]), a.vmin, a.vmax);
          a.h = wrapAng(a.h + clamp(wrapAng(hd - a.h), -1.9 * dt, 1.9 * dt)); a.s += (sd - a.s) * Math.min(1, dt * 1.5);
          a.vx = Math.cos(a.h) * a.s; a.vy = Math.sin(a.h) * a.s;
        } else {
          a.vx += (a.want[0] - a.vx) * Math.min(1, dt * 4); a.vy += (a.want[1] - a.vy) * Math.min(1, dt * 4);
          if (Math.hypot(a.vx, a.vy) > 6) a.h += wrapAng(Math.atan2(a.vy, a.vx) - a.h) * Math.min(1, dt * 4);
          a.spin += dt * 30;
          if (a.hover > 0) { a.hover -= dt; if (a.hover <= 0) a.wp = null; }
          else if (a.wp && Math.hypot(a.wp[0] - a.x, a.wp[1] - a.y) < 6) {
            a.hover = 1;
            if (Math.random() < .6) { fx.push({ x: a.x, y: a.y, t: 0, c: C.pal[a.id % 6] }); api.stat(++drops); }
          }
        }
        a.x = clamp(a.x + a.vx * dt, 4, W - 4); a.y = clamp(a.y + a.vy * dt, 4, H - 4);
        a.trail.push(a.x, a.y); if (a.trail.length > (a.fw ? 70 : 30)) a.trail.splice(0, 2);
      });
      fx.forEach(function (f) { f.t += dt; }); fx = fx.filter(function (f) { return f.t < 1.1; });
      if (intr) { intr.vx *= Math.pow(.02, dt); intr.vy *= Math.pow(.02, dt); }
    }
    function draw(ctx) {
      ctx.fillStyle = C.card; ctx.fillRect(0, 0, W, H);
      if (contours) { ctx.strokeStyle = C.muted; ctx.globalAlpha = .16; ctx.lineWidth = 1; ctx.stroke(contours); ctx.globalAlpha = 1; }
      var i, j, a, b;
      ctx.setLineDash([2, 5]); ctx.lineWidth = 1; // LCM mesh links between agents in radio range
      for (i = 0; i < agents.length; i++) for (j = i + 1; j < agents.length; j++) {
        a = agents[i]; b = agents[j]; var d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 150) { ctx.globalAlpha = .4 * (1 - d / 150); ctx.strokeStyle = C.muted; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      agents.forEach(function (a) { // contrails / flight trails
        var c = C.pal[a.id % 6]; ctx.strokeStyle = c; ctx.lineWidth = a.fw ? 1.6 : 1.2;
        for (var k = 2; k < a.trail.length; k += 2) {
          ctx.globalAlpha = k / a.trail.length * (a.fw ? .45 : .3);
          ctx.beginPath(); ctx.moveTo(a.trail[k - 2], a.trail[k - 1]); ctx.lineTo(a.trail[k], a.trail[k + 1]); ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;
      // velocity-obstacle cones for live conflicts (what each agent is steering around)
      function cone(a, ox, oy, r, c) {
        var dx = ox - a.x, dy = oy - a.y, d = Math.hypot(dx, dy); if (d <= r) return;
        var base = Math.atan2(dy, dx), half = Math.asin(r / d), L = Math.min(90, d + 30);
        ctx.fillStyle = c; ctx.globalAlpha = .1; ctx.beginPath(); ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + Math.cos(base - half) * L, a.y + Math.sin(base - half) * L);
        ctx.lineTo(a.x + Math.cos(base + half) * L, a.y + Math.sin(base + half) * L); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = .9; ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + a.vx * .55, a.y + a.vy * .55); ctx.stroke(); ctx.globalAlpha = 1;
      }
      agents.forEach(function (a) {
        var c = C.pal[a.id % 6];
        agents.forEach(function (b) {
          if (b === a) return;
          var t = ttc(b.x - a.x, b.y - a.y, a.vx - b.vx, a.vy - b.vy, a.r + b.r + 14);
          if (t < 1.6 && Math.hypot(b.x - a.x, b.y - a.y) < 110) cone(a, b.x, b.y, a.r + b.r + 6, c);
        });
        if (intr && Math.hypot(intr.x - a.x, intr.y - a.y) < 120) cone(a, intr.x, intr.y, a.r + intr.r + 8, c);
      });
      fx.forEach(function (f) { // payload drop: box falls, impact ring
        var k = f.t / 1.1, s = 4 * (1 - k);
        ctx.globalAlpha = 1 - k; ctx.fillStyle = C.box; ctx.fillRect(f.x - s, f.y - s + k * 6, s * 2, s * 2);
        ctx.strokeStyle = f.c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(f.x, f.y + 6, 4 + k * 22, 0, TAU); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      agents.forEach(function (a) {
        var c = C.pal[a.id % 6]; ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.h); ctx.fillStyle = c; ctx.strokeStyle = c;
        if (a.fw) { // fixed-wing silhouette
          ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(3, -2); ctx.lineTo(-1, -11); ctx.lineTo(-4, -11); ctx.lineTo(-3, -2); ctx.lineTo(-8, -2);
          ctx.lineTo(-10, -6); ctx.lineTo(-12, -6); ctx.lineTo(-11, 0); ctx.lineTo(-12, 6); ctx.lineTo(-10, 6); ctx.lineTo(-8, 2);
          ctx.lineTo(-3, 2); ctx.lineTo(-4, 11); ctx.lineTo(-1, 11); ctx.lineTo(3, 2); ctx.closePath(); ctx.fill();
        } else { // quad-rotor
          ctx.lineWidth = 1.6; ctx.beginPath();
          for (var q = 0; q < 4; q++) { var an = Math.PI / 4 + q * Math.PI / 2; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(an) * 7, Math.sin(an) * 7); }
          ctx.stroke(); ctx.lineWidth = 1.2;
          for (q = 0; q < 4; q++) {
            var an2 = Math.PI / 4 + q * Math.PI / 2, rx = Math.cos(an2) * 7, ry = Math.sin(an2) * 7;
            ctx.beginPath(); ctx.arc(rx, ry, 3.6, a.spin + q, a.spin + q + 4.2); ctx.stroke();
          }
          ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
          if (a.hover > 0) { ctx.globalAlpha = .5; ctx.beginPath(); ctx.arc(0, 0, 13 + Math.sin(a.hover * 12) * 1.5, 0, TAU); ctx.stroke(); }
        }
        ctx.restore();
      });
      if (intr) {
        ctx.strokeStyle = C.red; ctx.fillStyle = C.red; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(intr.x, intr.y, intr.r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(intr.x, intr.y, 2.5, 0, TAU); ctx.fill();
        label(ctx, 'intruder', intr.x, intr.y - intr.r - 10, C.red, C.card, C.red);
      }
    }
    return {
      step: step, draw: draw,
      move: function (p) {
        var now = performance.now();
        if (intr && last) { var dt = Math.max(.016, (now - last) / 1000); intr.vx = intr.vx * .6 + (p.x - intr.x) / dt * .4; intr.vy = intr.vy * .6 + (p.y - intr.y) / dt * .4; intr.x = p.x; intr.y = p.y; }
        else intr = { x: p.x, y: p.y, vx: 0, vy: 0, r: 12 };
        intr.vx = clamp(intr.vx, -120, 120); intr.vy = clamp(intr.vy, -120, 120); last = now;
      },
      leave: function () { intr = null; last = null; },
      click: function (p) { this.move(p); }
    };
  }

  // ---------- scene: AMR sorting floor ----------
  function sorting(api) {
    var CELL = 30, COLS = 16, ROWS = 10, SPEED = 82, DRAIN = .6, CHARGE = 16;
    var DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var block = {}, occ = {}, chutes = [], inducts = [], docks = [], robots = [], sorted = 0, time = 0, hover = null;
    var codes = ['BLR', 'BOM', 'DEL', 'MAA', 'HYD', 'PNQ', 'CCU', 'AMD', 'JAI', 'LKO', 'GOI', 'COK', 'NAG', 'IXC', 'VNS'];
    function key(c, r) { return c + ',' + r; }
    function px(c) { return c * CELL + CELL / 2; }
    [4, 6, 8, 10, 12].forEach(function (c) { [2, 4, 6].forEach(function (r) { chutes.push({ c: c, r: r, code: codes[chutes.length], flash: 0 }); block[key(c, r)] = 1; }); });
    [2, 5, 8].forEach(function (r) { inducts.push({ c: 0, r: r, load: [1, r], claims: 0 }); block[key(0, r)] = 1; });
    [2, 5, 8].forEach(function (r) { docks.push({ c: 15, r: r, by: null }); });
    var NAMES = { IDLE: 'idle', TO_INDUCT: 'to induction', LOADING: 'loading', TO_CHUTE: 'to chute', DROPPING: 'dropping',
                  TO_DOCK: 'to charger', CHARGING: 'charging', WAIT_DOCK: 'waiting for a charger' };
    [[3, 1], [3, 8], [9, 1], [9, 9], [13, 3], [13, 7]].forEach(function (p, i) {
      robots.push({ id: i, c: p[0], r: p[1], x: px(p[0]), y: px(p[1]), h: 0, path: [], next: null, goal: null, state: 'IDLE', t: 0,
                    battery: [88, 46, 71, 34, 95, 58][i], parcel: null, wait: 0, stuck: 0, dock: null, induct: null, chute: null, dir: [1, 0] });
      occ[key(p[0], p[1])] = i;
    });

    function manh(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]); }
    function inside(c, r) { return c >= 0 && r >= 0 && c < COLS && r < ROWS && !block[key(c, r)]; }
    function bfs(rb, goal, avoid) {
      var sk = key(rb.c, rb.r), gk = key(goal[0], goal[1]), prev = {}, q = [[rb.c, rb.r]], h = 0;
      prev[sk] = sk;
      while (h < q.length) {
        var cur = q[h++]; if (cur[0] === goal[0] && cur[1] === goal[1]) break;
        for (var i = 0; i < 4; i++) {
          var n = [cur[0] + DIRS[i][0], cur[1] + DIRS[i][1]], k = key(n[0], n[1]);
          if (prev[k] !== undefined || !inside(n[0], n[1])) continue;
          if (avoid && occ[k] !== undefined && occ[k] !== rb.id && k !== gk) continue;
          prev[k] = key(cur[0], cur[1]); q.push(n);
        }
      }
      if (prev[gk] === undefined) return null;
      var path = [], k2 = gk;
      while (k2 !== sk) { path.unshift(k2.split(',').map(Number)); k2 = prev[k2]; }
      return path;
    }
    function go(rb, goal, state) { rb.goal = goal; rb.state = state; rb.path = bfs(rb, goal, false) || []; rb.wait = 0; rb.stuck = 0; }
    function need(rb) { // predictive check: energy for the next whole job (worst-case chute) plus the trip to a charger, with margin
      var toInd = Math.min.apply(null, inducts.map(function (i) { return manh([rb.c, rb.r], i.load); }));
      return (toInd + 14 + 12) * DRAIN * 1.3 + 10;
    }
    function decide(rb) {
      if (rb.battery < need(rb)) {
        var free = docks.filter(function (d) { return !d.by; }).sort(function (a, b) { return manh([rb.c, rb.r], [a.c, a.r]) - manh([rb.c, rb.r], [b.c, b.r]); })[0];
        if (free) { free.by = rb; rb.dock = free; go(rb, [free.c, free.r], 'TO_DOCK'); return; }
        rb.state = 'WAIT_DOCK'; rb.t = .5; return; // never start a job it can't finish
      }
      var ind = inducts.slice().sort(function (a, b) { return (manh([rb.c, rb.r], a.load) + a.claims * 7) - (manh([rb.c, rb.r], b.load) + b.claims * 7); })[0];
      ind.claims++; rb.induct = ind; go(rb, ind.load, 'TO_INDUCT');
    }
    function arrive(rb) {
      if (rb.goal && (rb.c !== rb.goal[0] || rb.r !== rb.goal[1])) { rb.path = bfs(rb, rb.goal, true) || []; return; } // sidestepped: replan
      if (rb.state === 'TO_INDUCT') { rb.state = 'LOADING'; rb.t = .55; rb.h = Math.PI; }
      else if (rb.state === 'TO_CHUTE') { rb.state = 'DROPPING'; rb.t = .55; }
      else if (rb.state === 'TO_DOCK') { rb.state = 'CHARGING'; }
      else if (rb.state === 'IDLE') decide(rb);
    }
    function pickChute(rb) {
      var ch = chutes[Math.floor(Math.random() * chutes.length)], best = null, bd = 1e9;
      DIRS.forEach(function (d) {
        var c = ch.c + d[0], r = ch.r + d[1];
        if (!inside(c, r) || docks.some(function (k) { return k.c === c && k.r === r; })) return;
        var dd = manh([rb.c, rb.r], [c, r]) + (occ[key(c, r)] !== undefined ? 4 : 0);
        if (dd < bd) { bd = dd; best = [c, r]; }
      });
      rb.chute = ch; rb.dir = [ch.c - best[0], ch.r - best[1]]; go(rb, best, 'TO_CHUTE');
    }
    function stepRobot(rb, dt) {
      if (rb.next) { // driving between cells
        var tx = px(rb.next[0]), ty = px(rb.next[1]), dx = tx - rb.x, dy = ty - rb.y, d = Math.hypot(dx, dy), s = SPEED * dt;
        if (Math.abs(dx) + Math.abs(dy) > .5) rb.h += wrapAng(Math.atan2(dy, dx) - rb.h) * Math.min(1, dt * 14);
        if (d <= s) {
          rb.x = tx; rb.y = ty; delete occ[key(rb.c, rb.r)]; rb.c = rb.next[0]; rb.r = rb.next[1]; rb.next = null;
          rb.path.shift(); rb.battery = Math.max(2, rb.battery - DRAIN);
        } else { rb.x += dx / d * s; rb.y += dy / d * s; }
        return;
      }
      if (rb.state === 'LOADING' || rb.state === 'DROPPING' || rb.state === 'WAIT_DOCK') {
        rb.t -= dt;
        if (rb.t > 0) return;
        if (rb.state === 'LOADING') { rb.induct.claims--; rb.parcel = true; pickChute(rb); }
        else if (rb.state === 'DROPPING') { rb.parcel = null; rb.chute.flash = 1; api.stat(++sorted); rb.state = 'IDLE'; decide(rb); }
        else { rb.state = 'IDLE'; decide(rb); }
        return;
      }
      if (rb.state === 'CHARGING') {
        rb.battery = Math.min(100, rb.battery + CHARGE * dt);
        if (rb.battery >= 98) { rb.dock.by = null; rb.dock = null; rb.state = 'IDLE'; decide(rb); }
        return;
      }
      if (rb.path.length) {
        var n = rb.path[0], k = key(n[0], n[1]);
        if (occ[k] === undefined) { occ[k] = rb.id; rb.next = n; rb.wait = 0; rb.stuck = 0; return; }
        rb.wait += dt; rb.stuck += dt;
        if (rb.wait > .45) { var p = bfs(rb, rb.goal, true); if (p && p.length) rb.path = p; rb.wait = 0; }
        if (rb.stuck > 2.2) { // still boxed in: sidestep to any free neighbour, then replan from there
          var opts = DIRS.map(function (d) { return [rb.c + d[0], rb.r + d[1]]; }).filter(function (c) { return inside(c[0], c[1]) && occ[key(c[0], c[1])] === undefined; });
          if (opts.length) rb.path = [opts[Math.floor(Math.random() * opts.length)]];
          rb.stuck = 0;
        }
        return;
      }
      arrive(rb);
    }
    function step(dt) {
      time += dt;
      robots.forEach(function (rb) { stepRobot(rb, dt); });
      chutes.forEach(function (c) { c.flash = Math.max(0, c.flash - dt * 1.6); });
    }
    function bolt(ctx, x, y, s, c) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x + 1 * s, y - 6 * s); ctx.lineTo(x - 3.5 * s, y + 1 * s); ctx.lineTo(x - .3 * s, y + 1 * s);
      ctx.lineTo(x - 1 * s, y + 6 * s); ctx.lineTo(x + 3.5 * s, y - 1 * s); ctx.lineTo(x + .3 * s, y - 1 * s); ctx.closePath(); ctx.fill();
    }
    function draw(ctx) {
      floor(ctx, CELL);
      chutes.forEach(function (ch) {
        var x = ch.c * CELL, y = ch.r * CELL;
        rr(ctx, x + 3, y + 3, 24, 24, 4); ctx.fillStyle = C.bg; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.stroke();
        if (ch.flash > 0) { ctx.globalAlpha = ch.flash * .55; ctx.fillStyle = C.a; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.font = '500 7px ' + MONO; ctx.fillStyle = C.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(ch.code, x + 15, y + 15.5);
      });
      inducts.forEach(function (ind) {
        var x = 2, y = ind.r * CELL + 3; rr(ctx, x, y, 26, 24, 4); ctx.fillStyle = C.bg2; ctx.fill(); ctx.strokeStyle = C.line; ctx.stroke();
        ctx.save(); rr(ctx, x, y, 26, 24, 4); ctx.clip(); ctx.strokeStyle = C.line; ctx.lineWidth = 2;
        for (var k = -1; k < 5; k++) { var yy = y + ((k * 7 + time * 18) % 28); ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + 26, yy); ctx.stroke(); }
        ctx.restore(); ctx.fillStyle = C.box; ctx.fillRect(x + 9, y + 8, 8, 8);
      });
      docks.forEach(function (dk) {
        var x = dk.c * CELL, y = dk.r * CELL, on = dk.by && dk.by.state === 'CHARGING';
        ctx.setLineDash([3, 3]); ctx.strokeStyle = on ? C.a : C.muted; ctx.globalAlpha = on ? .9 : .5; ctx.lineWidth = 1;
        rr(ctx, x + 2.5, y + 2.5, 25, 25, 5); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        if (!dk.by) bolt(ctx, x + 15, y + 15, 1, C.muted);
      });
      robots.forEach(function (rb) { // remaining route
        if (!rb.path.length) return;
        ctx.strokeStyle = C.pal[rb.id]; ctx.globalAlpha = .3; ctx.lineWidth = 1.5; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(rb.x, rb.y);
        rb.path.forEach(function (p) { ctx.lineTo(px(p[0]), px(p[1])); }); ctx.stroke();
      });
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      robots.forEach(function (rb) {
        var c = C.pal[rb.id];
        ctx.save(); ctx.translate(rb.x, rb.y); ctx.rotate(rb.h);
        rr(ctx, -10, -10, 20, 20, 5); ctx.fillStyle = c; ctx.fill();
        rr(ctx, -6.5, -6.5, 13, 13, 2.5); ctx.fillStyle = C.card; ctx.globalAlpha = .35; ctx.fill(); ctx.globalAlpha = 1;
        ctx.fillStyle = C.card; ctx.beginPath(); ctx.arc(8, 0, 1.6, 0, TAU); ctx.fill();
        ctx.restore();
        if (rb.parcel) {
          var k = rb.state === 'DROPPING' ? 1 - rb.t / .55 : 0, s = 4.5 * (1 - k * .8);
          ctx.fillStyle = C.box; ctx.fillRect(rb.x + rb.dir[0] * k * 17 - s, rb.y + rb.dir[1] * k * 17 - s, s * 2, s * 2);
        }
        var bw = 18, b = rb.battery / 100, bc = rb.battery > 50 ? C.a : rb.battery > 25 ? C.w : C.red;
        ctx.fillStyle = C.bg; ctx.fillRect(rb.x - bw / 2, rb.y - 15, bw, 3.5);
        ctx.fillStyle = bc; ctx.fillRect(rb.x - bw / 2, rb.y - 15, bw * b, 3.5);
        if (rb.state === 'CHARGING' && Math.floor(time * 3) % 2) bolt(ctx, rb.x + 13, rb.y - 13.5, .55, C.a);
      });
      if (hover) {
        var rb2 = robots.filter(function (r) { return Math.hypot(r.x - hover.x, r.y - hover.y) < 16; })[0];
        if (rb2) {
          var txt = 'R' + (rb2.id + 1) + ' · ' + NAMES[rb2.state] + (rb2.state === 'TO_CHUTE' ? ' ' + rb2.chute.code : '') + ' · ' + Math.round(rb2.battery) + '%';
          var ly = rb2.y > 40 ? rb2.y - 28 : rb2.y + 26;
          ctx.font = '500 9px ' + MONO; var lw = ctx.measureText(txt).width + 8;
          label(ctx, txt, clamp(rb2.x, lw / 2 + 4, W - lw / 2 - 4), ly, C.text, C.bg, C.pal[rb2.id]);
        }
      }
    }
    return {
      step: step, draw: draw,
      move: function (p) { hover = p; }, leave: function () { hover = null; },
      click: function (p) {
        var rb = robots.filter(function (r) { return Math.hypot(r.x - p.x, r.y - p.y) < 18; })[0];
        if (rb && rb.state !== 'CHARGING' && rb.state !== 'TO_DOCK') rb.battery = Math.min(rb.battery, 30);
        hover = p;
      }
    };
  }

  // ---------- mounting ----------
  var FACTORIES = { auction: auction, swarm: swarm, sorting: sorting };
  function mount(el) {
    var make = FACTORIES[el.getAttribute('data-scene')], cv = el.querySelector('canvas'), ctx = cv && cv.getContext && cv.getContext('2d');
    if (!make || !ctx) return;
    var statEl = el.querySelector('[data-stat]');
    var sim = make({ stat: function (v) { if (statEl) statEl.textContent = v; } });
    var raf = 0, t0 = 0, visible = false;
    function size() {
      var w = el.clientWidth; if (!w) return false;
      var d = Math.min(window.devicePixelRatio || 1, 2), cw = Math.round(w * d), ch = Math.round(w * H / W * d);
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
      return true;
    }
    function paint() { if (!size()) return; var s = cv.width / W; ctx.setTransform(s, 0, 0, s, 0, 0); ctx.globalAlpha = 1; sim.draw(ctx); }
    function frame(ts) {
      raf = 0; if (!visible || !el.clientWidth) return;
      var dt = Math.min(.05, (ts - t0) / 1000 || .016); t0 = ts;
      sim.step(dt); paint(); raf = requestAnimationFrame(frame);
    }
    function start() { if (!raf && visible && !reduce) { t0 = performance.now(); raf = requestAnimationFrame(frame); } }
    function settle(sec) { for (var i = 0; i < sec * 30; i++) sim.step(1 / 30); paint(); }
    function pos(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
    cv.style.touchAction = 'pan-y';
    cv.addEventListener('pointermove', function (e) { if (sim.move) sim.move(pos(e)); });
    cv.addEventListener('pointerleave', function () { if (sim.leave) sim.leave(); if (reduce) paint(); });
    cv.addEventListener('click', function (e) { if (sim.click) sim.click(pos(e)); if (reduce) settle(2.5); });
    mounted.push({ paint: paint, wake: function () { if (reduce) paint(); else start(); } });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { visible = en[0].isIntersecting; start(); }, { rootMargin: '80px' }).observe(el);
    else { visible = true; }
    if (reduce) settle(6); else { settle(.6); start(); }
  }
  document.querySelectorAll('.scene[data-scene]').forEach(mount);
  window.addEventListener('resize', function () { mounted.forEach(function (m) { m.wake(); m.paint(); }); });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () { readColors(); mounted.forEach(function (m) { m.paint(); }); });
})();
