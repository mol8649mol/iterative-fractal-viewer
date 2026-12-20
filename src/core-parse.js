/* core-parse.js — 公式文本 → 语法树 → 中间表示 IR（纯计算，无 DOM） */
(function (root) {
  'use strict';
  var FZ = (root.FZ = root.FZ || {});

  var FUNCS = {
    sqrt: 1, sqr: 1, cbrt: 1, exp: 1, log: 1, ln: 1, log10: 1, log2: 1,
    sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1,
    sinh: 1, cosh: 1, tanh: 1, asinh: 1, acosh: 1, atanh: 1,
    sec: 1, csc: 1, cot: 1,
    abs: 1, arg: 1, re: 1, im: 1, conj: 1,
    floor: 1, ceil: 1, round: 1, sign: 1, frac: 1,
    pow: 2
  };
  var ALIAS = { phase: 'arg', angle: 'arg', real: 're', imag: 'im', conjg: 'conj', modulus: 'abs', cabs: 'abs' };
  var CONSTS = { i: 1, pi: 1, e: 1 };
  var RE_NUM = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

  function fail(msg, pos) {
    var e = new Error('公式第 ' + (pos + 1) + ' 个字符处：' + msg);
    e.pos = pos;
    throw e;
  }
  function isAlpha(ch) {
    return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || (ch > '~' && ch !== '²' && ch !== '³');
  }
  function isAlnum(ch) { return (ch >= '0' && ch <= '9') || isAlpha(ch); }

  // 全角字符、各种减号乘号 → ASCII
  function normalize(src) {
    var s = '', i, c, code;
    for (i = 0; i < src.length; i++) {
      c = src.charAt(i);
      code = src.charCodeAt(i);
      if (code >= 0xFF01 && code <= 0xFF5E) c = String.fromCharCode(code - 0xFEE0);
      else if (c === '\u2212' || c === '\uFE63') c = '-';
      else if (c === '\u00D7' || c === '\u00B7' || c === '\u22C5') c = '*';
      else if (c === '\u00F7') c = '/';
      s += c;
    }
    return s;
  }

  function tokenize(src) {
    var toks = [], i = 0, n = src.length, ch, m, j;
    var OPS = { '+': 1, '-': 1, '*': 1, '/': 1, '^': 1, '(': 1, ')': 1, ',': 1 };
    while (i < n) {
      ch = src.charAt(i);
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00A0' || ch === '\u3000') { i++; continue; }
      if ((ch >= '0' && ch <= '9') || (ch === '.' && src.charAt(i + 1) >= '0' && src.charAt(i + 1) <= '9')) {
        m = RE_NUM.exec(src.slice(i));
        toks.push({ t: 'num', v: m[0], p: i });
        i += m[0].length;
        continue;
      }
      if (ch === '*' && src.charAt(i + 1) === '*') { toks.push({ t: 'op', v: '^', p: i }); i += 2; continue; }
      if (ch === '\u00B2' || ch === '\u00B3') {
        toks.push({ t: 'op', v: '^', p: i });
        toks.push({ t: 'num', v: ch === '\u00B2' ? '2' : '3', p: i });
        i++;
        continue;
      }
      if (isAlpha(ch)) {
        j = i + 1;
        while (j < n && isAlnum(src.charAt(j))) j++;
        var w = src.slice(i, j).toLowerCase();
        if (w === '\u03C0') w = 'pi';
        toks.push({ t: 'id', v: w, p: i });
        i = j;
        continue;
      }
      if (OPS[ch]) { toks.push({ t: 'op', v: ch, p: i }); i++; continue; }
      fail('无法识别的字符「' + ch + '」', i);
    }
    toks.push({ t: 'end', v: '', p: n });
    return toks;
  }

  function parseRaw(src) {
    var toks = tokenize(src), k = 0;
    function peek() { return toks[k]; }
    function isOp(v) { var t = toks[k]; return t.t === 'op' && t.v === v; }
    function expect(v) {
      if (!isOp(v)) fail('这里应当是「' + v + '」，实际是「' + (toks[k].v || '输入结尾') + '」', toks[k].p);
      k++;
    }
    function startsAtom(t) { return t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.v === '('); }
    function expr() {
      var a = term();
      while (isOp('+') || isOp('-')) { var op = toks[k++].v; a = { k: 'bin', op: op, a: a, b: term() }; }
      return a;
    }
    function term() {
      var a = unary(), op;
      for (;;) {
        if (isOp('*') || isOp('/')) { op = toks[k++].v; a = { k: 'bin', op: op, a: a, b: unary() }; }
        else if (startsAtom(peek())) a = { k: 'bin', op: '*', a: a, b: unary() };
        else break;
      }
      return a;
    }
    function unary() {
      if (isOp('-')) { k++; return { k: 'neg', a: unary() }; }
      if (isOp('+')) { k++; return unary(); }
      return power();
    }
    function power() {
      var a = atom();
      if (isOp('^')) { k++; return { k: 'pow', a: a, b: unary() }; }
      return a;
    }
    function atom() {
      var t = toks[k], name, args;
      k++;
      if (t.t === 'num') return { k: 'num', re: parseFloat(t.v), im: 0 };
      if (t.t === 'op' && t.v === '(') { var a = expr(); expect(')'); return a; }
      if (t.t === 'id') {
        name = ALIAS[t.v] || t.v;
        if (FUNCS[name]) {
          if (!isOp('(')) fail('函数 ' + t.v + ' 后面要跟括号，例如 ' + t.v + '(z)', t.p);
          k++;
          args = [expr()];
          while (isOp(',')) { k++; args.push(expr()); }
          expect(')');
          if (args.length !== FUNCS[name]) fail('函数 ' + t.v + ' 需要 ' + FUNCS[name] + ' 个参数', t.p);
          return { k: 'call', fn: name, args: args };
        }
        if (CONSTS[t.v] || t.v === 'z' || t.v === 'c' || t.v === 'n') return { k: 'var', name: t.v, p: t.p };
        fail('不认识「' + t.v + '」（可用变量 z、c、n，常数 i、pi、e）', t.p);
      }
      if (t.t === 'end') fail('公式不完整', t.p);
      fail('这里应当是数、变量或括号，实际是「' + t.v + '」', t.p);
    }
    var node = expr();
    if (peek().t !== 'end') fail('多了个「' + peek().v + '」', peek().p);
    return node;
  }
  FZ.parseRaw = function (text) { return parseRaw(normalize(String(text == null ? '' : text))); };

  function eachNode(a, fn) {
    if (!a || typeof a !== 'object') return;
    fn(a);
    if (a.a) eachNode(a.a, fn);
    if (a.b) eachNode(a.b, fn);
    if (a.args) for (var i = 0; i < a.args.length; i++) eachNode(a.args[i], fn);
  }
  FZ.listVars = function (a) {
    var s = [];
    eachNode(a, function (x) { if (x.k === 'var' && !CONSTS[x.name] && s.indexOf(x.name) < 0) s.push(x.name); });
    return s;
  };

  function N(re, im) { return { k: 'num', re: re, im: im || 0 }; }
  function B(op, a, b) { return { k: 'bin', op: op, a: a, b: b }; }
  function C(fn, args) { return { k: 'call', fn: fn, args: args }; }

  function intPow(base, k) {
    var neg = k < 0, r, b;
    if (neg) k = -k;
    if (k === 0) return N(1);
    if (k > 1e6) return C('exp', [B('*', N(neg ? -k : k), C('log', [base]))]); // 超大指数走 exp(k·log z)；整数指数用平方求幂，精确且在 z=0 处有定义
    r = null;
    b = base;
    while (k > 0) {
      if (k & 1) r = r ? B('*', r, b) : b;
      k = Math.floor(k / 2);
      if (k) b = B('*', b, b);
    }
    return neg ? B('/', N(1), r) : r;
  }
  function asinOf(x) {
    return B('*', N(0, -1), C('log', [B('+', B('*', N(0, 1), x), C('sqrt', [B('-', N(1), intPow(x, 2))]))]));
  }
  function atanOf(x) {
    var iz = B('*', N(0, 1), x);
    return B('*', N(0, 0.5), C('log', [B('/', B('-', N(1), iz), B('+', N(1), iz))]));
  }
  function inv(fn, x) { return B('/', N(1), C(fn, [x])); }

  // 展开宏（pow/asin/log10…）为基本运算
  function expand(a) {
    var x;
    if (!a || typeof a !== 'object' || a.k === 'num' || a.k === 'var') {
      if (a.k === 'var') {
        if (a.name === 'i') return N(0, 1);
        if (a.name === 'pi') return N(Math.PI);
        if (a.name === 'e') return N(Math.E);
      }
      return a;
    }
    if (a.k === 'neg') return { k: 'neg', a: expand(a.a) };
    if (a.k === 'pow') {
      x = expand(a.b);
      if (FZ.fold) x = FZ.fold(x);
      if (x.k === 'num' && x.im === 0 && x.re === Math.round(x.re)) return intPow(expand(a.a), x.re);
      return C('exp', [B('*', x, C('log', [expand(a.a)]))]);
    }
    if (a.k === 'bin') return B(a.op, expand(a.a), expand(a.b));
    x = a.args.map(expand);
    switch (a.fn) {
      case 'pow': return C('exp', [B('*', x[1], C('log', [x[0]]))]);
      case 'sqr': return intPow(x[0], 2);
      case 'cbrt': return C('exp', [B('*', N(1 / 3), C('log', [x[0]]))]);
      case 'ln': return C('log', x);
      case 'log10': return B('/', C('log', x), N(Math.LN10));
      case 'log2': return B('/', C('log', x), N(Math.LN2));
      case 'asin': return asinOf(x[0]);
      case 'acos': return B('-', N(Math.PI / 2), asinOf(x[0]));
      case 'atan': return atanOf(x[0]);
      case 'asinh': return C('log', [B('+', x[0], C('sqrt', [B('+', intPow(x[0], 2), N(1))]))]);
      case 'acosh': return C('log', [B('+', x[0], C('sqrt', [B('-', intPow(x[0], 2), N(1))]))]);
      case 'atanh': return B('*', N(0.5), C('log', [B('/', B('+', N(1), x[0]), B('-', N(1), x[0]))]));
      case 'sec': return inv('cos', x[0]);
      case 'csc': return inv('sin', x[0]);
      case 'cot': return inv('tan', x[0]);
      default: return C(a.fn, x);
    }
  }

  // 语法树 → 线性 IR（相同子表达式合并）
  var OP = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' };
  FZ.lower = function (ast) {
    var ir = [], map = {};
    function slot(key, make) {
      if (map[key] !== undefined) return map[key];
      var id = ir.length;
      ir.push(make());
      map[key] = id;
      return id;
    }
    function go(a) {
      var x, y, xs, i;
      if (a.k === 'num') return slot('n' + a.re + ',' + a.im, function () { return { op: 'num', re: a.re, im: a.im }; });
      if (a.k === 'var') return slot('v' + a.name, function () { return { op: 'var', name: a.name }; });
      if (a.k === 'neg') { x = go(a.a); return slot('g' + x, function () { return { op: 'neg', a: x }; }); }
      if (a.k === 'bin') {
        x = go(a.a); y = go(a.b);
        return slot(a.op + x + ',' + y, function () { return { op: OP[a.op] || a.op, a: x, b: y }; });
      }
      xs = a.args.map(go);
      return slot(a.fn + xs.join(','), function () { return { op: a.fn, a: xs[0], b: xs[1] }; });
    }
    return { ir: ir, out: go(ast) };
  };

  // 解析一段公式。vars：允许的变量；label：出错时说明是哪一栏
  FZ.parseExpr = function (text, vars, label) {
    var ast = FZ.parseRaw(text), bad;
    if (vars.indexOf('z') < 0) {
      bad = FZ.listVars(ast).filter(function (v) { return v === 'z'; })[0];
      if (bad) fail('「' + label + '」里不能用 z', ast.p || 0);
    }
    FZ.listVars(ast).forEach(function (v) {
      if (vars.indexOf(v) < 0) throw new Error('「' + label + '」里不能用变量 ' + v + '（只能用 ' + vars.join('、') + ' 和常数）');
    });
    ast = expand(ast);
    if (FZ.fold) ast = FZ.fold(ast);
    return ast;
  };

  FZ.irUses = function (ir, name) {
    for (var i = 0; i < ir.length; i++) if (ir[i].op === 'var' && ir[i].name === name) return true;
    return false;
  };
})(typeof window !== 'undefined' ? window : globalThis);
