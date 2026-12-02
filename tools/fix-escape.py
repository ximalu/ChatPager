#!/usr/bin/env python3
# 修复“写入时多转义一层”的问题。
# 策略：不靠猜反斜杠层数，直接把有问题的几行换成“零反斜杠”写法（String.fromCharCode / split-join）。
import re

BS = chr(92)
NL = chr(10)

# ---------- 1) print.js: 整个 md() 换成无正则扫描版 ----------
NEW_MD = '''  function md(s) {
    var t = esc(s), out = '', i = 0, BT = 96, NLX = 10, STAR = 42, LB = 91;
    while (i < t.length) {
      var c = t.charAt(i), code = t.charCodeAt(i);
      if (code === BT) {
        var j = t.indexOf(String.fromCharCode(BT), i + 1);
        if (j > i) { out += '<code class="inline">' + t.slice(i + 1, j) + '</code>'; i = j + 1; continue; }
      }
      if (code === STAR && t.slice(i, i + 2) === '**') {
        var k = t.indexOf('**', i + 2);
        if (k > i) { out += '<strong>' + t.slice(i + 2, k) + '</strong>'; i = k + 2; continue; }
      }
      if (code === LB) {
        var rb = t.indexOf(']', i), lp = t.indexOf('(', rb), rp = t.indexOf(')', lp);
        if (rb > i && lp === rb + 1 && rp > lp) {
          var href = t.slice(lp + 1, rp);
          if (href.slice(0, 4) === 'http') { out += '<a href="' + href + '">' + t.slice(i + 1, rb) + '</a>'; i = rp + 1; continue; }
        }
      }
      out += code === NLX ? '<br>' : c;
      i += 1;
    }
    return out;
  }
'''

p = 'src/assets/print.js'
s = open(p, encoding='utf-8').read()
start = s.index('  function md(s) {')
end = s.index('  function el(tag', start)
s = s[:start] + NEW_MD + s[end:]
open(p, 'w', encoding='utf-8').write(s)
print('print.js: md() replaced')

# ---------- 2) text.js: 代码内转义反引号 ----------
p = 'src/core/text.js'
ls = open(p, encoding='utf-8').read().split(NL)
for i, l in enumerate(ls):
    if 'replace(/`/g' in l:
        ls[i] = "      return '`' + n.textContent.split('`').join(String.fromCharCode(92) + '`') + '`';"
        print('text.js:%d replaced' % (i + 1))
open(p, 'w', encoding='utf-8').write(NL.join(ls))

# ---------- 3) markdown.js: 表格管道符 + 换行 ----------
p = 'src/render/markdown.js'
ls = open(p, encoding='utf-8').read().split(NL)
for i, l in enumerate(ls):
    if 'const esc' in l:
        ls[i] = ("      const esc = (s) => String(s == null ? '' : s)"
                 ".split(String.fromCharCode(124)).join(String.fromCharCode(92) + String.fromCharCode(124))"
                 ".split(String.fromCharCode(10)).join(' ');")
        print('markdown.js:%d replaced' % (i + 1))
open(p, 'w', encoding='utf-8').write(NL.join(ls))

# ---------- 4) html.js: JSON 里的 u003c ----------
p = 'src/render/html.js'
ls = open(p, encoding='utf-8').read().split(NL)
for i, l in enumerate(ls):
    if 'u003c' in l:
        ls[i] = "  const irJson = JSON.stringify(ir, null, 0).replace(/</g, String.fromCharCode(92) + 'u003c');"
        print('html.js:%d replaced' % (i + 1))
open(p, 'w', encoding='utf-8').write(NL.join(ls))
