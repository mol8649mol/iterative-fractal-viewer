// Print source lines that contain Chinese characters, for read-back review. Usage: node tools/cjk.mjs file...
import fs from 'node:fs';
for (const f of process.argv.slice(2)) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  console.log('== ' + f);
  lines.forEach((l, i) => {
    const m = l.match(/[\u4e00-\u9fff]+/g);
    if (m) console.log((i + 1) + ': ' + m.join(' | '));
  });
}
