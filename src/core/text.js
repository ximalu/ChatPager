// 行内文本：DOM ⇄ markdown 子集。IR 里的正文统一用这个子集存，
// 好处是 Markdown 导出是零成本的，打印渲染只需再 parse 一次。

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ESC[c]);
}

/** DOM 节点 → markdown 子集（**粗**、*斜*、`代码`、[文字](url)） */
export function inlineToMd(node) {
  const render = (n) => {
    if (!n) return '';
    if (n.nodeType === 3) return (n.nodeValue || '').replace(/\s+/g, ' ');
    if (n.nodeType !== 1) return '';
    const tag = (n.tagName || '').toLowerCase();
    if (tag === 'br') return '\n';
    if (tag === 'script' || tag === 'style' || tag === 'button' || tag === 'svg' || tag === 'noscript') return '';
    if (tag === 'img') {
      const a = n.getAttribute('alt');
      return a && !/^image$/i.test(a) ? a : '';
    }
    if (tag === 'code' && n.parentElement && n.parentElement.tagName.toLowerCase() !== 'pre') {
      return '`' + n.textContent.split('`').join(String.fromCharCode(92) + '`') + '`';
    }
    const inner = Array.from(n.childNodes).map(render).join('');
    if (tag === 'strong' || tag === 'b') return inner.trim() ? '**' + inner.trim() + '**' : inner;
    if (tag === 'em' || tag === 'i') return inner.trim() ? '*' + inner.trim() + '*' : inner;
    if (tag === 'a') {
      const t = inner.trim();
      const href = n.getAttribute('href') || '';
      if (t && /^https?:/.test(href)) return '[' + t + '](' + href + ')';
      return t;
    }
    return inner;
  };
  return render(node).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** markdown 子集 → HTML（打印渲染用） */
export function mdToHtml(md) {
  if (md == null) return '';
  let s = escapeHtml(md);
  s = s.replace(/`([^`]+)`/g, '<code class="inline">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return s.replace(/\n/g, '<br>');
}

/** 纯文本（诊断/搜索用） */
export function nodeToText(node) {
  if (!node) return '';
  return (node.textContent || '').replace(/\s+/g, ' ').trim();
}
