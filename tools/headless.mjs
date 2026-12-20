// Headless Chrome driver over raw CDP (Node 22+). Usage: import { launch, sleep } from './headless.mjs'
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Chrome 路径：可用环境变量 CHROME 指定，未指定时按平台猜常见安装位置
const CANDIDATES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Users/' + (process.env.USERNAME || '') + '/AppData/Local/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);
const CHROME = CANDIDATES.find((p) => { try { return existsSync(p); } catch { return false; } }) || CANDIDATES[1];

export async function launch(opts = {}) {
  const port = opts.port || 9400 + Math.floor(Math.random() * 400), dir = mkdtempSync(join(tmpdir(), 'fzchrome-'));
  const args = ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--disable-extensions', '--no-default-browser-check',
    '--allow-file-access-from-files', '--window-size=' + (opts.w || 1280) + ',' + (opts.h || 800), '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', 'about:blank'];
  const proc = spawn(CHROME, args, { stdio: 'ignore' });
  let ver = null;
  for (let i = 0; i < 100 && !ver; i++) { await sleep(150); try { ver = await (await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(1500) })).json(); } catch { /* not yet */ } }
  if (!ver) { try { proc.kill(); } catch { /* gone */ } throw new Error('chrome did not start'); }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('cdp websocket timeout')), 10000); ws.onopen = () => { clearTimeout(t); res(); }; ws.onerror = (e) => { clearTimeout(t); rej(e); }; });
  let id = 0; const pending = new Map(), logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + JSON.stringify(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text).slice(0, 400));
    if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value !== undefined ? a.value : a.description).join(' ').slice(0, 400));
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id, t = setTimeout(() => { pending.delete(i); rej(new Error('cdp timeout: ' + method)); }, 150000);
    pending.set(i, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  const H = {
    logs, targetId,
    navigate: async (url) => { await send('Page.navigate', { url }, sessionId); },
    eval: async (expr, awaitPromise = true) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
      return r.result.value;
    },
    shot: async (file) => { const r = await send('Page.captureScreenshot', { format: 'png' }, sessionId); writeFileSync(file, Buffer.from(r.data, 'base64')); },
    close: async () => { try { await send('Browser.close'); } catch { /* closing */ } ws.close(); await sleep(400); try { proc.kill(); } catch { /* gone */ } try { rmSync(dir, { recursive: true, force: true }); } catch { /* locked */ } }
  };
  return H;
}
