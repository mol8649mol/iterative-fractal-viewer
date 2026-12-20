/* core-gen.js — IR → JS(double / 摄动δ / Decimal) 与 GLSL 代码 */
(function (root) {
  'use strict';
  var FZ = (root.FZ = root.FZ || {});

  // ---- 双精度复数函数：o = [x, y] ----
  var H = {};
  H.sqrt = function (x, y, o) {
    if (x === 0 && y === 0) { o[0] = x; o[1] = y; return; }
    var m = Math.max(Math.abs(x), Math.abs(y)), t = x / m, u = y / m;
    var w = Math.sqrt(m) * Math.sqrt((Math.hypot(t, u) + Math.abs(t)) * 0.5), s;
    if (x >= 0) { o[0] = w; o[1] = y / (2 * w); }
    else { s = y < 0 ? -w : w; o[1] = s; o[0] = y / (2 * s); }
  };
  H.exp = function (x, y, o) { var e = Math.exp(x); o[0] = e * Math.cos(y); o[1] = e * Math.sin(y); };
  H.log = function (x, y, o) { o[0] = Math.log(Math.hypot(x, y)); o[1] = Math.atan2(y, x); };
  H.sin = function (x, y, o) { o[0] = Math.sin(x) * Math.cosh(y); o[1] = Math.cos(x) * Math.sinh(y); };
  H.cos = function (x, y, o) { o[0] = Math.cos(x) * Math.cosh(y); o[1] = -Math.sin(x) * Math.sinh(y); };
  H.tan = function (x, y, o) { var cy = Math.cosh(2 * y), d = 1 + Math.cos(2 * x) / cy; o[0] = Math.sin(2 * x) / cy / d; o[1] = Math.tanh(2 * y) / d; };
  H.sinh = function (x, y, o) { o[0] = Math.sinh(x) * Math.cos(y); o[1] = Math.cosh(x) * Math.sin(y); };
  H.cosh = function (x, y, o) { o[0] = Math.cosh(x) * Math.cos(y); o[1] = Math.sinh(x) * Math.sin(y); };
  H.tanh = function (x, y, o) { var cx = Math.cosh(2 * x), d = 1 + Math.cos(2 * y) / cx; o[0] = Math.tanh(2 * x) / d; o[1] = Math.sin(2 * y) / cx / d; };
  var TRANS = { sqrt: 1, exp: 1, log: 1, sin: 1, cos: 1, tan: 1, sinh: 1, cosh: 1, tanh: 1 };
  function rnd(x) { return Math.floor(x + 0.5); }
  var STEPF = { floor: Math.floor, ceil: Math.ceil, round: rnd, sign: function (x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }, frac: function (x) { return x - Math.floor(x); } };
  function rdiv(x, y, bx, by, o) { // 稳定复数除法 (x+iy)/(bx+iby)
    var r = Math.max(Math.abs(bx), Math.abs(by)), d;
    if (r === 0) { o[0] = x / r; o[1] = y / r; return; }
    bx /= r; by /= r; d = bx * bx + by * by;
    o[0] = (x * bx + y * by) / d / r; o[1] = (y * bx - x * by) / d / r;
  }
  H.abs = function (x, y, o) { o[0] = Math.hypot(x, y); o[1] = 0; };
  H.arg = function (x, y, o) { o[0] = Math.atan2(y, x); o[1] = 0; };
  ['re', 'im', 'conj'].forEach(function (f) {
    H[f] = function (x, y, o) { o[0] = x; o[1] = f === 're' ? 0 : f === 'im' ? (o[0] = y, 0) : -y; };
  });
  Object.keys(STEPF).forEach(function (f) { H[f] = function (x, y, o) { o[0] = STEPF[f](x); o[1] = 0; }; });

  // ---- 摄动规则：已知参考值 (ax,ay) 与扰动 (dx,dy)，求函数值的扰动 ----
  var T1 = [0, 0], T2 = [0, 0], T3 = [0, 0];
  var G = {};
  function mul2(p, q, s, o) { var a = p[0], b = p[1], c = q[0], d = q[1]; o[0] = s * 2 * (a * c - b * d); o[1] = s * 2 * (a * d + b * c); }
  G.sqrt = function (ax, ay, dx, dy, o) {
    H.sqrt(ax + dx, ay + dy, T1); H.sqrt(ax, ay, T2);
    var ex = T1[0] + T2[0], ey = T1[1] + T2[1];
    if (ex === 0 && ey === 0) { o[0] = 0; o[1] = 0; return; }
    rdiv(dx, dy, ex, ey, o);
  };
  G.exp = function (ax, ay, dx, dy, o) {
    var em = Math.expm1(dx), c1 = -2 * Math.sin(dy / 2) * Math.sin(dy / 2);
    var wx = em + c1 + em * c1, wy = (1 + em) * Math.sin(dy), e = Math.exp(ax), c = Math.cos(ay), s = Math.sin(ay);
    o[0] = e * (c * wx - s * wy); o[1] = e * (c * wy + s * wx);
  };
  G.log = function (ax, ay, dx, dy, o) {
    rdiv(dx, dy, ax, ay, T1);
    var u = T1[0], v = T1[1];
    o[0] = 0.5 * Math.log1p(2 * u + u * u + v * v); o[1] = Math.atan2(v, 1 + u);
  };
  G.sin = function (ax, ay, dx, dy, o) { H.cos(ax + dx / 2, ay + dy / 2, T1); H.sin(dx / 2, dy / 2, T2); mul2(T1, T2, 1, o); };
  G.cos = function (ax, ay, dx, dy, o) { H.sin(ax + dx / 2, ay + dy / 2, T1); H.sin(dx / 2, dy / 2, T2); mul2(T1, T2, -1, o); };
  G.tan = function (ax, ay, dx, dy, o) { H.sin(dx, dy, T1); H.cos(ax + dx, ay + dy, T2); H.cos(ax, ay, T3); rdiv(T1[0], T1[1], T2[0] * T3[0] - T2[1] * T3[1], T2[0] * T3[1] + T2[1] * T3[0], o); };
  G.sinh = function (ax, ay, dx, dy, o) { H.cosh(ax + dx / 2, ay + dy / 2, T1); H.sinh(dx / 2, dy / 2, T2); mul2(T1, T2, 1, o); };
  G.cosh = function (ax, ay, dx, dy, o) { H.sinh(ax + dx / 2, ay + dy / 2, T1); H.sinh(dx / 2, dy / 2, T2); mul2(T1, T2, 1, o); };
  G.tanh = function (ax, ay, dx, dy, o) { H.sinh(dx, dy, T1); H.cosh(ax + dx, ay + dy, T2); H.cosh(ax, ay, T3); rdiv(T1[0], T1[1], T2[0] * T3[0] - T2[1] * T3[1], T2[0] * T3[1] + T2[1] * T3[0], o); };

  // ---- 常量折叠 ----
  FZ.fold = function (a) {
    if (!a || typeof a !== 'object' || a.k === 'num' || a.k === 'var') return a;
    if (a.k === 'neg') { var f = FZ.fold(a.a); return f.k === 'num' ? { k: 'num', re: -f.re === 0 ? 0 : -f.re, im: -f.im === 0 ? 0 : -f.im } : { k: 'neg', a: f }; }
    if (a.k === 'bin') {
      var x = FZ.fold(a.a), y = FZ.fold(a.b);
      if (x.k !== 'num' || y.k !== 'num') return { k: 'bin', op: a.op, a: x, b: y };
      var d = x.re * x.re + x.im * x.im;
      return { k: 'num', re: a.op === '+' ? x.re + y.re : a.op === '-' ? x.re - y.re : a.op === '*' ? x.re * y.re - x.im * y.im : (x.re * y.re + x.im * y.im) / d,
        im: a.op === '+' ? x.im + y.im : a.op === '-' ? x.im - y.im : a.op === '*' ? x.re * y.im + x.im * y.re : (x.im * y.re - x.re * y.im) / d };
    }
    var xs = a.args.map(FZ.fold);
    if (TRANS[a.fn] && xs.every(function (v) { return v.k === 'num'; })) { H[a.fn](xs[0].re, xs[0].im, T1); return { k: 'num', re: T1[0], im: T1[1] }; }
    return { k: 'call', fn: a.fn, args: xs };
  };

  function fnum(v) { return String(v); }
  // ---- JS 双精度直接求值：f(zx,zy,cx,cy,n,out) ----
  FZ.genDouble = function (prog) {
    var L = [], ir = prog.ir, i, s, A, Bx, ref;
    for (i = 0; i < ir.length; i++) {
      s = ir[i]; A = 'a' + s.a; Bx = 'a' + s.b; ref = 'a' + i;
      if (s.op === 'num') L.push('var ' + ref + 'x=' + fnum(s.re) + ',' + ref + 'y=' + fnum(s.im) + ';');
      else if (s.op === 'var') L.push(s.name === 'n' ? 'var ' + ref + 'x=n,' + ref + 'y=0;' : 'var ' + ref + 'x=' + s.name + 'x,' + ref + 'y=' + s.name + 'y;');
      else if (s.op === 'neg') L.push('var ' + ref + 'x=-' + A + 'x,' + ref + 'y=-' + A + 'y;');
      else if (s.op === 'add' || s.op === 'sub') L.push('var ' + ref + 'x=' + A + 'x' + (s.op==='add'?'+':'-') + Bx + 'x,' + ref + 'y=' + A + 'y' + (s.op==='add'?'+':'-') + Bx + 'y;');
      else if (s.op === 'mul') L.push('var ' + ref + 'x=' + A + 'x*' + Bx + 'x-' + A + 'y*' + Bx + 'y,' + ref + 'y=' + A + 'x*' + Bx + 'y+' + A + 'y*' + Bx + 'x;');
      else if (s.op === 'div') L.push('var ' + ref + 'd=' + Bx + 'x*' + Bx + 'x+' + Bx + 'y*' + Bx + 'y;var ' + ref + 'x=(' + A + 'x*' + Bx + 'x+' + A + 'y*' + Bx + 'y)/' + ref + 'd,' + ref + 'y=(' + A + 'y*' + Bx + 'x-' + A + 'x*' + Bx + 'y)/' + ref + 'd;');
      else if (s.op === 're' || s.op === 'im' || s.op === 'conj') L.push('var ' + ref + 'x=' + (s.op === 'im' ? A + 'y' : A + 'x') + ',' + ref + 'y=' + (s.op === 're' ? '0' : s.op === 'im' ? '0' : '-' + A + 'y') + ';');
      else L.push('H.' + s.op + '(' + A + 'x,' + A + 'y,T);var ' + ref + 'x=T[0],' + ref + 'y=T[1];');
    }
    L.push('out[0]=a' + prog.out + 'x;out[1]=a' + prog.out + 'y;');
    return new Function('H', 'T', 'return function(zx,zy,cx,cy,n,out){' + L.join('') + '}')(H, T1);
  };

  // ---- JS 摄动求值：f(zx,zy,dzx,dzy,cx,cy,dcx,dcy,n,out) → out=[参考值x,y, 扰动x,y] ----
  FZ.genDelta = function (prog) {
    var L = [], ir = prog.ir, i, s, A, Bx, U, V, r, ref, d, need = {};
    for (i = 0; i < ir.length; i++) { s = ir[i]; if (s.a !== undefined) need[s.a] = 1; if (s.b !== undefined) need[s.b] = 1; }
    function head(i) { return 'var a' + i + 'x,a' + i + 'y,d' + i + 'x,d' + i + 'y;'; }
    for (i = 0; i < ir.length; i++) {
      s = ir[i]; r = 'a' + i; d = 'd' + i; A = 'a' + s.a; Bx = 'a' + s.b; U = 'd' + s.a; V = 'd' + s.b;
      if (s.op === 'num') L.push('var ' + r + 'x=' + fnum(s.re) + ',' + r + 'y=' + fnum(s.im) + ',' + d + 'x=0,' + d + 'y=0;');
      else if (s.op === 'var') L.push(s.name === 'n' ? 'var ' + r + 'x=n,' + r + 'y=0,' + d + 'x=0,' + d + 'y=0;' : 'var ' + r + 'x=' + s.name + 'x,' + r + 'y=' + s.name + 'y,' + d + 'x=d' + s.name + 'x,' + d + 'y=d' + s.name + 'y;');
      else if (s.op === 'neg') L.push('var ' + r + 'x=-' + A + 'x,' + r + 'y=-' + A + 'y,' + d + 'x=-' + U + 'x,' + d + 'y=-' + U + 'y;');
      else if (s.op === 'add' || s.op === 'sub') L.push('var ' + r + 'x=' + A + 'x' + (s.op==='add'?'+':'-') + Bx + 'x,' + r + 'y=' + A + 'y' + (s.op==='add'?'+':'-') + Bx + 'y,' + d + 'x=' + U + 'x' + (s.op==='add'?'+':'-') + V + 'x,' + d + 'y=' + U + 'y' + (s.op==='add'?'+':'-') + V + 'y;');
      else if (s.op === 'mul') L.push('var ' + r + 'x=' + A + 'x*' + Bx + 'x-' + A + 'y*' + Bx + 'y,' + r + 'y=' + A + 'x*' + Bx + 'y+' + A + 'y*' + Bx + 'x,' + d + 'x=' + A + 'x*' + V + 'x-' + A + 'y*' + V + 'y+' + Bx + 'x*' + U + 'x-' + Bx + 'y*' + U + 'y+' + U + 'x*' + V + 'x-' + U + 'y*' + V + 'y,' + d + 'y=' + A + 'x*' + V + 'y+' + A + 'y*' + V + 'x+' + Bx + 'x*' + U + 'y+' + Bx + 'y*' + U + 'x+' + U + 'x*' + V + 'y+' + U + 'y*' + V + 'x;');
      else if (s.op === 'div') L.push('var ' + r + 'd=' + Bx + 'x*' + Bx + 'x+' + Bx + 'y*' + Bx + 'y,' + r + 'x=(' + A + 'x*' + Bx + 'x+' + A + 'y*' + Bx + 'y)/' + r + 'd,' + r + 'y=(' + A + 'y*' + Bx + 'x-' + A + 'x*' + Bx + 'y)/' + r + 'd,e' + i + 'x=' + Bx + 'x+' + V + 'x,e' + i + 'y=' + Bx + 'y+' + V + 'y,t' + i + '=e' + i + 'x*e' + i + 'x+e' + i + 'y*e' + i + 'y,w' + i + 'x=' + U + 'x-(' + r + 'x*' + V + 'x-' + r + 'y*' + V + 'y),w' + i + 'y=' + U + 'y-(' + r + 'x*' + V + 'y+' + r + 'y*' + V + 'x);' + d + 'x=(w' + i + 'x*e' + i + 'x+w' + i + 'y*e' + i + 'y)/t' + i + ';' + d + 'y=(w' + i + 'y*e' + i + 'x-w' + i + 'x*e' + i + 'y)/t' + i + ';');
      else if (TRANS[s.op]) L.push('H.' + s.op + '(' + A + 'x,' + A + 'y,T1);var ' + r + 'x=T1[0],' + r + 'y=T1[1];G.' + s.op + '(' + A + 'x,' + A + 'y,' + U + 'x,' + U + 'y,T3);var ' + d + 'x=T3[0],' + d + 'y=T3[1];');
      else if (s.op === 're' || s.op === 'im' || s.op === 'conj') L.push('var ' + r + 'x=' + (s.op === 'im' ? A + 'y' : A + 'x') + ',' + r + 'y=' + (s.op === 're' ? '0' : s.op === 'im' ? '0' : '-' + A + 'y') + ',' + d + 'x=' + (s.op === 'im' ? U + 'y' : U + 'x') + ',' + d + 'y=' + (s.op === 're' ? '0' : s.op === 'im' ? '0' : '-' + U + 'y') + ';');
      else if (s.op === 'abs') L.push('var ' + r + 'x=Math.hypot(' + A + 'x,' + A + 'y),' + r + 'y=0,q' + i + '=Math.hypot(' + A + 'x+' + U + 'x,' + A + 'y+' + U + 'y)+' + r + 'x;' + d + 'x=q' + i + '>0?(2*(' + A + 'x*' + U + 'x+' + A + 'y*' + U + 'y)+' + U + 'x*' + U + 'x+' + U + 'y*' + U + 'y)/q' + i + ':0,' + d + 'y=0;');
      else if (s.op === 'arg') L.push('H.arg(' + A + 'x,' + A + 'y,T1);var ' + r + 'x=T1[0],' + r + 'y=0;G.log(' + A + 'x,' + A + 'y,' + U + 'x,' + U + 'y,T3);' + d + 'x=T3[1];' + d + 'y=0;');
      else L.push('var ' + r + 'x=S.' + s.op + '(' + A + 'x),' + r + 'y=0,' + d + 'x=S.' + s.op + '(' + A + 'x+' + U + 'x)-' + r + 'x,' + d + 'y=0;'); // 阶跃类函数只取实部，虚部恒为 0
    }
    L.push('out[0]=a' + prog.out + 'x;out[1]=a' + prog.out + 'y;out[2]=d' + prog.out + 'x;out[3]=d' + prog.out + 'y;');
    return new Function('H', 'G', 'T1', 'T3', 'S', 'return function(zx,zy,dzx,dzy,cx,cy,dcx,dcy,n,out){' + L.join('') + '}')(H, G, T1, T3, STEPF);
  };

  // ---- Decimal 任意精度求值：f(z,c,n,out)，z、c、out 均为 [Decimal, Decimal] ----
  FZ.mkDecimalOps = function (D) {
    var Z = new D(0);
    function r(v) { return [v, Z]; }
    function sg(x) { return r(x.isNaN() ? x : x.isZero() ? Z : x.isNegative() ? new D(-1) : new D(1)); }
    function tr(f0, f1, f2, f3, x, y) { return [x[f0]().times(y[f1]()), x[f2]().times(y[f3]())]; }
    function q(a, b, ta, tb) { // tan/tanh
      var x2 = a[0].times(2), y2 = a[1].times(2), den = x2[ta]().plus(y2[tb]());
      return [x2[ta === 'cos' ? 'sin' : 'tanh']().div(den), y2[tb === 'cosh' ? 'sinh' : 'sin']().div(den)];
    }
    return {
      add: function (a, b) { return [a[0].plus(b[0]), a[1].plus(b[1])]; },
      sub: function (a, b) { return [a[0].minus(b[0]), a[1].minus(b[1])]; },
      neg: function (a) { return [a[0].neg(), a[1].neg()]; },
      mul: function (a, b) { return [a[0].times(b[0]).minus(a[1].times(b[1])), a[0].times(b[1]).plus(a[1].times(b[0]))]; },
      div: function (a, b) { var d = b[0].times(b[0]).plus(b[1].times(b[1])); return [a[0].times(b[0]).plus(a[1].times(b[1])).div(d), a[1].times(b[0]).minus(a[0].times(b[1])).div(d)]; },
      sqrt: function (a) {
        var ax = a[0].abs(), ay = a[1].abs(), m = ax.gt(ay) ? ax : ay, t, u, w, s;
        if (m.isZero()) return [a[0], a[1]];
        t = a[0].div(m); u = a[1].div(m);
        w = m.sqrt().times(t.times(t).plus(u.times(u)).sqrt().plus(t.abs()).times(0.5).sqrt());
        if (!a[0].isNegative()) return [w, a[1].div(w.times(2))];
        s = a[1].isNegative() ? w.neg() : w;
        return [a[1].div(s.times(2)), s];
      },
      exp: function (a) { var e = a[0].exp(); return [e.times(a[1].cos()), e.times(a[1].sin())]; },
      log: function (a) { return [a[0].times(a[0]).plus(a[1].times(a[1])).sqrt().ln(), D.atan2(a[1], a[0])]; },
      sin: function (a) { return tr('sin', 'cosh', 'cos', 'sinh', a[0], a[1]); },
      cos: function (a) { return [a[0].cos().times(a[1].cosh()), a[0].sin().times(a[1].sinh()).neg()]; },

      tan: function (a) { return q(a, null, 'cos', 'cosh'); },
      sinh: function (a) { return tr('sinh', 'cos', 'cosh', 'sin', a[0], a[1]); },
      cosh: function (a) { return tr('cosh', 'cos', 'sinh', 'sin', a[0], a[1]); },
      tanh: function (a) { return q(a, null, 'cosh', 'cos'); },
      abs: function (a) { return r(a[0].times(a[0]).plus(a[1].times(a[1])).sqrt()); },
      arg: function (a) { return r(D.atan2(a[1], a[0])); },
      re: function (a) { return [a[0], Z]; },
      im: function (a) { return [a[1], Z]; },
      conj: function (a) { return [a[0], a[1].neg()]; },
      floor: function (a) { return r(a[0].floor()); },
      ceil: function (a) { return r(a[0].ceil()); },
      round: function (a) { return r(a[0].plus(0.5).floor()); },
      sign: sg,
      frac: function (a) { return r(a[0].minus(a[0].floor())); }
    };
  };
  FZ.genDecimal = function (prog, D) {
    var B = FZ.mkDecimalOps(D), L = [], ir = prog.ir, i, s, K = ir.map(function (x) { return x.op === 'num' ? [new D(x.re), new D(x.im)] : null; });
    for (i = 0; i < ir.length; i++) {
      s = ir[i];
      if (s.op === 'num') L.push('var a' + i + '=K' + i + ';');
      else if (s.op === 'var') L.push('var a' + i + '=' + (s.name === 'n' ? '[new D(n),Z]' : s.name) + ';');
      else L.push('var a' + i + '=B.' + s.op + '(a' + s.a + (s.b !== undefined ? ',a' + s.b : '') + ');');
    }
    L.push('out[0]=a' + prog.out + '[0];out[1]=a' + prog.out + '[1];');
    var names = K.map(function (_, j) { return 'K' + j; });
    return Function.apply(null, ['B', 'D', 'Z'].concat(names).concat(['return function(z,c,n,out){' + L.join('') + '}'])).apply(null, [B, D, new D(0)].concat(K));
  };
})(typeof window!=="undefined"?window:globalThis);
