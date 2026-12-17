// 消息正文 DOM → IR blocks。三个平台共用这一个归一化器：
// 适配器只负责“找到消息元素 + 判定角色”，不碰内容结构。
import { inlineToMd, nodeToText } from './text.js';

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'button', 'svg', 'nav', 'form', 'template', 'iframe']);
const CONTAINER_TAGS = new Set(['div', 'section', 'article', 'main', 'details', 'li', 'td', 'header']);
const AVATAR_HINT = /avatar|profile|icon|emoji|logo|badge|favicon/i;

/** 头像/装饰图过滤：尺寸小、或者 alt/class 像 UI 元素 */
function isUiImage(img) {
  const w = parseInt(img.getAttribute('width') || '0', 10);
  const h = parseInt(img.getAttribute('height') || '0', 10);
  if (w && h && w <= 64 && h <= 64) return true;
  const cls = img.className || '';
  const src = img.getAttribute('src') || '';
  if (AVATAR_HINT.test(cls) || AVATAR_HINT.test(img.getAttribute('alt') || '')) return true;
  if (/\/avatar|profile_images|emoji|sprite/i.test(src)) return true;
  return false;
}

function imageBlock(img, captionEl) {
  return {
    type: 'image',
    src: img.currentSrc || img.getAttribute('src') || '',
    alt: (img.getAttribute('alt') || '').trim(),
    caption: captionEl ? inlineToMd(captionEl) : '',
  };
}

