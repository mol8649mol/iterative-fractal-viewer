// Node test for parser + compilers. Run: node test/core.test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const ctx = { console, Math, Float64Array }; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['vendor/decimal.js/decimal.js', 'src/core-parse.js', 'src/core-gen.js', 'src/core-glsl.js', 'src/core-num.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const FZ = ctx.FZ, D = ctx.Decimal;
let fails = 0;
function ok(c, m) { if (!c) { fails++; console.log('FAIL ' + m); } }
function near(a, b, tol, m) { ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), m + ' got ' + a + ' want ' + b); }
function prog(src) { return FZ.lower(FZ.parseExpr(src, ['z', 'c', 'n'], 'f')); }
const ev = (p, x, y, cx, cy, n) => { const f = FZ.genDouble(p), o = [0, 0]; f(x, y, cx, cy, n || 0, o); return o; };

// parser structure
ok(JSON.stringify(prog('z^2+c').ir.map(s => s.op)) === '["var","mul","var","add"]', 'ir z^2+c');
ok(JSON.stringify(prog('-z^2').ir.map(s => s.op)) === '["var","mul","neg"]', 'prec -z^2');
ok(JSON.stringify(prog('z^2^3').ir.map(s => s.op)) === '["var","mul","mul","mul"]', 'z^8 right assoc');
ok(prog('(z+1)(z-1)').ir.length === 5, 'implicit mul');
ok(prog('2i+3').out === 0 && prog('2i+3').ir[0].im === 2 && prog('2i+3').ir[0].re === 3, 'fold 2i+3');
ok(prog('z²+c').ir.length === prog('z^2 + c').ir.length, 'unicode ^2');
ok(prog('ｚ＾２＋ｃ').ir.length === 4, 'fullwidth');
ok(prog('sin(z)cos(z)').ir.map(s => s.op).join() === 'var,sin,cos,mul', 'sin cos implicit');
ok(prog('z^-2').ir.map(s => s.op).join() === 'num,var,mul,div', 'z^-2');
ok(prog('2^-3').out === 0 && prog('2^-3').ir.length === 1, 'fold 2^-3');
ok(prog('atan(z)').ir.some(s => s.op === 'log'), 'atan macro');
ok(prog('z+1').ir.length === 3 && prog('z+1+1').ir.length === 4, 'fold z+1+1');
ok(prog('abs(re(z)) + i*im(z)').ir.map(s => s.op).join() === 'var,re,abs,num,im,mul,add', 'burning ship');
function throws(src, re) { let e = null; try { prog(src); } catch (x) { e = x; } ok(e && re.test(e.message), 'error ' + src + ' → ' + (e && e.message)); }
throws('sin z', /括号/); throws('foo(z)', /不认识/); throws('z+', /不完整|应当/); throws('z)', /多了/); throws('pow(z)', /参数/); throws('1 @ 2', /无法识别/);
let e = null; try { FZ.parseExpr('z+c', ['c'], 'z0'); } catch (x) { e = x; } ok(e && /z0/.test(e.message), 'z0 var check');

