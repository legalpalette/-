(function () {
  'use strict';

  /* true: 同じタブ（セッション）では初回のみ再生。false: 毎回再生。
     ※ index.html の <head> 内インラインスクリプトも同じキー 'openingPlayed' を見ています */
  var PLAY_ONCE_PER_SESSION = true;

  var TAU = Math.PI * 2;
  var PALETTE = ['#00B4D8', '#2B59C3', '#E63973', '#FFB703', '#2A9D8F', '#8338EC'];
  var TL = { splashStart: 0.3, splashEnd: 1.9, logoStart: 1.9, logoEnd: 2.7, slideStart: 2.7, end: 3.4 };
  var SETTLE = 0.62;
  var SKIP_SLIDE = 0.45;

  var root = document.documentElement;
  var overlay = document.getElementById('opening');
  var canvas = document.getElementById('opening-canvas');
  var grain = document.getElementById('opening-grain');
  var glow = document.getElementById('opening-glow');
  var logo = document.getElementById('opening-logo');
  var skipBtn = document.getElementById('opening-skip');

  var rafId = 0;
  var finished = false;

  if (!overlay || !canvas || !canvas.getContext || !root.classList.contains('js-opening')) {
    finish();
    return;
  }
  if (PLAY_ONCE_PER_SESSION) {
    try {
      if (sessionStorage.getItem('openingPlayed')) { finish(); return; }
      sessionStorage.setItem('openingPlayed', '1');
    } catch (e) { /* storage unavailable: just play */ }
  }

  var ctx = canvas.getContext('2d');
  var settled = document.createElement('canvas');
  var sctx = settled.getContext('2d');
  var W = 0, H = 0, dpr = 1, maxDim = 0;
  var settledDirty = true;
  var splashes = [];
  var xs = new Float32Array(96);
  var ys = new Float32Array(96);

  var startTime = null;
  var skipAt = null;
  var lastActiveDraw = -1;

  /* ---------- helpers ---------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeOutExpo(x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  function easeInOutCubic(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function easeOutBack(x, c1) {
    var c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  function angDist(a, b) {
    var d = Math.abs(a - b) % TAU;
    return d > Math.PI ? TAU - d : d;
  }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------- paper texture ---------- */
  function makeGrain() {
    var s = 180;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var img = g.createImageData(s, s);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var v = 70 + Math.random() * 40;
      d[i] = v; d[i + 1] = v - 4; d[i + 2] = v - 10;
      d[i + 3] = Math.random() < 0.55 ? 0 : Math.random() * 15;
    }
    g.putImageData(img, 0, 0);
    grain.style.backgroundImage = 'url(' + c.toDataURL() + ')';
  }

  /* ---------- canvas sizing (Retina aware) ---------- */
  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return false;
    W = w;
    H = h;
    maxDim = Math.max(W, H);
    dpr = window.devicePixelRatio || 1;
    var maxPixels = 9000000;
    if (W * H * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (W * H));
    canvas.width = settled.width = Math.round(W * dpr);
    canvas.height = settled.height = Math.round(H * dpr);
    settledDirty = true;
    lastActiveDraw = -1;
    return true;
  }

  /* ---------- splash generation ---------- */
  function genBase() {
    var pts = [];
    var base = 12 + Math.floor(Math.random() * 5);
    var p1 = rand(0, TAU), p2 = rand(0, TAU);
    var i;
    for (i = 0; i < base; i++) {
      var a = (i / base) * TAU + rand(-0.5, 0.5) * (TAU / base) * 0.6;
      var r = (1 + 0.2 * Math.sin(2 * a + p1) + 0.12 * Math.sin(3 * a + p2)) * rand(0.78, 1.18);
      pts.push({ a: a, r: r });
    }
    var arms = 4 + Math.floor(Math.random() * 4);
    var armAngles = [];
    for (i = 0; i < arms; i++) {
      var aa = rand(0, TAU);
      armAngles.push(aa);
      var len = rand(1.5, 2.15);
      var w = rand(0.13, 0.21);
      pts.push({ a: aa - w, r: rand(1.0, 1.18) });
      pts.push({ a: aa, r: len });
      pts.push({ a: aa + w, r: rand(1.0, 1.18) });
    }
    for (i = 0; i < pts.length; i++) pts[i].a = ((pts[i].a % TAU) + TAU) % TAU;
    pts.sort(function (x, y) { return x.a - y.a; });
    return { pts: pts, arms: armAngles };
  }

  function genLayers(basePts) {
    var scales = [1, 0.87, 0.73, 0.58, 0.44];
    var alphas = [0.26, 0.2, 0.17, 0.14, 0.1];
    var count = 4 + Math.floor(Math.random() * 2);
    var layers = [];
    for (var l = 0; l < count; l++) {
      var pts = [];
      for (var i = 0; i < basePts.length; i++) {
        pts.push({
          a: basePts[i].a + rand(-0.04, 0.04),
          r: basePts[i].r * scales[l] * rand(0.86, 1.14)
        });
      }
      layers.push({
        pts: pts,
        alpha: alphas[l],
        dx: rand(-0.06, 0.06),
        dy: rand(-0.06, 0.06),
        rot: rand(-0.12, 0.12),
        edge: l === 0
      });
    }
    return layers;
  }

  function genDrops(arms) {
    var n = 25 + Math.floor(Math.random() * 16);
    var drops = [];
    for (var i = 0; i < n; i++) {
      var useArm = Math.random() < 0.5;
      var ang = useArm
        ? arms[Math.floor(Math.random() * arms.length)] + (Math.random() + Math.random() + Math.random() - 1.5) * 0.35
        : rand(0, TAU);
      var dist = 1.2 + 2.2 * Math.pow(Math.random(), 1.5);
      var near = 1 - (dist - 1.2) / 2.2;
      var size = (0.012 + near * 0.06) * rand(0.6, 1.4);
      var roll = Math.random();
      var type = roll < 0.4 ? 0 : (roll < 0.75 ? 1 : 2);
      drops.push({
        type: type,
        ux: Math.cos(ang),
        uy: Math.sin(ang),
        dist: dist,
        size: size,
        tail: rand(1.8, 3.2),
        len: rand(0.18, 0.55),
        width: rand(0.008, 0.022),
        alpha: rand(0.55, 0.85),
        delay: rand(0, 0.08),
        dur: rand(0.22, 0.46),
        alt: Math.random() < 0.2
      });
    }
    return drops;
  }

  function buildSplashes() {
    splashes = [];
    var n = 12 + Math.floor(Math.random() * 5);
    var cols = Math.max(2, Math.round(Math.sqrt(n * W / H)));
    var rows = Math.ceil(n / cols);
    while (cols * rows < n) rows++;
    var cells = [];
    for (var cy = 0; cy < rows; cy++) for (var cx = 0; cx < cols; cx++) cells.push([cx, cy]);
    shuffle(cells);

    var colors = [];
    while (colors.length < n + 6) {
      var cycle = shuffle(PALETTE.slice());
      if (colors.length && cycle[0] === colors[colors.length - 1]) cycle.push(cycle.shift());
      colors = colors.concat(cycle);
    }

    var cellW = W / cols, cellH = H / rows;
    var baseR = 0.5 * Math.sqrt((W * H) / n);
    var span = TL.splashEnd - TL.splashStart - 0.05;

    for (var i = 0; i < n; i++) {
      var u = n > 1 ? i / (n - 1) : 0;
      var start = TL.splashStart + span * (1 - Math.pow(1 - u, 1.6));
      var cell = cells[i];
      var px = (cell[0] + 0.5 + rand(-0.4, 0.4)) * cellW;
      var py = (cell[1] + 0.5 + rand(-0.4, 0.4)) * cellH;
      var base = genBase();
      splashes.push({
        start: start,
        nx: px / W,
        ny: py / H,
        nr: (baseR * rand(0.8, 1.4)) / maxDim,
        color: colors[i],
        color2: colors[i + 3],
        layers: genLayers(base.pts),
        drops: genDrops(base.arms)
      });
    }
  }

  /* ---------- drawing ---------- */
  function blobPath(g, cx, cy, pts, R, rot) {
    var n = pts.length, i;
    for (i = 0; i < n; i++) {
      xs[i] = cx + Math.cos(pts[i].a + rot) * pts[i].r * R;
      ys[i] = cy + Math.sin(pts[i].a + rot) * pts[i].r * R;
    }
    g.beginPath();
    g.moveTo((xs[n - 1] + xs[0]) / 2, (ys[n - 1] + ys[0]) / 2);
    for (i = 0; i < n; i++) {
      var j = (i + 1) % n;
      g.quadraticCurveTo(xs[i], ys[i], (xs[i] + xs[j]) / 2, (ys[i] + ys[j]) / 2);
    }
    g.closePath();
  }

  function teardrop(g, px, py, ux, uy, r, tail) {
    var th = Math.atan2(uy, ux);
    var tx = px - ux * r * tail, ty = py - uy * r * tail;
    var nx = -uy, ny = ux;
    var a1x = px - nx * r, a1y = py - ny * r;
    var a2x = px + nx * r, a2y = py + ny * r;
    var cmx = px - ux * r * tail * 0.35, cmy = py - uy * r * tail * 0.35;
    g.beginPath();
    g.moveTo(tx, ty);
    g.quadraticCurveTo(cmx - nx * r * 0.25, cmy - ny * r * 0.25, a1x, a1y);
    g.arc(px, py, r, th - Math.PI / 2, th + Math.PI / 2, false);
    g.quadraticCurveTo(cmx + nx * r * 0.25, cmy + ny * r * 0.25, tx, ty);
    g.closePath();
  }

  function drawSplash(g, s, tl) {
    var cx = s.nx * W, cy = s.ny * H, R = s.nr * maxDim;
    var growth = 0.15 + 0.85 * easeOutBack(clamp(tl / 0.26, 0, 1), 2.2);
    var fade = clamp(tl / 0.06, 0, 1);
    var i, l;

    g.fillStyle = s.color;
    g.strokeStyle = s.color;
    for (l = 0; l < s.layers.length; l++) {
      var L = s.layers[l];
      blobPath(g, cx + L.dx * R, cy + L.dy * R, L.pts, R * growth, L.rot);
      g.shadowColor = s.color;
      g.shadowBlur = R * (l === 0 ? 0.09 : 0.03) * dpr;
      g.globalAlpha = L.alpha * fade;
      g.fill();
      g.shadowBlur = 0;
      g.shadowColor = 'transparent';
      if (L.edge) {
        g.globalAlpha = 0.5 * fade;
        g.lineWidth = Math.max(1, R * 0.012);
        g.stroke();
      }
    }

    g.lineCap = 'round';
    for (i = 0; i < s.drops.length; i++) {
      var d = s.drops[i];
      var q = clamp((tl - d.delay) / d.dur, 0, 1);
      if (q <= 0) continue;
      var e = easeOutCubic(q);
      var col = d.alt ? s.color2 : s.color;
      var px = cx + d.ux * d.dist * R * e;
      var py = cy + d.uy * d.dist * R * e;
      var r = d.size * R * (0.35 + 0.65 * easeOutCubic(Math.min(1, q * 1.4)));
      g.globalAlpha = d.alpha;
      g.fillStyle = col;
      g.strokeStyle = col;
      if (d.type === 0) {
        g.beginPath();
        g.arc(px, py, r, 0, TAU);
        g.fill();
      } else if (d.type === 1) {
        teardrop(g, px, py, d.ux, d.uy, r, d.tail * (1 - q * 0.35));
        g.fill();
      } else {
        var len = d.len * R * (0.4 + 0.6 * e);
        g.lineWidth = Math.max(1, d.width * R);
        g.beginPath();
        g.moveTo(px - d.ux * len, py - d.uy * len);
        g.lineTo(px, py);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }

  function rebuildSettled(t) {
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, settled.width, settled.height);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.globalCompositeOperation = 'multiply';
    for (var i = 0; i < splashes.length; i++) {
      var s = splashes[i];
      s.baked = (t - s.start) >= SETTLE;
      if (s.baked) drawSplash(sctx, s, 10);
    }
    settledDirty = false;
  }

  function bakeFinished(t) {
    var any = false;
    for (var i = 0; i < splashes.length; i++) {
      var s = splashes[i];
      if (!s.baked && (t - s.start) >= SETTLE) {
        if (!any) {
          sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          sctx.globalCompositeOperation = 'multiply';
          any = true;
        }
        drawSplash(sctx, s, 10);
        s.baked = true;
      }
    }
    return any;
  }

  function drawCanvas(t) {
    if (settledDirty) rebuildSettled(t);
    var baked = bakeFinished(t);

    var active = false;
    for (var i = 0; i < splashes.length; i++) {
      var s = splashes[i];
      if (!s.baked && t >= s.start) { active = true; break; }
    }
    if (!active && !baked && lastActiveDraw === 0) return;
    lastActiveDraw = active ? 1 : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(settled, 0, 0);
    if (!active) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    for (i = 0; i < splashes.length; i++) {
      s = splashes[i];
      if (!s.baked && t >= s.start) drawSplash(ctx, s, t - s.start);
    }
  }

  /* ---------- logo / overlay motion ---------- */
  function applyLogo(t) {
    var lp = clamp((t - TL.logoStart) / (TL.logoEnd - TL.logoStart), 0, 1);
    var gp = clamp(lp * 1.25, 0, 1);
    glow.style.opacity = easeOutCubic(clamp(lp * 1.6, 0, 1));
    glow.style.transform = 'translate(-50%, -50%) scale(' + (0.25 + 0.75 * easeOutExpo(gp)) + ')';

    var lq = clamp((t - (TL.logoStart + 0.1)) / 0.7, 0, 1);
    logo.style.opacity = clamp(lq * 3, 0, 1);
    logo.style.transform = 'translate(-50%, -50%) scale(' + (0.55 + 0.45 * easeOutBack(lq, 2.4)) + ')';
  }

  function applySlide(p) {
    var e = easeInOutCubic(clamp(p, 0, 1));
    overlay.style.transform = 'translate3d(0,' + (-e * 100) + '%,0)';
    overlay.style.boxShadow = p > 0 ? '0 30px 80px rgba(20,33,61,0.18)' : 'none';
    /* tell the page the curtain is lifting, so hero entrance animations can start */
    if (p > 0) root.classList.add('opening-reveal');
  }

  /* ---------- main loop ---------- */
  function frame(now) {
    rafId = 0;
    if (finished) return;
    try {
      step(now);
    } catch (err) {
      finish();
    }
  }

  function step(now) {
    if (startTime === null) startTime = now;

    if (skipAt !== null) {
      var sp = (now - skipAt) / 1000 / SKIP_SLIDE;
      applySlide(sp);
      if (sp >= 1) { finish(); return; }
      rafId = requestAnimationFrame(frame);
      return;
    }

    var t = (now - startTime) / 1000;
    drawCanvas(Math.min(t, TL.slideStart));
    applyLogo(t);
    var p = (t - TL.slideStart) / (TL.end - TL.slideStart);
    if (p > 0) applySlide(p);
    if (t >= TL.end) { finish(); return; }
    rafId = requestAnimationFrame(frame);
  }

  function skip() {
    if (skipAt !== null || finished) return;
    skipAt = performance.now();
    skipBtn.disabled = true;
  }

  function onKey(e) {
    if (e.key === 'Escape') skip();
  }

  function onResize() {
    if (finished) return;
    resize();
  }

  function finish() {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener('resize', onResize);
    document.removeEventListener('keydown', onKey);
    root.classList.remove('js-opening');
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (settled) { settled.width = 0; settled.height = 0; }
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  /* ---------- start ---------- */
  if (!resize()) { finish(); return; }
  makeGrain();
  buildSplashes();
  skipBtn.addEventListener('click', skip);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  rafId = requestAnimationFrame(frame);
})();
