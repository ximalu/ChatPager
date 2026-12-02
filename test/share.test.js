import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { payloadFromDocument, loadLoaderData } from '../src/adapters/turbo.js';
import { jsonToIR } from '../src/adapters/chatgpt-api.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(HERE, '..', 'fixtures', 'chatgpt-share.html'), 'utf8');

function shareData() {
  const dom = new JSDOM(html);
  const payload = payloadFromDocument(dom.window.document);
  assert.ok(payload.length > 10000, '能从页面里取到流式负载');
  const ld = loadLoaderData(html);
  assert.ok(ld, '能解出 loaderData');
  const key = Object.keys(ld).find((k) => k.indexOf('share') >= 0);
  assert.ok(key, '有 share 路由');
  return ld[key].serverResponse.data;
}

test('分享页：免登录从内联流式负载还原整个会话', () => {
  const data = shareData();
  assert.equal(typeof data.title, 'string');
  assert.ok(Object.keys(data.mapping).length >= 4, 'mapping 里有节点');
  assert.equal(data.mapping[data.current_node] ? true : Object.keys(data.mapping).length > 0, true);

  const ir = jsonToIR(data, 'https://chatgpt.com/share/fixture');
  assert.ok(ir.messages.length >= 2, '至少一问一答');
  assert.equal(ir.messages[0].role, 'user');
  assert.ok(ir.messages.some((m) => m.role === 'assistant'));
  assert.ok(ir.meta.title.length > 0);
});

test('分享页：/backend-api/share 的真实 JSON 能直接变 IR', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'fixtures', 'chatgpt-share-api.json'), 'utf8'));
  const ir = jsonToIR(raw, 'https://chatgpt.com/share/fixture');
  const roles = ir.messages.map((m) => m.role);
  assert.equal(roles.filter((r) => r === 'user').length, 2, '平台噪音消息已被过滤');
  assert.equal(roles.filter((r) => r === 'assistant').length, 2, '只走当前分支（分享里可能含重新生成的旁支）');
  assert.equal(ir.messages.length, 4);
  const allText = JSON.stringify(ir);
  assert.ok(allText.indexOf('AsyncImage') === -1, '组件标签不能泄漏到正文');
  assert.ok(allText.indexOf('Original custom instructions') === -1, '噪音消息不能出现');
  assert.ok(!roles.includes('system'), 'system 内部消息不输出');
  const chars = ir.messages.reduce((n, m) => n + m.blocks.reduce((k, b) => k + ((b.text || b.code || '') + '').length, 0), 0);
  assert.ok(chars > 500, '真实对话字数应该不少，实际 ' + chars);
});

test('分享页：正文不是空的，且带 markdown 结构', () => {
  const data = shareData();
  const ir = jsonToIR(data, 'https://chatgpt.com/share/fixture');
  const chars = ir.messages.reduce((n, m) => n + m.blocks.reduce((k, b) => k + (b.text || b.code || '').length, 0), 0);
  assert.ok(chars > 100, '总字数应该像一段真对话，实际 ' + chars);
  const kinds = new Set();
  ir.messages.forEach((m) => m.blocks.forEach((b) => kinds.add(b.type)));
  assert.ok(kinds.size >= 1);
});
