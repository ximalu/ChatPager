// Gemini 适配器
//
// Gemini 把消息放在自定义元素里（user-query / model-response），正文在 message-content；
// 图片可能在 shadow DOM，M1 先只处理普通 DOM（真机上再验）。
import { htmlToBlocks } from '../core/html2blocks.js';
import { createIR } from '../core/ir.js';
import { nodeToText } from '../core/text.js';

export const meta = { id: 'gemini', label: 'Gemini', hosts: ['gemini.google.com'] };

const TIERS = {
  customEls: 'user-query, model-response',
  containers: '.conversation-container > *',
  turns: '[data-test-id="conversation-turn"], .conversation-turn',
};

export function extract(doc = document) {
  const probe = {};
  for (const [k, sel] of Object.entries(TIERS)) probe[k] = doc.querySelectorAll(sel).length;

  let turns = Array.from(doc.querySelectorAll(TIERS.customEls));
  if (!turns.length) turns = Array.from(doc.querySelectorAll(TIERS.turns));

  const messages = [];
  for (const t of turns) {
    const tag = (t.tagName || '').toLowerCase();
    const role = tag === 'user-query' || /user/i.test(t.getAttribute('class') || '') ? 'user' : 'assistant';
    const body = role === 'assistant'
      ? (t.querySelector('message-content') || t.querySelector('.markdown, .model-response-text') || t)
      : (t.querySelector('.query-text, .user-query-text') || t);
    const { blocks } = htmlToBlocks(body);
    if (!blocks.length) continue;
    messages.push({ role, blocks });
  }

  const titleEl = doc.querySelector('.conversation-title, [data-test-id="conversation-title"]');
  const title = (titleEl ? nodeToText(titleEl) : '') || (doc.title || '').replace(/\s*[-–|]\s*Gemini.*$/i, '').trim();
  const modelEl = doc.querySelector('bard-mode-switcher, [data-test-id="model-selector"]');
  const model = modelEl ? nodeToText(modelEl).split('\n')[0] : null;

  return {
    ir: createIR({ platform: 'Gemini', url: doc.location ? doc.location.href : '', title, model, messages }),
    probe,
  };
}
