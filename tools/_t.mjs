import { md2blocks } from '../src/core/md2blocks.js';
const md = [
  '# 标题', '', '第一段', '继续', '', '- a', '- b', '',
  '| x | y |', '| --- | --- |', '| 1 | 2 |', '',
  '```py', 'print(1)', '```', '', '结尾段落',
].join(String.fromCharCode(10));
console.log(JSON.stringify(md2blocks(md), null, 1));
