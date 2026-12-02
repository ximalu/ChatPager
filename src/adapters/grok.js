// Grok 适配器（grok.com / x.com/i/grok）
//
// 四层递进，和 ChatPrint 同源但改成纯函数、不依赖全局：
//   1. [data-testid=user-message|assistant-message]（同发布者的 Grok Exporter Pro 在用，已知能命中）
//   2. flex 行：items-end=用户 / items-start=助手
//   3. 气泡：.message-bubble / 正文 markdown 类
//   4. 几何：气泡左边缘过中线（只在真浏览器有效，jsdom 下自动跳过）
import { htmlToBlocks } from '../core/html2blocks.js';
import { createIR } from '../core/ir.js';
import { nodeToText } from '../core/text.js';

export const meta = { id: 'grok', label: 'Grok', hosts: ['grok.com', 'x.com'] };

const USER_SEL = '[data-testid="user-message"]';
const ASSISTANT_SEL = '[data-testid="assistant-message"]';
const FLEX_SEL = '[class*="items-end"], [class*="items-start"]';
const BUBBLE_SEL = '.message-bubble, [class*="bubble"]';
const MARKDOWN_SEL = '.response-content-markdown, .markdown-content, .prose';

function geometryRole(el, doc) {
  if (typeof el.getBoundingClientRect !== 'function') return null;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const main = doc.querySelector('main') || doc.body;
  if (!main) return null;
  const mr = main.getBoundingClientRect();
  const center = mr.left + mr.width / 2;
  if (r.left > center + 30) return 'user';
  if (r.right < center - 30) return 'assistant';
  return null;
}

export function extract(doc = document) {
  const probe = {
    userTestId: doc.querySelectorAll(USER_SEL).length,
    assistantTestId: doc.querySelectorAll(ASSISTANT_SEL).length,
    flex: doc.querySelectorAll(FLEX_SEL).length,
    bubble: doc.querySelectorAll(BUBBLE_SEL).length,
  };

  let items = [];
  if (probe.userTestId || probe.assistantTestId) {
    items = [
      ...Array.from(doc.querySelectorAll(USER_SEL)).map((el) => ({ el, role: 'user' })),
      ...Array.from(doc.querySelectorAll(ASSISTANT_SEL)).map((el) => ({ el, role: 'assistant' })),
    ].sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
  } else if (probe.flex) {
    items = Array.from(doc.querySelectorAll(FLEX_SEL)).map((el) => ({
      el,
      role: /items-end/.test(el.className || '') ? 'user' : 'assistant',
    }));
  } else if (probe.bubble) {
    items = Array.from(doc.querySelectorAll(`${BUBBLE_SEL}, ${MARKDOWN_SEL}`)).map((el) => ({
      el,
      role: el.matches(MARKDOWN_SEL) ? 'assistant' : 'user',
    }));
  } else {
    // 最后一层：扫 main 下直接子块，靠几何判角色
    const main = doc.querySelector('main') || doc.body;
    items = main ? Array.from(main.querySelectorAll('div')).map((el) => ({ el, role: geometryRole(el, doc) })).filter((x) => x.role).slice(0, 200) : [];
  }

  const messages = [];
  for (const it of items) {
    // 正文：优先 markdown 容器（助手的正文区），否则整个气泡
    const body = it.el.querySelector(MARKDOWN_SEL) || it.el;
    const { blocks } = htmlToBlocks(body);
    if (!blocks.length) continue;
    const role = it.role || 'assistant';
    messages.push({ role, blocks });
  }

  const title = (doc.title || '').replace(/\s*[-–|]\s*(Grok|xAI).*$/i, '').trim();
  const modelEl = doc.querySelector('[data-testid="model-selector"], [aria-label*="Model"]');
  const model = modelEl ? nodeToText(modelEl).split('\n')[0] : null;

  return {
    ir: createIR({ platform: 'Grok', url: doc.location ? doc.location.href : '', title, model, messages }),
    probe,
  };
}
