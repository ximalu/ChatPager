#!/usr/bin/env python3
# md2blocks.js 去反斜杠化：把可能被多转义的字符串换成 String.fromCharCode / 手写 ltrim。
import re
BS = chr(92)
NL = chr(10)
p = 'src/core/md2blocks.js'
s = open(p, encoding='utf-8').read()

s = re.sub("split\\('" + BS + "+n'\\)", "split(String.fromCharCode(10))", s)
s = re.sub("join\\('" + BS + "+n'\\)", "join(String.fromCharCode(10))", s)
s = re.sub(r"([A-Za-z_.\[\]()0-9]+)\.replace\(/\^" + BS + r"+s\+/, ''\)", r"ltrim(\1)", s)

helper = (
    "function ltrim(s) {\n"
    "  let i = 0;\n"
    "  while (i < s.length && (s.charAt(i) === ' ' || s.charCodeAt(i) === 9)) i += 1;\n"
    "  return s.slice(i);\n"
    "}\n"
)
if 'function ltrim' not in s:
    s = s.replace('const isDigit', helper + chr(10) + 'const isDigit', 1)

open(p, 'w', encoding='utf-8').write(s)
print('double-backslash lines left:', sum(1 for l in s.split(NL) if BS + BS in l))
for l in s.split(NL):
    if 'chr(' in l or BS + BS in l:
        print('SUSPECT:', l)
