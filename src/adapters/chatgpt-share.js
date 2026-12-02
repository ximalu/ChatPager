// 分享页（/share/<id>）适配：免登录。
//
// 走过三条路，按可靠性排序：
//   1. /backend-api/share/<id> —— 公开 JSON 接口，不需要 cookie，最稳（实测 105KB 纯 JSON）
//   2. 页面内联的 React Router 流式负载（turbo-stream）—— 有 HTML 就能解
//   3. DOM —— 分享页是混淆类名，基本拿不到，仅当自检
import { payloadFromDocument, loaderDataFromPayload, loadLoaderData } from './turbo.js';
import { jsonToIR } from './chatgpt-api.js';

export function isSharePath(pathname) {
  return String(pathname || '').indexOf('/share/') === 0;
}

export function shareId(pathname) {
  const parts = String(pathname || '').split('/').filter(Boolean);
  const i = parts.indexOf('share');
  return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
}

function pickShareData(ld) {
  if (!ld) return null;
  const key = Object.keys(ld).find((k) => k.indexOf('share') >= 0);
  if (!key) return null;
  const sr = (ld[key] || {}).serverResponse || {};
  return sr.data || null;
}

export async function extractShare(doc = document) {
  const id = shareId(location.pathname);
  if (!id) return { ir: null, probe: { via: 'share-no-id' } };

  // 1) 公开 JSON
  try {
    const r = await fetch('/backend-api/share/' + encodeURIComponent(id), {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (r.ok) {
      const data = await r.json();
      if (data && data.mapping) {
        const ir = jsonToIR(data, location.href);
        if (ir.messages.length) {
          return { ir, probe: { via: 'share-api', messages: ir.messages.length, nodes: Object.keys(data.mapping).length } };
        }
      }
    }
  } catch { /* 往下走 */ }

  // 2) 页面内联负载
  let data = pickShareData(loaderDataFromPayload(payloadFromDocument(doc)));

  // 3) 重新取 HTML（必须显式要 text/html，否则服务端只回 2.6KB 的壳）
  if (!data) {
    try {
      const res = await fetch(location.href, { credentials: 'include', headers: { accept: 'text/html' } });
      data = pickShareData(loadLoaderData(await res.text()));
    } catch { /* 忽略 */ }
  }

  if (!data) return { ir: null, probe: { via: 'share-decode-failed' } };
  const ir = jsonToIR(data, location.href);
  return { ir, probe: { via: 'share-stream', messages: ir.messages.length, nodes: Object.keys(data.mapping || {}).length } };
}
