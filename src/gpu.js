/* gpu.js — WebGL2 渲染：R1 float32 直算、R2 GPU 摄动（主线程） */
(function (root) {
  'use strict';
  var FZ = root.FZ, FZG = {};
  root.FZG = FZG;
  var gl = null, canvas = null, palTex = null, comp = null, pert = null, direct = null, solid = null;
  var SOLID = '#version 300 es\nprecision highp float;uniform vec4 uColor;out vec4 o;void main(){o=uColor;}';
  var VS = '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.0:-1.0,gl_VertexID==2?3.0:-1.0);gl_Position=vec4(p,0.0,1.0);}';
  var HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nuniform vec2 uRes;\nuniform int uMaxIter;\nuniform float uR2;\nuniform float uInvLogD;\nuniform float uInvLogR;\nuniform float uCycle;\nuniform int uInterior;\nuniform float uEps2;\nuniform sampler2D uPal;\n';
  var U8 = '4.7683716e-07', UF = '5.9604645e-08', HIT = 'kind=1;per=PER.0;val=float(i);break;';
  var seq = function (n, f) { var r = []; for (var k = 1; k <= n; k++) r.push(f(k)); return r.join(','); };
  // 周期检测（直算，单精度）：候选取"距离缩小过（上一次采样大于容差才比较，低于容差后冻结）或当前已小于容差"
  // 的最小周期，候选要连续两次检查都小于容差才判定（周期 2、3… 往往同时满足，必须取最小）。
  // 直算只在像素宽度大于 2e-6 时使用，容差只有一个像素的尺度，逗留在排斥周期附近的点撑不过连续两次检查；
  // 收敛后的单精度轨道停在几个 ulp 的抖动上，远小于容差
  function periodDirect() {
    var s = ['if(uInterior==1&&i>=8&&(i&7)==0){', 'vec2 d;float d1;'], t = [], p, hit;
    for (p = 1; p <= 8; p++) {
      hit = HIT.replace('PER', p);
      s.push('d=z-h' + p + ';d1=length(d);',
        'if(pi' + p + '){se' + p + '=(pe' + p + '>=0.0&&d1<=0.95*pe' + p + ')?se' + p + '+1:0;}pe' + p + '=d1;pi' + p + '=(d1>eps);',
        'ok' + p + '=(b' + p + '>=0.0&&b' + p + '<eps&&d1<eps);b' + p + '=d1;');
      t.push((p === 1 ? 'if(' : 'else if(') + 'se' + p + '>=1||b' + p + '<eps){if(ok' + p + '){' + hit + '}}');
    }
    s.push(t.join(''), '}');
    return s.join('\n');
  }
  // 周期检测（摄动）：像素 z 与 p 步前之差 = (δ 之差) + (参考高低位之差)；参考轨道自身在周期上时只看 δ 之差，
  // 判别方式切换的那次检查不做比较。偏差下溢成 0 的像素只看 z（参考点像素在主函数里另给了极小偏差）。候选与判定同 FZ.perCheck
  function periodPert() {
    var s = ['if(uInterior==1&&i>=8&&(i&7)==0){', 'bool rf=(dz==vec2(0.0));float fk=4.0*(8.0+sqrt(float(i)))*' + UF + ';vec4 lo=texelFetch(uRefLo,ivec2(i&1023,i>>10),0);vec2 d;float d1;float sc;vec4 rh;vec4 rl;vec2 rd;vec2 ed;float rr;'], t = [], p, hit, ix, dl;
    for (p = 1; p <= 8; p++) {
      hit = HIT.replace('PER', p); ix = 'ivec2((' + (-p) + '+i)&1023,(' + (-p) + '+i)>>10)';
      dl = 'fk*(abs(dz.x)+abs(dz.y)+abs(dh' + p + '.x)+abs(dh' + p + '.y))';
      s.push('if(rf){d=z-h' + p + ';sc=2.3841858e-07*(abs(z.x)+abs(z.y)+abs(h' + p + '.x)+abs(h' + p + '.y));}else{',
        'rh=texelFetch(uRef,' + ix + ',0);rl=texelFetch(uRefLo,' + ix + ',0);',
        'rd=(r.xy-rh.xy)+(lo.xy-rl.xy);ed=dz-dh' + p + ';rr=1.0e-12*(abs(r.x)+abs(r.y)+abs(rh.x)+abs(rh.y));',
        'if((length(rd)<rr)!=md' + p + '){md' + p + '=!md' + p + ';pi' + p + '=false;}',
        'if(md' + p + '){d=ed;sc=' + dl + ';}else{d=ed+rd;sc=' + dl + '+rr+8.0*' + UF + '*(abs(r.x)+abs(r.y)+abs(rh.x)+abs(rh.y));}}',
        'float dm' + p + '=max(abs(d.x),abs(d.y));d1=dm' + p + '*length(d/max(dm' + p + ',1e-37));qe' + p + '=d1;', // 按最大分量缩放：偏差极小时平方会下溢成 0
        'if(pi' + p + '){se' + p + '=(pe' + p + '>=0.0&&d1<=0.95*pe' + p + ')?se' + p + '+1:0;}pe' + p + '=d1;pi' + p + '=(d1>sc);',
        'ke' + p + '=(d1<eps)?ke' + p + '+1:0;nv' + p + '=nv' + p + '&&(d1<=sc);fl' + p + '=sc;lo' + p + '=lo' + p + '||(d1>sc&&d1<eps);');
      t.push('if(se' + p + '>=2){if(ke' + p + '>=2){' + hit + '}}');
    }
    for (p = 1; p <= 8; p++) t.push('if(nv' + p + '&&qe' + p + '<eps){if(ke' + p + '>=2){' + HIT.replace('PER', p) + '}}');
    for (p = 1; p <= 8; p++) t.push('if(lo' + p + '&&se' + p + '>=1&&qe' + p + '<=fl' + p + '){if(ke' + p + '>=2){' + HIT.replace('PER', p) + '}}');
    for (p = 1; p <= 8; p++) t.push('if(qe' + p + '==0.0){if(ke' + p + '>=2){' + HIT.replace('PER', p) + '}}');
    s.push(t.join('else '), '}');
    return s.join('\n');
  }
  var LOOP = [
    'for(int i=0;i<MAXI;i++){',
    'if(i>=uMaxIter){break;}',
    'float r2=dot(z,z);',
    'if(r2>uR2){kind=0;val=float(i)+1.0-log(max(log(r2)*0.5*uInvLogR,1e-30))*uInvLogD;break;}',
    'if(!(r2<1e30)){kind=3;break;}',
    'PERIOD',
    'STEP',
    '}'
  ].join('\n');

  function srcDirect(progF, progZ0, plane) {
    var f1 = FZ.genGLSLDirect(progF, 'fzStep'), f0 = FZ.genGLSLDirect(progZ0, 'fzZ0');
    var fn = f1.code + '\n' + f0.code + '\n';
    var init = plane === 'c' ? 'vec2 c=uCenter+(gl_FragCoord.xy-0.5*uRes)*uPw;vec2 z=fzZ0(' + f0.call + ');' : 'vec2 z=uCenter+(gl_FragCoord.xy-0.5*uRes)*uPw;vec2 c=uC;';
    var loop = LOOP.replace('MAXI', '16777216').replace('PERIOD', periodDirect() + '\nh8=h7;h7=h6;h6=h5;h5=h4;h4=h3;h3=h2;h2=h1;h1=z;').replace('STEP', 'z=fzStep(' + f1.call.replace('float(n)', 'float(i)') + ');');
    return HEAD + 'uniform vec2 uCenter;\nuniform float uPw;\nuniform vec2 uC;\nout vec4 fragColor;\n' + FZ.GSLIB + '\n' + fn +
      'void main(){' + init + 'int kind=2;float val=0.0;float per=0.0;float eps=sqrt(uEps2);\n' +
      'vec2 h1=z,h2=z,h3=z,h4=z,h5=z,h6=z,h7=z,h8=z;\n' + 'float ' + seq(8, function (k) { return 'b' + k + '=-1.0'; }) + ';float ' + seq(8, function (k) { return 'pe' + k + '=-1.0'; }) + ';int ' + seq(8, function (k) { return 'se' + k + '=0'; }) + ';bool ' + seq(8, function (k) { return 'ok' + k + '=false'; }) + ';bool ' + seq(8, function (k) { return 'pi' + k + '=false'; }) + ';\n' + loop + '\nfragColor=vec4(shade(float(kind),val,per,z),1.0);}';
  }
  var SHIFTZ = 'dh8=dh7;dh7=dh6;dh6=dh5;dh5=dh4;dh4=dh3;dh3=dh2;dh2=dh1;dh1=dz;';
  function srcPert(progF, progZ0, plane) {
    var f1 = FZ.genGLSLDelta(progF, 'fzStep'), f0 = FZ.genGLSLDelta(progZ0, 'fzZ0');
    var fn = f1.code + '\n' + f0.code + '\n';
    var init = plane === 'c' ? 'vec2 c=uC;vec2 dc=off;vec2 dz=fzZ0(' + f0.call + ');vec2 z=uZ0+dz;' : 'vec2 c=uC;vec2 dc=vec2(0.0);vec2 dz=off;vec2 z=uZ0+off;';
    var call1 = f1.call.replace(/(^|,)z(,|$)/, '$1r.xy$2').replace('float(n)', 'float(i)');
    var step = [
      'vec4 rn=texelFetch(uRef,ivec2((i+1)&1023,(i+1)>>10),0);',
      'if(rn.z<0.5){kind=4;sev=sqrt(d2/max(r2,1e-30));gn=float(i+1);break;}',
      'dz=fzStep(' + call1 + ');',
      'z=rn.xy+dz;',
      'r=rn;'
    ].join('\n');
    return HEAD + 'uniform sampler2D uRef;\nuniform sampler2D uRefLo;\nuniform vec2 uRefPx;\nuniform float uPw;\nuniform vec2 uC;\nuniform vec2 uZ0;\nuniform float uGlitch2;\nuniform int uRound;\nuniform sampler2D uPrev;\n' +
      'layout(location=0) out vec4 fragColor;\nlayout(location=1) out vec4 fragStatus;\n' + FZ.GSLIB + '\n' + fn + [
      'void main(){',
      'vec4 prev=uRound==0?vec4(0.0):texelFetch(uPrev,ivec2(gl_FragCoord.xy),0);',
      'if(prev.a>0.99){fragColor=prev;fragStatus=vec4(0.0);return;}',
      'vec2 off=(gl_FragCoord.xy-uRefPx)*uPw;',
      init,
      'int kind=2;float val=0.0;float per=0.0;float sev=0.0;float gn=0.0;float eps=sqrt(uEps2);bool isRef=(off==vec2(0.0));',
      // 参考点像素给一个极小的偏差：只看 z 的话，参考轨道在单精度下恰好重复时会被误判成周期
      'if(isRef){dz=vec2(1.0e-30,0.0);z+=dz;}', // z 要与偏差一致，否则 z0 = 0 时第一步就会被判成失真
      'vec2 h1=z,h2=z,h3=z,h4=z,h5=z,h6=z,h7=z,h8=z;',
      'vec2 dh1=dz,dh2=dz,dh3=dz,dh4=dz,dh5=dz,dh6=dz,dh7=dz,dh8=dz;float ' + seq(8, function (k) { return 'pe' + k + '=-1.0'; }) + ';float ' + seq(8, function (k) { return 'qe' + k + '=0.0'; }) + ';int ' + seq(8, function (k) { return 'se' + k + '=0'; }) + ';int ' + seq(8, function (k) { return 'ke' + k + '=0'; }) + ';bool ' + seq(8, function (k) { return 'pi' + k + '=false'; }) + ';bool ' + seq(8, function (k) { return 'nv' + k + '=true'; }) + ';float ' + seq(8, function (k) { return 'fl' + k + '=0.0'; }) + ';bool ' + seq(8, function (k) { return 'lo' + k + '=false'; }) + ';bool ' + seq(8, function (k) { return 'md' + k + '=true'; }) + ';',
      'vec4 r=texelFetch(uRef,ivec2(0),0);',
      'if(r.z<0.5){kind=3;}',
      'float r2=dot(z,z);',
      'float d2=0.0;',
      'for(int i=0;i<65536;i++){',
      'if(i>=uMaxIter){break;}',
      'if(r2>uR2){kind=0;val=float(i)+1.0-log(max(log(r2)*0.5*uInvLogR,1e-30))*uInvLogD;break;}',
      'if(!(r2<1e30)){kind=3;break;}',
      'd2=dot(dz,dz);',
      'if(d2>0.0){if(r2<uGlitch2*d2){kind=4;sev=sqrt(d2/max(r2,1e-30));gn=float(i);break;}}',
      // 偏差小到平方下溢（极深缩放）：改用幅度之比来判断
      'else if(dz.x!=0.0||dz.y!=0.0){float zm=max(abs(z.x),abs(z.y)),dm=max(abs(dz.x),abs(dz.y));float q=zm/dm;vec2 ds=dz/dm;vec2 zs=z/max(zm,1e-37);if(q*q<uGlitch2*dot(ds,ds)/max(dot(zs,zs),1e-37)){kind=4;sev=1.0/max(dm,1e-37);gn=float(i);break;}}',
      periodPert(),
      'h8=h7;h7=h6;h6=h5;h5=h4;h4=h3;h3=h2;h2=h1;h1=z;' + SHIFTZ,
      step,
      'r2=dot(z,z);',
      '}',
      'fragColor=vec4(shade(float(kind),val,per,z),kind==4?0.0:1.0);',
      'fragStatus=kind==4?vec4(4.0,floor(gn/256.0),mod(gn,256.0),clamp(log2(max(sev,1.0))*0.025,0.0,1.0))/vec4(255.0,255.0,255.0,1.0):vec4(0.0);}'
    ].join('\n');
  }

  var SRC_COPY = '#version 300 es\nprecision highp float;uniform sampler2D uTex;out vec4 o;void main(){o=texelFetch(uTex,ivec2(gl_FragCoord.xy),0);}';

  function compile(vs, fs) {
    function sh(type, s) {
      var o = gl.createShader(type);
      gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) { var log = gl.getShaderInfoLog(o); gl.deleteShader(o); throw new Error(log); }
      return o;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), i;
    for (i = 0; i < n; i++) { var info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }
  FZG.sources = { direct: srcDirect, pert: srcPert };

  FZG.init = function (cv) {
    canvas = cv;
    try { gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
    if (!gl) return false;
    palTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, palTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    return true;
  };
  FZG.glOK = function () { return !!gl; };
  FZG.info = function () { var e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; };
  FZG.palette = function (pal) {
    var px = new Uint8Array(4096), i;
    for (i = 0; i < 1024; i++) { px[4 * i] = pal[3 * i]; px[4 * i + 1] = pal[3 * i + 1]; px[4 * i + 2] = pal[3 * i + 2]; px[4 * i + 3] = 255; }
    gl.bindTexture(gl.TEXTURE_2D, palTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  };
  // 编译当前公式的着色器。成功返回 ''，失败返回日志
  FZG.build = function (progF, progZ0, plane) {
    direct = null; pert = null; comp = null; solid = null;
    try {
      direct = compile(VS, srcDirect(progF, progZ0, plane));
      pert = compile(VS, srcPert(progF, progZ0, plane));
      comp = compile(VS, SRC_COPY);
      solid = compile(VS, SOLID);
      return '';
    } catch (e) { direct = pert = comp = null; return String(e.message || e); }
  };
  FZG.ready = function () { return !!direct; };

  function common(pr, P) {
    gl.uniform1i(pr.u.uMaxIter, P.N); gl.uniform1f(pr.u.uR2, P.R2); gl.uniform1f(pr.u.uInvLogD, P.invLogD); gl.uniform1f(pr.u.uInvLogR, P.invLogR);
    gl.uniform1f(pr.u.uCycle, P.cycle); gl.uniform1i(pr.u.uInterior, P.interior); gl.uniform1f(pr.u.uEps2, P.eps2);
    if (pr.u.uInf) gl.uniform1f(pr.u.uInf, Infinity);
    if (pr.u.uNaN) gl.uniform1f(pr.u.uNaN, NaN);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, palTex); gl.uniform1i(pr.u.uPal, 0);
  }
  // ---- R1：直接画到画布 ----
  FZG.beginDirect = function (view, P) {
    var pr = direct; gl.useProgram(pr.p); common(pr, P);
    gl.uniform2f(pr.u.uRes, canvas.width, canvas.height);
    gl.uniform2f(pr.u.uCenter, view.cx, view.cy); gl.uniform1f(pr.u.uPw, view.pw); gl.uniform2f(pr.u.uC, view.c[0], view.c[1]);
  };
  FZG.tileDirect = function (t) {
    gl.viewport(t[0], t[1], t[2], t[3]); gl.scissor(t[0], t[1], t[2], t[3]); gl.enable(gl.SCISSOR_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  FZG.sync = function () { var px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };

  // ---- R2：离屏 MRT（颜色 + 状态），两套交替 ----
  var fb = [], refTex = null, refLoTex = null, cur = 1, refRows = 0;
  function makeTarget() {
    var col = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, col);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var st = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, st);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    var f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, st, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { f: f, col: col, st: st, ok: ok };
  }
  var stView = null, stP = null, stRound = 0;
  // 每批次绘制前恢复摄动着色器的全部状态（合成/标记会切换程序与帧缓冲）
  function pertState() {
    var src = fb[1 - cur], pr = pert;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb[cur].f);
    gl.useProgram(pr.p); common(pr, stP);
    gl.uniform2f(pr.u.uRes, canvas.width, canvas.height);
    gl.uniform1f(pr.u.uPw, stView.pw); gl.uniform2f(pr.u.uC, stView.c[0], stView.c[1]); gl.uniform2f(pr.u.uZ0, stView.z0[0], stView.z0[1]);
    gl.uniform2f(pr.u.uRefPx, stView.qx + canvas.width / 2, stView.qy + canvas.height / 2);
    gl.uniform1f(pr.u.uGlitch2, stP.g2); gl.uniform1i(pr.u.uRound, stRound);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, palTex); gl.uniform1i(pr.u.uPal, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, refTex); gl.uniform1i(pr.u.uRef, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, stRound === 0 ? palTex : src.col);     gl.uniform1i(pr.u.uPrev, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, refLoTex); gl.uniform1i(pr.u.uRefLo, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
  FZG.pertResume = pertState;
  FZG.pertBegin = function (view, P, round) {
    if (!fb.length || fb[0].w !== canvas.width || fb[0].h !== canvas.height) {
      fb.forEach(function (t) { gl.deleteFramebuffer(t.f); gl.deleteTexture(t.col); gl.deleteTexture(t.st); });
      fb = [makeTarget(), makeTarget()]; fb[0].w = fb[1].w = canvas.width; fb[0].h = fb[1].h = canvas.height; cur = 1;
    }
    cur = 1 - cur;
    stView = view; stP = P; stRound = round;
    pertState();
    return fb[cur].ok;
  };
  FZG.pertTile = function (t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb[cur].f);
    gl.viewport(t[0], t[1], t[2], t[3]); gl.scissor(t[0], t[1], t[2], t[3]); gl.enable(gl.SCISSOR_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // 在当前轮的颜色纹理上写一个像素（用于标记无定义的点）
  FZG.markPixel = function (x, y, rgba) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb[cur].f);
    gl.useProgram(solid.p); gl.uniform4f(solid.u.uColor, rgba[0], rgba[1], rgba[2], rgba[3]);
    gl.viewport(x, y, 1, 1); gl.scissor(x, y, 1, 1); gl.enable(gl.SCISSOR_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // 用纯色填满当前轮的颜色纹理
  FZG.fillTarget = function (rgba) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb[cur].f);
    gl.useProgram(solid.p); gl.uniform4f(solid.u.uColor, rgba[0], rgba[1], rgba[2], rgba[3]);
    gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  FZG.setRef = function (f32, lo, rows) {
    if (!refTex) { refTex = gl.createTexture(); refLoTex = gl.createTexture(); }
    gl.bindTexture(gl.TEXTURE_2D, refTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, rows, 0, gl.RGBA, gl.FLOAT, f32);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, refLoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, rows, 0, gl.RGBA, gl.FLOAT, lo);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    refRows = rows;
  };
  // 读回本轮状态纹理：返回 Uint8Array(W*H*4)，R=kind*51，G/B=失真步数(高/低字节)，A=严重度
  FZG.pertStatus = function () {
    var dst = fb[cur], out = new Uint8Array(canvas.width * canvas.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  };
  FZG.pertSync = function () {
    var dst = fb[cur], px = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  // 把本轮颜色贴到画布
  FZG.composite = function () {
    var pr = comp; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(pr.p);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fb[cur].col); gl.uniform1i(pr.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  FZG.clear = function (rgb) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(rgb[0], rgb[1], rgb[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
  };
})(typeof window !== 'undefined' ? window : globalThis);
