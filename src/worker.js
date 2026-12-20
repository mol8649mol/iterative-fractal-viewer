/* worker.js — CPU 摄动渲染的 worker 逻辑。主线程与 Worker 共用同一份代码 */
(function (root) {
  'use strict';
  var FZ = root.FZ;
  // post(msg, transfer)：发消息回主线程。返回 {onmessage}
  FZ.workerLogic = function (post) {
    var D = root.Decimal, cache = {}, ref = null, refId = 0, refToken = 0, tileToken = 0;
    function prog(ir) { return { ir: ir, out: ir.length - 1 }; }
    function get(ir) { var k = JSON.stringify(ir); if (!cache[k]) cache[k] = { fd: FZ.genDelta(prog(ir)), f: FZ.genDouble(prog(ir)) }; return cache[k]; }
    function getB(ir) { var c = get(ir); if (!c.fb) c.fb = FZ.genDecimal(prog(ir), D); return c.fb; }
    function evD(ir, z, c, n) { var o = [0, 0]; getB(ir)(z, c, n, o); return o; }
    function evN(ir, zx, zy, cx, cy, n) { var o = [0, 0]; get(ir).f(zx, zy, cx, cy, n, o); return o; }
    var Z = function () { return [new D(0), new D(0)]; };
    // 平面变量以外的常数（Julia 模式的 c）
    function cDec(m) { return evD(m.irC, Z(), Z(), 0); }
    function cNum(m) { return evN(m.irC, 0, 0, 0, 0, 0); }
    // 按字符串坐标建参考轨道计算器（十进制，精确）
    function refState(m) {
      var big = m.digits > 15, c, z0;
      if (big) {
        D.set({ precision: m.digits });
        c = m.plane === 'c' ? [new D(m.sx), new D(m.sy)] : cDec(m);
        z0 = m.plane === 'z0' ? [new D(m.sx), new D(m.sy)] : evD(m.irZ0, Z(), c, 0);
        return FZ.refB(getB(m.irF), D, z0, c, m.N, m.R2);
      }
      c = m.plane === 'c' ? [Number(m.sx), Number(m.sy)] : cNum(m);
      z0 = m.plane === 'z0' ? c.slice() : evN(m.irZ0, 0, 0, c[0], c[1], 0);
      return FZ.refD(get(m.irF).f, z0[0], z0[1], c[0], c[1], m.N, m.R2);
    }
    // 参考点的 z0 与 c 的数值（双精度），供像素迭代用
    function refNums(m) {
      var c = m.plane === 'c' ? [Number(m.sx), Number(m.sy)] : cNum(m), z0;
      if (m.plane === 'z0') z0 = [Number(m.sx), Number(m.sy)];
      else if (m.digits > 15) { D.set({ precision: m.digits }); z0 = evD(m.irZ0, Z(), [new D(m.sx), new D(m.sy)], 0).map(function (v) { return v.toNumber(); }); }
      else z0 = evN(m.irZ0, 0, 0, c[0], c[1], 0);
      return { c: c, z0: z0 };
    }
    function startRef(m) {
      var token = ++refToken, t0 = Date.now(), st, prog = 0;
      try { st = refState(m); } catch (err) { post({ t: 'ref', id: m.id, ok: false, msg: String(err && err.message || err) }); return; }
      (function step() {
        if (token !== refToken) return;
        var done = false, n;
        do { done = st.run(2000); } while (!done && Date.now() - t0 < 40);
        n = st.n;
        if (n > prog) { prog = n + 20000; post({ t: 'refprog', id: m.id, n: n }); }
        if (!done) { setTimeout(step, 0); return; }
        post({ t: 'ref', id: m.id, ok: true, ref: st.ref, used: st.n }, [st.ref.buffer]);
      })();
    }
    function doTile(m) {
      var token = ++tileToken, w = m.w, h = m.h, out = FZ.newTileOut(w * h), g = get(m.irF);
      FZ.tileDelta({
        fd: g.fd, fz0d: m.plane === 'c' ? get(m.irZ0).fd : null, ref: ref, N: m.N, pw: m.pw, W: m.W, H: m.H, plane: m.plane,
        c: m.c, z0: m.z0, qx: m.qx, qy: m.qy, P: m.P, alive: function () { return token === tileToken; }
      }, m.x0, m.y0, w, h, m.mask || null, out);
      post({ t: 'tile', id: m.id, out: out }, [out.kind.buffer, out.val.buffer, out.per.buffer, out.zx.buffer, out.zy.buffer, out.sev.buffer, out.gn.buffer]);
    }
    // 探针：单点任意精度轨道摘要
    function doProbe(m) {
      var t0 = Date.now(), res = [0, 0, 0, 0, 0, 0, 0], o = [0, 0], vals = [], n, vx, vy, q, fd, P, big = m.digits > 15, c, z;
      D.set({ precision: m.digits });
      c = m.plane === 'c' ? [new D(m.sx), new D(m.sy)] : cDec(m);
      if (big) {
        z = m.plane === 'z0' ? [new D(m.sx), new D(m.sy)] : evD(m.irZ0, Z(), c, 0);
        var fb = getB(m.irF), hdx = [], hdy = [], pd = [], sd = [], ce = [], pi, dd, ddx, ddy, ox, oy, epsD = new D(Math.sqrt(m.P.eps2)), nz = new D(10).pow(-(m.digits - 4)), sc = nz.times(100), best;
        for (pi = 0; pi < 8; pi++) { hdx.push(null); hdy.push(null); pd.push(null); sd.push(0); ce.push(0); }
        for (n = 0; ; n++) {
          vx = z[0].toSignificantDigits(12).toString(); vy = z[1].toSignificantDigits(12).toString();
          if (vals.length < 8) vals.push([vx, vy]);
          if (!z[0].isFinite() || !z[1].isFinite()) { res[0] = 3; res[1] = n; break; }
          q = z[0].times(z[0]).plus(z[1].times(z[1]));
          if (q.gt(m.R2)) { res[0] = 0; res[1] = n; break; }
          if (m.P.interior === 1 && n >= 8 && (n & 7) === 0) {
            // 与 FZ.perCheck 同一判据（Decimal 版）：距离连续缩小两次的周期里取最小的，它还要连续两次小于容差；
            // 没有则看已跌到舍入噪声以下（或恰好重复）的最小周期。逗留在排斥周期上的点每 8 步距离增大，计数会被清零
            best = 0; var cand = 0;
            for (pi = 1; pi <= 8; pi++) {
              ox = hdx[pi - 1]; oy = hdy[pi - 1];
              if (!ox) { ce[pi - 1] = 0; sd[pi - 1] = 0; pd[pi - 1] = null; continue; }
              ddx = z[0].minus(ox); ddy = z[1].minus(oy); dd = ddx.times(ddx).plus(ddy.times(ddy)).sqrt();
              if (pd[pi - 1] && pd[pi - 1].gt(sc)) sd[pi - 1] = dd.lte(pd[pi - 1].times(0.95)) ? sd[pi - 1] + 1 : 0;
              pd[pi - 1] = dd;
              ce[pi - 1] = dd.lt(epsD) ? ce[pi - 1] + 1 : 0;
              if (!cand && sd[pi - 1] >= 2) cand = pi;
            }
            if (cand) { if (ce[cand - 1] >= 2) best = cand; }
            else for (pi = 1; pi <= 8; pi++) {
              if (pd[pi - 1] && ce[pi - 1] >= 2 && (pd[pi - 1].lte(sc) || pd[pi - 1].isZero())) { best = pi; break; }
            }
            if (best) { res[0] = 1; res[1] = n; res[2] = best; break; }
          }
          if (n >= m.N) { res[0] = 2; break; }
          hdx.unshift(z[0]); hdy.unshift(z[1]); hdx.pop(); hdy.pop();
          fb(z, c, n, o); z = [o[0], o[1]];
        }
      } else {
        var num = refNums(m), f = get(m.irF).f, x = num.z0[0], y = num.z0[1], r2, hx = [0, 0, 0, 0, 0, 0, 0, 0], hy = [0, 0, 0, 0, 0, 0, 0, 0], i, pp, ps = FZ.newPeriod(1.1102230246251565e-16);
        for (n = 0; ; n++) {
          if (vals.length < 8) vals.push([x.toPrecision(12), y.toPrecision(12)]);
          r2 = x * x + y * y;
          if (r2 > m.R2) { res[0] = 0; res[1] = n; break; }
          if (!(r2 < 1e300)) { res[0] = 3; break; }
          if (m.P.interior === 1 && n >= 8 && (n & 7) === 0) { pp = FZ.perCheck(ps, n, x, y, hx, hy, null, null, null, Math.sqrt(m.P.eps2), 0); if (pp) { res[0] = 1; res[1] = n; res[2] = pp; break; } }
          if (n >= m.N) { res[0] = 2; break; }
          for (i = 7; i > 0; i--) { hx[i] = hx[i - 1]; hy[i] = hy[i - 1]; }
          hx[0] = x; hy[0] = y;
          f(x, y, num.c[0], num.c[1], n, o); x = o[0]; y = o[1];
        }
      }
      post({ t: 'probe', id: m.id, kind: res[0], n: res[1], per: res[2], vals: vals, ms: Date.now() - t0, digits: m.digits });
    }
    return {
      onmessage: function (m) {
        try {
          if (m.t === 'ref') startRef(m);
          else if (m.t === 'cancel') { refToken++; tileToken++; }
          else if (m.t === 'setref') { ref = m.ref; refId = m.refId; }
          else if (m.t === 'tile') doTile(m);
          else if (m.t === 'probe') doProbe(m);
        } catch (err) { post({ t: 'error', id: m.id, msg: String(err && err.message || err) }); }
      },
      refId: function () { return refId; }
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
