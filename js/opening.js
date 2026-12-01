/* =========================================================
   Opening animation — 厚塗りアクリル絵の具（インパスト）
   ---------------------------------------------------------
   真っ白な画布に、太い平筆とパレットナイフで濃厚な絵の具を
   「サッ、グイッ」と塗り重ね、最後にロゴが浮かび上がる。

   描画の考え方
   ・すべて source-over / 完全不透明（globalAlpha = 1）。multiply や半透明の重なりは使わない
     → 先に塗った色の上に次の色がパキッと乗り、濁らない
   ・1ストロークずつオフスクリーンへ「完成形」を描く（刷毛目・ツヤ・影・掠れ）
     → 画面には進行方向に沿ってクリップしながら貼り付け、塗られていく動きを作る
   ・完成したストロークは順番に base キャンバスへ焼き込み、毎フレームの負荷を抑える
   ========================================================= */
(function () {
  'use strict';

  /* true: 同じタブ（セッション）では初回のみ再生。false: 毎回再生。
     ※ index.html の <head> 内インラインスクリプトも同じキー 'openingPlayed' を見ています */
  var PLAY_ONCE_PER_SESSION = true;

  var TAU = Math.PI * 2;
  var PAPER = '#F9F9F7';
  var PALETTE = ['#1D4ED8', '#06B6D4', '#FACC15', '#EA580C', '#16A34A', '#7C3AED', '#DC2626'];
  var TL = { strokeStart: 0.25, strokeEnd: 1.95, logoStart: 1.95, logoEnd: 2.8, slideStart: 2.8, end: 3.5 };
  var SKIP_SLIDE = 0.45;
  var LIGHT = { x: -0.7071, y: -0.7071 };          // 光は左上から
  var TARGET = { min: 0.66, max: 0.73 };           // 見積もり被覆率（≒実測の絵の具の割合）。白い余白が35〜40%台になる値

  var root = document.documentElement;
  var overlay = document.getElementById('opening');
  var canvas = document.getElementById('opening-canvas');
  var grain = document.getElementById('opening-grain');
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
  var base = document.createElement('canvas');     // 完成済みストロークの焼き込み先
  var bctx = base.getContext('2d');
  var W = 0, H = 0, dpr = 1, F = 1;
  var strokes = [];
  var patch = null;                                 // ロゴの下に敷く白い「ナイフ塗り」
  var queue = [];
  var nextCommit = 0;
  var baseDirty = true;
  var needRebuild = false;
  var startTime = null;
  var skipAt = null;

  /* ---------- helpers ---------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeInOutCubic(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function easeOutBack(x, c1) {
    var c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  var rgbCache = {};
  function rgb(h) {
    return rgbCache[h] || (rgbCache[h] = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  }
  /* f>0: 白へ寄せた明るい不透明色 / f<0: 黒へ寄せた暗い不透明色（アルファは使わない） */
  function shade(h, f) {
    var c = rgb(h), t = f >= 0 ? 255 : 0, a = Math.abs(f);
    return 'rgb(' + Math.round(c[0] + (t - c[0]) * a) + ',' + Math.round(c[1] + (t - c[1]) * a) + ',' + Math.round(c[2] + (t - c[2]) * a) + ')';
  }

  /* ---------- canvas cloth (weave) texture ---------- */
  function makeWeave() {
    var s = 192, i, x, y;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var img = g.createImageData(s, s);
    var d = img.data;
    var rowN = new Float32Array(s), colN = new Float32Array(s);
    for (i = 0; i < s; i++) { rowN[i] = Math.random() * 6.28; colN[i] = Math.random() * 6.28; }
    for (y = 0; y < s; y++) {
      for (x = 0; x < s; x++) {
        var h = 0.5 + 0.5 * Math.cos(y / 6 * TAU + rowN[(Math.floor(y / 6)) % s]);
        var v = 0.5 + 0.5 * Math.cos(x / 6 * TAU + colN[(Math.floor(x / 6)) % s]);
        var over = ((Math.floor(x / 6) + Math.floor(y / 6)) & 1) ? h : v;   // 縦糸・横糸が交互に浮く平織り
        var p = (y * s + x) * 4;
        d[p] = 80; d[p + 1] = 76; d[p + 2] = 68;
        d[p + 3] = (0.3 + 0.7 * over) * 15 + Math.random() * 4;
      }
    }
    g.putImageData(img, 0, 0);
    grain.style.backgroundImage = 'url(' + c.toDataURL() + ')';
    grain.style.backgroundSize = '96px 96px';
  }

  /* ---------- canvas sizing (Retina aware) ---------- */
  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return false;
    W = w;
    H = h;
    dpr = window.devicePixelRatio || 1;
    var maxPixels = 9000000;
    if (W * H * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (W * H));
    canvas.width = base.width = Math.round(W * dpr);
    canvas.height = base.height = Math.round(H * dpr);
    return true;
  }

  /* ---------- stroke planning（寸法は画面短辺に対する比率で保持） ---------- */
  var ANGLES = [-24, 16, -50, 32, -8, 48, -36, 6, 58, -62, 26, -16];

  function planStrokes() {
    var n = 10 + Math.floor(Math.random() * 3);                 // 10〜12ストローク
    var angs = shuffle(ANGLES.slice());
    var knifeAt = [1 + Math.floor(Math.random() * 2), 4 + Math.floor(Math.random() * 2), 7 + Math.floor(Math.random() * 3)];
    var seq = [];
    while (seq.length < n) {
      var cyc = shuffle(PALETTE.slice());
      if (seq.length && cyc[0] === seq[seq.length - 1]) cyc.push(cyc.shift());
      seq = seq.concat(cyc);
    }
    var maxDur = 0.44;
    var span = TL.strokeEnd - TL.strokeStart - maxDur;
    /* 画面を 4×3 のセルに分け、シャッフルして割り当て（重なりすぎず、周囲に余白を残しつつ均等に散らす） */
    var cells = [];
    for (var gy = 0; gy < 3; gy++) for (var gx = 0; gx < 4; gx++) cells.push([gx, gy]);
    shuffle(cells);
    strokes = [];
    for (var i = 0; i < n; i++) {
      var knife = knifeAt.indexOf(i) >= 0;
      var cell = cells[i];
      var cx = ((cell[0] + 0.5) / 4 - 0.5) * 0.84 + rand(-0.05, 0.05);
      var cy = ((cell[1] + 0.5) / 3 - 0.5) * 0.84 + rand(-0.05, 0.05);
      var rn = new Float32Array(1200);
      for (var z = 0; z < rn.length; z++) rn[z] = Math.random();
      strokes.push({
        type: knife ? 'knife' : 'brush',
        color: seq[i],
        ang: (angs[i % angs.length] + rand(-8, 8)) * Math.PI / 180,
        flip: Math.random() < 0.5,
        bend: knife ? 0 : rand(-0.11, 0.11),
        len: knife ? rand(0.42, 0.62) : rand(0.8, 1.2),
        wid: knife ? rand(0.2, 0.3) : rand(0.15, 0.22),
        cx: cx, cy: cy,
        start: TL.strokeStart + span * (i / (n - 1)) + (i > 0 && i < n - 1 ? rand(-0.03, 0.03) : 0),
        dur: knife ? rand(0.36, 0.44) : rand(0.26, 0.34),
        rn: rn,
        baked: null
      });
    }
    var prn = new Float32Array(1200);
    for (var k = 0; k < prn.length; k++) prn[k] = Math.random();
    patch = {
      type: 'patch', color: PAPER, hi: '#FFFFFF', lo: '#DAD8CF', abs: true,
      ang: 0, flip: false, bend: 0,
      start: TL.logoStart - 0.1, dur: 0.36, rn: prn, baked: null
    };
    queue = strokes.concat([patch]);
  }

  /* ロゴ画像の「図柄そのもの」の範囲（画像全体に対する比率）を測る。画像の余白は左右非対称なため、
     白いパレットは画像の枠ではなく図柄を基準に作る */
  var logoBox = null;
  function measureLogo() {
    if (logoBox) return logoBox;
    if (!logo || !logo.complete || !logo.naturalWidth) return null;
    try {
      var w = 240, h = Math.max(1, Math.round(w * logo.naturalHeight / logo.naturalWidth));
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      var g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
      g.drawImage(logo, 0, 0, w, h);
      var d = g.getImageData(0, 0, w, h).data;
      var x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var i = (y * w + x) * 4;
          if (d[i] < 215 || d[i + 1] < 215 || d[i + 2] < 215) {
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < 0) return null;
      logoBox = { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h, ratio: logo.naturalHeight / logo.naturalWidth };
    } catch (e) { logoBox = null; }
    return logoBox;
  }

  function setupPatch() {
    var lw = Math.min(W * 0.84, 640);
    var box = measureLogo();
    var lh = lw * (box ? box.ratio : 0.667);
    var ix = (W - lw) / 2, iy = (H - lh) / 2;                      // 画像の左上
    var cx0, cy0, cx1, cy1;
    if (box) {
      cx0 = ix + box.x0 * lw; cx1 = ix + box.x1 * lw;
      cy0 = iy + box.y0 * lh; cy1 = iy + box.y1 * lh;
    } else {                                                        // 画像未読込時の代替（中央基準・左右対称）
      cx0 = W / 2 - lw * 0.3; cx1 = W / 2 + lw * 0.3;
      cy0 = H / 2 - lh * 0.4; cy1 = H / 2 + lh * 0.4;
    }
    var cwid = cx1 - cx0;
    var padY = clamp((cy1 - cy0) * 0.13, 24, 60);                   // 上下は同じ余白
    /* 左右は上下より広めにとり、図柄を白い面の中央にゆったり収める（左右は必ず同じ余白） */
    var padX = Math.max(cwid * 0.28, padY * 1.9);
    padX = Math.min(padX, Math.max(padY, (W * 0.94 - cwid) / 2));   // 画面幅を超えない
    patch.lenPx = cwid + padX * 2;
    patch.widPx = (cy1 - cy0) + padY * 2;
    patch.cxPx = (cx0 + cx1) / 2;                                   // パレットの中心＝図柄の中心
    patch.cyPx = (cy0 + cy1) / 2;
  }

  /* ストロークの幾何（中心・方向・曲がり。画面外へはみ出さないよう、長さの縮小→位置の補正の順で収める） */
  function geom(st, f) {
    var s = Math.min(W, H) * f;
    var len = st.abs ? st.lenPx : st.len * s;
    var wid = st.abs ? st.widPx : st.wid * s;
    var cx = st.abs ? st.cxPx : W / 2 + st.cx * W;
    var cy = st.abs ? st.cyPx : H / 2 + st.cy * H;
    var a = st.ang + (st.flip ? Math.PI : 0);
    var dx = Math.cos(a), dy = Math.sin(a);
    var nx = -dy, ny = dx;
    var tm = st.type === 'brush' ? 1.1 : 1;               // 払いの先（掠れ）まで含めて画面内に収める
    /* 画面端の余白：筆の幅が各軸に張り出す分だけを、傾きに応じて見込む */
    var pad = Math.min(W, H) * 0.04;
    var mx = pad + (wid / 2) * Math.abs(dy) * 1.1;
    var my = pad + (wid / 2) * Math.abs(dx) * 1.1;

    function build(L) {
      var sag = st.bend * L;
      return {
        x0: cx - dx * L / 2, y0: cy - dy * L / 2,
        x2: cx + dx * L / 2, y2: cy + dy * L / 2,
        x1: cx + nx * 2 * sag, y1: cy + ny * 2 * sag
      };
    }
    function extent(g) {
      var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
      for (var k = 0; k <= 12; k++) {
        var t = tm * k / 12, mt = 1 - t;
        var px = mt * mt * g.x0 + 2 * mt * t * g.x1 + t * t * g.x2;
        var py = mt * mt * g.y0 + 2 * mt * t * g.y1 + t * t * g.y2;
        if (px < minx) minx = px; if (px > maxx) maxx = px;
        if (py < miny) miny = py; if (py > maxy) maxy = py;
      }
      return { minx: minx, maxx: maxx, miny: miny, maxy: maxy };
    }

    var g = build(len);
    if (!st.abs) {
      var e = extent(g);
      var fk = Math.min(1, (W - 2 * mx) / Math.max(1, e.maxx - e.minx), (H - 2 * my) / Math.max(1, e.maxy - e.miny));
      if (fk < 1) { len *= fk; g = build(len); e = extent(g); }
      var sx = 0, sy = 0;
      if (e.minx < mx) sx = mx - e.minx; else if (e.maxx > W - mx) sx = (W - mx) - e.maxx;
      if (e.miny < my) sy = my - e.miny; else if (e.maxy > H - my) sy = (H - my) - e.maxy;
      g.x0 += sx; g.x1 += sx; g.x2 += sx; g.y0 += sy; g.y1 += sy; g.y2 += sy;
    }
    g.len = len;
    g.wid = wid;
    return g;
  }

  /* 絵の具で埋まる割合を粗く見積もり、白い余白が35〜40%残るよう全体の大きさを調整 */
  var covCanvas = null;
  function coverage(f) {
    var cw = 80, ch = Math.max(24, Math.round(80 * H / W)), rs = cw / W;
    if (!covCanvas) covCanvas = document.createElement('canvas');
    covCanvas.width = cw; covCanvas.height = ch;
    var c = covCanvas.getContext('2d', { willReadFrequently: true });
    c.strokeStyle = '#000';
    c.lineCap = 'butt';
    for (var i = 0; i < strokes.length; i++) {
      var g = geom(strokes[i], f);
      c.lineWidth = Math.max(1, g.wid * rs);
      c.beginPath();
      c.moveTo(g.x0 * rs, g.y0 * rs);
      c.quadraticCurveTo(g.x1 * rs, g.y1 * rs, g.x2 * rs, g.y2 * rs);
      c.stroke();
    }
    var d = c.getImageData(0, 0, cw, ch).data, n = 0;
    for (var p = 3; p < d.length; p += 4) if (d[p] > 40) n++;
    return n / (cw * ch);
  }
  function tuneScale() {
    var f = 1;
    for (var it = 0; it < 26; it++) {
      var cv = coverage(f);
      if (cv > TARGET.max) f *= 0.95;
      else if (cv < TARGET.min) f *= 1.06;
      else break;
    }
    F = clamp(f, 0.45, 1.7);
  }

  /* ---------- baking one stroke ---------- */
  function line(c, pts, a, b, off) {
    c.beginPath();
    for (var k = a; k <= b; k++) {
      var p = pts[k], x = p.x + p.nx * off, y = p.y + p.ny * off;
      if (k === a) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }

  function drawBrush(c, s, g, pts, N, tmax, r) {
    var col = s.color, wid = g.wid, i, k, K = clamp(Math.round(wid / 3), 16, 64);
    var bodyStart = Math.floor(N * 0.03 / tmax), bodyEnd = Math.floor(N * 0.9 / tmax);
    var h = wid * 0.5 * 0.97;

    /* 1) 絵の具の厚みのある「本体」＋ごく微細なドロップシャドウ（盛り上がり） */
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.14)';
    c.shadowBlur = 4 * dpr;
    c.shadowOffsetX = 1.5 * dpr;
    c.shadowOffsetY = 2.2 * dpr;
    c.fillStyle = col;
    c.beginPath();
    for (k = bodyStart; k <= bodyEnd; k++) {
      var p = pts[k];
      if (k === bodyStart) c.moveTo(p.x + p.nx * h, p.y + p.ny * h); else c.lineTo(p.x + p.nx * h, p.y + p.ny * h);
    }
    for (k = bodyEnd; k >= bodyStart; k--) {
      var q = pts[k];
      c.lineTo(q.x - q.nx * h, q.y - q.ny * h);
    }
    c.closePath();
    c.fill();
    c.restore();

    /* 2) 毛の1本ずつを進行方向になぞる：明暗をずらして刷毛目を作り、毛先は長さをばらつかせて掠れさせる */
    c.lineCap = 'round';
    c.lineJoin = 'round';
    var lw = wid / K * 1.9;
    for (i = 0; i < K; i++) {
      var u = (i + 0.5) / K - 0.5, off = u * wid * 0.97;
      var f = (r() * 2 - 1) * 0.13;
      if (r() < 0.12) f = (r() < 0.5 ? -1 : 1) * (0.18 + r() * 0.14);
      var s0 = Math.floor((r() * 0.025 + Math.abs(u) * 0.05) * N / tmax);
      var tEnd = 0.86 + r() * 0.2 - Math.abs(u) * 0.06;
      var e0 = Math.min(N, Math.floor(tEnd * N / tmax));
      var dashFrom = r() < 0.4 ? Math.floor((0.7 + r() * 0.12) * N / tmax) : -1;
      c.strokeStyle = shade(col, f);
      c.lineWidth = lw;
      c.setLineDash([]);
      line(c, pts, s0, dashFrom > 0 ? dashFrom : e0, off);
      if (dashFrom > 0 && e0 > dashFrom) {          // 塗り終わりのドライブラシ（毛先の途切れ）
        c.setLineDash([2 + r() * 14, 3 + r() * 12]);
        line(c, pts, dashFrom, e0, off);
        c.setLineDash([]);
      }
    }

    /* 3) 細い刷毛目の筋（明・暗）を重ねて毛並みの凹凸を強調 */
    var sc = 9 + Math.floor(r() * 7);
    for (i = 0; i < sc; i++) {
      var o2 = (r() - 0.5) * wid * 0.9;
      var t0 = 0.04 + r() * 0.5, t1 = Math.min(0.93, t0 + 0.25 + r() * 0.5);
      c.strokeStyle = r() < 0.55 ? shade(col, 0.2 + r() * 0.2) : shade(col, -(0.15 + r() * 0.2));
      c.lineWidth = 0.8 + r() * 1.8;
      line(c, pts, Math.floor(t0 * N / tmax), Math.floor(t1 * N / tmax), o2);
    }

    /* 4) ツヤ：光の当たる側の縁に白っぽいハイライト、反対側にごく淡い影の筋 */
    var mid = pts[N >> 1];
    var side = (mid.nx * LIGHT.x + mid.ny * LIGHT.y) > 0 ? 1 : -1;
    var a0 = bodyStart + 2, b0 = bodyEnd - 2;
    c.lineCap = 'round';
    c.strokeStyle = shade(col, 0.78);
    c.lineWidth = Math.max(1.4, wid * 0.028);
    c.setLineDash([26, 5, 9, 4, 34, 6]);
    line(c, pts, a0, b0, side * (wid / 2 - 1.8));
    c.strokeStyle = shade(col, 0.45);
    c.lineWidth = 1;
    c.setLineDash([14, 9]);
    line(c, pts, a0, b0, side * (wid / 2 - 5.5));
    c.strokeStyle = shade(col, -0.3);
    c.lineWidth = 1.4;
    c.setLineDash([40, 6]);
    line(c, pts, a0, b0, -side * (wid / 2 - 2));
    c.setLineDash([]);

    /* 5) 払いの先に飛び散る微細な絵の具の粒 */
    var sp = Math.round(K * 0.9);
    for (i = 0; i < sp; i++) {
      var kk = Math.min(N, Math.floor((0.9 + r() * 0.2) * N / tmax));
      var po = (r() - 0.5) * wid * 0.9;
      var pp = pts[kk];
      c.fillStyle = shade(col, (r() - 0.5) * 0.3);
      c.beginPath();
      c.arc(pp.x + pp.nx * po, pp.y + pp.ny * po, 0.5 + r() * 1.9, 0, TAU);
      c.fill();
    }
  }

  function drawKnife(c, s, g, pts, r) {
    var col = s.color, L = g.len, Wd = g.wid, h = Wd / 2, i;
    var amt = s.type === 'patch' ? 0.35 : 1;
    var hi = s.hi || shade(col, 0.72), lo = s.lo || shade(col, -0.3);
    var rc = Math.min(Wd * 0.16, L * 0.25);
    var p0 = pts[0];
    var lit = (p0.nx * LIGHT.x + p0.ny * LIGHT.y) > 0 ? 1 : -1;

    c.save();
    c.translate(p0.x, p0.y);
    c.rotate(Math.atan2(p0.ty, p0.tx));

    /* 輪郭：パレットナイフで押し広げた塊（縁は直線的、先端は絵の具が盛り上がって丸い） */
    function wob(x, ph, a) { return a * (Math.sin(x * 0.045 + ph) * 0.6 + Math.sin(x * 0.11 + ph * 2.3) * 0.4); }
    var ph1 = r() * 6, ph2 = r() * 6, ph3 = r() * 6, ph4 = r() * 6;
    var isPatch = s.type === 'patch';
    var bulge = isPatch ? 0 : Wd * (0.04 + r() * 0.05);          // パレットは左右対称（先端の盛り上がりなし）
    var x, y;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.14)';
    c.shadowBlur = 4 * dpr;
    c.shadowOffsetX = 1.5 * dpr;
    c.shadowOffsetY = 2.2 * dpr;
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(rc, -h + wob(rc, ph1, 1.2));
    for (x = rc; x <= L - rc; x += 10) c.lineTo(x, -h + wob(x, ph1, 1.2));
    c.quadraticCurveTo(L, -h, L, -h + rc);
    for (y = -h + rc; y <= h - rc; y += 8) c.lineTo(L + bulge * Math.sin(Math.PI * (y + h) / (2 * h)) + wob(y, ph2, 1), y);
    c.quadraticCurveTo(L, h, L - rc, h);
    for (x = L - rc; x >= rc; x -= 10) c.lineTo(x, h + wob(x, ph3, 1.2));
    c.quadraticCurveTo(0, h, 0, h - rc);
    for (y = h - rc; y >= -h + rc; y -= 8) c.lineTo(wob(y, ph4, isPatch ? 1 : 2.6), y);
    c.quadraticCurveTo(0, -h, rc, -h);
    c.closePath();
    c.fill();
    c.restore();

    /* ナイフの筋（進行方向の平行線）：明暗を交互に */
    c.lineCap = 'round';
    var K = Math.round(Wd / 7) + 6;
    for (i = 0; i < K; i++) {
      var yy = -h * 0.92 + r() * h * 1.84;
      var x0 = isPatch ? r() * 0.12 * L : r() * 0.35 * L;
      var x1 = isPatch ? L * (0.88 + r() * 0.12) : L * (0.55 + r() * 0.45);   // パレットの筋は左右とも端近くまで
      c.strokeStyle = r() < 0.5 ? shade(col, (0.1 + r() * 0.12) * amt) : shade(col, -(0.08 + r() * 0.14) * amt);
      c.lineWidth = 0.8 + r() * 2.4;
      c.beginPath();
      c.moveTo(x0, yy);
      c.lineTo(x1, yy + (r() - 0.5) * 2);
      c.stroke();
    }

    /* ツヤ（光側の縁の稜線）と谷（反対側） */
    c.strokeStyle = hi;
    c.lineWidth = 2.4;
    c.setLineDash([38, 6, 14, 5]);
    c.beginPath(); c.moveTo(rc, lit * (h - 2.6)); c.lineTo(L - rc, lit * (h - 2.6)); c.stroke();
    c.strokeStyle = lo;
    c.lineWidth = 2.2;
    c.setLineDash([60, 8]);
    c.beginPath(); c.moveTo(rc, -lit * (h - 2.4)); c.lineTo(L - rc, -lit * (h - 2.4)); c.stroke();

    /* 先端に盛り上がった絵の具の稜線とダマ（パレットは左右対称にするため描かない） */
    if (!isPatch) {
    c.strokeStyle = hi;
    c.lineWidth = 3;
    c.setLineDash([20, 5, 8, 4]);
    c.beginPath(); c.moveTo(L - 3, -h + rc); c.lineTo(L - 3, h - rc); c.stroke();
    c.setLineDash([]);
    for (i = 0; i < 6; i++) {
      c.fillStyle = r() < 0.6 ? hi : lo;
      c.beginPath();
      c.arc(L - 4 - r() * 14, (r() - 0.5) * (Wd - rc * 2), 1.4 + r() * 2.2, 0, TAU);
      c.fill();
    }
    }
    c.restore();
  }

  function bake(s) {
    if (s.type === 'patch') setupPatch();
    var g = geom(s, F);
    var knife = s.type !== 'brush';
    var tmax = knife ? 1.0 : 1.1;
    var N = Math.max(16, Math.ceil(g.len * tmax / 7));
    var pts = [], k, t, mt, x, y, dx, dy, l;
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (k = 0; k <= N; k++) {
      t = tmax * k / N; mt = 1 - t;
      x = mt * mt * g.x0 + 2 * mt * t * g.x1 + t * t * g.x2;
      y = mt * mt * g.y0 + 2 * mt * t * g.y1 + t * t * g.y2;
      dx = 2 * mt * (g.x1 - g.x0) + 2 * t * (g.x2 - g.x1);
      dy = 2 * mt * (g.y1 - g.y0) + 2 * t * (g.y2 - g.y1);
      l = Math.hypot(dx, dy) || 1;
      pts.push({ x: x, y: y, tx: dx / l, ty: dy / l, nx: -dy / l, ny: dx / l });
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    var half = g.wid / 2 + 18;
    var bx = Math.floor(minx - half), by = Math.floor(miny - half);
    var bw = Math.ceil(maxx + half) - bx, bh = Math.ceil(maxy + half) - by;
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bw * dpr));
    cv.height = Math.max(1, Math.round(bh * dpr));
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, -bx * dpr, -by * dpr);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    var ri = 0;
    function r() { ri++; return s.rn[ri % s.rn.length]; }
    if (knife) drawKnife(c, s, g, pts, r); else drawBrush(c, s, g, pts, N, tmax, r);
    s.baked = { cv: cv, bx: bx, by: by, pts: pts, half: half };
    return s.baked;
  }

  function free(s) {
    if (s.baked) { s.baked.cv.width = 0; s.baked.cv.height = 0; s.baked = null; }
  }

  /* ---------- drawing ---------- */
  function prog(s, t) {
    var x = clamp((t - s.start) / s.dur, 0, 1);
    if (s.type === 'brush') return 1 - Math.pow(1 - x, 2.2);                    // サッ：出だしが速く、払いで減速
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;               // グイッ：押し込んで止める
  }

  function commit(s) {
    var b = s.baked || bake(s);
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.globalCompositeOperation = 'source-over';
    bctx.globalAlpha = 1;
    bctx.drawImage(b.cv, Math.round(b.bx * dpr), Math.round(b.by * dpr));
    free(s);
  }

  /* 進行方向に沿って、進んだ分だけを貼り付ける（先端は筆の進行に直交するエッジ） */
  function drawPartial(s, p) {
    if (p <= 0) return;
    var b = s.baked || bake(s);
    var ox = Math.round(b.bx * dpr), oy = Math.round(b.by * dpr);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (p < 1) {
      var pts = b.pts, N = pts.length - 1;
      var m = p * N, i1 = Math.min(N, Math.floor(m)), fr = m - i1;
      var list = pts.slice(0, i1 + 1);
      if (i1 < N && fr > 0) {
        var a = pts[i1], c2 = pts[i1 + 1];
        list.push({ x: a.x + (c2.x - a.x) * fr, y: a.y + (c2.y - a.y) * fr, nx: a.nx, ny: a.ny, tx: a.tx, ty: a.ty });
      }
      var hh = b.half, i;
      ctx.beginPath();
      var f0 = list[0];
      ctx.moveTo((f0.x - f0.tx * 16 + f0.nx * hh) * dpr, (f0.y - f0.ty * 16 + f0.ny * hh) * dpr);
      for (i = 0; i < list.length; i++) ctx.lineTo((list[i].x + list[i].nx * hh) * dpr, (list[i].y + list[i].ny * hh) * dpr);
      for (i = list.length - 1; i >= 0; i--) ctx.lineTo((list[i].x - list[i].nx * hh) * dpr, (list[i].y - list[i].ny * hh) * dpr);
      ctx.lineTo((f0.x - f0.tx * 16 - f0.nx * hh) * dpr, (f0.y - f0.ty * 16 - f0.ny * hh) * dpr);
      ctx.closePath();
      ctx.clip();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(b.cv, ox, oy);
    ctx.restore();
  }

  function drawCanvas(t) {
    var changed = baseDirty;
    baseDirty = false;
    var i;
    /* 先読みで焼き込み（描き始めのカクつき防止） */
    for (i = nextCommit; i < Math.min(queue.length, nextCommit + 3); i++) if (!queue[i].baked) bake(queue[i]);
    while (nextCommit < queue.length) {
      var s = queue[nextCommit];
      if (t >= s.start + s.dur) { commit(s); nextCommit++; changed = true; } else break;
    }
    var active = [];
    for (i = nextCommit; i < queue.length; i++) {
      if (t >= queue[i].start) active.push(queue[i]); else break;
    }
    if (!active.length && !changed) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    for (i = 0; i < active.length; i++) drawPartial(active[i], prog(active[i], t));
  }

  function rebuild() {
    needRebuild = false;
    if (!resize()) return;
    tuneScale();
    setupPatch();
    for (var i = 0; i < queue.length; i++) free(queue[i]);
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, base.width, base.height);
    nextCommit = 0;
    baseDirty = true;
  }

  /* ---------- logo / overlay motion ---------- */
  function applyLogo(t) {
    var lq = clamp((t - (TL.logoStart + 0.2)) / 0.65, 0, 1);
    logo.style.opacity = clamp(lq * 3, 0, 1);
    logo.style.transform = 'translate(-50%, -50%) scale(' + (0.78 + 0.22 * easeOutBack(lq, 2.2)) + ')';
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
    if (needRebuild) rebuild();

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
    needRebuild = true;           // 次のフレームで1回だけ作り直す
  }

  function finish() {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener('resize', onResize);
    document.removeEventListener('keydown', onKey);
    root.classList.remove('js-opening');
    if (queue) for (var i = 0; i < queue.length; i++) free(queue[i]);
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (base) { base.width = 0; base.height = 0; }
    if (covCanvas) { covCanvas.width = 0; covCanvas.height = 0; }
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  /* ---------- start ---------- */
  if (!resize()) { finish(); return; }
  makeWeave();
  planStrokes();
  tuneScale();
  setupPatch();
  skipBtn.addEventListener('click', skip);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  rafId = requestAnimationFrame(frame);
})();
