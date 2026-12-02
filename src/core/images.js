// 图片内联：页面上下文抓取 → 降采样 → data URL。
// 因为跨域 CDN 在 content script 里会被 CORS 挡，优先用脚本管理器提供的 GM.xmlHttpRequest。

const DEFAULTS = { maxEdge: 1600, quality: 0.85, budgetMB: 40 };

function gmFetchBlob(url) {
  const GMx = (typeof GM !== 'undefined' && GM.xmlHttpRequest) || (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);
  if (!GMx) return null;
  return new Promise((resolve) => {
    const req = typeof GM !== 'undefined' && GM.xmlHttpRequest
      ? GM.xmlHttpRequest.bind(GM)
      : GM_xmlhttpRequest;
    req({
      method: 'GET', url, responseType: 'blob', withCredentials: true, timeout: 20000,
      onload: (r) => resolve(r && r.response ? r.response : null),
      onerror: () => resolve(null),
      ontimeout: () => resolve(null),
    });
  });
}

async function pageFetchBlob(url) {
  try {
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) return null;
    return await r.blob();
  } catch {
    return null;
  }
}

async function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

/** 降采样：长边 over maxEdge 就缩，PNG 转 JPEG 减体积；失败就退回原图 */
async function shrink(blob, { maxEdge, quality }) {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    if (scale >= 1 && blob.type === 'image/jpeg') {
      bmp.close && bmp.close();
      return await toDataUrl(blob);
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close && bmp.close();
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return await toDataUrl(blob);
  }
}

/** 就地把 IR 里的远程图片换成 data URL；超预算的保留原链接 */
export async function inlineImages(ir, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const targets = [];
  for (const m of ir.messages) {
    for (const b of m.blocks) {
      if (b.type === 'image' && /^https?:/i.test(b.src || '')) targets.push(b);
    }
  }
  let done = 0, failed = 0, bytes = 0;
  for (const b of targets) {
    let blob = await gmFetchBlob(b.src);
    if (!blob) blob = await pageFetchBlob(b.src);
    if (!blob || !/^image\//.test(blob.type || '')) { failed++; }
    else {
      const dataUrl = await shrink(blob, o);
      const size = dataUrl.length * 0.75;
      if (bytes + size > o.budgetMB * 1024 * 1024) { failed++; }
      else { bytes += size; b.src = dataUrl; }
    }
    done++;
    if (o.onProgress) o.onProgress(done, targets.length);
  }
  return { total: targets.length, failed, bytes: Math.round(bytes / 1024) };
}
