// ChatGPT 会话接口 → IR。
// 为什么优先于 DOM：页面渲染是虚拟列表，没滚到的消息根本不在 DOM 里；
// 接口一次返回完整消息树（角色/正文/图片指针），不受改版和滚动影响。
// 代价：这是非官方接口，可能变——所以保留 DOM 兜底。
//
// 2026-12 实测：只带 cookie 调 /backend-api/conversation/<id> 返回 404；
// 需要 `/api/auth/session` 拿 accessToken，带 Authorization: Bearer 才有 200。
// 另一个说法是新前端换成了 /backend-api/conversations/<id>?include_has_versions=true，
// 两个都试，哪个返回带 mapping 的 JSON 就用哪个。
import { md2blocks } from '../core/md2blocks.js';
import { createIR } from '../core/ir.js';

export function conversationId(loc = location) {
  const parts = (loc.pathname || '').split('/').filter(Boolean);
  const i = parts.indexOf('c');
  return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
}

async function getSessionToken() {
  try {
    const r = await fetch('/api/auth/session', { credentials: 'include', headers: { accept: '*/*' } });
    if (!r.ok) return { error: 'session HTTP ' + r.status };
    const j = await r.json();
    return j && j.accessToken ? { token: j.accessToken } : { error: 'session 无 accessToken' };
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

export async function fetchConversation(cid, base = '') {
  const errors = [];
  const auth = await getSessionToken();
  const headers = { accept: '*/*' };
  if (auth.token) {
    // 只在本函数栈里用，不写日志、不进返回值
    headers.Authorization = 'Bearer ' + auth.token;
    headers['X-Authorization'] = 'Bearer ' + auth.token;
  } else {
    errors.push('token:' + (auth.error || 'n/a'));
  }
  const id = encodeURIComponent(cid);
  const urls = [
    base + '/backend-api/conversation/' + id,
    base + '/backend-api/conversations/' + id + '?include_has_versions=true&num_turns=50',
  ];
  for (const url of urls) {
    try {
      const r = await fetch(url, { credentials: 'include', headers });
      if (!r.ok) {
        errors.push(r.status + ' ' + url.replace(/^https?:\/\/[^/]+/, ''));
        continue;
      }
      const json = await r.json();
      if (json && json.mapping) return { json };
      errors.push('no-mapping keys=' + Object.keys(json || {}).slice(0, 8).join(','));
    } catch (e) {
      errors.push(String(e && e.message ? e.message : e));
    }
  }
  return { error: errors.join(' | ') };
}

/** 交互式回复（Intelligent UI / DIL）：content.parts 里是 <box>/<row> 组件源码，
 *  ChatGPT 自己在 metadata.model_dil_v2.fallbackMarkdown 存了一份 Markdown 版本，导出用它。
 *  参考 pionxzh/chatgpt-exporter（2026-12）。 */
function dilFallback(msg) {
  const md = msg && msg.metadata && msg.metadata.model_dil_v2 && msg.metadata.model_dil_v2.fallbackMarkdown;
  return typeof md === 'string' && md.trim() ? md : null;
}

function imageGroupToMd(data, msg) {
  let queries;
  try { queries = (JSON.parse(data) || {}).query; } catch (e) { return ''; }
  if (!Array.isArray(queries)) return '';
  const dil = msg && msg.metadata && msg.metadata.model_dil_v2;
  const comps = dil && dil.appData && dil.appData.opGenui && dil.appData.opGenui.componentResults;
  const out = [];
  const seen = new Set();
  for (const id of Object.keys(comps || {})) {
    const c = comps[id];
    const imgs = c && c.state && Array.isArray(c.state.images) ? c.state.images : [];
    for (const im of imgs) {
      if (!im || !im.image_search_query || queries.indexOf(im.image_search_query) < 0) continue;
      const src = im.content_url || im.url;
      if (!src || seen.has(src)) continue;
      seen.add(src);
      const alt = String(im.title || 'image').replace(/[\r\n]+/g, ' ')
        .replace(/[\[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'image';
      const safeSrc = String(src).replace(/\(/g, '%28').replace(/\)/g, '%29');
      out.push('![' + alt + '](' + safeSrc + ')');
    }
  }
  return out.join('\n\n');
}

/** fallbackMarkdown 里的私有区控制符：cite / url / entity / image_group / escape */
function cleanInteractiveMd(md, msg) {
  let s = md.replace(/<escape>([\s\S]*?)<\/escape>/g, '$1');
  s = s.replace(/\uE200image_group\uE202([^\uE200\uE201]*)\uE201/gu, (m, data) => imageGroupToMd(data, msg));
  s = s.replace(/\uE200url\uE202([^\uE200\uE201\uE202]*)\uE202([^\uE200\uE201\uE202]+)\uE201/gu, '[$1]($2)');
  s = s.replace(/\uE200entity\uE202([^\uE200\uE201]*)\uE201/gu, (m, data) => {
    try {
      const j = JSON.parse(data);
      if (Array.isArray(j) && typeof j[1] === 'string') return j[1];
    } catch (e) {}
    return '';
  });
  return s.replace(/[\uE200-\uE20F]/g, '');
}

function contentToBlocks(msg) {
  const content = msg.content || {};
  const type = content.content_type;
  const parts = content.parts || [];
  // DIL 交互式回复：优先用 ChatGPT 自带的 Markdown 版，避免把组件源码当正文
  if (type === 'text') {
    const fb = dilFallback(msg);
    if (fb) return md2blocks(cleanInteractiveMd(fb, msg));
  }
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
    const blocks = contentToBlocks(msg);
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
