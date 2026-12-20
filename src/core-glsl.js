/* core-glsl.js — IR → GLSL ES 3.00（float32，vec2 表示复数） */
(function (root) {
  'use strict';
  var FZ = (root.FZ = root.FZ || {});
  var GL1 = { sqrt: 'csqrt', exp: 'cexp', log: 'clog', sin: 'csin', cos: 'ccos', tan: 'ctan', sinh: 'csinh', cosh: 'ccosh', tanh: 'ctanh', abs: 'cabs', arg: 'carg' };
  var GD1 = { sqrt: 'dsqrt', exp: 'dexp', log: 'dlog', sin: 'dsin', cos: 'dcos', tan: 'dtan', sinh: 'dsinh', cosh: 'dcosh', tanh: 'dtanh' };
  var GSTEP = { floor: 'floor', ceil: 'ceil', round: 'roundf', sign: 'sign', frac: 'fract' };
  FZ.glNum = function (v) {
    if (v !== v) return 'uNaN';
    if (v === Infinity || v > 3e38) return 'uInf';
    if (v === -Infinity || v < -3e38) return '(-uInf)';
    if (v === 0) return Object.is(v, -0) ? '-0.0' : '0.0';
    var s = Math.abs(v).toPrecision(9);
    if (s.indexOf('.') < 0 && s.indexOf('e') < 0) s += '.0';
    return (v < 0 ? '-' : '') + s;
  };

  // 直接迭代：vec2 name(vec2 z, vec2 c, float n)
  FZ.genGLSLDirect = function (prog, name) {
    var L = [], ir = prog.ir, i, s, A, Bx;
    for (i = 0; i < ir.length; i++) {
      s = ir[i]; A = 'v' + s.a; Bx = 'v' + s.b;
      if (s.op === 'num') L.push('vec2 v' + i + '=vec2(' + FZ.glNum(s.re) + ',' + FZ.glNum(s.im) + ');');
      else if (s.op === 'var') L.push('vec2 v' + i + '=' + (s.name === 'n' ? 'vec2(n,0.0)' : s.name) + ';');
      else if (s.op === 'neg') L.push('vec2 v' + i + '=-' + A + ';');
      else if (s.op === 'mul') L.push('vec2 v' + i + '=cmul(' + A + ',' + Bx + ');');
      else if (s.op === 'div') L.push('vec2 v' + i + '=cdiv(' + A + ',' + Bx + ');');
      else if (GL1[s.op]) L.push('vec2 v' + i + '=' + GL1[s.op] + '(' + A + ');');
      else if (s.op === 'add' || s.op === 'sub') L.push('vec2 v' + i + '=' + A + (s.op==='add'?'+':'-') + Bx + ';');
      else if (s.op === 're') L.push('vec2 v' + i + '=vec2(' + A + '.x,0.0);');
      else if (s.op === 'im') L.push('vec2 v' + i + '=vec2(' + A + '.y,0.0);');
      else if (s.op === 'conj') L.push('vec2 v' + i + '=vec2(' + A + '.x,-' + A + '.y);');
      else L.push('vec2 v' + i + '=vec2(' + GSTEP[s.op] + '(' + A + '.x),0.0);');
    }
    var u = sig(prog.ir), p = [];
    if (u.z) p.push('vec2 z');
    if (u.c) p.push('vec2 c');
    if (u.n) p.push('float n');
    return { code: 'vec2 ' + name + '(' + p.join(',') + '){' + L.join('') + 'return v' + prog.out + ';}', call: u.args };
  };
  // 用到的变量决定形参（GLSL 会删掉未使用的形参），call 给出调用时的实参表
  function sig(ir) {
    var a = [];
    if (FZ.irUses(ir, 'z')) a.push('z');
    if (FZ.irUses(ir, 'c')) a.push('c');
    if (FZ.irUses(ir, 'n')) a.push('float(n)');
    return { z: a.some(function (x) { return x === 'z'; }), c: a.some(function (x) { return x === 'c'; }), n: a.length && a[a.length - 1] === 'float(n)', args: a.join(',') };
  }
  function sigD(ir) {
    var a = [];
    if (FZ.irUses(ir, 'z')) a.push('z', 'dz');
    if (FZ.irUses(ir, 'c')) a.push('c', 'dc');
    if (FZ.irUses(ir, 'n')) a.push('float(n)');
    return a;
  }

  // 摄动迭代：vec2 name(按用到的变量决定)，返回根节点的扰动
  FZ.genGLSLDelta = function (prog, name) {
    var ir = prog.ir, L = [], i, s, A, Bx, U, V, ref, del, need = {};
    for (i = 0; i < ir.length; i++) { s = ir[i]; if (s.a !== undefined) need[s.a] = 1; if (s.b !== undefined) need[s.b] = 1; }
    for (i = 0; i < ir.length; i++) {
      s = ir[i]; A = 'v' + s.a; Bx = 'v' + s.b; U = 'w' + s.a; V = 'w' + s.b;
      if (need[i]) {
        ref = s.op === 'num' ? 'vec2(' + FZ.glNum(s.re) + ',' + FZ.glNum(s.im) + ')'
           : s.op === 'var' ? (s.name === 'n' ? 'vec2(n,0.0)' : s.name)
          : s.op === 'neg' ? '(-' + A + ')'
          : s.op === 'mul' ? 'cmul(' + A + ',' + Bx + ')'
          : s.op === 'div' ? 'cdiv(' + A + ',' + Bx + ')'
          : GL1[s.op] ? GL1[s.op] + '(' + A + ')'
          : s.op === 'add' || s.op === 'sub' ? '(' + A + (s.op==='add'?'+':'-') + Bx + ')'
          : s.op === 're' ? 'vec2(' + A + '.x,0.0)'
          : s.op === 'im' ? 'vec2(' + A + '.y,0.0)'
          : s.op === 'conj' ? 'vec2(' + A + '.x,-' + A + '.y)'
          : 'vec2(' + GSTEP[s.op] + '(' + A + '.x),0.0)';
        L.push('vec2 v' + i + '=' + ref + ';');
      }
      del = s.op === 'num' ? 'vec2(0.0)'
        : s.op === 'var' ? (s.name === 'n' ? 'vec2(0.0)' : 'd' + s.name)
        : s.op === 'neg' ? '(-' + U + ')'
        : s.op === 'mul' ? 'dmul(' + A + ',' + U + ',' + Bx + ',' + V + ')'
        : s.op === 'div' ? 'ddiv(' + A + ',' + U + ',' + Bx + ',' + V + ')'
        : GD1[s.op] ? GD1[s.op] + '(' + A + ',' + U + ')'
        : s.op === 'add' || s.op === 'sub' ? '(' + U + (s.op==='add'?'+':'-') + V + ')'
        : s.op === 're' ? 'vec2(' + U + '.x,0.0)'
        : s.op === 'im' ? 'vec2(' + U + '.y,0.0)'
        : s.op === 'conj' ? 'vec2(' + U + '.x,-' + U + '.y)'
        : s.op === 'abs' ? 'dabs(' + A + ',' + U + ')'
        : s.op === 'arg' ? 'vec2(dlog(' + A + ',' + U + ').y,0.0)'
        : '(vec2(' + GSTEP[s.op] + '(' + A + '.x+' + U + '.x)-' + GSTEP[s.op] + '(' + A + '.x),0.0))'; // 阶跃类函数只取实部，虚部恒为 0
      L.push('vec2 w' + i + '=' + del + ';');
    }
    var a = sigD(prog.ir), p = [];
    for (i = 0; i < a.length; i++) p.push(a[i].charAt(0) === 'f' ? 'float n' : 'vec2 ' + a[i]);
    return { code: 'vec2 ' + name + '(' + p.join(',') + '){' + L.join('') + 'return w' + prog.out + ';}', call: a.join(',') };
  };

  FZ.GSLIB = [
    'uniform float uInf;',
    'uniform float uNaN;',
    'float roundf(float x){return floor(x+0.5);}',
    'vec2 cmul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}',
    'vec2 cdiv(vec2 a,vec2 b){',
    '  float r=max(abs(b.x),abs(b.y));',
    '  if(r==0.0){return vec2(a.x/r,a.y/r);}',
    '  vec2 t=b/r;',
    '  float d=t.x*t.x+t.y*t.y;',
    '  return vec2((a.x*t.x+a.y*t.y)/d,(a.y*t.x-a.x*t.y)/d)/r;',
    '}',
    'float chypot(vec2 a){float m=max(abs(a.x),abs(a.y));return m==0.0?0.0:m*length(a/m);}',
    'vec2 cabs(vec2 a){return vec2(chypot(a),0.0);}',
    'vec2 carg(vec2 a){return vec2(atan(a.y,a.x),0.0);}',
    'vec2 csqrt(vec2 a){',
    '  if(a.x==0.0&&a.y==0.0){return a;}',
    '  float m=max(abs(a.x),abs(a.y));',
    '  vec2 t=a/m;',
    '  float w=sqrt(m)*sqrt((length(t)+abs(t.x))*0.5);',
    '  if(a.x>=0.0){return vec2(w,a.y/(2.0*w));}',
    '  float s=a.y<0.0?-w:w;',
    '  return vec2(a.y/(2.0*s),s);',
    '}',
    'vec2 cexp(vec2 a){float e=exp(a.x);return vec2(e*cos(a.y),e*sin(a.y));}',
    'vec2 clog(vec2 a){return vec2(log(chypot(a)),atan(a.y,a.x));}',
    'vec2 csin(vec2 a){return vec2(sin(a.x)*cosh(a.y),cos(a.x)*sinh(a.y));}',
    'vec2 ccos(vec2 a){return vec2(cos(a.x)*cosh(a.y),-sin(a.x)*sinh(a.y));}',
    'vec2 ctan(vec2 a){float cy=cosh(2.0*a.y);float d=1.0+cos(2.0*a.x)/cy;return vec2(sin(2.0*a.x)/cy/d,tanh(2.0*a.y)/d);}',
    'vec2 csinh(vec2 a){return vec2(sinh(a.x)*cos(a.y),cosh(a.x)*sin(a.y));}',
    'vec2 ccosh(vec2 a){return vec2(cosh(a.x)*cos(a.y),sinh(a.x)*sin(a.y));}',
    'vec2 ctanh(vec2 a){float cx=cosh(2.0*a.x);float d=1.0+cos(2.0*a.y)/cx;return vec2(tanh(2.0*a.x)/d,sin(2.0*a.y)/cx/d);}',
    'float expm1f(float x){return abs(x)<0.01?x*(1.0+x*(0.5+x*(0.16666667+x*0.041666667))):exp(x)-1.0;}',
    'float log1pf(float x){return abs(x)<0.01?x*(1.0-x*(0.5-x*(0.33333334-x*0.25))):log(1.0+x);}',
    'vec2 dmul(vec2 a,vec2 da,vec2 b,vec2 db){return cmul(a,db)+cmul(b,da)+cmul(da,db);}',
    'vec2 ddiv(vec2 a,vec2 da,vec2 b,vec2 db){vec2 q=cdiv(a,b);return cdiv(da-cmul(q,db),b+db);}',
    'vec2 dsqrt(vec2 a,vec2 da){vec2 e=csqrt(a+da)+csqrt(a);return dot(e,e)==0.0?vec2(0.0):cdiv(da,e);}',
    'vec2 dexp(vec2 a,vec2 da){',
    '  float em=expm1f(da.x);',
    '  float c1=-2.0*sin(da.y*0.5)*sin(da.y*0.5);',
    '  vec2 w=vec2(em+c1+em*c1,(1.0+em)*sin(da.y));',
    '  return cmul(cexp(a),w);',
    '}',
    'vec2 dlog(vec2 a,vec2 da){vec2 w=cdiv(da,a);return vec2(0.5*log1pf(2.0*w.x+w.x*w.x+w.y*w.y),atan(w.y,1.0+w.x));}',
    'vec2 dsin(vec2 a,vec2 da){return 2.0*cmul(ccos(a+0.5*da),csin(0.5*da));}',
    'vec2 dcos(vec2 a,vec2 da){return -2.0*cmul(csin(a+0.5*da),csin(0.5*da));}',
    'vec2 dtan(vec2 a,vec2 da){return cdiv(csin(da),cmul(ccos(a+da),ccos(a)));}',
    'vec2 dsinh(vec2 a,vec2 da){return 2.0*cmul(ccosh(a+0.5*da),csinh(0.5*da));}',
    'vec2 dcosh(vec2 a,vec2 da){return 2.0*cmul(csinh(a+0.5*da),csinh(0.5*da));}',
    'vec2 dtanh(vec2 a,vec2 da){return cdiv(csinh(da),cmul(ccosh(a+da),ccosh(a)));}',
    'vec2 dabs(vec2 a,vec2 da){',
    '  float an=chypot(a);',
    '  float e=chypot(a+da)+an;',
    '  return vec2(e>0.0?(2.0*dot(a,da)+dot(da,da))/e:0.0,0.0);}',
    'vec3 hsl2rgb(vec3 c){',
    '  vec3 rgb=clamp(abs(mod(c.x*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);',
    '  return c.z+c.y*(rgb-0.5)*(1.0-abs(2.0*c.z-1.0));}',
    'vec3 shade(float kind,float val,float per,vec2 z){',
    '  if(kind<0.5){return texture(uPal,vec2(fract(val/uCycle),0.5)).rgb;}',
    '  if(kind<1.5){return hsl2rgb(vec3(fract(per*0.618034),0.55,0.22+0.50*(1.0-exp(-val*0.016))));}',
    '  if(kind>2.5){return vec3(0.85,0.15,0.15);}',
    '  if(float(uInterior)>1.5){',
    '    float m=length(z);',
    '    if(m<1e-20){return vec3(0.5);}',
    '    return hsl2rgb(vec3(atan(z.y,z.x)*0.15915494+0.5,0.75,0.62-0.30*sqrt(m/sqrt(uR2))));}',
    '  return vec3(0.02,0.02,0.03);}'
  ].join('\n');
})(typeof window !== 'undefined' ? window : globalThis);
