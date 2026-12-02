// IR：整个产品的中枢。适配器只写 IR，输出器只读 IR。
// JSON 导出就是 IR 本身，所以「导出 → 再导入 → 改完再出」是天然支持的。

const ROLES = new Set(['user', 'assistant', 'system', 'tool']);

export function createIR({ platform, url = '', title = '', model = null, exportedAt = null, messages = [] }) {
  const ts = exportedAt || new Date().toISOString().replace('T', ' ').slice(0, 19);
  return normalize({
    meta: { version: 1, platform, url, title: title || '未命名对话', model, exportedAt: ts },
    messages,
  });
}

function messageKey(m) {
  const t = blocksText(m.blocks);
  return m.role + '|' + t.slice(0, 160) + '|' + t.slice(-80) + '|' + t.length;
}

export function blocksText(blocks = []) {
  const parts = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'code': parts.push(b.code); break;
      case 'table': parts.push((b.headers || []).join(' ') + (b.rows || []).map((r) => r.join(' ')).join(' ')); break;
      case 'ul': case 'ol': parts.push((b.items || []).join(' ')); break;
      case 'image': parts.push('[' + (b.alt || 'image') + ']'); break;
      default: parts.push(b.text || '');
    }
  }
  return parts.join('\n').replace(/\s+/g, ' ').trim();
}

/** 清掉空消息、非连续重复（虚拟列表重渲染会造成重复）、非法角色 */
export function normalize(ir) {
  const out = { meta: { ...ir.meta }, messages: [] };
  const seenKeys = [];
  for (const m of ir.messages || []) {
    if (!m || !Array.isArray(m.blocks)) continue;
    const role = ROLES.has(m.role) ? m.role : 'assistant';
    const blocks = m.blocks.filter((b) => b && b.type);
    if (!blocks.length) continue;
    if (!blocksText(blocks) && !blocks.some((b) => b.type === 'image')) continue;
    const msg = { role, blocks };
    if (m.ts) msg.ts = m.ts;
    if (m.model) msg.model = m.model;
    const key = messageKey(msg);
    // 只在最近 4 条里查重：不同对话里重复同一句「好的」是正常的
    if (seenKeys.slice(-4).includes(key)) continue;
    // 虚拟列表滚动时可能渲染出“同一条消息的截断版”：前缀相同就保留更长的那条
    const prev = out.messages[out.messages.length - 1];
    if (prev && prev.role === role) {
      const a = blocksText(prev.blocks);
      const b = blocksText(msg.blocks);
      if (b.length > a.length ? b.startsWith(a.slice(0, 120)) : a.startsWith(b.slice(0, 120))) {
        if (b.length > a.length) out.messages[out.messages.length - 1] = msg;
        seenKeys.push(key);
        continue;
      }
    }
    seenKeys.push(key);
    out.messages.push(msg);
  }
  out.meta.count = out.messages.length;
  return out;
}

export function irStats(ir) {
  const s = { messages: ir.messages.length, user: 0, assistant: 0, chars: 0, code: 0, tables: 0, images: 0, math: 0 };
  for (const m of ir.messages) {
    if (m.role === 'user') s.user++; else if (m.role === 'assistant') s.assistant++;
    for (const b of m.blocks) {
      if (b.type === 'code') s.code++;
      if (b.type === 'table') s.tables++;
      if (b.type === 'image') s.images++;
      if (b.type === 'math') s.math++;
    }
    s.chars += blocksText(m.blocks).length;
  }
  return s;
}

/** 成对分组：一轮问 + 一轮答。打印页的「每问答新页」就靠它 */
export function groupPairs(ir) {
  const pairs = [];
  let cur = null;
  for (const m of ir.messages) {
    if (!cur || m.role === 'user') { cur = { messages: [] }; pairs.push(cur); }
    cur.messages.push(m);
  }
  return pairs;
}
