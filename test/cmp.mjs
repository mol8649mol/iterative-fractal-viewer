// GPU vs CPU agreement on several views. Run: node test/cmp.mjs [shotPrefix]
import { launch, sleep } from '../tools/headless.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const PAGE = pathToFileURL(fileURLToPath(new URL('../dist/迭代可视化.html', import.meta.url))).href;
const MIS = { x: '-0.74329189085243020293162432597251075717634855812077', y: '0.13124055230879760477084590658147814307711415115858' };
const CASES = [
  ['default', { formula: 'z^2+c', plane: 'c', N: 0, view: { x: '-0.6', y: '0', w: '3.2' } }],
  ['mis18', { formula: 'z^2+c', plane: 'c', N: 2000, view: Object.assign({ w: '3e-18' }, MIS) }],
  ['mis30', { formula: 'z^2+c', plane: 'c', N: 3000, view: Object.assign({ w: '3e-30' }, MIS) }],
  ['mis24', { formula: 'z^2+c', plane: 'c', N: 3000, view: Object.assign({ w: '3e-24' }, MIS) }],
  ['hard12', { formula: 'z^2+c', plane: 'c', N: 20000, view: { x: '-0.743643887037151', y: '0.13182590420533', w: '3e-12' } }],
  ['mini6', { formula: 'z^2+c', plane: 'c', N: 3000, view: { x: '-0.1592', y: '1.0317', w: '3e-6' } }],
  ['julia', { formula: 'z^2+c', plane: 'z0', cval: '-0.8+0.156i', N: 400, view: { x: '0', y: '0', w: '3.2' } }]
];
const h = await launch();
setTimeout(() => { console.log('WATCHDOG'); process.exit(2); }, 400000).unref();
try {
  await h.navigate(PAGE);
  for (let i = 0; i < 80; i++) { await sleep(150); if (await h.eval('!!(window.__FZ && window.FZA)')) break; }
  await sleep(1200);
  for (const [name, set] of CASES) {
    const r = await h.eval('(function(){ return __FZ.go(' + JSON.stringify(Object.assign({ mode: 'gpu' }, set)) + ').then(function (a) { window.__B = __FZ.grab(); window.__G = a; return __FZ.go({ mode: "cpu" }).then(function (b) { return JSON.stringify([a.r, a.ms, a.rounds, a.left, b.r, b.ms, b.rounds, b.left, +__FZ.diff(__B, __FZ.grab()).toFixed(4)]); }); }); })()', true);
    console.log(name + ' [gpu r,ms,rounds,left | cpu r,ms,rounds,left | diff]: ' + r);
    if (process.argv[2]) {
      await h.eval('__FZ.go(' + JSON.stringify(Object.assign({ mode: 'gpu' }, set)) + ')', true);
      await h.shot(fileURLToPath(new URL('../shots/' + process.argv[2] + '_' + name + '.png', import.meta.url)));
    }
  }
} catch (e) { console.log('ERR ' + e.message); }
await h.close();
