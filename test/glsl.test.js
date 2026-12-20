// Offline GLSL validation with glslangValidator (GLSL ES 3.00). Run: node test/glsl.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const ctx = { console, Math }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ['src/core-parse.js', 'src/core-gen.js', 'src/core-glsl.js', 'src/gpu.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const FZ = ctx.FZ, FZG = ctx.FZG;
const exe = process.env.GLSLANG || path.join(ROOT, 'tools/glslang/bin/glslangValidator' + (process.platform === 'win32' ? '.exe' : ''));
if (!fs.existsSync(exe)) {
  console.log('glslangValidator not found at ' + exe + ' (the repo bundles only the Windows binary; set GLSLANG to use another build)');
  process.exit(0);
}
const prog = (s) => FZ.lower(FZ.parseExpr(s, ['z', 'c', 'n'], 'f'));
const forms = ['z^2+c', 'z^3-c', 'sin(z)+c', 'exp(z)+c', 'c/(z+1)', 'z^2+c/z', 'log(z+2)+c', 'sqrt(z)+c', 'tan(z)*c', 'conj(z)^2+c', 'abs(re(z))+i*im(z)+c', 'z^2.5+c', 'atan(z)+c', 'floor(z*3)+c', 'arg(z)+c', 'n*z+c', 'z*(1-z)*c', 'acosh(z)+asinh(z)+atanh(z)*c-sec(z)/csc(z)+cot(z)', 'c'];
let fails = 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fzglsl-'));
forms.forEach((s, i) => {
  ['c', 'z0'].forEach((plane) => {
    for (const kind of ['direct', 'pert']) {
      const src = FZG.sources[kind](prog(s), prog(plane === 'c' ? '0' : 'c'), plane);
      const f = path.join(tmp, 's' + i + '_' + plane + '_' + kind + '.frag');
      fs.writeFileSync(f, src);
      const r = cp.spawnSync(exe, ['-S', 'frag', f], { encoding: 'utf8' });
      const out = (r.stdout || '') + (r.stderr || '');
      if (r.status !== 0) { fails++; console.log('FAIL [' + s + '] ' + plane + ' ' + kind + '\n' + out.slice(0, 600)); }
    }
  });
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(forms.length * 4 + ' shaders validated, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
