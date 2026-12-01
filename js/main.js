/* =========================================================
   main.js — 全ページ共通
   ・ヘッダー：最上部は透明／スクロールですりガラス化＋絵の具の進捗ライン
   ・ハンバーガー：リンク選択・Esc で閉じる、aria 状態の同期
   ・ボタン：ホバー開始位置から絵の具が広がる（--x / --y を供給）
   ・[data-reveal]：Intersection Observer による時間差（スタガー）表示
   ========================================================= */
(function () {
  'use strict';

  var root = document.documentElement;
  root.setAttribute('data-main-ready', '');

  /* ---------- Header ---------- */
  var header = document.querySelector('.site-header');
  var ticking = false;

  function updateHeader() {
    ticking = false;
    if (!header) return;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var max = document.documentElement.scrollHeight - window.innerHeight;
    header.classList.toggle('is-top', y < 24);
    header.style.setProperty('--sp', max > 0 ? Math.min(1, y / max).toFixed(4) : '0');
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(updateHeader);
  }

  if (header) {
    updateHeader();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
  }

  /* ---------- Hamburger ---------- */
  var toggle = document.getElementById('nav-toggle');
  var burger = document.querySelector('.nav-burger');

  /* チェックボックス自体を「ボタン」として公開（キーボードで操作可能）。
     見た目用の <label> はスクリーンリーダーから隠す */
  function syncBurger() {
    if (!burger || !toggle) return;
    var open = toggle.checked;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'メニューを閉じる' : 'メニューを開く');
  }

  if (toggle && burger) {
    toggle.setAttribute('role', 'button');
    toggle.setAttribute('aria-controls', 'site-nav');
    burger.setAttribute('aria-hidden', 'true');
    burger.removeAttribute('aria-label');
    toggle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); toggle.checked = !toggle.checked; syncBurger(); }
    });
    var navEl = document.querySelector('.site-nav');
    if (navEl && !navEl.id) navEl.id = 'site-nav';
    syncBurger();
    toggle.addEventListener('change', syncBurger);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && toggle.checked) {
        toggle.checked = false;
        syncBurger();
      }
    });

    if (navEl) {
      navEl.addEventListener('click', function (e) {
        var a = e.target.closest ? e.target.closest('a') : null;
        if (a && toggle.checked) {
          toggle.checked = false;
          syncBurger();
        }
      });
    }

    /* PC幅に戻ったら開閉状態をリセット */
    window.addEventListener('resize', function () {
      if (window.innerWidth > 1080 && toggle.checked) {
        toggle.checked = false;
        syncBurger();
      }
    });
  }

  /* ---------- Paint-fill buttons ---------- */
  function bindPaint(el) {
    function setPos(e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty('--x', (e.clientX - r.left).toFixed(1) + 'px');
      el.style.setProperty('--y', (e.clientY - r.top).toFixed(1) + 'px');
    }
    el.addEventListener('pointerenter', setPos);
    el.addEventListener('pointerleave', setPos);
  }
  var paintEls = document.querySelectorAll('.btn, .nav-cta');
  for (var i = 0; i < paintEls.length; i++) bindPaint(paintEls[i]);

  /* ---------- Staggered reveal ---------- */
  var targets = document.querySelectorAll('[data-reveal]');
  if (!targets.length) return;

  function showAll() {
    for (var k = 0; k < targets.length; k++) targets[k].classList.add('is-in');
  }

  if (!('IntersectionObserver' in window)) {
    showAll();
    return;
  }

  var io = new IntersectionObserver(function (entries) {
    var visible = entries.filter(function (en) { return en.isIntersecting; });
    if (!visible.length) return;
    /* 同時に見えた要素を「上→下、左→右」の順に並べ、0.09秒ずつずらして立ち上げる */
    visible.sort(function (a, b) {
      var ra = a.boundingClientRect, rb = b.boundingClientRect;
      return (Math.round(ra.top / 40) - Math.round(rb.top / 40)) || (ra.left - rb.left);
    });
    visible.forEach(function (en, idx) {
      en.target.style.setProperty('--rd', Math.min(idx, 7) * 90 + 'ms');
      en.target.classList.add('is-in');
      io.unobserve(en.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

  for (var j = 0; j < targets.length; j++) io.observe(targets[j]);
})();
