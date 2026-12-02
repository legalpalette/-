/* =========================================================
   home.js — トップページ専用の演出
   1. ヒーロー：揺らぎ混ざり合う半透明の水彩ブロブ（Canvas）
   2. スクロール連動：ヒーローの後退／巨大文字のパララックス／マーキー加速
   3. カードの3Dチルト＋スポットライト
   4. タイプ診断カード：タッチ端末では画面中央のカードが点灯
   5. CONCEPT リード文：スクロールに合わせて一文字ずつ色づく
   6. 「最新の事務所訪問レポート」：visits/index.html から訪問日の新しい順に
      上位2件を自動で反映（新しい訪問実績は visits/index.html に追加するだけ）
   ========================================================= */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* =======================================================
     1. Hero watercolor blobs
     ======================================================= */
  function initHero() {
    var hero = document.getElementById('top');
    var cv = document.getElementById('hero-canvas');
    if (!hero || !cv || !cv.getContext) return;
    var ctx = cv.getContext('2d');
    if (!ctx) return;

    var PALETTE = ['#00B4D8', '#2B59C3', '#E63973', '#FFB703', '#2A9D8F', '#8338EC'];
    var RGB = PALETTE.map(function (h) {
      return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    });

    /* c: パレット番号 / x,y: 基準位置(0-1) / r: 大きさ / a: 濃さ */
    var SEEDS = [
      { c: 0, x: 0.82, y: 0.22, r: 0.30, a: 0.50 },
      { c: 5, x: 0.62, y: 0.10, r: 0.20, a: 0.42 },
      { c: 2, x: 0.92, y: 0.64, r: 0.27, a: 0.46 },
      { c: 3, x: 0.70, y: 0.84, r: 0.25, a: 0.55 },
      { c: 1, x: 0.12, y: 0.90, r: 0.25, a: 0.42 },
      { c: 4, x: 0.36, y: 0.98, r: 0.20, a: 0.42 },
      { c: 3, x: 0.04, y: 0.22, r: 0.19, a: 0.42 },
      { c: 2, x: 0.28, y: 0.04, r: 0.17, a: 0.34 },
      { c: 0, x: 0.52, y: 0.58, r: 0.15, a: 0.30 }
    ];

    var RS = 0.5;               // 描画解像度（CSS px 比）。小さいほど柔らかく軽い
    var W = 0, H = 0, cssW = 0, cssH = 0, base = 1;
    var blobs = SEEDS.map(function (s, i) {
      return {
        c: s.c, ax: s.x, ay: s.y, r: s.r, a: s.a,
        x: s.x, y: s.y, sc: 1,
        ph: Math.random() * 6.28, ph2: Math.random() * 6.28, ph3: Math.random() * 6.28,
        sp: 0.12 + Math.random() * 0.12, i: i
      };
    });

    var mouse = { x: 0.5, y: 0.5, active: 0, target: 0, lastMove: 0, travel: 0, color: 0 };
    var brush = { x: 0.5, y: 0.5, r: 0.07, alpha: 0 };

    function resize() {
      cssW = hero.clientWidth;
      cssH = hero.clientHeight;
      if (!cssW || !cssH) return;
      W = Math.max(2, Math.round(cssW * RS));
      H = Math.max(2, Math.round(cssH * RS));
      cv.width = W;
      cv.height = H;
      base = Math.max(W, H) * 0.8;
    }

    function blobPath(cx, cy, r, t, ph, ph2) {
      var n = 18, k, a, rr, xs = [], ys = [];
      for (k = 0; k < n; k++) {
        a = (k / n) * 6.2832;
        rr = r * (1 + 0.16 * Math.sin(2 * a + t * 0.5 + ph) + 0.10 * Math.sin(3 * a - t * 0.4 + ph2) + 0.05 * Math.sin(5 * a + t * 0.8 + ph));
        xs.push(cx + Math.cos(a) * rr);
        ys.push(cy + Math.sin(a) * rr);
      }
      ctx.beginPath();
      ctx.moveTo((xs[n - 1] + xs[0]) / 2, (ys[n - 1] + ys[0]) / 2);
      for (k = 0; k < n; k++) {
        var j = (k + 1) % n;
        ctx.quadraticCurveTo(xs[k], ys[k], (xs[k] + xs[j]) / 2, (ys[k] + ys[j]) / 2);
      }
      ctx.closePath();
    }

    function fillBlob(cx, cy, r, rgb, alpha, t, ph, ph2) {
      var col = rgb[0] + ',' + rgb[1] + ',' + rgb[2];
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.3);
      /* 縁にいくほど濃くなる＝水彩の「溜まり」 */
      g.addColorStop(0, 'rgba(' + col + ',' + (alpha * 0.5).toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(' + col + ',' + (alpha * 0.78).toFixed(3) + ')');
      g.addColorStop(0.9, 'rgba(' + col + ',' + alpha.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + col + ',' + (alpha * 0.15).toFixed(3) + ')');
      ctx.fillStyle = g;
      blobPath(cx, cy, r, t, ph, ph2);
      ctx.fill();
    }

    var last = 0, running = false, visible = true, rafId = 0, t0 = performance.now();

    function draw(now, still) {
      var t = still ? 3 : (now - t0) / 1000;
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;

      /* マウス状態 */
      var idle = (now - mouse.lastMove) > 900;
      mouse.target = idle ? 0 : 1;
      mouse.active += (mouse.target - mouse.active) * (1 - Math.exp(-dt * 3));

      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#FAF9F6';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'multiply';

      var mx = mouse.x * W, my = mouse.y * H;
      var sigma = W * 0.34;

      for (var i = 0; i < blobs.length; i++) {
        var b = blobs[i];
        /* ゆっくり漂う基準位置 */
        var tx = b.ax * W + Math.sin(t * b.sp + b.ph) * W * 0.055;
        var ty = b.ay * H + Math.cos(t * b.sp * 0.8 + b.ph2) * H * 0.055;
        /* カーソルに引き寄せられ、混ざり合う */
        var dx = mx - tx, dy = my - ty;
        var f = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma)) * mouse.active;
        tx += dx * 0.2 * f;
        ty += dy * 0.2 * f;
        var k = 1 - Math.exp(-dt * 2.6);
        b.x += (tx / W - b.x) * k;
        b.y += (ty / H - b.y) * k;
        var targetScale = 1 + 0.06 * Math.sin(t * 0.7 + b.ph3) + 0.14 * f;
        b.sc += (targetScale - b.sc) * k;
        fillBlob(b.x * W, b.y * H, b.r * base * b.sc, RGB[b.c], b.a, t, b.ph, b.ph2);
      }

      /* カーソルを追う「筆」ブロブ */
      var kb = 1 - Math.exp(-dt * 7);
      brush.x += (mouse.x - brush.x) * kb;
      brush.y += (mouse.y - brush.y) * kb;
      brush.alpha += (mouse.active * 0.5 - brush.alpha) * (1 - Math.exp(-dt * 4));
      if (brush.alpha > 0.01) {
        fillBlob(brush.x * W, brush.y * H, brush.r * base, RGB[mouse.color % RGB.length], brush.alpha, t, 1.3, 2.1);
      }
    }

    function loop(now) {
      rafId = 0;
      if (!running) return;
      draw(now, false);
      rafId = requestAnimationFrame(loop);
    }

    function start() {
      if (running || reduce || !visible || document.hidden) return;
      running = true;
      last = 0;
      rafId = requestAnimationFrame(loop);
    }
    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    }

    resize();
    if (!W) return;
    draw(performance.now(), true);          // まず1枚（reduced-motion はここで完了）
    if (reduce) {
      window.addEventListener('resize', function () { resize(); draw(performance.now(), true); });
      return;
    }
    start();

    if ('ResizeObserver' in window) {
      new ResizeObserver(function () { resize(); if (!running) draw(performance.now(), true); }).observe(hero);
    } else {
      window.addEventListener('resize', resize);
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        visible = es[0].isIntersecting;
        visible ? start() : stop();
      }, { threshold: 0 }).observe(hero);
    }
    document.addEventListener('visibilitychange', function () { document.hidden ? stop() : start(); });

    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      var nx = clamp((e.clientX - r.left) / r.width, 0, 1);
      var ny = clamp((e.clientY - r.top) / r.height, 0, 1);
      mouse.travel += Math.hypot(nx - mouse.x, ny - mouse.y) * 100;
      mouse.color = Math.floor(mouse.travel / 38);   // 動かすほど筆の色が移ろう
      mouse.x = nx;
      mouse.y = ny;
      mouse.lastMove = performance.now();
    });
    hero.addEventListener('pointerleave', function () { mouse.lastMove = 0; });
  }

  /* =======================================================
     2. Scroll-linked effects
     ======================================================= */
  function initScroll() {
    var hero = document.getElementById('top');
    var parallax = Array.prototype.slice.call(document.querySelectorAll('[data-parallax]'));
    var tracks = Array.prototype.slice.call(document.querySelectorAll('.marquee-track'));
    var lastY = window.pageYOffset || 0;
    var boost = 0, boostTarget = 0, boostRaf = 0, ticking = false;
    var leadHook = null;

    function setBoost() {
      boostRaf = 0;
      boost += (boostTarget - boost) * 0.14;
      boostTarget *= 0.9;
      var rate = 1 + boost;
      for (var i = 0; i < tracks.length; i++) {
        var anims = tracks[i].getAnimations ? tracks[i].getAnimations() : [];
        if (anims[0]) anims[0].playbackRate = rate;
      }
      if (boost > 0.02 || boostTarget > 0.02) boostRaf = requestAnimationFrame(setBoost);
      else {
        for (var j = 0; j < tracks.length; j++) {
          var an = tracks[j].getAnimations ? tracks[j].getAnimations() : [];
          if (an[0]) an[0].playbackRate = 1;
        }
        boost = 0; boostTarget = 0;
      }
    }

    function update() {
      ticking = false;
      var vh = window.innerHeight;
      var y = window.pageYOffset || 0;

      if (hero) {
        var hr = hero.getBoundingClientRect();
        var hp = clamp(-hr.top / (hr.height * 0.85), 0, 1);
        hero.style.setProperty('--hp', hp.toFixed(3));
      }

      for (var i = 0; i < parallax.length; i++) {
        var sec = parallax[i].parentElement.getBoundingClientRect();
        var p = ((sec.top + sec.height / 2) - vh / 2) / (vh / 2 + sec.height / 2);
        parallax[i].style.setProperty('--p', clamp(p, -1, 1).toFixed(3));
      }

      if (!reduce) {
        var v = Math.abs(y - lastY);
        boostTarget = Math.max(boostTarget, Math.min(7, v / 7));
        if (!boostRaf) boostRaf = requestAnimationFrame(setBoost);
      }
      lastY = y;

      if (leadHook) leadHook(vh);
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();

    return function setLeadHook(fn) { leadHook = fn; update(); };
  }

  /* =======================================================
     3. Card tilt + spotlight
     ======================================================= */
  function initTilt() {
    if (!finePointer || reduce) return;
    var cards = document.querySelectorAll('[data-tilt]');
    Array.prototype.forEach.call(cards, function (el) {
      var raf = 0, ev = null;
      function apply() {
        raf = 0;
        if (!ev) return;
        var r = el.getBoundingClientRect();
        var px = clamp((ev.clientX - r.left) / r.width, 0, 1);
        var py = clamp((ev.clientY - r.top) / r.height, 0, 1);
        el.style.setProperty('--ry', ((px - 0.5) * 9).toFixed(2) + 'deg');
        el.style.setProperty('--rx', ((0.5 - py) * 7).toFixed(2) + 'deg');
        el.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
        el.style.setProperty('--my', (py * 100).toFixed(1) + '%');
      }
      el.addEventListener('pointermove', function (e) {
        ev = e;
        if (!raf) raf = requestAnimationFrame(apply);
      });
      el.addEventListener('pointerleave', function () {
        ev = null;
        el.style.setProperty('--rx', '0deg');
        el.style.setProperty('--ry', '0deg');
      });
    });
  }

  /* =======================================================
     4. Type cards: light up on touch devices
     ======================================================= */
  function initLit() {
    if (finePointer || !('IntersectionObserver' in window)) return;
    var cards = document.querySelectorAll('.type-card');
    if (!cards.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { en.target.classList.toggle('is-lit', en.isIntersecting); });
    }, { rootMargin: '-42% 0px -42% 0px', threshold: 0 });
    Array.prototype.forEach.call(cards, function (c) { io.observe(c); });
  }

  /* =======================================================
     5. Lead text: characters colour in with scroll
     ======================================================= */
  function initLead() {
    var lead = document.querySelector('[data-lead]');
    if (!lead || reduce) return null;

    var nodes = Array.prototype.slice.call(lead.childNodes);
    var plain = lead.textContent.replace(/\s+/g, ' ').trim();
    var wrap = document.createElement('span');
    wrap.setAttribute('aria-hidden', 'true');
    var chars = [];
    var atLineStart = true;

    nodes.forEach(function (n, idx) {
      if (n.nodeType === 3) {
        var s = n.textContent.replace(/\s+/g, ' ');
        if (atLineStart) s = s.replace(/^ /, '');
        var next = nodes[idx + 1];
        if (!next || next.nodeName === 'BR') s = s.replace(/ $/, '');
        for (var i = 0; i < s.length; i++) {
          var sp = document.createElement('span');
          sp.className = 'ch';
          sp.textContent = s[i];
          wrap.appendChild(sp);
          chars.push(sp);
        }
        if (s.length) atLineStart = false;
      } else if (n.nodeName === 'BR') {
        wrap.appendChild(n.cloneNode(false));
        atLineStart = true;
      }
    });

    var sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = plain;
    lead.textContent = '';
    lead.appendChild(sr);
    lead.appendChild(wrap);

    var shown = 0, total = chars.length;
    return function (vh) {
      var r = lead.getBoundingClientRect();
      var p = clamp((vh * 0.88 - r.top) / (r.height + vh * 0.3), 0, 1);
      var count = Math.round(p * total);
      var i;
      if (count > shown) { for (i = shown; i < count; i++) chars[i].classList.add('on'); }
      else if (count < shown) { for (i = count; i < shown; i++) chars[i].classList.remove('on'); }
      shown = count;
    };
  }

  /* =======================================================
     6. Recent visits: auto-fill the two newest visit reports
     -------------------------------------------------------
     index.html には「最新2件」をフォールバックとしてHTMLに残してあり、
     visits/index.html の .visit-card から訪問日（例：2026年10月21日訪問）を
     読み取って新しい順に並べ、上位2件で [data-visit-slot] のカードを更新する。
     取得・解析に失敗した場合はHTMLの初期表示のまま（何も壊れない）。
     ======================================================= */
  function initVisits() {
    var slots = document.querySelectorAll('[data-visit-slot]');
    if (!slots.length || !window.fetch || !window.DOMParser) return;

    var pageUrl = new URL(document.baseURI);                       // <base> があればそれも尊重
    var indexUrl = new URL('visits/index.html', pageUrl);

    function rel(u) {                       // トップページ基準の相対パスへ（visits/xxx.html）
      var x = new URL(u, indexUrl);
      if (x.origin !== pageUrl.origin) return x.href;
      var base = new URL('.', pageUrl).pathname;
      var path = x.pathname.indexOf(base) === 0 ? x.pathname.slice(base.length) : x.pathname;
      return path + x.search + x.hash;
    }
    function txt(el) { return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; }

    fetch(indexUrl.href, { credentials: 'same-origin' })
      .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.text(); })
      .then(function (src) {
        var doc = new DOMParser().parseFromString(src, 'text/html');
        var items = [];
        Array.prototype.forEach.call(doc.querySelectorAll('.visit-card'), function (a, order) {
          var m = txt(a.querySelector('.blog-card-category')).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
          var img = a.querySelector('img');
          if (!m || !a.getAttribute('href')) return;
          items.push({
            time: new Date(+m[1], +m[2] - 1, +m[3]).getTime(),
            order: order,
            date: txt(a.querySelector('.blog-card-category')),
            firm: txt(a.querySelector('.visit-firm-name')),
            title: txt(a.querySelector('.blog-card-title')),
            excerpt: txt(a.querySelector('.blog-card-excerpt')),
            tags: Array.prototype.map.call(a.querySelectorAll('.visit-tag'), txt),
            href: rel(a.getAttribute('href')),
            img: img ? rel(img.getAttribute('src')) : '',
            alt: img ? (img.getAttribute('alt') || '') : ''
          });
        });
        if (!items.length) return;
        /* 訪問日の新しい順（同日なら一覧に載っている順） */
        items.sort(function (a, b) { return (b.time - a.time) || (a.order - b.order); });

        Array.prototype.forEach.call(slots, function (slot, i) {
          var it = items[i];
          if (!it) return;
          slot.setAttribute('href', it.href);
          var img = slot.querySelector('.rv-media img');
          if (img && it.img) {
            if (img.getAttribute('src') !== it.img) img.setAttribute('src', it.img);
            img.setAttribute('alt', it.alt);
          }
          var set = function (sel, v) { var el = slot.querySelector(sel); if (el) el.textContent = v; };
          set('.rv-meta span', it.date);
          set('.rv-firm', it.firm);
          set('.rv-title', it.title);
          set('.rv-excerpt', it.excerpt);
          var box = slot.querySelector('.rv-tags');
          if (box) {
            while (box.firstChild) box.removeChild(box.firstChild);
            it.tags.forEach(function (tg) {
              var s = document.createElement('span');
              s.className = 'visit-tag';
              s.textContent = tg;
              box.appendChild(s);
            });
          }
        });
      })
      .catch(function () { /* フォールバック（HTMLの初期カード）のまま */ });
  }

  /* ---------- boot ---------- */
  try { initHero(); } catch (e) { /* 演出が失敗しても本文には影響させない */ }
  var setLeadHook = null;
  try { setLeadHook = initScroll(); } catch (e) { /* noop */ }
  try { initTilt(); } catch (e) { /* noop */ }
  try { initLit(); } catch (e) { /* noop */ }
  try { initVisits(); } catch (e) { /* noop */ }
  try {
    var hook = initLead();
    if (hook && setLeadHook) setLeadHook(hook);
  } catch (e) { /* noop */ }
})();
