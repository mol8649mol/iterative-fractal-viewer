// Build a single self-contained HTML file. Usage: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const rd = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const parts = [
  ['s-decimal', 'vendor/decimal.js/decimal.js'],
  ['s-core-parse', 'src/core-parse.js'],
  ['s-core-gen', 'src/core-gen.js'],
  ['s-core-glsl', 'src/core-glsl.js'],
  ['s-core-num', 'src/core-num.js'],
  ['s-worker', 'src/worker.js'],
  ['s-gpu', 'src/gpu.js'],
  ['s-app', 'src/app.js'],
  [null, 'src/ui.js']
];
let html = rd('src/template.html');
const scripts = parts.map(([id, p]) => {
  const body = p ? rd(p) : rd('src/ui.js');
  if (/<\/script/i.test(body)) throw new Error('script close tag inside ' + p);
  return '<script' + (id ? ' id="' + id + '" type="text/javascript"' : '') + '>\n' + body + '\n</script>';
}).join('\n');
html = html.replace('<!--SCRIPTS-->', () => scripts);
mkdirSync(new URL('dist/', import.meta.url), { recursive: true });
const out = new URL('dist/迭代可视化.html', import.meta.url);
writeFileSync(out, html);
console.log('built', decodeURIComponent(out.pathname), (html.length / 1024).toFixed(0) + ' KB');