// double eval
const s12 = ev(prog('sin(z)'), 1, 2);
near(s12[0], Math.sin(1) * Math.cosh(2), 1e-15, 'sin re'); near(s12[1], Math.cos(1) * Math.sinh(2), 1e-15, 'sin im');
ok(prog('sin(1+2i)').ir.length === 1, 'fold sin(1+2i)');
near(ev(prog('sqrt(3+4i)'))[0], 2, 1e-15, 'sqrt re'); near(ev(prog('sqrt(3+4i)'))[1], 1, 1e-15, 'sqrt im');
near(ev(prog('sqrt(-4)'))[1], 2, 1e-15, 'sqrt(-4)'); near(ev(prog('sqrt(-4)'))[0], 0, 1e-15, 'sqrt(-4) re');
near(ev(prog('sqrt(-3+4i)'))[0], 1, 1e-15, 'sqrt(-3+4i) re'); near(ev(prog('sqrt(-3+4i)'))[1], 2, 1e-15, 'sqrt(-3+4i) im');
near(ev(prog('exp(1)'))[0], Math.E, 1e-15, 'exp 1');
near(ev(prog('log(-1)'))[1], Math.PI, 1e-15, 'log(-1)');
{ const a = Math.sin(0.3) * Math.cosh(0.4), b = Math.cos(0.3) * Math.sinh(0.4), c = Math.cos(0.3) * Math.cosh(0.4), d2 = -Math.sin(0.3) * Math.sinh(0.4), q = c * c + d2 * d2; const tv = ev(prog('tan(0.3+0.4i)')); near(tv[0], (a * c + b * d2) / q, 1e-14, 'tan re'); near(tv[1], (b * c - a * d2) / q, 1e-14, 'tan im'); }
near(ev(prog('asin(0.5)'))[0], Math.asin(0.5), 1e-14, 'asin');
near(ev(prog('atan(0.5)'))[0], Math.atan(0.5), 1e-14, 'atan');
near(ev(prog('acos(0.5)'))[0], Math.acos(0.5), 1e-14, 'acos');
near(ev(prog('pow(2,10)'))[0], 1024, 1e-13, 'pow');
near(ev(prog('z^3'), 1.3, -0.7)[0], Math.pow(1.3, 3) - 3 * 1.3 * 0.49, 1e-14, 'z^3 re');
near(ev(prog('floor(2.7)+ceil(-1.2)+sign(-3)+frac(2.3)+round(2.5)'))[0], 2 - 1 - 1 + 0.3 + 3, 1e-14, 'step fns');

// delta vs direct: random tests on many formulas
const forms = ['z^2+c', 'z^3-c', 'sin(z)+c', 'exp(z)+c', 'z*c', 'c/(z+1)', 'z^2+c/z', 'log(z+2)+c', 'sqrt(z)+c', 'tan(z)*c', 'conj(z)^2+c', 'z/2+c', 'abs(z)+i*im(z)+c', 'z^2.5+c', 'atan(z)+c', 'z*sinh(z)+c', 'floor(z*3)+c', 'arg(z)+c', 'z+exp(-z)+c', 'n*z+c', 'z*(1-z)*c'];
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff * 2 - 1;
for (const src of forms) {
  const p = prog(src), fd = FZ.genDelta(p), f = FZ.genDouble(p), o = [0, 0, 0, 0], o2 = [0, 0];
  let worst = 0;
  for (let k = 0; k < 200; k++) {
    const zx = rnd() * 2, zy = rnd() * 2, cx = rnd() * 2, cy = rnd() * 2, sc = Math.pow(10, -(rnd() + 1) * 5 - 3);
    const dzx = rnd() * sc, dzy = rnd() * sc, dcx = rnd() * sc, dcy = rnd() * sc, n = Math.floor(rnd() * 20 + 20);
    fd(zx, zy, dzx, dzy, cx, cy, dcx, dcy, n, o);
    f(zx + dzx, zy + dzy, cx + dcx, cy + dcy, n, o2);
    const num = Math.hypot(o2[0] - o[0] - o[2], o2[1] - o[1] - o[3]), den = 1 + Math.hypot(o2[0], o2[1], o[2], o[3]);
    if (src.indexOf('floor') < 0) worst = Math.max(worst, num / den);
  }
  ok(worst < 1e-13, 'delta ' + src + ' worst rel err ' + worst.toExponential(2));
}