function detectLang(pre, codeEl) {
  const cls = (codeEl && codeEl.className) || pre.className || '';
  const m = /(?:language-|lang-|highlight-source-)([a-z0-9+#]+)/i.exec(cls);
  if (m) return m[1].toLowerCase();
  const label = pre.querySelector('[class*="header"],[class*="label"],[class*="lang"]');
  const t = label ? nodeToText(label) : '';
  if (/^[a-z0-9+#]{2,12}$/i.test(t)) return t.toLowerCase();
  return '';
}

function tableBlock(table) {
  const headRow = table.querySelector('thead tr') || table.querySelector('tr');
  const headers = headRow ? Array.from(headRow.children).map((c) => inlineToMd(c)) : [];
  const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
  const rows = (bodyRows.length ? bodyRows : Array.from(table.querySelectorAll('tr')).slice(1))
    .map((tr) => Array.from(tr.children).map((c) => inlineToMd(c)));
  return { type: 'table', headers, rows };
}

function mathBlock(el) {
  const ann = el.querySelector('annotation[encoding="application/x-tex"]');
  const tex = ann ? ann.textContent : nodeToText(el);
  return { type: 'math', text: tex.trim() };
}

function hasBlockChild(el) {
  return Array.from(el.children).some((c) => {
    const t = c.tagName.toLowerCase();
    return !SKIP_TAGS.has(t) && !['span', 'a', 'strong', 'b', 'em', 'i', 'code', 'br', 'img'].includes(t);
  });
}

function collectInlineImages(el, out) {
  for (const img of Array.from(el.querySelectorAll('img'))) {
    if (!isUiImage(img)) out.push(imageBlock(img));
  }
}

function walk(node, out, stats, opts) {
  for (const child of Array.from(node.children || [])) {
    const tag = child.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) continue;
    if (child.getAttribute && child.getAttribute('aria-hidden') === 'true') continue;
    if (opts && opts.skipSelector && child.matches && child.matches(opts.skipSelector)) continue;
    if (child.className && typeof child.className === 'string' && /(^|\s)(sr-only|visually-hidden)(\s|$)/.test(child.className)) continue;
    // UI 工具条 / 代码块头（“python”+Copy code）：只有按钮和标签，没有实际内容
    if (child.querySelector && child.querySelector('button')
        && !child.querySelector('p,ul,ol,pre,table,h1,h2,h3,h4,blockquote')) continue;

    // KaTeX 公式（span 不是块级，必须先拦）
    if (child.classList && (child.classList.contains('katex-display') || child.classList.contains('katex'))) {
      if (!child.closest('.katex-display') || child.classList.contains('katex-display')) {
        out.push(mathBlock(child)); stats.mathCount++;
      }
      continue;
    }
    const m = /^h([1-6])$/.exec(tag);
    if (m) {
      const text = inlineToMd(child);
      if (text) out.push({ type: 'h' + m[1], text });
      continue;
    }
    if (tag === 'p') {
      const text = inlineToMd(child);
      if (text) out.push({ type: 'p', text });
      collectInlineImages(child, out);
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(child.children)
        .filter((li) => li.tagName.toLowerCase() === 'li')
        .map((li) => inlineToMd(li))
        .filter(Boolean);
      if (items.length) out.push({ type: tag, items });
      // 列表项里的代码块/图片不能丢
      for (const pre of Array.from(child.querySelectorAll('pre'))) {
        out.push({ type: 'code', lang: detectLang(pre, pre.querySelector('code')), code: (pre.querySelector('code') || pre).textContent.replace(/\n+$/, '') });
        stats.codeCount++;
      }
      continue;
    }
    if (tag === 'pre') {
      const codeEl = child.querySelector('code') || child;
      out.push({ type: 'code', lang: detectLang(child, codeEl), code: codeEl.textContent.replace(/\n+$/, '') });
      stats.codeCount++;
      continue;
    }
    if (tag === 'table') {
      const tb = tableBlock(child);
      if (tb.rows.length || tb.headers.length) out.push(tb);
      stats.tableCount++;
      continue;
    }
    if (tag === 'blockquote') {
      const text = inlineToMd(child);
      if (text) out.push({ type: 'quote', text });
      continue;
    }
    if (tag === 'figure') {
      const img = child.querySelector('img');
      if (img && !isUiImage(img)) {
        out.push(imageBlock(img, child.querySelector('figcaption')));
        stats.imgCount++;
      } else {
        walk(child, out, stats, opts);
      }
      continue;
    }
    if (tag === 'img') {
      if (!isUiImage(child)) { out.push(imageBlock(child)); stats.imgCount++; }
      continue;
    }
    if (tag === 'hr') { out.push({ type: 'hr' }); continue; }
    if (tag === 'math') { out.push(mathBlock(child)); stats.mathCount++; continue; }
    if (tag === 'dl') {
      const parts = [];
      Array.from(child.children).forEach((n) => {
        const t = nodeToText(n);
        if (t) parts.push(n.tagName.toLowerCase() === 'dt' ? '**' + t + '**' : t);
      });
      if (parts.length) out.push({ type: 'p', text: parts.join('：') });
      continue;
    }
    // 容器：有块级子元素就递归，否则当成一段
    if (CONTAINER_TAGS.has(tag) || !['span', 'a', 'strong', 'b', 'em', 'i', 'code', 'br'].includes(tag)) {
      if (hasBlockChild(child)) { walk(child, out, stats, opts); }
      else {
        const text = inlineToMd(child);
        if (text) out.push({ type: 'p', text });
        collectInlineImages(child, out);
      }
      continue;
    }
    const inline = inlineToMd(child);
    if (inline) out.push({ type: 'p', text: inline });
  }
}

/** 入口：把一条消息的正文元素转成 blocks */
export function htmlToBlocks(root, opts = {}) {
  const blocks = [];
  const stats = { imgCount: 0, mathCount: 0, tableCount: 0, codeCount: 0 };
  if (!root) return { blocks, stats };
  // 根节点本身就是叶子（例如直接选中 .whitespace-pre-wrap / 纯文本块）
  if (!root.children || !root.children.length) {
    if (root.tagName && root.tagName.toLowerCase() === 'img') {
      if (!isUiImage(root)) blocks.push(imageBlock(root));
    } else {
      const t = inlineToMd(root);
      if (t) blocks.push({ type: 'p', text: t });
    }
    return { blocks, stats };
  }
  walk(root, blocks, stats, opts);
  return { blocks, stats };
}

/** 诊断：各候选选择器命中数，适配器找不到消息时返回给 UI */
export function probeSelectors(selectors) {
  const out = {};
  for (const [name, sel] of Object.entries(selectors)) {
    try { out[name] = document.querySelectorAll(sel).length; } catch { out[name] = -1; }
  }
  return out;
}
