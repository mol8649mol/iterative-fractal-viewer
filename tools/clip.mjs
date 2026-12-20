// Clip stdin lines to N characters (UTF-8 safe). Usage: ... | node tools/clip.mjs 300
process.stdin.setEncoding('utf8');
let buf = '';
process.stdin.on('data', (d) => { buf += d; });
process.stdin.on('end', () => {
  const n = +process.argv[2] || 300;
  process.stdout.write(buf.split('\n').map((l) => (l.length > n ? l.slice(0, n) + '…' : l)).join('\n'));
});