// Decimal
D.set({ precision: 50 });
const e50 = (() => { const f = FZ.genDecimal(prog('exp(z)'), D), o = [0, 0]; f([new D(1), new D(0)], [new D(0), new D(0)], 0, o); return o[0].toString(); })();
ok(e50.startsWith('2.7182818284590452353602874713526624977572470937'), 'exp(1) 50 digits: ' + e50);
const sq = (() => { const f = FZ.genDecimal(prog('sqrt(z)'), D), o = [0, 0]; f([new D(3), new D(4)], [new D(0), new D(0)], 0, o); return o.map(x => x.toString()).join(','); })();
ok(sq === '2,1', 'decimal sqrt(3+4i): ' + sq);
const sqn = (() => { const f = FZ.genDecimal(prog('sqrt(z)'), D), o = [0, 0]; f([new D(-4), new D(0)], [new D(0), new D(0)], 0, o); return o.map(x => x.toString()).join(','); })();
ok(sqn === '0,2', 'decimal sqrt(-4): ' + sqn);
const sn = (() => { const f = FZ.genDecimal(prog('sin(z)'), D), o = [0, 0]; f([new D(1), new D(0)], [new D(0), new D(0)], 0, o); return o[0].toString(); })();
ok(sn.startsWith('0.84147098480789650665250232163029899962256306079837'), 'sin(1) 50 digits: ' + sn);
// 阶跃类函数（floor/ceil/round/sign/frac）只取实部，虚部扰动恒为 0；旧实现把参考点虚部取负当扰动，结果完全错误
{ const fd = FZ.genDelta(prog('floor(z*3)+c')), o = [0, 0, 0, 0]; fd(0.37, 0.21, 1e-9, -2e-9, 0.5, 0.5, 3e-9, 1e-9, 3, o); ok(o[2] === 3e-9 && o[3] === 1e-9, 'floor delta ' + o[2] + ',' + o[3]); }
{ let bad = 0; for (const src of ['floor(z*3)+c', 'ceil(z*2)+c', 'round(z*2)+c', 'frac(z*2)+c', 'sign(z)+c']) { const p = prog(src), fd = FZ.genDelta(p), f = FZ.genDouble(p), a = [0, 0, 0, 0], b = [0, 0]; fd(0.37, 0.21, 1e-3, 2e-3, 0.5, 0.5, 1e-3, 2e-3, 0, a); f(0.371, 0.212, 0.501, 0.502, 0, b); if (Math.abs(a[0] + a[2] - b[0]) > 1e-12 || Math.abs(a[1] + a[3] - b[1]) > 1e-12) bad++; } ok(bad === 0, 'step fn perturbation vs direct ' + bad + '/5'); }
// decimal vs double on random points
for (const src of ['z^3/(z+c)+sin(z)*c', 'atan(z)+log(z+3)*c', 'sqrt(z*z+c)-exp(z*0.1)']) {
  const p = prog(src), fb = FZ.genDecimal(p, D), f = FZ.genDouble(p), ob = [0, 0], od = [0, 0];
  for (let k = 0; k < 20; k++) {
    const zx = rnd() * 2, zy = rnd() * 2, cx = rnd(), cy = rnd();
    fb([new D(zx), new D(zy)], [new D(cx), new D(cy)], 0, ob); f(zx, zy, cx, cy, 0, od);
    ok(Math.abs(ob[0].toNumber() - od[0]) < 1e-12 && Math.abs(ob[1].toNumber() - od[1]) < 1e-12, 'decimal vs double ' + src);
  }
}

