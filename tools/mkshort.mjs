// node tools/mkshort.mjs [对数] → out/short.ir.json
// 生成一堆短问答，用来验证「智能分页」到底有没有用（长问答看不出差别）。
import fs from 'node:fs';
import { createIR } from '../src/core/ir.js';

const n = parseInt(process.argv[2] || '12', 10);
const messages = [];
for (let i = 1; i <= n; i++) {
  messages.push({ role: 'user', blocks: [{ type: 'p', text: `第 ${i} 个问题：这个参数应该怎么取？` }] });
  messages.push({ role: 'assistant', blocks: [
    { type: 'p', text: `第 ${i} 个回答：先看工况再定，一般取 ${i * 2} 到 ${i * 2 + 3} 之间。` },
    { type: 'ul', items: ['短问答也要能被正确分组', '分页开关不能把一对问答拆开', '长回答则允许自然跨页'] },
  ] });
}
const ir = createIR({ platform: 'Fixture', title: '短问答分页测试', messages });
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/short.ir.json', JSON.stringify(ir, null, 1));
console.log('pairs', n, 'messages', ir.messages.length);
