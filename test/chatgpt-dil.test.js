// ChatGPT API 路径：Intelligent UI（DIL）交互式回复的处理
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsonToIR } from '../src/adapters/chatgpt-api.js';

function conv(aMsg) {
  return {
    title: 'DIL 测试',
    current_node: 'a1',
    mapping: {
      root: { id: 'root', parent: null, message: null },
      u1: { id: 'u1', parent: 'root', message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['生成一个卡片'] } } },
      a1: { id: 'a1', parent: 'u1', message: aMsg },
    },
  };
}

test('chatgpt api: DIL 交互式回复用 fallbackMarkdown，不出 <box> 源码', () => {
  const aMsg = {
    author: { role: 'assistant' },
    content: {
      content_type: 'text',
      parts: ['<box gap={3}>\n<row align=start gap={3}>\n<box flex="1" gap={1}>'],
    },
    metadata: {
      model_dil_v2: {
        fallbackMarkdown: '前导文字。<escape>a<b</escape>\n\n正文 **加粗**\n\n\uE200cite\uE202turn0search0\uE201 尾巴 \uE200url\uE202官网\uE202https://example.com\uE201',
      },
    },
  };
  const ir = jsonToIR(conv(aMsg), 'https://chatgpt.com/c/x');
  assert.equal(ir.messages.length, 2);
  const text = JSON.stringify(ir.messages[1].blocks);
  assert.ok(!text.includes('<box'), '不能出现 DIL 源码');
  assert.ok(text.includes('前导文字。'), '保留 Markdown 正文');
  assert.ok(text.includes('a<b'), 'escape 标签解包');
  assert.ok(text.includes('[官网](https://example.com)'), 'url 标记转成链接');
  assert.ok(!/[\uE200-\uE20F]/.test(text), '控制标记全部清掉');
});

test('chatgpt api: image_group 标记用 componentResults 里的图补回来', () => {
  const marker = '\uE200image_group\uE202{"query":["cat pics"]}\uE201';
  const aMsg = {
    author: { role: 'assistant' },
    content: { content_type: 'text', parts: ['原始 <box> 源码'] },
    metadata: {
      model_dil_v2: {
        fallbackMarkdown: '看图：\n\n' + marker,
        appData: {
          opGenui: {
            componentResults: {
              c1: { state: { images: [{ image_search_query: 'cat pics', title: '猫', content_url: 'https://img.example/cat.png' }] } },
            },
          },
        },
      },
    },
  };
  const ir = jsonToIR(conv(aMsg), 'https://chatgpt.com/c/x');
  const img = ir.messages[1].blocks.find((b) => b.type === 'image');
  assert.ok(img, '应生成 image block');
  assert.equal(img.src, 'https://img.example/cat.png');
  assert.equal(img.alt, '猫');
  assert.ok(!JSON.stringify(ir.messages[1].blocks).includes('image_group'), '标记清掉');
});

test('chatgpt api: 普通消息没有 fallbackMarkdown 时照旧读 parts', () => {
  const aMsg = { author: { role: 'assistant' }, content: { content_type: 'text', parts: ['普通 **回答**'] } };
  const ir = jsonToIR(conv(aMsg), 'https://chatgpt.com/c/x');
  assert.ok(JSON.stringify(ir.messages[1].blocks).includes('普通'));
});

import { md2blocks } from '../src/core/md2blocks.js';

test('md2blocks: 以 | 开头但不是表格的行不会死循环', () => {
  const b = md2blocks('| 折行的图片 alt](https://img.example/a.png)\n普通段落');
  assert.ok(Array.isArray(b) && b.length >= 1);
  assert.ok(b.some((x) => x.type === 'p'));
});
