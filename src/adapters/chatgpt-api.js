// ChatGPT 会话接口 → IR。
// 为什么优先于 DOM：页面渲染是虚拟列表，没滚到的消息根本不在 DOM 里；
// 接口一次返回完整消息树（角色/正文/图片指针），不受改版和滚动影响。
// 代价：这是非官方接口，可能变——所以保留 DOM 兜底。
import { md2blocks } from '../core/md2blocks.js';
import { createIR } from '../core/ir.js';

export function conversationId(loc = location) {
  const parts = (loc.pathname || '').split('/').filter(Boolean);
  const i = parts.indexOf('c');
  return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
}

export async function fetchConversation(cid, base = '') {
  try {
    const r = await fetch(base + '/backend-api/conversation/' + encodeURIComponent(cid), {
      credentials: 'include',
      headers: { accept: '*/*' },
    });
    if (!r.ok) return { error: 'HTTP ' + r.status };
    const json = await r.json();
    if (!json || !json.mapping) return { error: 'no mapping' };
    return { json };
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

function contentToBlocks(content) {
  const type = content.content_type;
  const parts = content.parts || [];
  if (type === 'code') {
    const code = typeof parts[0] === 'string' ? parts[0] : '';
    return [{ type: 'code', lang: content.language || '', code }];
  }
  if (type === 'text') {
    return md2blocks(typeof parts[0] === 'string' ? parts[0] : '');
  }
  if (type === 'multimodal_text') {
    const blocks = [];
    let images = 0;
    for (const p of parts) {
      if (typeof p === 'string') { blocks.push(...md2blocks(p)); continue; }
      if (p && p.content_type === 'image_asset_pointer') images += 1;
    }
    if (images) blocks.push({ type: 'note', text: '（本消息含 ' + images + ' 张图片，接口模式暂未解析）' });
    return blocks;
  }
  if (type === 'thoughts' || type === 'reasoning_recap') return [];
  if (typeof parts[0] === 'string') return md2blocks(parts[0]);
  return [];
}

export function jsonToIR(json, url) {
  const mapping = json.mapping || {};
  let id = json.current_node || null;
  const chain = [];
  const seen = new Set();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    const node = mapping[id];
    chain.push(node);
    id = node.parent;
  }
  chain.reverse();

  const messages = [];
  for (const node of chain) {
    const msg = node && node.message;
    if (!msg || !msg.author) continue;
    const role = msg.author.role;
    // 只保留人对助手的内容；system/tool 是平台内部消息，打印出来只会干扰阅读
    if (role !== 'user' && role !== 'assistant') continue;
    const blocks = contentToBlocks(msg.content || {});
    if (!blocks.length) continue;
    const flat = blocks.map((b) => (b.text || b.code || (b.items || []).join(' ')) + '').join(' ').trim().toLowerCase();
    // 平台噪音：分享页/新会话会塞这种占位消息，不该出现在导出文件里
    if (flat === 'original custom instructions no longer available') continue;
    if (flat.indexOf('this is a copy of a shared chatgpt chat') === 0) continue;
    if (flat === 'new chat') continue;
    const out = { role: role === 'system' ? 'system' : role, blocks };
    if (msg.create_time) {
      const d = new Date(msg.create_time * 1000);
      out.ts = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    messages.push(out);
  }

  return createIR({
    platform: 'ChatGPT',
    url,
    title: json.title || '',
    model: json.default_model_slug || null,
    messages,
  });
}
