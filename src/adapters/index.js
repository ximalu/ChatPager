// 适配器注册表：host → 适配器。平台变多时只加表，不改调用方。
import * as chatgpt from './chatgpt.js';
import * as gemini from './gemini.js';
import * as grok from './grok.js';

export const adapters = [chatgpt, gemini, grok];

function hostMatches(host, pattern) {
  return host === pattern || host.endsWith('.' + pattern);
}

export function findAdapter(loc) {
  const host = ((loc && loc.hostname) || '').toLowerCase();
  const path = ((loc && loc.pathname) || '').toLowerCase();
  for (const a of adapters) {
    if (!a.meta.hosts.some((h) => hostMatches(host, h))) continue;
    // x.com 只接管 Grok 页面，普通推文不管
    if (a.meta.id === 'grok' && host === 'x.com' && !path.startsWith('/i/grok')) continue;
    return a;
  }
  return null;
}
