// React Router / turbo-stream 解码器。
//
// ChatGPT 分享页（/share/<id>）不需要登录，但页面是把数据以「扁平数组」形式内联在
// <script> 里的（window.__reactRouterContext.streamController.enqueue("...")），
// 而不是可读 JSON。格式：
//   - 字符串：字面量
//   - 数字：指向同一数组下标的引用（负数 = 特殊值：undefined/null 之类）
//   - 对象：{"_<keyIndex>": <valueIndex>} —— **键也是引用**
//   - 数组：下标列表
// 这个解码让分享页免登录也能拿到完整会话（含消息树）。

const ENQUEUE = 'streamController.enqueue(';

/** 从一段脚本文本里取出所有 enqueue 的字符串并拼起来 */
export function payloadFromScript(text) {
  if (!text || text.indexOf(ENQUEUE) < 0) return '';
  const out = [];
  let i = 0;
  while (true) {
    const at = text.indexOf(ENQUEUE, i);
    if (at < 0) break;
    const q = text.indexOf('"', at);
    if (q < 0) break;
    // 扫描到未转义的闭引号
    let j = q + 1;
    while (j < text.length) {
      const c = text.charAt(j);
      if (c === '\\') { j += 2; continue; }
      if (c === '"') break;
      j += 1;
    }
    const literal = text.slice(q, j + 1);
    try { out.push(JSON.parse(literal)); } catch { /* 跳过坏块 */ }
    i = j + 1;
  }
  return out.join('');
}

/** 从 document 里找 enqueue 负载（不重新发请求） */
export function payloadFromDocument(doc) {
  const scripts = Array.from((doc || document).querySelectorAll('script'));
  for (const s of scripts) {
    const t = s.textContent || '';
    if (t.indexOf(ENQUEUE) < 0) continue;
    const p = payloadFromScript(t);
    if (p) return p;
  }
  return '';
}

/** 只解析第一个 JSON 值（后面可能跟着 P971:[{}] 这类附加指令） */
export function parseFirstValue(raw) {
  const start = raw.search(/[\[{]/);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < raw.length; i += 1) {
    const c = raw.charAt(i);
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '[' || c === '{') depth += 1;
    else if (c === ']' || c === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
    }
  }
  return null;
}

/** 解析扁平数组 → 真实对象图（带循环保护） */
export function decodeFlat(arr) {
  const memo = new Map();
  const resolve = (i) => {
    if (typeof i !== 'number' || Number.isNaN(i)) return i;
    if (i < 0) return null;
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (Array.isArray(v)) {
      const out = [];
      memo.set(i, out);
      for (const x of v) out.push(typeof x === 'number' ? resolve(x) : x);
      return out;
    }
    if (typeof v === 'object') {
      const out = {};
      memo.set(i, out);
      for (const k of Object.keys(v)) {
        const key = k.charAt(0) === '_' ? resolve(parseInt(k.slice(1), 10)) : k;
        const val = v[k];
        out[key] = typeof val === 'number' ? resolve(val) : val;
      }
      return out;
    }
    return v;
  };
  return resolve(0);
}

/** 直接解一个已经取出的 payload */
export function loaderDataFromPayload(payload) {
  if (!payload) return null;
  const arr = parseFirstValue(payload);
  if (!Array.isArray(arr)) return null;
  const root = decodeFlat(arr);
  return root && root.loaderData ? root.loaderData : null;
}

/** 一步到位：HTML/脚本文本 → loaderData */
export function loadLoaderData(text) {
  const payload = payloadFromScript(text);
  return payload ? loaderDataFromPayload(payload) : null;
}
