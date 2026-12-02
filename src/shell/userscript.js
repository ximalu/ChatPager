// 用户脚本壳（Tampermonkey / Violentmonkey）。
// 手机端第一条能跑真站点的路径：不需要签名、不需要商店审核。
import { findAdapter } from '../adapters/index.js';
import { buildHtmlDoc } from '../render/html.js';
import { inlineImages } from '../core/images.js';
import { mountFab } from './fab.js';
import { PRINT_CSS, PRINT_JS } from 'virtual:print-assets';

const NAME = 'ChatPager';
const VERSION = '0.3.0';
const NL = String.fromCharCode(10);

async function extract(adapter, doc) {
  if (typeof adapter.extractAsync === 'function') return adapter.extractAsync(doc);
  return adapter.extract(doc);
}

function short(obj, n) {
  let s;
  try { s = JSON.stringify(obj); } catch { s = String(obj); }
  return s.length > n ? s.slice(0, n) + '…' : s;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

async function openWorkbench(adapter, mode, setStatus) {
  setStatus('提取中…');
  const { ir, probe } = await extract(adapter, document);
  if (!ir.messages.length) {
    setStatus('没找到消息（' + (probe.via || 'dom') + '）' + NL + short(probe, 180) + NL + '点“诊断”可复制完整信息', true);
    return;
  }
  const stats = { total: 0, failed: 0 };
  if (ir.messages.some((m) => m.blocks.some((b) => b.type === 'image'))) {
    setStatus('抓图片…');
    Object.assign(stats, await inlineImages(ir, {
      onProgress: (d, t) => setStatus('抓图片 ' + d + '/' + t),
    }));
  }
  const html = buildHtmlDoc(ir, { css: PRINT_CSS, js: PRINT_JS, title: ir.meta.title, autoprint: mode === 'print' });
  // 不用 blob URL：Chromium 会拦“打开另一个文档创建的 blob”；
  // about:blank 继承 opener 的源，document.write 兼容性最好。
  const win = window.open('', '_blank');
  if (!win || !win.document) {
    setStatus('浏览器拦了新标签：请允许本站弹窗，或用“直接打印”', true);
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  const note = stats.total ? '，图片 ' + (stats.total - stats.failed) + '/' + stats.total : '';
  setStatus('已打开工作台 · ' + (probe.via || 'dom') + ' · ' + ir.messages.length + ' 条' + note);
}

async function runDiag(adapter, setStatus) {
  const info = {
    v: VERSION,
    adapter: adapter.meta.id,
    diag: typeof adapter.diagnose === 'function' ? adapter.diagnose(document) : { note: '该平台没有诊断' },
  };
  const text = JSON.stringify(info, null, 1);
  const ok = await copyText(text);
  setStatus(ok ? '诊断信息已复制到剪贴板，发给我就行' : '复制失败，长按选中下面文字：' + NL + short(info, 300), !ok);
  console.log('[' + NAME + '] diag', info);
}

function mount() {
  const adapter = findAdapter(location);
  if (!adapter) return;
  mountFab({
    name: NAME,
    onOpen: async (mode, ctx) => {
      if (mode === 'diag') return runDiag(adapter, ctx.setStatus);
      return openWorkbench(adapter, mode, ctx.setStatus);
    },
  });
  console.log('[' + NAME + '] mounted on ' + adapter.meta.id + ' v' + VERSION);
}

mount();
let last = location.pathname;
setInterval(() => {
  if (location.pathname === last) return;
  last = location.pathname;
  if (document.getElementById('ce-fab-host')) return;
  mount();
}, 1500);
