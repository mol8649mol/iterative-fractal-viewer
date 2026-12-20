// Diagnostic: render with settings (argv[2] JSON), save a screenshot (argv[3] name), print result. Usage: node test/shot.mjs '{...}' name [timeoutMs]
import { launch, sleep } from '../tools/headless.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const PAGE = pathToFileURL(fileURLToPath(new URL('../dist/迭代可视化.html', import.meta.url))).href;
const h = await launch();
const ms = +process.argv[4] || 60000;
setTimeout(() => { console.log('WATCHDOG'); process.exit(2); }, ms + 20000).unref();
try {
  await h.navigate(PAGE);
  for (let i = 0; i < 80; i++) { await sleep(150); if (await h.eval('!!(window.__FZ && window.FZA)')) break; }
  await sleep(1200);
  await h.eval('window.__R = 0; __FZ.go(' + (process.argv[2] || '{}') + ').then(function (i) { window.__R = i; }, function (e) { window.__R = "REJ " + e; }); 1');
  for (let i = 0; i < ms / 250 && !(await h.eval('window.__R !== 0')); i++) await sleep(250);
  if (process.argv[3]) await h.shot(fileURLToPath(new URL('../shots/' + process.argv[3] + '.png', import.meta.url)));
  console.log('result: ' + JSON.stringify(await h.eval('window.__R')).slice(0, 300));
} catch (e) { console.log('ERR ' + e.message); }
console.log('logs: ' + h.logs.slice(0, 3).join(' | ').slice(0, 600));
await h.close();
