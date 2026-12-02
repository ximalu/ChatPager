// IR → Markdown。图片默认链接式（不做 base64）；可选 zip 包由上层负责。
export function toMarkdown(ir, opts = {}) {
  const L = [];
  const m = ir.meta || {};
  L.push('---');
  L.push('title: ' + JSON.stringify(m.title || ''));
  L.push('platform: ' + JSON.stringify(m.platform || ''));
  if (m.model) L.push('model: ' + JSON.stringify(m.model));
  if (m.url) L.push('url: ' + JSON.stringify(m.url));
  L.push('exported_at: ' + JSON.stringify(m.exportedAt || ''));
  L.push('---', '');
  L.push('# ' + (m.title || '对话'), '');

  for (const msg of ir.messages) {
    L.push('## ' + (msg.role === 'user' ? '你' : msg.role === 'assistant' ? '助手' : msg.role), '');
    for (const b of msg.blocks) L.push(...blockToMd(b), '');
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n');
}

function blockToMd(b) {
  switch (b.type) {
    case 'h1': return ['# ' + b.text];
    case 'h2': return ['## ' + b.text];
    case 'h3': return ['### ' + b.text];
    case 'h4': case 'h5': case 'h6': return ['#### ' + b.text];
    case 'p': return [b.text];
    case 'ul': return b.items.map((i) => '- ' + i);
    case 'ol': return b.items.map((i, n) => `${n + 1}. ${i}`);
    case 'code': return ['```' + (b.lang || ''), b.code, '```'];
    case 'quote': return b.text.split('\n').map((l) => '> ' + l);
    case 'math': return ['$$', b.text, '$$'];
    case 'hr': return ['---'];
    case 'image': {
      const line = `![${b.alt || 'image'}](${b.src || ''})`;
      return b.caption ? [line, '*“' + b.caption + '”*'] : [line];
    }
    case 'table': {
      const head = b.headers || [];
      const rows = b.rows || [];
      if (!head.length) return [];
      const esc = (s) => String(s == null ? '' : s).split(String.fromCharCode(124)).join(String.fromCharCode(92) + String.fromCharCode(124)).split(String.fromCharCode(10)).join(' ');
      const out = ['| ' + head.map(esc).join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |'];
      for (const r of rows) out.push('| ' + r.map(esc).join(' | ') + ' |');
      return out;
    }
    case 'thinking': return ['> 思考过程：' + b.text];
    case 'note': return ['> 备注：' + b.text];
    default: return b.text ? [b.text] : [];
  }
}
