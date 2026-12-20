/* core-num.js — 参考轨道、像素摄动迭代、着色、调色板（纯计算） */
(function (root) {
  'use strict';
  var FZ = (root.FZ = root.FZ || {});

  // 可续算的参考轨道。返回 {ref: Float64Array[2*(N+1)], n, done, run(count)}
  // ref 的第 n 项为 z_n 的 (x,y)；参考轨道失效或逃逸过久后为 NaN
  FZ.refD = function (f, zx, zy, cx, cy, N, R2) {
    var ref = new Float64Array(2 * (N + 1)).fill(NaN), o = [0, 0];
    var st = { ref: ref, n: 0, done: false }, x = zx, y = zy, esc = -1;
    st.run = function (count) {
      var end = Math.min(st.n + count, N + 1), n, stop = false;
      for (n = st.n; n < end; n++) {
        ref[2 * n] = x; ref[2 * n + 1] = y;
        if (!(Math.abs(x) < 1e30) || !(Math.abs(y) < 1e30)) { ref[2 * n] = NaN; ref[2 * n + 1] = NaN; st.n = n; st.done = true; return true; }
        if (esc < 0 && x * x + y * y > R2) esc = n;
        if (esc >= 0 && n - esc >= 16) { stop = true; break; }
        f(x, y, cx, cy, n, o); x = o[0]; y = o[1];
      }
      st.n = stop ? n + 1 : end;
      if (st.n >= N + 1) stop = true;
      st.done = stop;
      return stop;
    };
    return st;
  };

  // Decimal 版本。z0、c 为 [Decimal, Decimal]
  FZ.refB = function (f, D, z0, c, N, R2) {
    var ref = new Float64Array(2 * (N + 1)).fill(NaN), out = [0, 0];
    var st = { ref: ref, n: 0, done: false }, z = [z0[0], z0[1]], esc = -1, R = new D(R2);
    st.run = function (count) {
      var end = Math.min(st.n + count, N + 1), n, vx, vy, stop = false;
      for (n = st.n; n < end; n++) {
        vx = z[0].toNumber(); vy = z[1].toNumber();
        ref[2 * n] = vx; ref[2 * n + 1] = vy;
        if (!(Math.abs(vx) < 1e30) || !(Math.abs(vy) < 1e30)) { ref[2 * n] = NaN; ref[2 * n + 1] = NaN; st.n = n; st.done = true; return true; }
        if (esc < 0 && z[0].times(z[0]).plus(z[1].times(z[1])).gt(R)) esc = n;
        if (esc >= 0 && n - esc >= 16) { stop = true; break; }
        f(z, c, n, out); z = [out[0], out[1]];
      }
      st.n = stop ? n + 1 : end;
      if (st.n >= N + 1) stop = true;
      st.done = stop;
      return stop;
    };
    return st;
  };

  // 用双精度或 Decimal 求参考轨道的 z0。plane 为 'c' 时 z0 可含 c；'z0' 时 z0 就是参考点坐标
  FZ.z0Of = function (progZ0, plane, cx, cy, zx0, zy0) {
    var f = FZ.genDouble(progZ0), o = [0, 0];
    if (plane === 'z0') return [zx0, zy0];
    f(0, 0, cx, cy, 0, o);
    return o;
  };

  // 周期检测状态。u 为运算的单位舍入误差（双精度 2^-53，十进制按位数）。
  // 判据：与 p 步前的距离连续缩小（上一次采样高于噪声下限才比较，跌到下限之下后冻结），并连续两次小于容差。
  // 只判"够近"会把逗留在排斥周期附近的点误判为内部
  FZ.newPeriod = function (u) {
    return { u: u, pe: [-1, -1, -1, -1, -1, -1, -1, -1], pi: [0, 0, 0, 0, 0, 0, 0, 0], sz: [0, 0, 0, 0, 0, 0, 0, 0], nv: [1, 1, 1, 1, 1, 1, 1, 1], lo: [0, 0, 0, 0, 0, 0, 0, 0], fl: [0, 0, 0, 0, 0, 0, 0, 0], md: [-1, -1, -1, -1, -1, -1, -1, -1], ce: [0, 0, 0, 0, 0, 0, 0, 0] };
  };
  // 一次检查，返回周期 1..8，没有则 0。mode：0 直算（只看 z）；2 摄动：像素 z 与 p 步前之差 =
  // (δ 之差) + (参考轨道之差)，dz = [x,y]，dh = [δ 的 x 历史, δ 的 y 历史]，ref 为参考轨道数组，
  // 参考轨道自身在周期上时只看 δ 之差；1 与 0 一样只看 z（δ 恰为 0 的像素，按 1 处理）。
  // hx/hy 为最近 8 步的 z，hx[0] 最近
  FZ.perCheck = function (st, n, zx, zy, hx, hy, dz, dh, ref, eps, mode) {
    var fl = (8 + Math.sqrt(n)) * st.u * 4, i, ax, ay, dx, dy, d, sc, m = mode, k, rx, ry, rr;
    if (m === 2 && dz[0] === 0 && dz[1] === 0) m = 1;
    for (i = 0; i < 8; i++) {
      ax = hx[i]; ay = hy[i];
      sc = Math.abs(zx) + Math.abs(zy) + Math.abs(ax) + Math.abs(ay);
      if (m === 2) {
        k = 2 * (n - 1 - i);
        rx = ref[2 * n] - ref[k]; ry = ref[2 * n + 1] - ref[k + 1];
        rr = 48 * st.u * (Math.abs(ref[2 * n]) + Math.abs(ref[2 * n + 1]) + Math.abs(ref[k]) + Math.abs(ref[k + 1]));
        fl = (8 + Math.sqrt(n)) * st.u * 4 * (Math.abs(dz[0]) + Math.abs(dz[1]) + Math.abs(dh[0][i]) + Math.abs(dh[1][i]));
        k = Math.sqrt(rx * rx + ry * ry) < rr ? 1 : 0; // 1 = 参考轨道在这个周期上自身重复，只看 δ 之差
        if (k !== st.md[i]) { st.md[i] = k; st.pi[i] = 0; } // 判别方式变了，算出的距离会跳变，这一次不做比较
        if (k) { dx = dz[0] - dh[0][i]; dy = dz[1] - dh[1][i]; sc = fl; }
        else { dx = (dz[0] - dh[0][i]) + rx; dy = (dz[1] - dh[1][i]) + ry; sc = fl + rr; }
      } else { dx = zx - ax; dy = zy - ay; sc *= 48 * (8 + n) * st.u; }
      d = Math.sqrt(dx * dx + dy * dy);
      // 偏差极小（深缩放、虚拟偏差）时平方会下溢成 0，会被误当成"恰好重复"：按最大分量缩放后再算
      if (d === 0 && (dx !== 0 || dy !== 0)) { ax = Math.abs(dx) >= Math.abs(dy) ? Math.abs(dx) : Math.abs(dy); d = ax * Math.sqrt((dx / ax) * (dx / ax) + (dy / ax) * (dy / ax)); }
      if (st.pi[i]) st.sz[i] = st.pe[i] >= 0 && d <= 0.95 * st.pe[i] ? st.sz[i] + 1 : 0;
      st.pe[i] = d; st.pi[i] = d > sc ? 1 : 0; if (st.pi[i]) st.nv[i] = 0;
      st.ce[i] = d < eps ? st.ce[i] + 1 : 0;
      st.fl[i] = sc; if (d > sc && d < eps) st.lo[i] = 1;
    }
    // 候选周期取最小（周期 2、3… 往往同时满足）：先看"连续两次缩小"的；没有则看从未高于噪声下限且小于容差的
    // （开始检查时已收敛）；再没有则看严格重复的。候选还要连续两次小于容差才判定。
    // 不认"只缩小过一次"：轨道刚落到排斥周期上的那一步也算一次缩小
    for (i = 0; i < 8; i++) if (st.sz[i] >= 2) return st.ce[i] >= 2 ? i + 1 : 0;
    for (i = 0; i < 8; i++) if (st.nv[i] && st.pe[i] < eps) return st.ce[i] >= 2 ? i + 1 : 0;
    // 收敛极快、只来得及缩一次的：要求它是逐渐进入噪声区的（有过一次高于下限却小于容差的采样），最后一次有效比较是缩小，且现在已在下限之内
    for (i = 0; i < 8; i++) if (st.lo[i] && st.sz[i] >= 1 && st.pe[i] <= st.fl[i]) return st.ce[i] >= 2 ? i + 1 : 0;
    for (i = 0; i < 8; i++) if (st.pe[i] === 0) return st.ce[i] >= 2 ? i + 1 : 0;
    return 0;
  };

  // 摄动迭代一个像素。P = {R2, invLogD, invLogR, eps2, g2, interior}
  // 结果写入 res = [kind, val, per, zx, zy, sev, gn]；kind：0 逃逸 1 周期 2 未判定 3 无定义 4 失真；sev/gn = 失真严重度与发生步数
  FZ.pixelDelta = function (fd, ref, N, z0x, z0y, d0x, d0y, cx, cy, dcx, dcy, P, res) {
    var o = [0, 0, 0, 0], azx = ref[0], azy = ref[1], dzx = d0x, dzy = d0y, ax;
    var hx = [0, 0, 0, 0, 0, 0, 0, 0], hy = [0, 0, 0, 0, 0, 0, 0, 0], dhx = hx.slice(), dhy = hy.slice(), i, n, r2, d2, per, ps = FZ.newPeriod(1.1102230246251565e-16);
    // 参考点像素（偏差恒为 0）：z 就是参考轨道，周期判断另用一条不影响 z 的微小"虚拟偏差"，
    // 判据便与其他像素一致（只看偏差自身的消长）；只看 z 的话，参考轨道在双精度下恰好重复时会被误判成周期
    var refMode = d0x === 0 && d0y === 0 && dcx === 0 && dcy === 0, vx = 1e-200, vy = 0, o2 = [0, 0, 0, 0], ex, ey;
    var zx = azx + dzx, zy = azy + dzy;
    res[0] = 2; res[1] = 0; res[2] = 0; res[5] = 0;
    for (n = 0; ; n++) {
      if (isNaN(azx)) { if (n === 0) { res[0] = 3; return; } res[0] = 4; res[5] = 1e30; res[6] = n; return; }
      r2 = zx * zx + zy * zy;
      if (r2 > P.R2) {
        res[0] = 0; res[1] = n + 1 - Math.log(Math.max(Math.log(r2) * 0.5 * P.invLogR, 1e-300)) * P.invLogD;
        return;
      }
      if (!(r2 < 1e300)) { res[0] = 3; return; }
      d2 = dzx * dzx + dzy * dzy;
      if (d2 > 0 && r2 < P.g2 * d2) { res[0] = 4; res[5] = Math.sqrt(d2 / (r2 + 1e-300)); res[6] = n; return; }
      if (d2 === 0 && (dzx !== 0 || dzy !== 0) && r2 < 1e-300) { // 偏差小到平方下溢：按最大分量缩放再比
        ax = Math.max(Math.max(Math.abs(zx), Math.abs(zy)), Math.max(Math.abs(dzx), Math.abs(dzy)));
        r2 = (zx / ax) * (zx / ax) + (zy / ax) * (zy / ax); d2 = (dzx / ax) * (dzx / ax) + (dzy / ax) * (dzy / ax);
        if (r2 < P.g2 * d2) { res[0] = 4; res[5] = Math.sqrt(d2 / (r2 + 1e-300)); res[6] = n; return; }
      }
      ex = refMode ? vx : dzx; ey = refMode ? vy : dzy;
      if (P.interior === 1 && n >= 8 && (n & 7) === 0) {
        per = FZ.perCheck(ps, n, zx, zy, hx, hy, [ex, ey], [dhx, dhy], ref, P.eps || Math.sqrt(P.eps2), 2);
        if (per) { res[0] = 1; res[1] = n; res[2] = per; return; }
      }
      if (n >= N) { res[3] = zx; res[4] = zy; return; }
      for (i = 7; i > 0; i--) { hx[i] = hx[i - 1]; hy[i] = hy[i - 1]; dhx[i] = dhx[i - 1]; dhy[i] = dhy[i - 1]; }
      hx[0] = zx; hy[0] = zy; dhx[0] = ex; dhy[0] = ey;
      var nx = ref[2 * n + 2], ny = ref[2 * n + 3];
      if (isNaN(nx)) { res[0] = 4; res[5] = Math.sqrt(d2 / (r2 + 1e-300)); res[6] = n + 1; return; }
      fd(azx, azy, dzx, dzy, cx, cy, dcx, dcy, n, o);
      if (refMode) fd(azx, azy, vx, vy, cx, cy, dcx, dcy, n, o2);
      dzx = o[2]; dzy = o[3]; azx = nx; azy = ny;
      if (refMode) { vx = o2[2]; vy = o2[3]; if (vx === 0 && vy === 0) vx = 1e-200; } // 下溢成 0（例如经过临界点）就重新注入
      zx = azx + dzx; zy = azy + dzy;
    }
  };

  // 摄动渲染一块矩形像素（行 0 在下方，与 gl_FragCoord 一致）。
  // cfg = {fd, fz0d, ref, N, pw, W, H, plane, c:[参考 c 或常数 c], z0:[参考 z0], qx, qy}，qx/qy 为参考点相对帧中心的像素坐标
  // mask 为 null 或本瓦片的 Uint8Array（长度 w*h，非 0 = 已定，跳过）。out = {kind,val,per,zx,zy,sev}，长度 w*h；跳过的像素 kind 记 5
  FZ.tileDelta = function (cfg, x0, y0, w, h, mask, out) {
    var fd = cfg.fd, fz = cfg.fz0d, ref = cfg.ref, N = cfg.N, pw = cfg.pw, P = cfg.P, W = cfg.W, H = cfg.H;
    var res = [0, 0, 0, 0, 0, 0, 0], o = [0, 0, 0, 0], i, j, k = 0, dx, dy, d0x, d0y, jul = cfg.plane === 'z0';
    for (j = y0; j < y0 + h; j++) for (i = x0; i < x0 + w; i++, k++) {
      if (i === x0 && cfg.alive && !cfg.alive()) return;
      if (mask && mask[k]) { out.kind[k] = 5; continue; }
      dx = (i + 0.5 - W / 2 - cfg.qx) * pw; dy = (j + 0.5 - H / 2 - cfg.qy) * pw;
      if (jul) { d0x = dx; d0y = dy; } else if (!fz) { d0x = 0; d0y = 0; } else { fz(0, 0, 0, 0, cfg.c[0], cfg.c[1], dx, dy, 0, o); d0x = o[2]; d0y = o[3]; }
      FZ.pixelDelta(fd, ref, N, cfg.z0[0], cfg.z0[1], d0x, d0y, cfg.c[0], cfg.c[1], jul ? 0 : dx, jul ? 0 : dy, P, res);
      out.kind[k] = res[0]; out.val[k] = res[1]; out.per[k] = res[2]; out.zx[k] = res[3]; out.zy[k] = res[4]; out.sev[k] = res[5]; out.gn[k] = res[6];
    }
  };
  FZ.newTileOut = function (n) { return { kind: new Uint8Array(n), val: new Float32Array(n), per: new Uint8Array(n), zx: new Float32Array(n), zy: new Float32Array(n), sev: new Float32Array(n), gn: new Uint32Array(n) }; };

  // 光滑着色用的“次数”：|f(z)| 在大圆上的增长级数，估不出时取 2
  FZ.estimateDegree = function (prog) {
    var f = FZ.genDouble(prog), o = [0, 0], s = 0, k = 0, i, m;
    for (i = 0; i < 8; i++) {
      f(1e5 * Math.cos(i * 0.7853981633974483), 1e5 * Math.sin(i * 0.7853981633974483), 0, 0, 0, o);
      m = Math.hypot(o[0], o[1]);
      if (isFinite(m) && m > 1e3) { s += Math.log(Math.log(m)) / Math.log(Math.log(1e5)); k++; }
    }
    return k >= 6 ? Math.min(64, Math.max(1.05, s / k)) : 2;
  };

  // ---- 调色板与着色（与 GLSL 的 shade 一致） ----
  FZ.PALETTES = {
    '蓝橙': [[0, 0, 7, 100], [0.16, 32, 107, 203], [0.42, 237, 255, 255], [0.6425, 255, 170, 0], [0.8575, 0, 2, 0], [1, 0, 7, 100]],
    '火焰': [[0, 0, 0, 0], [0.3, 120, 20, 0], [0.6, 255, 120, 0], [0.85, 255, 230, 80], [1, 255, 255, 255]],
    '海洋': [[0, 0, 10, 40], [0.4, 0, 120, 160], [0.7, 120, 220, 220], [1, 255, 255, 255]],
    '彩虹': [[0, 130, 60, 180], [0.25, 0, 160, 120], [0.5, 160, 210, 60], [0.75, 230, 110, 40], [1, 130, 60, 180]],
    '灰度': [[0, 0, 0, 0], [1, 255, 255, 255]],
    '蓝白': [[0, 10, 20, 90], [0.5, 80, 160, 255], [1, 255, 255, 255]]
  };
  FZ.bakePalette = function (stops) {
    var pal = new Uint8Array(3 * 1024), i, j, t, a, b, k = 0;
    for (i = 0; i < 1024; i++) {
      t = i / 1023;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      a = stops[k]; b = stops[k + 1];
      t = (t - a[0]) / (b[0] - a[0] || 1);
      for (j = 0; j < 3; j++) pal[3 * i + j] = Math.round(a[j + 1] + (b[j + 1] - a[j + 1]) * t);
    }
    return pal;
  };
  function hsl(h, s, l, out) {
    var r = Math.abs((h * 6 + 0) % 6) - 3, g = Math.abs((h * 6 + 4) % 6) - 3, b = Math.abs((h * 6 + 2) % 6) - 3;
    function q(x) { x = Math.min(1, Math.max(0, Math.abs(x) - 1)); return l + s * (x - 0.5) * (1 - Math.abs(2 * l - 1)); }
    out[0] = q(r); out[1] = q(g); out[2] = q(b);
  }
  FZ.shade = function (kind, val, per, zx, zy, P, pal, out) {
    if (kind === 0) {
      var t = val / P.cycle; t -= Math.floor(t);
      var i = 3 * Math.min(1023, Math.max(0, Math.round(t * 1023)));
      out[0] = pal[i] / 255; out[1] = pal[i + 1] / 255; out[2] = pal[i + 2] / 255;
    } else if (kind === 1) {
      var hp = per * 0.618034; hp -= Math.floor(hp);
      hsl(hp, 0.55, 0.22 + 0.50 * (1 - Math.exp(-val * 0.016)), out);
    } else if (kind === 3) { out[0] = 0.85; out[1] = 0.15; out[2] = 0.15; }
    else if (P.interior === 2) {
      var m = Math.hypot(zx, zy);
      if (m < 1e-20) { out[0] = out[1] = out[2] = 0.5; return; }
      hsl(Math.atan2(zy, zx) * 0.15915494 + 0.5, 0.75, 0.62 - 0.30 * Math.sqrt(m / Math.sqrt(P.R2)), out);
    } else { out[0] = 0.02; out[1] = 0.02; out[2] = 0.03; }
  }
})(typeof window !== 'undefined' ? window : globalThis);
