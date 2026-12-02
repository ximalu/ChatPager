// ChatGPT 适配器
//
// 选择器分层（按可靠性从高到低），每次提取都返回每层的命中数，
// 这样线上改版时用户一句话就能定位是哪层挂了：
//   1. [data-message-author-role]  —— 角色直接写在元素上，最稳
//   2. [data-testid^=conversation-turn] —— turn 容器，角色靠内部属性
//   3. article[data-turn] / main article —— 老版/AB 测试版式
import { htmlToBlocks } from '../core/html2blocks.js';
import { createIR } from '../core/ir.js';
import { nodeToText } from '../core/text.js';
import { conversationId, fetchConversation, jsonToIR } from './chatgpt-api.js';
import { isSharePath, extractShare } from './chatgpt-share.js';

export const meta = {
  id: 'chatgpt',
  label: 'ChatGPT',
  hosts: ['chatgpt.com', 'chat.openai.com'],
};

const TIERS = {
  roleAttr: '[data-message-author-role]',
  turnTestId: '[data-testid^="conversation-turn"]',
  article: 'main article',
};

const BODY_SEL = ['.markdown', '[class*="prose"]', '[data-message-id]'];

export function extract(doc = document) {
  const probe = {};
  for (const [k, sel] of Object.entries(TIERS)) probe[k] = doc.querySelectorAll(sel).length;

  let items = Array.from(doc.querySelectorAll(TIERS.roleAttr)).map((el) => ({
    el, role: el.getAttribute('data-message-author-role') === 'user' ? 'user' : 'assistant',
  }));
  if (!items.length) {
    items = Array.from(doc.querySelectorAll(TIERS.turnTestId)).map((turn) => {
      const inner = turn.querySelector('[data-message-author-role]');
      const role = inner && inner.getAttribute('data-message-author-role') === 'user' ? 'user'
        : turn.querySelector('[data-message-author-role="user"]') ? 'user' : 'assistant';
      return { el: inner || turn, role };
    });
  }
  if (!items.length) {
    items = Array.from(doc.querySelectorAll(TIERS.article)).map((a) => ({
      el: a, role: a.querySelector('[data-message-author-role="user"]') ? 'user' : 'assistant',
    }));
  }

  const messages = [];
  for (const it of items) {
    let body = null;
    for (const sel of BODY_SEL) { body = it.el.querySelector(sel); if (body) break; }
    const root = body || it.el;
    const { blocks } = htmlToBlocks(root);
    if (!blocks.length) continue;
    messages.push({ role: it.role, blocks });
  }

  const title = (doc.title || '').replace(/\s*[-–|]\s*ChatGPT.*$/i, '').trim();
  const modelEl = doc.querySelector('[data-testid="model-switcher-dropdown-button"], [aria-label*="Model"]');
  const model = modelEl ? nodeToText(modelEl).split('\n')[0] : null;

  return {
    ir: createIR({ platform: 'ChatGPT', url: doc.location ? doc.location.href : '', title, model, messages }),
    probe,
  };
}

/** 接口优先、DOM 兜底。返回的 probe.via 会告诉 UI 走的是哪条路 */
export async function extractAsync(doc = document, opts = {}) {
  // 分享页优先：免登录就能拿到完整会话
  if (isSharePath(location.pathname)) {
    const share = await extractShare(doc);
    if (share.ir && share.ir.messages.length) return share;
    const dom = extract(doc);
    dom.probe.via = 'dom/share';
    dom.probe.share = share.probe;
    return dom;
  }
  const cid = conversationId(location);
  if (cid && !opts.domOnly) {
    const api = await fetchConversation(cid);
    if (api.json) {
      const ir = jsonToIR(api.json, location.href);
      if (ir.messages.length) return { ir, probe: { via: 'api', cid, messages: ir.messages.length } };
      const dom = extract(doc);
      dom.probe.via = 'dom/api-empty';
      dom.probe.cid = cid;
      return dom;
    }
    const dom = extract(doc);
    dom.probe.via = 'dom/api-failed';
    dom.probe.apiError = api.error;
    dom.probe.cid = cid;
    return dom;
  }
  const dom = extract(doc);
  dom.probe.via = cid ? 'dom' : 'dom/no-cid';
  return dom;
}

/** 诊断：页面到底长什么样。给用户一个按钮，把结果复制回来。 */
export function diagnose(doc = document) {
  const counts = {};
  for (const [k, sel] of Object.entries(TIERS)) {
    try { counts[k] = doc.querySelectorAll(sel).length; } catch { counts[k] = -1; }
  }
  const hints = {
    dataTestid: '[data-testid]',
    classMessage: '[class*="message"]',
    classTurn: '[class*="turn"]',
    classMarkdown: '[class*="markdown"]',
    classProse: '[class*="prose"]',
    dataMsgId: '[data-message-id]',
    anyArticle: 'article',
    anyShadowHost: '*',
  };
  const hintCounts = {};
  for (const [k, sel] of Object.entries(hints)) {
    if (k === 'anyShadowHost') continue;
    try { hintCounts[k] = doc.querySelectorAll(sel).length; } catch { hintCounts[k] = -1; }
  }
  const main = doc.querySelector('main') || doc.body;
  const kids = main ? Array.prototype.slice.call(main.children, 0, 8).map((e) => {
    const cls = typeof e.className === 'string' ? e.className : '';
    return e.tagName.toLowerCase() + (cls ? '.' + cls.split(' ').slice(0, 3).join('.') : '');
  }) : [];
  const shadows = Array.prototype.slice.call(doc.querySelectorAll('*')).filter((e) => e.shadowRoot).length;
  const text = (main && main.innerText) || '';
  return {
    url: location.href.slice(0, 120),
    title: (doc.title || '').slice(0, 80),
    cid: conversationId(location),
    counts,
    hints: hintCounts,
    mainChildren: kids,
    shadowRoots: shadows,
    nodes: doc.querySelectorAll('*').length,
    mainTextLen: text.length,
    mainTextHead: text.slice(0, 100).split(String.fromCharCode(10)).join(' '),
  };
}
