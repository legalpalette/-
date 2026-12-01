/* =========================================================
   quiz-fx.js — 診断ページの演出レイヤー
   ---------------------------------------------------------
   ★ js/quiz.js（質問データ・スコア計算・16タイプ判定）には一切触れません。
     画面の変化を MutationObserver で「観察」し、見た目と動きだけを重ねます。
     タイプ判定の結果は、quiz.js が公開している computeTypeCode() を
     読み取り専用で呼び出して取得します。
   ========================================================= */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function $(id) { return document.getElementById(id); }

  var startScreen = $('start-screen');
  var quizScreen = $('quiz-screen');
  var resultScreen = $('result-screen');
  var barEl = $('progress-bar');
  var qNum = $('question-number');
  var qText = $('question-text');
  var track = document.querySelector('.quiz-progress-track');
  var section = document.querySelector('.quiz-section');
  var pageHeader = document.querySelector('.page-header');
  if (!quizScreen || !resultScreen || !barEl || !qText || !qNum || !track) return;

  var PALETTE = [
    [0, 180, 216], [43, 89, 195], [131, 56, 236],
    [230, 57, 115], [255, 183, 3], [42, 157, 143]
  ];
  var PAL_HEX = ['#00B4D8', '#2B59C3', '#8338EC', '#E63973', '#FFB703', '#2A9D8F'];

  /* 16タイプ → テーマカラー（絵の具パレット）と、その上に載せる文字色 */
  var NAVY = '#14213D', WHITE = '#FFFFFF';
  var THEMES = {
    OLSP: ['#2B59C3', WHITE], OLCP: ['#8338EC', WHITE], OLSB: ['#8338EC', WHITE], OESP: ['#1F7F73', WHITE],
    ILCB: ['#FFB703', NAVY],  OLCB: ['#2B59C3', WHITE], ILSB: ['#00B4D8', NAVY],  OESB: ['#FFB703', NAVY],
    IECP: ['#D12F68', WHITE], ILCP: ['#00B4D8', NAVY],  IESB: ['#1F7F73', WHITE], IESP: ['#D12F68', WHITE],
    IECB: ['#FFB703', NAVY],  OECB: ['#8338EC', WHITE], ILSP: ['#D12F68', WHITE], OECP: ['#2B59C3', WHITE]
  };
  var AXIS_LABEL = { O: '組織', I: '独立', L: '論理', E: '共感', S: '安定', C: '挑戦', P: '公益', B: 'ビジネス' };

  function rand(a, b) { return a + Math.random() * (b - a); }

  /* ---------- 結果画像：軽量版（images/characters/web/*.jpg）を読み込む ----------
     quiz.js は無変更のまま、<img id="result-image"> の src 設定だけを書き換える。
     万一軽量版が無い場合は元のPNGへ自動で戻す。 */
  (function () {
    var img = $('result-image');
    if (!img) return;
    var desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (!desc || !desc.set) return;
    Object.defineProperty(img, 'src', {
      configurable: true,
      get: function () { return desc.get.call(this); },
      set: function (v) {
        var lite = String(v).replace(/images\/characters\/(\d+)\.png/, 'images/characters/web/$1.jpg');
        if (lite !== v) {
          var orig = v;
          var self = this;
          var once = function () { self.removeEventListener('error', once); desc.set.call(self, orig); };
          this.addEventListener('error', once);
        }
        desc.set.call(this, lite);
      }
    });
  })();

  /* ---------- 進捗バー：現在地の色を先端のドットに ---------- */
  function colorAt(p) {
    var x = Math.max(0, Math.min(1, p)) * (PALETTE.length - 1);
    var i = Math.min(PALETTE.length - 2, Math.floor(x)), f = x - i;
    var a = PALETTE[i], b = PALETTE[i + 1];
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * f) + ',' + Math.round(a[1] + (b[1] - a[1]) * f) + ',' +
      Math.round(a[2] + (b[2] - a[2]) * f) + ')';
  }
  function syncBar() {
    var w = parseFloat(barEl.style.width) || 0;
    var p = Math.max(0.02, Math.min(1, w / 100));
    track.style.setProperty('--p', p.toFixed(4));
    track.style.setProperty('--dot', colorAt(p));
  }
  new MutationObserver(syncBar).observe(barEl, { attributes: true, attributeFilter: ['style'] });
  syncBar();

  /* ---------- しずくのバースト ---------- */
  function burst(container, x, y, colors, count, power) {
    if (reduce || !container.animate) return;
    for (var i = 0; i < count; i++) {
      var d = document.createElement('i');
      var size = rand(5, 13) * (power > 1 ? 1.2 : 1);
      var ang = rand(0, Math.PI * 2);
      var dist = rand(0.45, 1) * 70 * power;
      var dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
      d.className = 'fx-drop';
      d.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + size + 'px;height:' + size + 'px;background:' + colors[i % colors.length];
      container.appendChild(d);
      var anim = d.animate([
        { transform: 'translate(-50%,-50%) scale(0.2)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px)) scale(1)', opacity: 1, offset: 0.65 },
        { transform: 'translate(calc(-50% + ' + dx * 1.15 + 'px), calc(-50% + ' + (dy * 1.15 + 14) + 'px)) scale(0.6)', opacity: 0 }
      ], { duration: rand(650, 1100), easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      anim.onfinish = (function (el) { return function () { if (el.parentNode) el.parentNode.removeChild(el); }; })(d);
    }
  }

  function relRect(el, container) {
    var a = el.getBoundingClientRect(), b = container.getBoundingClientRect();
    return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2, left: a.left - b.left, top: a.top - b.top, w: a.width };
  }

  /* ---------- 質問の切り替え ---------- */
  var prev = null;
  var scaleEl = quizScreen.querySelector('.quiz-scale');

  function restart(el) {
    if (!el) return;
    el.classList.remove('fx-q-in');
    void el.offsetWidth;            // 再生をやり直すためのリフロー
    el.classList.add('fx-q-in');
  }

  quizScreen.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.quiz-scale-btn') : null;
    if (!btn) return;
    /* quiz.js の onclick より先（キャプチャ段階）に、直前の質問を控えておく */
    prev = { num: qNum.textContent, text: qText.textContent, w: qText.getBoundingClientRect().width };
    var r = relRect(btn, quizScreen);
    var pick = [PAL_HEX[Math.floor(Math.random() * 6)], PAL_HEX[Math.floor(Math.random() * 6)], PAL_HEX[Math.floor(Math.random() * 6)]];
    burst(quizScreen, r.x, r.y, pick, 9, 1);
  }, true);

  new MutationObserver(function () {
    if (!reduce && prev) {
      var cs = getComputedStyle(quizScreen);
      var padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
      var ghost = document.createElement('div');
      ghost.className = 'q-ghost';
      ghost.style.top = qNum.offsetTop + 'px';
      ghost.style.left = padL + 'px';
      ghost.style.width = (quizScreen.clientWidth - padL - padR) + 'px';
      var n = document.createElement('div'); n.className = 'quiz-qnum'; n.textContent = prev.num;
      var t = document.createElement('div'); t.className = 'quiz-qtext'; t.textContent = prev.text;
      ghost.appendChild(n); ghost.appendChild(t);
      quizScreen.appendChild(ghost);
      setTimeout(function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); }, 480);
    }
    prev = null;
    restart(qNum); restart(qText); restart(scaleEl);
  }).observe(qText, { childList: true, characterData: true, subtree: true });

  /* ---------- 画面の登場 ---------- */
  function onShow(el, fn) {
    var shown = getComputedStyle(el).display !== 'none';
    new MutationObserver(function () {
      var now = getComputedStyle(el).display !== 'none';
      if (now && !shown) fn();
      shown = now;
    }).observe(el, { attributes: true, attributeFilter: ['style'] });
  }

  onShow(quizScreen, function () {
    quizScreen.classList.add('fx-screen-in');
  });

  /* ---------- 結果：テーマカラーの点灯 ---------- */
  function buildCode(code) {
    var wrap = document.createElement('div');
    wrap.className = 'result-code';
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', 'タイプコード ' + code);
    for (var i = 0; i < code.length; i++) {
      var s = document.createElement('span');
      s.setAttribute('aria-hidden', 'true');
      s.innerHTML = '<b>' + code[i] + '</b><small>' + (AXIS_LABEL[code[i]] || '') + '</small>';
      wrap.appendChild(s);
    }
    return wrap;
  }

  onShow(resultScreen, function () {
    var code = null;
    try { code = (typeof computeTypeCode === 'function') ? computeTypeCode() : null; } catch (e) { code = null; }
    var theme = THEMES[code] || [NAVY, WHITE];

    [resultScreen, section, pageHeader].forEach(function (el) {
      if (!el) return;
      el.style.setProperty('--theme', theme[0]);
      el.style.setProperty('--theme-on', theme[1]);
    });
    if (section) section.classList.add('has-theme');
    if (pageHeader) pageHeader.classList.add('has-theme');

    if (code && !resultScreen.querySelector('.result-code')) {
      var badge = $('result-badge');
      resultScreen.insertBefore(buildCode(code), badge);
    }

    resultScreen.classList.add('fx-result');

    /* スクリーンリーダー／キーボード利用者のため、結果の見出しへフォーカスを移す */
    var heading = $('result-title');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      try { heading.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }

    /* 結果カードが画面外なら、頭がそろう位置まで滑らかに寄せる */
    var r = resultScreen.getBoundingClientRect();
    if (r.top < 60 || r.top > window.innerHeight * 0.4) {
      window.scrollTo({ top: Math.max(0, window.pageYOffset + r.top - 84), behavior: reduce ? 'auto' : 'smooth' });
    }

    /* 画像の中心からテーマカラーの絵の具が弾ける */
    setTimeout(function () {
      var img = resultScreen.querySelector('.quiz-result-image');
      if (!img) return;
      var p = relRect(img, resultScreen);
      var mix = [theme[0], theme[0], theme[0], PAL_HEX[Math.floor(Math.random() * 6)], PAL_HEX[Math.floor(Math.random() * 6)], '#FFFFFF'];
      burst(resultScreen, p.x, p.y, mix, 34, 2.4);
    }, 380);
  });
})();
