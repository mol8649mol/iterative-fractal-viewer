/* ui.js — 界面与交互（主线程） */
(function () {
  'use strict';
  var FZ = window.FZ, FZG = window.FZG, A = window.FZA, D = window.Decimal;
  function $(id) { return document.getElementById(id); }
  var DEF = { formula: 'z^2+c', z0: '0', plane: 'c', cval: '', N: 0, R: 2, interior: 1, pal: '蓝橙', cycle: 48, mode: 'auto', view: { x: '-0.6', y: '0', w: '3.2' } };
  // 海马谷一个 Misiurewicz 点（预周期 24、周期 2），Newton 法算到 59 位有效数字；周围任意深度都有螺旋结构
  var MISX = '-0.74329189085243020293162432597251075717634855812077658183233', MISY = '0.13124055230879760477084590658147814307711415115858400673133';
  var PRESETS = [
    ['曼德勃罗集  z^2+c', { formula: 'z^2+c', z0: '0', plane: 'c', R: 2, N: 0, view: { x: '-0.6', y: '0', w: '3.2' } }],
    ['三次幂  z^3+c', { formula: 'z^3+c', R: 2, N: 0, view: { x: '0', y: '0', w: '3' } }],
    ['燃烧船', { formula: 'sqr(abs(re(z))+i*im(z))+c', R: 2, N: 0, view: { x: '-0.4', y: '-0.3', w: '3' } }],
    ['共轭平方  conj(z)^2+c', { formula: 'conj(z)^2+c', R: 2, N: 0, view: { x: '0.3', y: '0', w: '3' } }],
    ['正弦迭代  sin(z)+c', { formula: 'sin(z)+c', R: 4, N: 0, view: { x: '1', y: '0', w: '6' } }],
    ['指数迭代  exp(z)+c', { formula: 'exp(z)+c', R: 4, N: 0, view: { x: '-0.5', y: '0', w: '6' } }],
    ['逻辑斯蒂映射  c*z*(1-z)', { formula: 'c*z*(1-z)', R: 2, N: 400, view: { x: '2', y: '0', w: '4' } }],
    ['牛顿迭代求 z^3=1 的根', { formula: 'z-(z^3-1)/(3*z^2)', plane: 'z0', cval: '0', N: 60, R: 1e6, view: { x: '0', y: '0', w: '4' } }],
    ['朱利亚集  z^2+c', { formula: 'z^2+c', plane: 'z0', cval: '-0.8+0.156i', N: 400, R: 2, view: { x: '0', y: '0', w: '3.2' } }],
    ['收缩映射  z/2+c（没有分形）', { formula: 'z/2+c', N: 150, R: 2, view: { x: '0', y: '0', w: '4' } }],
    ['带步数 n 的迭代  z^2+c*n/50', { formula: 'z^2+c*n/50', N: 300, R: 2, view: { x: '-0.6', y: '0', w: '3.2' } }],
    ['深缩放示例：放大约 10^12（GPU 摄动）', { formula: 'z^2+c', z0: '0', plane: 'c', R: 2, N: 2000, view: { x: MISX, y: MISY, w: '3e-12' } }],
    ['深缩放示例：放大约 10^18（GPU 摄动）', { formula: 'z^2+c', z0: '0', plane: 'c', R: 2, N: 2000, view: { x: MISX, y: MISY, w: '3e-18' } }],
    ['深缩放示例：放大约 10^30（任意精度）', { formula: 'z^2+c', z0: '0', plane: 'c', R: 2, N: 3000, view: { x: MISX, y: MISY, w: '3e-30' } }]
  ];
  var S, prog = null, built = false, gpuErr = '', ctx2d = null, snap = document.createElement('canvas'), snapView = null, snapKind = '2d', anim = null, pending = false;
  var cv2d = $('cv2d'), cvgl = $('cvgl'), stage = $('stage'), box = null;

  // ---------- 状态读写 ----------
  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem('fz-state') || '{}'); } catch (e) { s = {}; }
    if (location.hash.length > 2) { try { s = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch (e) { /* 忽略坏的链接 */ } }
    if (!s.view || !s.view.w) s.view = DEF.view;
    return s;
  }
  function save() { try { localStorage.setItem('fz-state', JSON.stringify(S)); } catch (e) { /* ignore */ } }
  S = Object.assign({}, DEF, load());
  S.dpr = Math.min(2, window.devicePixelRatio || 1);
  function readInputs() {
    S.formula = $('f-formula').value; S.z0 = $('f-z0').value; S.plane = $('f-plane').value; S.cval = $('f-cval').value;
    S.N = Math.max(0, Math.round(Number($('f-N').value) || 0)); S.R = Math.max(0.01, Number($('f-R').value) || 2);
    S.interior = Number($('f-interior').value); S.pal = $('f-pal').value; S.cycle = Number($('f-cycle').value); S.mode = $('f-mode').value;
    syncPlane();
  }
  function writeInputs() {
    $('f-formula').value = S.formula; $('f-z0').value = S.z0; $('f-plane').value = S.plane; $('f-cval').value = S.cval;
    $('f-N').value = S.N; $('f-R').value = S.R; $('f-interior').value = String(S.interior); $('f-pal').value = S.pal; $('f-cycle').value = S.cycle; $('f-mode').value = S.mode;
    syncPlane();
  }
  function syncPlane() {
    var jul = S.plane === 'z0';
    $('row-z0').style.display = jul ? 'none' : ''; $('row-cval').style.display = jul ? '' : 'none';
  }
  function setErr(msg) { var e = $('err'); e.textContent = msg || ''; e.style.display = msg ? '' : 'none'; }
  function compile() {
    readInputs();
    var p = A.compile(S);
    if (!p.ok) { setErr(p.msg); return false; }
    setErr(gpuErr && $('f-mode').value !== 'cpu' ? 'GPU 着色器编译失败，已自动改用 CPU 渲染。' : '');
    prog = p; A.setup(S, prog);
    if (!built || p.key !== compile.key) {
      compile.key = p.key; built = true;
      if (FZG.glOK()) { gpuErr = FZG.build(p.progF, p.progZ0, S.plane); if (gpuErr) console.error(gpuErr); }
    }
    return true;
  }

  // ---------- 画布 ----------
  A.sizeFor = function (j) {
    var sc = j.preview ? 0.5 : 1, W = Math.max(8, Math.round(S.cssW * S.dpr * sc)), H = Math.max(8, Math.round(S.cssH * S.dpr * sc)), k = Math.sqrt(2.6e6 / (W * H));
    if (k < 1) { W = Math.round(W * k); H = Math.round(H * k); }
    return [W, H];
  };
  A.show = function (kind, W, H) {
    if (kind === 'gl') { cvgl.width = W; cvgl.height = H; cvgl.style.display = ''; cv2d.style.display = 'none'; }
    else { cv2d.width = W; cv2d.height = H; ctx2d = cv2d.getContext('2d'); cv2d.style.display = ''; cvgl.style.display = 'none'; }
    curKind = kind; curW = W; curH = H;
  };
  var curKind = '2d', curW = 1, curH = 1;
  A.fill2d = function (W, H, rgb) { ctx2d.fillStyle = 'rgb(' + rgb.join(',') + ')'; ctx2d.fillRect(0, 0, W, H); };
  A.paint2d = function (t, f, W, pal, P) { // 画布行 0 在上方：整帧上下镜像后贴上
    var n = t[2] * t[3], o = { kind: new Uint8Array(n), val: new Float32Array(n), per: new Uint8Array(n), zx: new Float32Array(n), zy: new Float32Array(n) }, x, y, g, k;
    for (y = 0; y < t[3]; y++) for (x = 0; x < t[2]; x++) { g = (t[1] + t[3] - 1 - y) * W + t[0] + x; k = y * t[2] + x; o.kind[k] = f.kind[g]; o.val[k] = f.val[g]; o.per[k] = f.per[g]; o.zx[k] = f.zx[g]; o.zy[k] = f.zy[g]; }
    var img = new ImageData(t[2], t[3]);
    A.shadeTile(o, n, pal, P, img.data);
    ctx2d.putImageData(img, t[0], cv2d.height - t[1] - t[3]);
  };
  function resize() {
    S.cssW = Math.max(50, stage.clientWidth); S.cssH = Math.max(50, stage.clientHeight);
    snap.width = Math.round(S.cssW * S.dpr); snap.height = Math.round(S.cssH * S.dpr);
    request();
  }

  // ---------- 渲染请求 ----------
  function request() { pending = true; if (!anim) requestAnimationFrame(function () { if (pending) { pending = false; render(); } }); }
  function render() { if (compile()) { A.start({ onDone: onDone }); } }
  function onDone(info) {
    A.running() || takeSnap();
    if (info.msg) setErr(info.msg);
    updateStatus(info); save(); writeHash();
  }
  function takeSnap() {
    var src = curKind === 'gl' ? cvgl : cv2d;
    snap.getContext('2d').drawImage(src, 0, 0, snap.width, snap.height);
    snapView = JSON.parse(JSON.stringify(S.view));
    snapKind = curKind;
  }
  // 动画/滚轮预览期间：把上一帧按当前视图拉伸显示。只在需要时（快照是 WebGL 画布、当前显示的是 2D 画布）
  // 才复制快照回画布——否则每帧多一次整屏拷贝，还会把已完成的 WebGL 画面永久盖住
  function stretch() {
    var c = snap.getContext('2d'), o = snapView, pw = Number(new D(o.w).div(S.cssW)), k = snap.width / S.cssW;
    var sw = Math.max(1, Number(new D(S.view.w).div(pw)) * k), sh = sw * S.cssH / S.cssW;
    var sx = (S.cssW / 2 - Number(new D(S.view.x).minus(o.x)) / pw) * k - sw / 2, sy = (S.cssH / 2 + Number(new D(S.view.y).minus(o.y)) / pw) * k - sh / 2;
    if (snapKind === 'gl' || curKind === 'gl' || cv2d.width !== snap.width || cv2d.height !== snap.height) {
      cv2d.width = snap.width; cv2d.height = snap.height; ctx2d = cv2d.getContext('2d'); curKind = '2d';
      cvgl.style.display = 'none'; cv2d.style.display = '';
      ctx2d.imageSmoothingEnabled = true;
    }
    ctx2d.fillStyle = '#000'; ctx2d.fillRect(0, 0, cv2d.width, cv2d.height);
    ctx2d.drawImage(snap, sx, sy, sw, sh, 0, 0, cv2d.width, cv2d.height);
  }
  function animate(fn, ms) {
    if (anim) cancelAnimationFrame(anim);
    A.cancel();
    if (!snapView) takeSnap();
    var t0 = performance.now(), v0 = S.view;
    (function tick() {
      var t = Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - t, 3);
      S.view = fn(v0, e);
      stretch();
      if (t < 1) anim = requestAnimationFrame(tick); else { anim = null; request(); }
    })();
  }
  function zoomTo(px, py, k) {
    if (k < 1 && A.zoomLog() < -5) return;
    if (k > 1 && A.zoomLog() > 3000) { setErr('放大幅度已到上限（约 10^3000）。'); return; }
    pushHist();
    animate(function (v0, e) { A.setView(v0); A.zoomAt(px, py, Math.pow(k, e)); return A.getView(); }, 320);
  }
  A.setView = function (v) { S.view = { x: v.x, y: v.y, w: v.w }; };
  A.getView = function () { return { x: S.view.x, y: S.view.y, w: S.view.w }; };

  // ---------- 状态栏 ----------
  var RN = { r1: 'GPU · 单精度直算', r2: 'GPU · 摄动法', r3: 'CPU · 摄动法（任意精度）' };
  function updateStatus(info) {
    var zi = Math.max(0, A.zoomLog());
    $('s-x').textContent = A.fmt(S.view.x, 15); $('s-y').textContent = A.fmt(S.view.y, 15);
    $('s-w').textContent = A.fmt(S.view.w, 8); $('s-zoom').textContent = zi < 3 ? zi.toFixed(2) : '10^' + zi.toFixed(2);
    $('s-n').textContent = info.N + ' 次'; $('s-digits').textContent = info.digits + ' 位';
    $('s-r').textContent = RN[info.r] + (info.rounds > 1 ? ' · ' + info.rounds + ' 轮参考点' : '') + (info.left ? ' · 未解决 ' + info.left + ' 像素' : '');
    $('s-ms').textContent = info.ms + ' ms';
    $('prog').style.width = '0';
  }
  A.onDoneHook = null;
  A.onError = function (msg) { setErr('渲染出错：' + msg); };
  A.onDone = onDone;
  function writeHash() { try { history.replaceState(null, '', '#' + encodeURIComponent(JSON.stringify(S))); } catch (e) { /* ignore */ } }

  // ---------- 交互 ----------
  var drag = null, wheelHist = false, wheelTimer = 0, lastClick = { t: -1e9, x: 0, y: 0 };
  // 滚轮/触控板：deltaMode 归一化（按行、按页的浏览器给的值很小）；一次连续手势只记一条历史；
  // 直接改视图 + 拉伸旧帧预览，手势停下后再重渲染，避免每个事件都重启动画导致缩放几乎看不出效果
  stage.addEventListener('wheel', function (e) {
    e.preventDefault();
    var unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 330 : 1, dy = e.deltaY * unit;
    if (!dy || Math.abs(e.deltaX) > Math.abs(dy) * 2) return; // 横向滚动或无滚动
    var r = stage.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    var k = Math.min(8, Math.max(0.125, Math.pow(1.6, -dy / 100 * (e.ctrlKey ? 2.5 : 1)))); // ctrl+滚轮 = 触控板捏合，步长更小
    if (k < 1 && A.zoomLog() < -5) return;
    if (k > 1 && A.zoomLog() > 3000) { setErr('放大幅度已到上限（约 10^3000）。'); return; }
    if (!wheelHist) { pushHist(); wheelHist = true; }
    clearTimeout(wheelTimer); wheelTimer = setTimeout(function () { wheelHist = false; }, 400);
    if (anim) { cancelAnimationFrame(anim); anim = null; }
    if (!snapView) takeSnap();
    A.cancel();
    A.zoomAt(px, py, k);
    stretch(); late();
  }, { passive: false });
  stage.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 && e.button !== 2) return;
    var r = stage.getBoundingClientRect();
    drag = { x: e.clientX - r.left, y: e.clientY - r.top, moved: false, box: e.shiftKey || e.button === 2 };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 4) drag.moved = true;
    if (drag.box) {
      if (box) box.remove();
      box = document.createElement('div'); box.className = 'box';
      box.style.left = Math.min(x, drag.x) + 'px'; box.style.top = Math.min(y, drag.y) + 'px';
      box.style.width = Math.abs(x - drag.x) + 'px'; box.style.height = Math.abs(y - drag.y) + 'px';
      stage.appendChild(box);
    } else if (drag.moved) {
      if (anim) { cancelAnimationFrame(anim); anim = null; } // 动画途中开始拖动：直接接管当前视图
      if (!drag.live) { pushHist(); A.cancel(); drag.live = true; if (!snapView) takeSnap(); }
      A.panBy(x - drag.x, y - drag.y); drag.x = x; drag.y = y;
      stretch(); late();
    }
  });
  function endDrag(e) {
    if (!drag) return;
    var d = drag; drag = null;
    if (box) { box.remove(); box = null; }
    if (d.box && d.moved) {
      var r = stage.getBoundingClientRect(), x0 = Math.min(d.x, e.clientX - r.left), x1 = Math.max(d.x, e.clientX - r.left), y0 = Math.min(d.y, e.clientY - r.top), y1 = Math.max(d.y, e.clientY - r.top);
      if (x1 - x0 > 4 && y1 - y0 > 4) {
        pushHist();
        var pc = A.pointAt((x0 + x1) / 2, (y0 + y1) / 2);
        S.view = { x: pc[0].toString(), y: pc[1].toString(), w: new D(S.view.w).times(Math.max((x1 - x0) / S.cssW, (y1 - y0) / S.cssH)).toString() };
        A.cancel(); request(); return;
      }
    }
    if (d.live) request();
    else if (!d.moved && !d.box) {
      // 单击探测；300 ms 内同一处的第二次单击属于双击，不探测
      var now = performance.now(), sx = e.clientX - stage.getBoundingClientRect().left, sy = e.clientY - stage.getBoundingClientRect().top;
      if (!(now - lastClick.t < 300 && Math.abs(sx - lastClick.x) + Math.abs(sy - lastClick.y) < 6)) probe(sx, sy);
      lastClick = { t: now, x: sx, y: sy };
    }
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', function () { drag = null; if (box) { box.remove(); box = null; } });
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  stage.addEventListener('dblclick', function (e) { var r = stage.getBoundingClientRect(); zoomTo(e.clientX - r.left, e.clientY - r.top, 4); });

  function probe(px, py) {
    if (!compile()) return;
    var p = A.pointAt(px, py), dg = Math.max(30, A.digits() + 12), tip = $('tip');
    tip.style.display = ''; tip.textContent = '正在用 ' + dg + ' 位精度计算该点的轨道…';
    A.probe({ sx: p[0].toSignificantDigits(dg + 8).toString(), sy: p[1].toSignificantDigits(dg + 8).toString(), digits: dg, N: Math.max(A.autoN(), 2000) }, function (m) {
      var what = S.plane === 'z0' ? 'z₀' : 'c', kind = m.kind === 0 ? '第 ' + m.n + ' 步逃逸（|z| 超过 ' + S.R + '）' : m.kind === 1 ? '第 ' + m.n + ' 步进入 ' + m.per + ' 周期环' : m.kind === 3 ? '出现溢出或无定义（如除以 0、log(0)）' : m.n + ' 步内未逃逸';
      var h = '<b>' + what + ' = ' + A.fmt(p[0].toString(), 20) + (p[1].isNegative() ? ' − ' : ' + ') + A.fmt(p[1].abs().toString(), 20) + 'i</b><br>' + kind + '（' + m.digits + ' 位精度，' + m.ms + ' ms）<br><span class="mono">' + m.vals.map(function (v) { return v[0] + (v[1].charAt(0) === '-' ? ' − ' : ' + ') + v[1] + 'i'; }).join('<br>') + '</span>';
      tip.innerHTML = h;
    });
  }
  $('tip').addEventListener('click', function () { $('tip').style.display = 'none'; });

  // ---------- 探针 / 进度 ----------
  A.probe = function (m, cb) {
    A.acquire_(function (w) { A.call_(w, Object.assign({ t: 'probe', id: A.jobId(), irF: prog.progF.ir, irZ0: prog.progZ0.ir, irC: prog.progC.ir, plane: S.plane, R2: S.R * S.R, P: { interior: S.interior, eps2: Math.pow(1e-6 * Math.max(1.0001, S.R), 2), invLogD: 1 / Math.log(prog.deg), invLogR: 1 / Math.log(Math.max(1.0001, S.R)) } }, m), cb); });
  };
  A.progress = (function () { var last = 0; return function (v) { var t = performance.now(); if (t - last > 80) { last = t; $('prog').style.width = Math.round(100 * Math.min(1, Math.max(0, v))) + '%'; } }; })();

  // ---------- 控件 ----------
  function applyPreset(i) {
    // 未在预设里写出的字段回到默认值（清掉上一个预设残留的 plane/cval/z0）；颜色等外观偏好保留
    var p = PRESETS[i][1], base = Object.assign({}, DEF, { pal: S.pal, cycle: S.cycle, interior: S.interior, mode: S.mode }, p), k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) S[k] = base[k];
    S.view = Object.assign({}, p.view || DEF.view);
    writeInputs(); compile(); A.cancel(); request();
  }
  function bindInputs() {
    var ids = ['f-formula', 'f-z0', 'f-cval', 'f-R', 'f-N'];
    ids.forEach(function (id) { $(id).addEventListener('input', debounce(function () { compile(); A.cancel(); request(); }, 250)); });
    ['f-plane', 'f-interior', 'f-pal', 'f-mode'].forEach(function (id) { $(id).addEventListener('change', function () {
      compile(); A.cancel();
      if (FZG.glOK()) FZG.palette(FZ.bakePalette(FZ.PALETTES[S.pal] || FZ.PALETTES['蓝橙']));
      request();
    }); });
    $('f-cycle').addEventListener('input', function () { S.cycle = Number(this.value); $('f-cycle-v').textContent = this.value; request(); });
    $('f-preset').addEventListener('change', function () { if (this.selectedIndex > 0) applyPreset(this.selectedIndex - 1); });
    $('b-back').addEventListener('click', function () { if (hist.length) { if (anim) { cancelAnimationFrame(anim); anim = null; } S.view = hist.pop(); A.cancel(); request(); } });
    $('b-reset').addEventListener('click', function () { if (anim) { cancelAnimationFrame(anim); anim = null; } pushHist(); S.view = { x: DEF.view.x, y: DEF.view.y, w: DEF.view.w }; A.cancel(); request(); });

    $('b-zin').addEventListener('click', function () { zoomTo(S.cssW / 2, S.cssH / 2, 2.5); });
    $('b-zout').addEventListener('click', function () { zoomTo(S.cssW / 2, S.cssH / 2, 1 / 2.5); });
    $('b-png').addEventListener('click', function () { var a = document.createElement('a'); a.download = '分形.png'; a.href = (curKind === 'gl' ? cvgl : cv2d).toDataURL('image/png'); a.click(); });
    $('b-link').addEventListener('click', function () { writeHash(); var u = location.href; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).catch(function () { window.prompt('复制下面的链接：', u); }).then(function () { flash('链接已复制'); }); });
    $('b-help').addEventListener('click', function () { $('help').showModal(); });
    $('b-panel').addEventListener('click', function () { document.body.classList.remove('nopanel'); resize(); });
    $('b-panel-x').addEventListener('click', function () { document.body.classList.add('nopanel'); resize(); });
  }
  var hist = [];
  function pushHist() { hist.push(JSON.parse(JSON.stringify(S.view))); if (hist.length > 80) hist.shift(); }
  var late = debounce(function () { pending = true; requestAnimationFrame(function () { if (pending) { pending = false; render(); } }); }, 140);
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }
  function flash(msg) { var f = $('flash'); f.textContent = msg; f.style.display = ''; setTimeout(function () { f.style.display = 'none'; }, 1500); }
  window.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    var k = e.key;
    if (k === '+' || k === '=') zoomTo(S.cssW / 2, S.cssH / 2, 2.5);
    else if (k === '-' || k === '_') zoomTo(S.cssW / 2, S.cssH / 2, 0.4);
    else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') { var s = S.cssW / 12; if (anim) { cancelAnimationFrame(anim); anim = null; } A.panBy(k === 'ArrowLeft' ? s : k === 'ArrowRight' ? -s : 0, k === 'ArrowUp' ? -s : k === 'ArrowDown' ? s : 0); request(); }
    else if (k === 'r' || k === 'R') $('b-reset').click();
    else if (k === 'h' || k === 'H') $('b-help').click();
    else if (k === 's' || k === 'S') $('b-png').click();
    else return;
    e.preventDefault();
  });

  // ---------- 自测钩子 ----------
  window.__FZ = {
    go: function (settings) {
      Object.assign(S, settings); if (settings.view) S.view = Object.assign({}, settings.view);
      writeInputs();
      if (!compile()) return Promise.resolve({ error: $('err').textContent });
      A.cancel();
      return new Promise(function (res) { A.start({ onDone: function (info) { res(info); } }); });
    },
    grab: function () {
      var c = curKind === 'gl' ? cvgl : cv2d, t = document.createElement('canvas');
      t.width = c.width; t.height = c.height;
      var x = t.getContext('2d'); x.drawImage(c, 0, 0);
      return x.getImageData(0, 0, t.width, t.height);
    },
    diff: function (a, b) {
      var n = 0, tot = 0, i;
      for (i = 0; i < a.data.length; i += 4) { tot++; if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 60) n++; }
      return n / tot;
    },
    info: function () { return { gl: FZG.glOK() ? FZG.info() : 'no webgl2', fake: !!A.fake, cores: navigator.hardwareConcurrency, err: $('err').textContent, r: $('s-r').textContent, ms: $('s-ms').textContent, digits: $('s-digits').textContent }; },
    view: function () { return { x: S.view.x, y: S.view.y, w: S.view.w }; }
  };

  // ---------- 启动 ----------
  function start() {
    PRESETS.forEach(function (p, i) { var o = document.createElement('option'); o.value = i; o.textContent = p[0]; $('f-preset').appendChild(o); });
    Object.keys(FZ.PALETTES || {}).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = k; $('f-pal').appendChild(o); });
    writeInputs(); bindInputs();
    if (!FZG.init(cvgl)) $('f-mode').value = S.mode = 'cpu';
    if (FZG.glOK()) FZG.palette(FZ.bakePalette(FZ.PALETTES[S.pal] || FZ.PALETTES['蓝橙']));
    A.initWorkers(Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)), ['s-decimal', 's-core-parse', 's-core-gen', 's-core-glsl', 's-core-num', 's-worker'].map(function (id) { return $(id).textContent; }));
    resize();
    window.addEventListener('resize', debounce(resize, 120));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
