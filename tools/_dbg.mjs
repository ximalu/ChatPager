import fs from 'node:fs';
const js = fs.readFileSync('src/assets/print.js', 'utf8');
const i = js.indexOf('function md(s)');
console.log(js.slice(i, i + 420));
const re = /\[([^\]]+)\]\((https?:[^)\s]+)\)/g;
const t = '参考 [Park Tool 张力标准](https://www.parktool.com/en-us/blog/repair-help/wheel-tension)。';
console.log('regex test:', t.replace(re, '<a href="$2">$1</a>'));
