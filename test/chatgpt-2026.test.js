// ChatGPT 2026-11 app-shell 新前端：unit-key 层提取 + 隐藏旧会话排除
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import * as chatgpt from '../src/adapters/chatgpt.js';
import { toMarkdown } from '../src/render/markdown.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(HERE, '..', 'fixtures');

function load(name, url) {
  const html = fs.readFileSync(path.join(fixtures, name), 'utf8');
  return new JSDOM(html, { url }).window.document;
}

test('chatgpt 2026-11: unit-key 层能提取，隐藏的旧会话不算', () => {
  const doc = load('chatgpt-2026-11.html', 'https://chatgpt.com/c/fixture-new');
  const { ir, probe } = chatgpt.extract(doc);

  assert.ok(probe.unitKey >= 4, 'unitKey 层命中');
  assert.equal(probe.roleAttr, 0, '旧属性在新前端已不存在');
  assert.equal(ir.messages.length, 4, '隐藏旧会话的两条不能混进来');
  assert.deepEqual(ir.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.ok(!JSON.stringify(ir.messages).includes('STALE'), '隐藏旧会话文本不能进来');
  assert.equal(ir.meta.title, '修订记录位置建议');

  const a = ir.messages[1];
  const types = a.blocks.map((b) => b.type);
  assert.ok(types.includes('p'));
  assert.ok(types.includes('h2'));
  assert.ok(types.includes('ul'));
  assert.ok(types.includes('code'));
  assert.ok(types.includes('table'));
  const code = a.blocks.find((b) => b.type === 'code');
  assert.equal(code.lang, 'bash');
  assert.match(code.code, /git log/);
  const table = a.blocks.find((b) => b.type === 'table');
  assert.deepEqual(table.headers, ['项', '建议']);
  assert.equal(table.rows.length, 2);
  // h4 标签（你说：/ChatGPT 说：）不能变成正文段落
  const all = JSON.stringify(ir.messages);
  assert.ok(!/你说：/.test(all) && !/ChatGPT 说：/.test(all));

  const md = toMarkdown(ir);
  assert.match(md, /## 先给结论/);
  assert.match(md, /```bash/);
  assert.match(md, /\| 项 \| 建议 \|/);
  assert.match(md, /\[规范原文\]\(https:\/\/example\.com\/spec\)/);
});

test('chatgpt api: 先取 session accessToken，带 Bearer，两个端点依次试', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (String(url).includes('/api/auth/session')) return new Response(JSON.stringify({ accessToken: 'tok-test' }), { status: 200 });
    if (String(url).includes('/backend-api/conversation/')) return new Response('not found', { status: 404 });
    if (String(url).includes('/backend-api/conversations/')) return new Response(JSON.stringify({ mapping: {}, current_node: null, title: 't' }), { status: 200 });
    return new Response('', { status: 500 });
  };
  try {
    const { fetchConversation } = await import('../src/adapters/chatgpt-api.js');
    const r = await fetchConversation('abc-123');
    assert.ok(r.json && r.json.mapping);
    assert.equal(calls[0].url, '/api/auth/session');
    assert.equal(calls[1].headers.Authorization, 'Bearer tok-test');
    assert.match(calls[1].url, /\/backend-api\/conversation\/abc-123$/);
    assert.match(calls[2].url, /\/backend-api\/conversations\/abc-123\?include_has_versions=true/);
    assert.equal(calls[2].headers.Authorization, 'Bearer tok-test');
    assert.ok(!JSON.stringify(r).includes('tok-test'), 'token 不能出现在返回值里');
  } finally { globalThis.fetch = origFetch; }
});
