// Browser integration test. Run: node test/browser.test.mjs
import { launch, sleep } from '../tools/headless.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const OUT = fileURLToPath(new URL('../shots/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const PAGE = pathToFileURL(fileURLToPath(new URL('../dist/迭代可视化.html', import.meta.url))).href;
const h = await launch();
setTimeout(() => { console.log('WATCHDOG: test stalled. logs: ' + JSON.stringify(h.logs.slice(0, 12))); process.exit(2); }, 200000).unref();
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
try {
  await h.navigate(PAGE);
  for (let i = 0; i < 100; i++) { await sleep(150); if (await h.eval('!!(window.__FZ && window.FZA)')) break; }
  const boot = await h.eval('JSON.stringify(__FZ.info())');
  console.log('boot: ' + boot);
  ok(/ANGLE|NVIDIA|AMD|Intel|Radeon|SwiftShader|OpenGL|Vulkan|Direct3D/i.test(boot), 'page booted');
  await sleep(1200);
  console.log('after first render: ' + await h.eval('JSON.stringify(__FZ.info())'));
  await h.shot(OUT + '01_default.png');

  // GPU R1 vs CPU R3 on the default view
  const a = await h.eval('(function(){ var i = __FZ.go({ formula: "z^2+c", z0: "0", plane: "c", mode: "auto", view: { x: "-0.6", y: "0", w: "3.2" } }); return i.then(function (info) { if (info.error) throw new Error(info.error); window.__A = __FZ.grab(); return JSON.stringify([info.r, info.ms, info.N, info.rounds, info.left, info.trace, info.kinds]); }); })()');
  console.log('R1: ' + a);
  const b = await h.eval('(function(){ return __FZ.go({ mode: "cpu" }).then(function (info) { var d = __FZ.diff(__A, __FZ.grab()); return JSON.stringify([info, d, __FZ.info()]); }); })()');
  console.log('R3: ' + b);
  const dR1 = JSON.parse(b)[1];
  ok(dR1 < 0.03, 'R1 vs R3 pixel mismatch ' + (dR1 * 100).toFixed(2) + '%');

  // R2 zone: GPU perturbation vs CPU
    const view12 = { x: '-0.74329189085243020293162432597251075717634855812077', y: '0.13124055230879760477084590658147814307711415115858', w: '3e-18' };
  const c = await h.eval('(function(){ return __FZ.go({ formula: "z^2+c", plane: "c", mode: "auto", N: 2000, view: ' + JSON.stringify(view12) + ' }).then(function (info) { window.__B = __FZ.grab(); return JSON.stringify([info.r, info.ms, info.N, info.rounds, info.left, info.trace, info.kinds]); }); })()');
  console.log('R2: ' + c);
  await h.shot(OUT + '02_zoom12_gpu.png');
  const d = await h.eval('(function(){ return __FZ.go({ mode: "cpu" }).then(function (info) { var d = __FZ.diff(__B, __FZ.grab()); return JSON.stringify([info, d, __FZ.info()]); }); })()');
  console.log('R3@1e12: ' + d);
  const dR2 = JSON.parse(d)[1];
  ok(dR2 < 0.10, 'R2 vs R3 pixel mismatch ' + (dR2 * 100).toFixed(2) + '%');

  // presets (screenshots)
  const shots = [
    ['03_newton', { formula: 'z-(z^3-1)/(3*z^2)', plane: 'z0', cval: '0', N: 60, R: 1e6, mode: 'auto', view: { x: '0', y: '0', w: '4' } }],
    ['04_logistic', { formula: 'c*z*(1-z)', N: 400, R: 2, plane: 'c', mode: 'auto', view: { x: '2', y: '0', w: '4' } }],
    ['05_burningship', { formula: 'sqr(abs(re(z))+i*im(z))+c', N: 0, R: 2, plane: 'c', mode: 'auto', view: { x: '-0.4', y: '-0.3', w: '3' } }],
    ['06_julia', { formula: 'z^2+c', plane: 'z0', cval: '-0.8+0.156i', N: 400, R: 2, mode: 'auto', view: { x: '0', y: '0', w: '3.2' } }],
    ['07_contract', { formula: 'z/2+c', N: 150, R: 2, plane: 'c', mode: 'auto', view: { x: '0', y: '0', w: '4' } }],
    ['08_sine', { formula: 'sin(z)+c', N: 0, R: 4, plane: 'c', mode: 'auto', view: { x: '1', y: '0', w: '6' } }],
    ['09_exp', { formula: 'exp(z)+c', N: 0, R: 4, plane: 'c', mode: 'auto', view: { x: '-0.5', y: '0', w: '6' } }],
    ['10_nvar', { formula: 'z^2+c*n/50', N: 300, R: 2, plane: 'c', mode: 'auto', view: { x: '-0.6', y: '0', w: '3.2' } }]
  ];
  for (const [name, s] of shots) {
    const r = await h.eval('(function(){ return __FZ.go(' + JSON.stringify(s) + ').then(function (info) { return JSON.stringify([info.r, info.ms, info.N, info.rounds, info.left, info.trace, info.kinds]); }); })()');
    console.log(name + ': ' + r);
    await h.shot(OUT + name + '.png');
  }
  // deep zoom on CPU (arbitrary precision), with a deep-zoom crop comparison
  const view30 = { x: '-0.74329189085243020293162432597251075717634855812077', y: '0.13124055230879760477084590658147814307711415115858', w: '3e-30' };
  const e = await h.eval('(function(){ return __FZ.go({ formula: "z^2+c", plane: "c", mode: "cpu", N: 3000, R: 2, interior: 1, view: ' + JSON.stringify(view30) + ' }).then(function (info) { return JSON.stringify([info.r, info.ms, info.N, info.rounds, info.left, info.trace, info.kinds]); }); })()');
  await h.shot(OUT + '12_deep30.png');
  console.log('deep CPU (1e-30): ' + e);
  ok(JSON.parse(e)[0] === 'r3', 'deep zoom 1e-30 uses CPU arbitrary precision');
  // formula error
  const f = await h.eval('(function(){ return __FZ.go({ formula: "z+" }).then(function (i) { return JSON.stringify([i, __FZ.info().err]); }); })()');
  console.log('bad formula: ' + f);
  ok(/字符/.test(f), 'formula error shown');
  await h.shot(OUT + '11_error.png');
  // invalid-at-start formula (log 0)
  const g = await h.eval('(function(){ return __FZ.go({ formula: "log(z)+c" }).then(function (i) { return JSON.stringify([i, __FZ.info()]); }); })()');
  console.log('log(0): ' + g);
} catch (err) {
  fails++; console.log('FAIL exception: ' + (err && err.stack || err));
}
console.log('--- console/log (' + h.logs.length + ') ---');
console.log(h.logs.slice(0, 25).join('\n').slice(0, 3000));
await h.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
