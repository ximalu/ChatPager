// ChatGPT 适配器
//
// 选择器分层（按可靠性从高到低），每次提取都返回每层的命中数，
// 这样线上改版时用户一句话就能定位是哪层挂了：
//   0. [data-content-search-unit-key] —— 2026-11 app-shell 新前端：value = <turn>:<index>:<role>
//   1. [data-message-author-role]      —— 旧版：角色直接写在元素上
//   2. [data-testid^=conversation-turn] —— 旧版 turn 容器
//   3. main article                    —— 更老的版式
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
  unitKey: '[data-content-search-unit-key]',
  roleAttr: '[data-message-author-role]',
  turnTestId: '[data-testid^="conversation-turn"]',
  article: 'main article',
};

// 新前端里正文 / 气泡容器（找不到就退回整个 unit / 旧容器）
const USER_BODY_SEL = ['[data-user-message-bubble] .whitespace-pre-wrap', '[data-user-message-bubble]'];
const ASSISTANT_BODY_SEL = ['[data-markdown-text-style]', '[data-dil-response]'];
const OLD_BODY_SEL = ['.markdown', '[class*="prose"]', '[data-message-id]'];

/** 旧会话以 display:none 的隐藏容器留在页面上（切对话不卸载），要排除 */
function inHidden(el) {
  for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
    if (a.hidden) return true;
    const st = a.getAttribute && a.getAttribute('style');
    if (st && /display\s*:\s*none/i.test(st)) return true;
  }
  return false;
}

/** 新前端：角色只写在 unit-key 的 value 尾部（<turn>:<index>:<user|assistant>） */
function roleFromUnit(el) {
  const v = el.getAttribute('data-content-search-unit-key') || '';
  const m = /:(user|assistant)\s*$/.exec(v);
  return m ? m[1] : null;
}

function pick(root, selectors) {
  for (const sel of selectors) {
    const hit = root.querySelector(sel);
    if (hit) return hit;
  }
  return null;
}

export function extract(doc = document) {
  const probe = {};
  for (const [k, sel] of Object.entries(TIERS)) probe[k] = doc.querySelectorAll(sel).length;

  let items = Array.from(doc.querySelectorAll(TIERS.unitKey))
    .filter((el) => !inHidden(el))
    .map((el) => ({ el, role: roleFromUnit(el) }))
    .filter((it) => it.role);

  if (!items.length) {
    items = Array.from(doc.querySelectorAll(TIERS.roleAttr))
      .filter((el) => !inHidden(el))
      .map((el) => ({
        el, role: el.getAttribute('data-message-author-role') === 'user' ? 'user' : 'assistant',
      }));
  }
  if (!items.length) {
    items = Array.from(doc.querySelectorAll(TIERS.turnTestId))
      .filter((el) => !inHidden(el))
      .map((turn) => {
        const inner = turn.querySelector('[data-message-author-role]');
        const role = inner && inner.getAttribute('data-message-author-role') === 'user' ? 'user'
          : turn.querySelector('[data-message-author-role="user"]') ? 'user' : 'assistant';
        return { el: inner || turn, role };
      });
  }
  if (!items.length) {
    items = Array.from(doc.querySelectorAll(TIERS.article))
      .filter((el) => !inHidden(el))
      .map((a) => ({
        el: a, role: a.querySelector('[data-message-author-role="user"]') ? 'user' : 'assistant',
      }));
  }

  const messages = [];
  const blocksOpts = { skipSelector: '[data-conversation-role]' };
  for (const it of items) {
    const body = it.role === 'user'
      ? pick(it.el, USER_BODY_SEL)
      : pick(it.el, ASSISTANT_BODY_SEL);
    const root = body || pick(it.el, OLD_BODY_SEL) || it.el;
    const { blocks } = htmlToBlocks(root, blocksOpts);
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
    turnKey: '[data-turn-key]',
    userBubble: '[data-user-message-bubble]',
    mdStyle: '[data-markdown-text-style]',
    dilResponse: '[data-dil-response]',
    chatgptCitation: 'a[data-testid="chatgpt-citation"]',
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
