import { test } from 'node:test';
import assert from 'node:assert/strict';
import { md2blocks } from '../src/core/md2blocks.js';
import { jsonToIR, conversationId } from '../src/adapters/chatgpt-api.js';

const NL = String.fromCharCode(10);

const MD = [
  '## 小标题',
  '',
  '第一段，带 **粗体** 和 `code`。',
  '',
  '- 甲',
  '- 乙',
  '',
  '| A | B |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  '```python',
  'print(1)',
  '```',
  '',
  '> 引用',
  '',
  '![图](https://x.test/a.png)',
].join(NL);

test('md2blocks: 标题/列表/表格/代码/引用/图片', () => {
  const b = md2blocks(MD);
  const types = b.map((x) => x.type);
  assert.deepEqual(types, ['h2', 'p', 'ul', 'table', 'code', 'quote', 'image']);
  assert.equal(b[2].items.length, 2);
  assert.deepEqual(b[3].headers, ['A', 'B']);
  assert.equal(b[4].lang, 'python');
  assert.equal(b[6].src, 'https://x.test/a.png');
});

const API_JSON = {
  title: '接口夹具',
  default_model_slug: 'gpt-5',
  current_node: 'n3',
  mapping: {
    root: { id: 'root', parent: null, message: null },
    n1: { id: 'n1', parent: 'root', message: { author: { role: 'user' }, create_time: 1764650000, content: { content_type: 'text', parts: ['第一个问题'] } } },
    n2: { id: 'n2', parent: 'n1', message: { author: { role: 'assistant' }, create_time: 1764650010, content: { content_type: 'text', parts: ['## 回答' + NL + NL + '正文'] } } },
    n3: { id: 'n3', parent: 'n2', message: { author: { role: 'user' }, create_time: 1764650020, content: { content_type: 'multimodal_text', parts: ['看看这张图', { content_type: 'image_asset_pointer', asset_pointer: 'file-service://x' }] } } },
  },
};

test('jsonToIR: 按 parent 链还原顺序，图片变成提示块', () => {
  const ir = jsonToIR(API_JSON, 'https://chatgpt.com/c/abc');
  assert.equal(ir.meta.title, '接口夹具');
  assert.equal(ir.meta.model, 'gpt-5');
  assert.deepEqual(ir.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal(ir.messages[1].blocks[0].type, 'h2');
  assert.ok(ir.messages[2].blocks.some((b) => b.type === 'note'), '图片指针降级为提示');
  assert.ok(ir.messages[0].ts, '时间戳补齐');
});

test('conversationId: 从路径里取 /c/<id>', () => {
  assert.equal(conversationId({ pathname: '/c/68a1b2c3-aa/extra' }), '68a1b2c3-aa');
  assert.equal(conversationId({ pathname: '/' }), null);
  assert.equal(conversationId({ pathname: '/g/gpt-5' }), null);
});
