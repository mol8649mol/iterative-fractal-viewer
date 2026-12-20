/* app.js — 视图（Decimal 精确坐标）、渲染调度（R1 GPU 直算 / R2 GPU 摄动 / R3 CPU 摄动） */
(function (root) {
  'use strict';
  var FZ = root.FZ, FZG = root.FZG, D = root.Decimal;
  var A = root.FZA = {};
  var S, prog, pool = [], rr = 0, seq = 0, job = null, waiting = [];
  A.setup = function (state, program) { S = state; prog = program; };
  A.jobId = function () { return seq; };
  A.debug = function () {
    return { pool: pool.map(function (w) { return { busy: w.busy, req: w.req, h: !!w.handler, fake: !!w.isFake }; }), waiting: waiting.length, job: job && { id: job.id, r: job.r, N: job.N }, seq: seq, errors: A.workerErrors || [] };
  };
  A.acquire_ = function (fn) { acquire(fn); };
  A.call_ = function (w, msg, handler) { call(w, msg, handler); };
  A.running = function () { return job; };

  // ---------- 视图运算（任意精度） ----------
  function lw() { return new D(S.view.w).log(10).toNumber(); }
  A.zoomLog = function () { return Math.log10(3.2) - lw(); };
  function setPrec() { D.set({ precision: Math.min(6000, Math.max(40, Math.ceil(A.zoomLog()) + 30)) }); }
  A.pwCss = function () { setPrec(); return new D(S.view.w).div(S.cssW).toNumber(); };
  A.pwDec = function () { setPrec(); return new D(S.view.w).div(S.cssW); };
  A.pointAt = function (px, py) {
    var pw = A.pwDec();
    return [new D(S.view.x).plus(new D(px - S.cssW / 2).times(pw)), new D(S.view.y).plus(new D(S.cssH / 2 - py).times(pw))];
  };
  A.zoomAt = function (px, py, k) {
    var p = A.pointAt(px, py), f = new D(k);
    S.view.x = p[0].plus(new D(S.view.x).minus(p[0]).div(f)).toString();
    S.view.y = p[1].plus(new D(S.view.y).minus(p[1]).div(f)).toString();
    S.view.w = new D(S.view.w).div(f).toString();
  };
  A.panBy = function (dx, dy) {
    var pw = A.pwDec();
    S.view.x = new D(S.view.x).minus(new D(dx).times(pw)).toString();
    S.view.y = new D(S.view.y).plus(new D(dy).times(pw)).toString();
  };
  A.fmt = function (s, sig) { return new D(s).toSignificantDigits(sig || 15).toString(); };

  // ---------- 程序 ----------
  A.compile = function (St) { var S = St;
    try {
      var progF = FZ.lower(FZ.parseExpr(S.formula, ['z', 'c', 'n'], '迭代式'));
      var progZ0 = FZ.lower(FZ.parseExpr(S.plane === 'z0' ? '0' : S.z0, ['c'], 'z₀'));
      var progC = FZ.lower(FZ.parseExpr(S.cval || '0', [], '常数 c'));
      return { ok: true, progF: progF, progZ0: progZ0, progC: progC, deg: FZ.estimateDegree(progF), key: JSON.stringify([progF.ir, progZ0.ir, S.plane]) };
    } catch (e) { return { ok: false, msg: String(e.message || e) }; }
  };

  // ---------- 参数 ----------
  function params(N) {
    var R = Math.max(1.0001, S.R), eps = 1e-6 * R;
    return { N: N, R2: R * R, invLogD: 1 / Math.log(prog.deg), invLogR: 1 / Math.log(R), cycle: S.cycle, interior: S.interior, eps: eps, eps2: eps * eps, g2: 1e-6 };
  }
  A.autoN = function () {
    if (S.N > 0) return S.N;
    return Math.min(600000, Math.round(800 + 300 * Math.pow(Math.max(0, A.zoomLog()), 1.25)));
  };
  function digits() { // 参考轨道需要的十进制位数
    var m = D.max(new D(S.view.x).abs(), new D(S.view.y).abs()), l = m.isZero() ? -30 : m.log(10).toNumber();
    return Math.min(6000, Math.max(18, Math.ceil(l - lw() + 10) + Math.ceil(Math.log10(A.autoN())) + 6));
  }
  A.digits = digits;
  A.pick = function () {
    if (S.mode !== 'cpu' && FZG.ready()) {
      var pw = A.pwCss() / Math.max(1, S.dpr);
      if (pw > 2e-6) return 'r1';
      if (pw > 1e-28 && A.autoN() <= 65535) return 'r2';
    }
    return 'r3';
  };
  function tilesOf(W, H, tw, th) {
    var out = [], x, y;
    for (y = 0; y < H; y += th) for (x = 0; x < W; x += tw) out.push([x, y, Math.min(tw, W - x), Math.min(th, H - y)]);
    return out.sort(function (a, b) { return (a[1] + a[0]) - (b[1] + b[0]); });
  }
  function raf(fn) { requestAnimationFrame(function () { fn(); }); }
  function stale(j) { return j.id !== seq; }

  // ---------- Worker 池 ----------
  A.initWorkers = function (n, srcs) {
    var src = srcs.join('\n;\n') + '\n;var WL=FZ.workerLogic(function(m,t){self.postMessage(m,t||[]);});self.onmessage=function(e){WL.onmessage(e.data);};';
    var i, w, logic;
    function fake() {
      var o = { onmessage: null };
      logic = FZ.workerLogic(function (m) { setTimeout(function () { if (o.onmessage) o.onmessage({ data: m }); }, 0); });
      o.postMessage = function (m) { setTimeout(function () { logic.onmessage(m); }, 0); };
      return o;
    }
    try {
      for (i = 0; i < n; i++) {
        w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        w.onmessage = function (e) { dispatch(e.data, this); };
        w.onerror = function (e) { (A.workerErrors = A.workerErrors || []).push(String(e.message)); };
        w.busy = false; w.req = -1; w.refId = -1;
        pool.push(w);
      }
    } catch (e) { pool = []; }
    if (!pool.length) A.fake = true;
    if (A.fake) for (i = 0; i < 2; i++) { w = fake(); w.busy = false; w.req = -1; w.refId = -1; w.isFake = true; (function (o) { var h = function (e) { dispatch(e.data, o); }; o.onmessage = h; })(w); pool.push(w); }
    A.workersReady = true;
  };
  function dispatch(m, w) {
    if (m.t === 'refprog') { if (m.id === seq && A.progress) A.progress(m.n / (job ? job.N : 1) * 0.3); return; }
    if (m.t === 'warm') { w.warm = true; A.onWarm && A.onWarm(); return; }
    if (m.t === 'error' && m.id === seq && job) { job.fail(m.msg); }
    if (m.id === w.req) { w.req = -1; w.busy = false; var h = w.handler; w.handler = null; if (h) h(m); pump(); return; }
    if (m.t === 'have') return;
  }
  function pump() { while (waiting.length) { var q = waiting.shift(); q(); } }
  // 取一个空闲 worker；没有则排队
  function acquire(fn) {
    var i, w;
    for (i = 0; i < pool.length; i++) { w = pool[(rr + i) % pool.length]; if (!w.busy) { rr++; w.busy = true; fn(w); return; } }
    waiting.push(function () { acquire(fn); });
  }
  function call(w, msg, handler) { w.handler = handler; w.req = msg.id; w.refId = msg.t === 'setref' ? msg.refId : w.refId; w.postMessage(msg); }
  A.broadcast = function (msg) { pool.forEach(function (w) { w.postMessage(msg); }); };

  // ---------- 参考轨道 ----------
  // q(x, y)：设备像素坐标，相对帧中心。resolve({ref, used, c:[..], z0:[..]})
  // 参考点取在某个像素中心：该像素偏差恒为 0，一定比参考轨道"活得短"，换参考点时选它自己必定能解掉它的失真
  function computeRef(j, qx, qy, W, onProg) {
    return new Promise(function (resolve, reject) {
      setPrec();
      var pw = new D(S.view.w).div(W), sx = new D(S.view.x).plus(new D(qx).times(pw)).toString(), sy = new D(S.view.y).plus(new D(qy).times(pw)).toString();
      var dg = digits(), N = j.N, P = j.P, plane = S.plane, irF = prog.progF.ir, irZ0 = prog.progZ0.ir, irC = prog.progC.ir, nums, st;
      function numsOf(c) {
        var o = [0, 0];
        if (plane === 'z0') return { c: c, z0: c.slice() };
        FZ.genDouble(prog.progZ0)(0, 0, c[0], c[1], 0, o);
        return { c: c, z0: o };
      }
      function finish(ref, used) { resolve({ ref: ref, used: used, c: nums.c, z0: nums.z0, qx: qx, qy: qy, digits: dg }); }
      if (dg <= 15) {
        nums = numsOf(plane === 'c' ? [Number(sx), Number(sy)] : cNum());
        st = FZ.refD(FZ.genDouble(prog.progF), nums.z0[0], nums.z0[1], nums.c[0], nums.c[1], N, P.R2); st.run(1e9);
        finish(st.ref, st.n);
        return;
      }
      acquire(function (w) {
        if (stale(j)) { w.busy = false; w.req = -1; reject(new Error('cancel')); return; }
        call(w, { t: 'ref', id: j.id, irF: irF, irZ0: irZ0, irC: irC, plane: plane, sx: sx, sy: sy, N: N, R2: P.R2, digits: dg }, function (m) {
          if (stale(j)) { reject(new Error('cancel')); return; }
          if (!m.ok) { reject(new Error(m.msg || '参考轨道计算失败')); return; }
          nums = numsOf(plane === 'c' ? [Number(sx), Number(sy)] : cNum());
          finish(m.ref, m.used);
        });
      });
    });
  }
  function cNum() { var o = [0, 0]; FZ.genDouble(prog.progC)(0, 0, 0, 0, 0, o); return o; }
  function refToF32(ref, used, N) {
    var rows = Math.ceil((N + 1) / 1024), a = new Float32Array(rows * 4096), b = new Float32Array(rows * 4096), i, hx, hy;
    for (i = 0; i <= N; i++) { // 高低位各存一张单精度纹理，着色器里相减可得到约 14 位有效数字
      hx = Math.fround(ref[2 * i]); hy = Math.fround(ref[2 * i + 1]); a[4 * i] = hx; a[4 * i + 1] = hy; a[4 * i + 2] = i < used ? 1 : 0;
      b[4 * i] = ref[2 * i] - hx; b[4 * i + 1] = ref[2 * i + 1] - hy;
    }
    return { a: a, b: b, rows: rows };
  }

  // ---------- 作业 ----------
  A.cancel = function () {
    seq++;
    if (job) { job.dead = true; job = null; }
    A.broadcast({ t: 'cancel', id: seq });
  };
  A.start = function (opts) {
    A.cancel();
    var j = job = { id: seq, t0: performance.now(), dead: false, ban: [] };
    j.N = Math.max(1, Math.min(2000000, Math.round(A.autoN())));
    j.P = params(j.N);
    j.preview = !!(opts && opts.preview);
    j.startIndep = S.plane === 'c' && !FZ.irUses(prog.progZ0.ir, 'c');
    j.r = A.pick();
    j.onDone = opts && opts.onDone;
    j.fail = function (msg) { if (job === j) { job = null; A.onError && A.onError(msg); } };
    try {
      if (j.r === 'r1') runR1(j); else if (j.r === 'r2') runR2(j); else runR3(j);
    } catch (e) { j.fail(String(e && e.message || e)); }
  };
  function finish(j, info) {
    if (stale(j)) return;
    job = null;
    info = info || {}; info.ms = Math.round(performance.now() - j.t0); info.r = j.r; info.N = j.N; info.digits = j.preview ? 0 : digits();
    if (j.onDone) j.onDone(info);
    A.onDone && A.onDone(info);
  }

  function gpuView(j, W) {
    var pw = new D(S.view.w).div(W).toNumber(), c = S.plane === 'c' ? [Number(S.view.x), Number(S.view.y)] : cNum();
    return { pw: pw, c: c, cx: Number(S.view.x), cy: Number(S.view.y) };
  }
  // R1：GPU float32 直算
  function runR1(j) {
    var size = A.sizeFor(j), W = size[0], H = size[1], view = gpuView(j, W), tiles = tilesOf(W, H, 256, 256), k = 0, per = 4;
    A.show('gl', W, H);
    j.markBad = function (idx) { FZG.markPixel(idx % W, Math.floor(idx / W), [0.85, 0.15, 0.15, 1]); FZG.composite(); };
    j.markAll = function () { FZG.fillTarget([0.85, 0.15, 0.15, 1]); FZG.composite(); };
    FZG.beginDirect(view, j.P);
    (function batch() {
      if (stale(j)) return;
      var t0 = performance.now(), end = Math.min(tiles.length, k + Math.round(per));
      for (; k < end; k++) FZG.tileDirect(tiles[k]);
      FZG.sync();
      var dt = performance.now() - t0;
      per = Math.max(1, Math.min(400, per * (dt > 1 ? 24 / dt : 2)));
      if (k < tiles.length) { A.progress && A.progress(k / tiles.length); raf(batch); } else finish(j, { rounds: 0 });
    })();
  }
  // 从失真像素 [idx,x,y,步数,严重度] 里挑若干互不相邻的候选参考点，各算参考轨道，取寿命最长（used 最大）的一个
  function chooseRef(j, gl, W, H) {
    var cands = [], i, k, ok;
    gl = gl.filter(function (c) { return !j.ban[c[0]]; });
    gl.sort(function (a, b) { return b[3] - a[3] || b[4] - a[4]; });
    for (i = 0; i < gl.length && cands.length < Math.max(1, Math.min(8, pool.length)); i++) {
      ok = true;
      for (k = 0; k < cands.length; k++) if (Math.abs(cands[k][1] - gl[i][1]) + Math.abs(cands[k][2] - gl[i][2]) < 24) { ok = false; break; }
      if (ok) cands.push(gl[i]);
    }
    return Promise.all(cands.map(function (c) {
      return computeRef(j, c[1] + 0.5 - W / 2, c[2] + 0.5 - H / 2, W).then(function (r) { r.idx = c[0]; return r; }, function () { return { idx: c[0], used: 0 }; });
    }));
  }

  // R2：GPU 摄动
  function runR2(j) {
    var size = A.sizeFor(j), W = size[0], H = size[1], maxRounds = j.preview ? 4 : 60, round = 0, info = { rounds: 0, trace: [] };
    var q = { x: Math.floor(W / 2) + 0.5 - W / 2, y: Math.floor(H / 2) + 0.5 - H / 2 };
    A.show('gl', W, H);
    FZG.clear([0.02, 0.02, 0.03]);
    (function next(pre) {
      if (stale(j)) return;
      var getting = pre ? Promise.resolve(pre) : computeRef(j, q.x, q.y, W, function (n) { A.progress && A.progress(n / j.N * 0.3); });
      getting.then(function (r) {
        if (r.used <= 1 && j.startIndep) { info.msg = '公式在初值处无定义（例如 log(0)、除以 0），请修改迭代式或 z₀'; j.markAll(); finish(j, info); return; }
        if (stale(j)) return;
        var f = refToF32(r.ref, r.used, j.N), view = { pw: new D(S.view.w).div(W).toNumber(), c: r.c, z0: r.z0, qx: r.qx, qy: r.qy }, tiles, k = 0, per = 4;
        FZG.setRef(f.a, f.b, f.rows);
        if (!FZG.pertBegin(view, j.P, round)) throw new Error('GPU 帧缓冲不支持多渲染目标');
        tiles = tilesOf(W, H, 256, 256);
        (function batch() {
          if (stale(j)) return;
          FZG.pertResume();
          var t0 = performance.now(), end = Math.min(tiles.length, k + Math.round(per));
          for (; k < end; k++) FZG.pertTile(tiles[k]);
          FZG.pertSync(); FZG.composite();
          var dt = performance.now() - t0;
          per = Math.max(1, Math.min(400, per * (dt > 1 ? 24 / dt : 2)));
          if (k < tiles.length) { A.progress && A.progress(0.3 + 0.7 * k / tiles.length); raf(batch); return; }
          info.rounds = round + 1;
          if (round + 1 >= maxRounds) { finish(j, info); return; }
          var st = FZG.pertStatus(), gl = [], kinds = [0, 0, 0, 0, 0], i;
          for (i = 0; i < W * H; i++) { kinds[st[4 * i]]++; if (st[4 * i] === 4) gl.push([i, i % W, Math.floor(i / W), st[4 * i + 1] * 256 + st[4 * i + 2], st[4 * i + 3]]); }
          info.trace.push(gl.length); info.kinds = kinds;
          if (gl.length === 0) { info.left = 0; finish(j, info); return; }
          info.left = gl.length;
          round++;
          A.progress && A.progress(0);
          (function pick() {
            chooseRef(j, gl, W, H).then(function (rs) {
              var best = null;
              rs.forEach(function (r) {
                if (!r) return;
                if (r.used <= 1) { j.ban[r.idx] = 1; j.markBad(r.idx); }
                else if (!best || r.used > best.used) best = r;
              });
              gl = gl.filter(function (c) { return !j.ban[c[0]]; });
              if (best) { q = { x: best.qx, y: best.qy }; raf(function () { next(best); }); return; }
              if (gl.length) pick(); else finish(j, info);
            }, function (e) { if (!/cancel/.test(String(e && e.message))) { j.fail(String(e && e.message || e)); } });
          })();
        })();
      }, function (e) { if (!/cancel/.test(String(e && e.message))) { j.fail(String(e && e.message || e)); } });
    })();
  }

  // R3：CPU 摄动（worker 池并发渲染瓦片，多轮换参考点）
  function runR3(j) {
    var size = A.sizeFor(j), W = size[0], H = size[1], tw = Math.min(64, W), th = Math.max(4, Math.min(256, Math.round(Math.max(256, Math.min(16384, 4e6 / j.N)) / tw)));
    var pw = new D(S.view.w).div(W).toNumber(), round = 0, info = { rounds: 0, trace: [] }, refSeq = 0;
    var q = { x: Math.floor(W / 2) + 0.5 - W / 2, y: Math.floor(H / 2) + 0.5 - H / 2 };
    var frame = { kind: new Uint8Array(W * H), val: new Float32Array(W * H), per: new Uint8Array(W * H), zx: new Float32Array(W * H), zy: new Float32Array(W * H), gn: new Uint32Array(W * H), sev: new Float32Array(W * H), done: new Uint8Array(W * H) };
    var pal = FZ.bakePalette(FZ.PALETTES[S.pal]);
    A.show('2d', W, H);
    j.markBad = function (idx) { frame.kind[idx] = 3; frame.done[idx] = 1; A.paint2d([idx % W, Math.floor(idx / W), 1, 1], frame, W, pal, j.P); };
    j.markAll = function () { frame.kind.fill(3); frame.done.fill(1); A.paint2d([0, 0, W, H], frame, W, pal, j.P); };
    A.fill2d(W, H, [5, 5, 7]);
    (function next(pre) {
      if (stale(j)) return;
      var getting = pre ? Promise.resolve(pre) : computeRef(j, q.x, q.y, W, function (n) { A.progress && A.progress(n / j.N * 0.3); });
      getting.then(function (r) {
        if (r.used <= 1 && j.startIndep) { info.msg = '公式在初值处无定义（例如 log(0)、除以 0），请修改迭代式或 z₀'; j.markAll(); finish(j, info); return; }
        if (stale(j)) return;
        refSeq++;
        A.broadcast({ t: 'setref', id: seq, refId: refSeq, ref: r.ref });
        var tiles = tilesOf(W, H, tw, th).filter(function (t) {
          if (!round) return true;
          for (var y = t[1]; y < t[1] + t[3]; y++) for (var x = t[0]; x < t[0] + t[2]; x++) if (!frame.done[y * W + x]) return true;
          return false;
        });
        var k = 0, total = tiles.length, inflight = 0, base = round * Math.max(1, total), tot = base + total;
        info.rounds = round + 1;
        if (!total) { endRound(); return; }
        (function pumpTiles() {
          if (stale(j)) return;
          while (k + inflight < total && inflight < pool.length) {
            inflight++;
            (function (t) { acquire(function (w) {
              if (stale(j)) { w.busy = false; w.req = -1; return; }
              var mask = null, full, x, y;
              if (round) {
                full = new Uint8Array(t[2] * t[3]);
                for (y = 0; y < t[3]; y++) for (x = 0; x < t[2]; x++) full[y * t[2] + x] = frame.done[(t[1] + y) * W + t[0] + x];
                mask = full;
              }
              call(w, { t: 'tile', id: j.id, irF: prog.progF.ir, irZ0: prog.progZ0.ir, plane: S.plane, N: j.N, pw: pw, W: W, H: H, P: j.P, c: r.c, z0: r.z0, qx: r.qx, qy: r.qy, x0: t[0], y0: t[1], w: t[2], h: t[3], mask: mask }, function (m) {
                if (!m.out) { j.fail(m.msg || '瓦片计算失败'); return; }
                if (stale(j)) return;
                absorb(t, m.out, frame, W);
                A.paint2d(t, frame, W, pal, j.P);
                k++; inflight--;
                A.progress && A.progress(0.3 + 0.7 * (base + k) / tot);
                if (k >= total) endRound(); else pumpTiles();
              });
            }); })(tiles[k + inflight - 1]);
          }
        })();
        function endRound() {
          if (stale(j)) return;
          var gl = [], i;
          for (i = 0; i < W * H; i++) if (frame.kind[i] === 4 && !frame.done[i] && !j.ban[i]) gl.push([i, i % W, Math.floor(i / W), frame.gn[i], frame.sev[i]]);
          info.trace.push(gl.length);
          info.left = gl.length;
          if (gl.length === 0) info.left = 0;
          if (gl.length === 0 || round + 1 >= (j.preview ? 4 : 60)) { finish(j, info); return; }
          round++;
          A.progress && A.progress(0);
          (function pick() {
            chooseRef(j, gl, W, H).then(function (rs) {
              var best = null;
              rs.forEach(function (r) {
                if (!r) return;
                if (r.used <= 1) { j.ban[r.idx] = 1; j.markBad(r.idx); }
                else if (!best || r.used > best.used) best = r;
              });
              gl = gl.filter(function (c) { return !j.ban[c[0]]; });
              if (best) { q = { x: best.qx, y: best.qy }; raf(function () { next(best); }); return; }
              if (gl.length) pick(); else finish(j, info);
            }, function (e) { if (!/cancel/.test(String(e && e.message))) j.fail(String(e && e.message || e)); });
          })();
        }
      }, function (e) { if (!/cancel/.test(String(e && e.message))) { j.fail(String(e && e.message || e)); } });
    })();
  }
  function absorb(t, o, f, W, round) {
    for (var y = 0; y < t[3]; y++) for (var x = 0; x < t[2]; x++) {
      var k = y * t[2] + x, g = (t[1] + y) * W + t[0] + x, kd = o.kind[k];
      if (kd === 5) continue;
      f.kind[g] = kd; f.val[g] = o.val[k]; f.per[g] = o.per[k]; f.zx[g] = o.zx[k]; f.zy[g] = o.zy[k]; f.gn[g] = o.gn[k]; f.sev[g] = o.sev[k];
      f.done[g] = kd === 4 ? 0 : 1;
    }
  }
  A.shadeTile = function (o, n, pal, P, rgba) {
    var c = [0, 0, 0];
    for (var k = 0, i = 0; k < n; k++, i += 4) {
      if (o.kind[k] === 5) { rgba[i + 3] = 0; continue; }
      FZ.shade(o.kind[k], o.val[k], o.per[k], o.zx[k], o.zy[k], P, pal, c);
      rgba[i] = c[0] * 255; rgba[i + 1] = c[1] * 255; rgba[i + 2] = c[2] * 255; rgba[i + 3] = 255;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