// multi-round perturbation render. refAt(qx, qy) returns {ref, c:[x,y]} for a reference pixel
{
  const p = prog('z^2+c'), f = FZ.genDouble(p), fd = FZ.genDelta(p);
  const P = { R2: 4, invLogD: 1 / Math.log(2), invLogR: 1 / Math.log(2), eps2: 4e-12, g2: 1e-6, interior: 1 };
  function renderRounds(cx, cy, pw, N, W, H, refAt) {
    const qx0 = Math.floor(W / 2) + 0.5 - W / 2, out = FZ.newTileOut(W * H);
    const kind = new Uint8Array(W * H), done = new Uint8Array(W * H), val = new Float32Array(W * H), per = new Uint8Array(W * H);
    let q = refAt(qx0, 0), rounds = 0, left = 0, skipped = 0;
    for (; rounds < 60; rounds++) {
      FZ.tileDelta({ fd, fz0d: null, ref: q.ref, N, pw, W, H, plane: 'c', c: q.c, z0: [0, 0], qx: q.qx, qy: q.qy, P }, 0, 0, W, H, rounds ? done : null, out);
      let best = -1, bg = -1, bs = -1; left = 0;
      for (let k = 0; k < W * H; k++) {
        if (out.kind[k] === 5) { skipped++; continue; }
        kind[k] = out.kind[k]; val[k] = out.val[k]; per[k] = out.per[k];
        if (out.kind[k] === 4) { left++; if (out.gn[k] > bg || (out.gn[k] === bg && out.sev[k] > bs)) { bg = out.gn[k]; bs = out.sev[k]; best = k; } }
        else done[k] = 1;
      }
      if (left === 0) break;
      q = refAt(best % W + 0.5 - W / 2, Math.floor(best / W) + 0.5 - H / 2);
    }
    return { kind, val, per, rounds, left, skipped };
  }
  function check(cx, cy, pw, N, W, H, label) {
    const r = renderRounds(cx, cy, pw, N, W, H, (qx, qy) => { const c = [cx + qx * pw, cy + qy * pw]; const st = FZ.refD(f, 0, 0, c[0], c[1], N, 4); st.run(1e9); return { ref: st.ref, c, qx, qy }; });
    let bad = 0, cmp = 0, kinds = [0, 0, 0, 0, 0];
    for (let k = 0; k < W * H; k++) {
      kinds[r.kind[k]]++;
      let x = 0, y = 0, kd = 2, nv = 0, dx = (k % W + 0.5 - W / 2) * pw, dy = (Math.floor(k / W) + 0.5 - H / 2) * pw;
      for (let n = 0; ; n++) { const q = x * x + y * y; if (q > 4) { kd = 0; nv = n; break; } if (n >= N) break; const nx = x * x - y * y + cx + dx; y = 2 * x * y + cy + dy; x = nx; }
      cmp++;
      if (r.kind[k] === 1) { // periodic: verify the cycle directly
        const hist = []; let x2 = 0, y2 = 0, okc = false;
        for (let n = 0; n <= Math.round(r.val[k]); n++) { hist.unshift([x2, y2]); if (hist.length > 9) hist.pop(); const nx = x2 * x2 - y2 * y2 + cx + dx; y2 = 2 * x2 * y2 + cy + dy; x2 = nx; }
        const hp = hist[r.per[k]]; if (hp && Math.hypot(hist[0][0] - hp[0], hist[0][1] - hp[1]) < 2.00001e-6) okc = true;
        if (!okc) bad++;
      } else if (kd !== r.kind[k] || (kd === 0 && Math.abs(nv - r.val[k]) > 1.01)) bad++;
    }
    ok(r.left === 0, label + ' leftover glitches ' + r.left); ok(bad === 0, label + ' vs direct mismatches ' + bad + '/' + cmp);
    console.log(label + ': rounds=' + r.rounds + ' kinds=' + kinds.join(','));
  }
  check(-0.7453, 0.1127, 1e-11, 4000, 41, 41, 'A exterior, ref escapes early');
  { // B: sensitive region, Decimal direct iteration is the truth
    D.set({ precision: 50 });
    const bx = '-0.743643887037151', by = '0.13182590420533', W = 9, H = 9, o = [0, 0], fb = FZ.genDecimal(prog('z^2+c'), D);
    const r = renderRounds(parseFloat(bx), parseFloat(by), 1e-9, 4000, W, H, (qx, qy) => { const c = [parseFloat(bx) + qx * 1e-9, parseFloat(by) + qy * 1e-9]; const cD = [new D(bx).plus(new D(qx * 1e-9)), new D(by).plus(new D(qy * 1e-9))]; const st = FZ.refB(fb, D, [new D(0), new D(0)], cD, 4000, 4); while (!st.done) st.run(4000); return { ref: st.ref, c: [cD[0].toNumber(), cD[1].toNumber()], qx, qy }; });
    let bad = 0;
    for (let k = 0; k < W * H; k++) {
      const c = [new D(bx).plus(new D((k % W + 0.5 - W / 2) * 1e-9)), new D(by).plus(new D((Math.floor(k / W) + 0.5 - H / 2) * 1e-9))];
      let z = [new D(0), new D(0)], kd = 2, nv = 0;
      for (let n = 0; ; n++) { const q = z[0].times(z[0]).plus(z[1].times(z[1])); if (q.gt(4)) { kd = 0; nv = n; break; } if (n >= 4000) break; fb(z, c, n, o); z = [o[0], o[1]]; }
      if (kd !== r.kind[k] || (kd === 0 && Math.abs(nv - r.val[k]) > 1.01)) bad++;
    }
    ok(bad <= 2, 'B seahorse valley vs decimal ' + bad + '/' + W * H); console.log('B: rounds=' + r.rounds + ' kinds=' + r.kind.reduce((a, v) => (a[v]++, a), [0, 0, 0, 0, 0]));
  }
  check(-1.7497591451303665, 0, 1e-9, 4000, 41, 41, 'C needle');
  check(-0.1592, 1.0317, 3e-6, 4000, 41, 41, 'D interior bulbs');
}
// deep zoom: perturbation (Decimal reference, multi-round) vs full Decimal iteration on a 7x7 grid
{
  D.set({ precision: 60 });
  const p = prog('z^2+c'), fb = FZ.genDecimal(p, D), fd = FZ.genDelta(p);
  const P = { R2: 4, invLogD: 1 / Math.log(2), invLogR: 1 / Math.log(2), eps2: 4e-12, g2: 1e-6, interior: 1 };
  const sx = '-0.7436438870371587041958705694834', sy = '0.1318259042053119704934836976541', pw = 1e-30, N = 20000, W = 7, H = 7;
  const q0 = Math.floor(W / 2) + 0.5 - W / 2, out = FZ.newTileOut(W * H), done = new Uint8Array(W * H), kind = new Uint8Array(W * H), val = new Float32Array(W * H);
  const refAt = (qx, qy) => {
    const c = [new D(sx).plus(new D(qx).times('1e-30')), new D(sy).plus(new D(qy).times('1e-30'))];
    const st = FZ.refB(fb, D, [new D(0), new D(0)], c, N, 4); while (!st.done) st.run(5000);
    return { ref: st.ref, c: [c[0].toNumber(), c[1].toNumber()], qx, qy };
  };
  let q = refAt(q0, 0), rounds = 0, left = 0; const t0 = Date.now();
  for (; rounds < 40; rounds++) {
    FZ.tileDelta({ fd, fz0d: null, ref: q.ref, N, pw, W, H, plane: 'c', c: q.c, z0: [0, 0], qx: q.qx, qy: q.qy, P }, 0, 0, W, H, rounds ? done : null, out);
    let best = -1, bg = -1, bs = -1; left = 0;
    for (let k = 0; k < W * H; k++) {
      if (out.kind[k] === 5) continue;
      kind[k] = out.kind[k]; val[k] = out.val[k];
      if (out.kind[k] === 4) { left++; if (out.gn[k] > bg || (out.gn[k] === bg && out.sev[k] > bs)) { bg = out.gn[k]; bs = out.sev[k]; best = k; } } else done[k] = 1;
    }
    if (left === 0) break;
    q = refAt(best % W + 0.5 - W / 2, Math.floor(best / W) + 0.5 - H / 2);
  }
  const o = [0, 0]; let bad = 0, cmp = 0, kinds = [0, 0, 0, 0, 0]; const t1 = Date.now();
  for (let k = 0; k < W * H; k++) {
    kinds[kind[k]]++;
    let z = [new D(0), new D(0)], kd = 2, nv = 0; const c = [new D(sx).plus(new D((k % W + 0.5 - W / 2)).times('1e-30')), new D(sy).plus(new D((Math.floor(k / W) + 0.5 - H / 2)).times('1e-30'))];
    for (let n = 0; ; n++) { const q2 = z[0].times(z[0]).plus(z[1].times(z[1])); if (q2.gt(4)) { kd = 0; nv = n; break; } if (n >= N) break; fb(z, c, n, o); z = [o[0], o[1]]; }
    cmp++; if (kd !== kind[k] || (kd === 0 && Math.abs(nv - val[k]) > 1.01)) bad++;
  }
  ok(left === 0, 'deep leftover ' + left); ok(bad === 0, 'deep zoom 1e-30 vs decimal ' + bad + '/' + cmp);
  console.log('deep zoom 1e-30, N=20000: rounds=' + rounds + ' kinds=' + kinds.join(',') + ' pert ' + (t1 - t0) + ' ms, decimal-direct ' + (Date.now() - t1) + ' ms');
}
// 周期检测：逗留在排斥周期上的点不能判成内部（海马谷 Misiurewicz 点，放大 1e-18）；真值由高精度直接迭代给出
{
  D.set({ precision: 40 });
  const pw = new D('3e-18').div(958), pm = prog('z^2+c'), fdm = FZ.genDelta(pm), Pm = { R2: 4, invLogD: 1 / Math.log(2), invLogR: 1 / Math.log(2), cycle: 48, interior: 1, eps: 2e-6, eps2: 4e-12, g2: 1e-6 };
  const refm = FZ.refB(FZ.genDecimal(pm, D), D, [new D(0), new D(0)], [new D("-0.74329189085243020293162432597251075717634855812077"), new D("0.13124055230879760477084590658147814307711415115858")], 2000, 4); refm.run(1e9);
  const resm = [0, 0, 0, 0, 0, 0, 0];
  for (const [px, py, want] of [[388, 445, 644], [679, 267, 692]]) {
    FZ.pixelDelta(fdm, refm.ref, 2000, 0, 0, 0, 0, Number("-0.74329189085243020293162432597251075717634855812077"), Number("0.13124055230879760477084590658147814307711415115858"), Number(new D(px + 0.5 - 479).times(pw)), Number(new D(350.5 - py).times(pw)), Pm, resm);
    ok(resm[0] === 0 && Math.abs(resm[1] - 1 - want) <= 1, 'Misiurewicz lingering pixel ' + px + ',' + py + ' must escape near ' + want + ', got kind ' + resm[0] + ' per ' + resm[2] + ' val ' + resm[1]);
  }
  const refc = FZ.refD(FZ.genDouble(pm), 0, 0, -0.6, 0, 800, 4); refc.run(1e9);
  for (const [x, y] of [[-0.1, 0], [-0.05, 0.05]]) {
    FZ.pixelDelta(fdm, refc.ref, 800, 0, 0, 0, 0, -0.6, 0, x + 0.6, y, Pm, resm);
    ok(resm[0] === 1 && resm[2] === 1, 'cardioid interior ' + x + ',' + y + ' is period 1, got kind ' + resm[0] + ' per ' + resm[2]);
  }
}
// 参考点像素（偏差恒为 0）不得被判成周期：它的 z 就是参考轨道，在双精度下恰好重复，但真实轨道会逃逸。
// 极小偏差也不得因平方下溢被判成"恰好重复"（放大到 1e-150 以深时，所有像素的偏差都这么小）
{
  D.set({ precision: 50 });
  const pm2 = prog('z^2+c'), fd2 = FZ.genDelta(pm2), P2 = { R2: 4, invLogD: 1 / Math.log(2), invLogR: 1 / Math.log(2), cycle: 48, interior: 1, eps: 2e-6, eps2: 4e-12, g2: 1e-6 };
  const cm = [new D("-0.74329189085243020293162432597251075717634855812077658183233"), new D("0.13124055230879760477084590658147814307711415115858400673133")], cn = [Number(cm[0]), Number(cm[1])];
  const r2 = FZ.refB(FZ.genDecimal(pm2, D), D, [new D(0), new D(0)], cm, 3000, 4); r2.run(1e9);
  const rr = [0, 0, 0, 0, 0, 0, 0], vals = [];
  for (const dc of [0, 1e-160]) {
    FZ.pixelDelta(fd2, r2.ref, 3000, 0, 0, 0, 0, cn[0], cn[1], dc, 0, P2, rr);
    vals.push(rr[1]);
    ok(rr[0] === 0 && rr[1] > r2.n - 8 && rr[1] <= r2.n, 'deviation ' + dc + ' must escape with the reference orbit (near ' + r2.n + '), got kind ' + rr[0] + ' per ' + rr[2] + ' val ' + rr[1]);
  }
  ok(Math.abs(vals[0] - vals[1]) < 0.01, 'reference pixel and tiny-deviation pixel agree, got ' + vals.join(' / '));
}
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
