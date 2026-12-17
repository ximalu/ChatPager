// markdown 文本 → IR blocks。用于「接口优先」路径：
// ChatGPT /backend-api 返回的消息正文是 markdown，不是 DOM。
// 为了不再撞上转义问题，这里不用正则，全部 startsWith / split。

function ltrim(s) {
  let i = 0;
  while (i < s.length && (s.charAt(i) === ' ' || s.charCodeAt(i) === 9)) i += 1;
  return s.slice(i);
}

const isDigit = (c) => c >= '0' && c <= '9';

function headingLevel(line) {
  let n = 0;
  while (n < line.length && line.charAt(n) === '#') n += 1;
  if (n < 1 || n > 6) return 0;
  const rest = line.slice(n);
  if (rest && rest.charAt(0) !== ' ') return 0;
  return n;
}

function isBullet(line) {
  const t = line.replace(/^\s+/, '');
  return t.slice(0, 2) === '- ' || t.slice(0, 2) === '* ' || t.slice(0, 2) === '+ ';
}

function orderedHead(line) {
  const t = line.replace(/^\s+/, '');
  let i = 0;
  while (i < t.length && isDigit(t.charAt(i))) i += 1;
  if (i === 0) return null;
  if (t.charAt(i) !== '.' && t.charAt(i) !== ')') return null;
  if (t.charAt(i + 1) !== ' ') return null;
  return i + 2;
}

function splitRow(line) {
  let s = line.trim();
  if (s.charAt(0) === '|') s = s.slice(1);
  if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function isSepRow(line) {
  const t = line.trim();
  if (t.indexOf('-') < 0 || t.indexOf('|') < 0) return false;
  for (const c of t) {
    if (c !== '|' && c !== '-' && c !== ':' && c !== ' ') return false;
  }
  return true;
}

const IMG_PREFIX = '![';

/** 模型输出里会有 <AsyncImage query="..." /> 这种组件标记，分享页里图也拿不到，
 *  换成一句提示，不要让它以原始标签污染正文。 */
function stripWidgets(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const at = src.indexOf('<AsyncImage', i);
    if (at < 0) { out += src.slice(i); break; }
    out += src.slice(i, at) + '（图片）';
    const end = src.indexOf('>', at);
    i = end < 0 ? src.length : end + 1;
  }
  return out;
}

export function md2blocks(md) {
  const lines = stripWidgets(String(md == null ? '' : md)).split('\n');
  const blocks = [];
  let i = 0;

  const pushP = (buf) => {
    const text = buf.join('\n').trim();
    if (text) blocks.push({ type: 'p', text });
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) { i += 1; continue; }

    // 代码围栏
    if (trimmed.slice(0, 3) === '```') {
      const lang = trimmed.slice(3).trim();
      const buf = [];
      i += 1;
      while (i < lines.length && lines[i].trim().slice(0, 3) !== '```') { buf.push(lines[i]); i += 1; }
      i += 1;
      blocks.push({ type: 'code', lang, code: buf.join('\n') });
      continue;
    }

    // 标题
    const hl = headingLevel(trimmed);
    if (hl) {
      const level = hl <= 2 ? 2 : hl === 3 ? 3 : 4;
      blocks.push({ type: 'h' + level, text: trimmed.slice(hl).trim() });
      i += 1;
      continue;
    }

    // 表格
    if (trimmed.charAt(0) === '|' && i + 1 < lines.length && isSepRow(lines[i + 1])) {
      const headers = splitRow(lines[i]);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().charAt(0) === '|') { rows.push(splitRow(lines[i])); i += 1; }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // 引用
    if (trimmed.charAt(0) === '>') {
      const buf = [];
      while (i < lines.length && lines[i].trim().charAt(0) === '>') {
        buf.push(lines[i].trim().slice(1).trim()); i += 1;
      }
      blocks.push({ type: 'quote', text: buf.join('\n') });
      continue;
    }

    // 无序列表
    if (isBullet(line)) {
      const items = [];
      while (i < lines.length && isBullet(lines[i])) {
        items.push(lines[i].replace(/^\s+/, '').slice(2).trim()); i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // 有序列表
    if (orderedHead(line)) {
      const items = [];
      while (i < lines.length && orderedHead(lines[i])) {
        items.push(lines[i].replace(/^\s+/, '').slice(orderedHead(lines[i])).trim()); i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // 单行图片
    if (trimmed.slice(0, 2) === IMG_PREFIX) {
      const close = trimmed.indexOf('](');
      if (close > 0) {
        const alt = trimmed.slice(2, close);
        const end = trimmed.indexOf(')', close);
        const src = end > 0 ? trimmed.slice(close + 2, end) : '';
        blocks.push({ type: 'image', src, alt, caption: '' });
        i += 1;
        continue;
      }
    }

    // 水平线
    if (trimmed === '---' || trimmed === '***') { blocks.push({ type: 'hr' }); i += 1; continue; }

    // 普通段落（直到空行 / 下一个块级标记）
    const buf = [];
    while (i < lines.length) {
      const l = lines[i];
      const t = l.trim();
      if (!t) break;
      if (t.slice(0, 3) === '```') break;
      if (headingLevel(t) || isBullet(l) || orderedHead(l) || t.charAt(0) === '>') break;
      // 只有后面跟着分隔行时才当表格开头；否则（比如折行的图片 alt）当普通段落，避免外层死循环
      if (t.charAt(0) === '|' && i + 1 < lines.length && isSepRow(lines[i + 1])) break;
      buf.push(l); i += 1;
    }
    pushP(buf);
  }

  return blocks;
}
