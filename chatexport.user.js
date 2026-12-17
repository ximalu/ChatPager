// ==UserScript==
// @name         ChatPager
// @namespace    chatexport.local
// @version      0.4.4
// @description  导出 AI 对话为可排版的打印页（PDF / HTML / MD）— 全程本地
// @author       ximalu
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://gemini.google.com/*
// @match        https://grok.com/*
// @match        https://x.com/i/grok*
// @grant        GM.xmlHttpRequest
// @connect      *
// @updateURL    https://raw.githubusercontent.com/ximalu/ChatPager/main/chatexport.user.js
// @downloadURL  https://raw.githubusercontent.com/ximalu/ChatPager/main/chatexport.user.js
// @run-at       document-idle

// @noframes
// ==/UserScript==
(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // src/adapters/chatgpt.js
  var chatgpt_exports = {};
  __export(chatgpt_exports, {
    diagnose: () => diagnose,
    extract: () => extract,
    extractAsync: () => extractAsync,
    meta: () => meta
  });

  // src/core/text.js
  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  }
  function inlineToMd(node) {
    const render = (n) => {
      if (!n) return "";
      if (n.nodeType === 3) return (n.nodeValue || "").replace(/\s+/g, " ");
      if (n.nodeType !== 1) return "";
      const tag = (n.tagName || "").toLowerCase();
      if (tag === "br") return "\n";
      if (tag === "script" || tag === "style" || tag === "button" || tag === "svg" || tag === "noscript") return "";
      if (tag === "img") {
        const a = n.getAttribute("alt");
        return a && !/^image$/i.test(a) ? a : "";
      }
      if (tag === "code" && n.parentElement && n.parentElement.tagName.toLowerCase() !== "pre") {
        return "`" + n.textContent.split("`").join(String.fromCharCode(92) + "`") + "`";
      }
      const inner = Array.from(n.childNodes).map(render).join("");
      if (tag === "strong" || tag === "b") return inner.trim() ? "**" + inner.trim() + "**" : inner;
      if (tag === "em" || tag === "i") return inner.trim() ? "*" + inner.trim() + "*" : inner;
      if (tag === "a") {
        const t = inner.trim();
        const href = n.getAttribute("href") || "";
        if (t && /^https?:/.test(href)) return "[" + t + "](" + href + ")";
        return t;
      }
      return inner;
    };
    return render(node).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function nodeToText(node) {
    if (!node) return "";
    return (node.textContent || "").replace(/\s+/g, " ").trim();
  }

  // src/core/html2blocks.js
  var SKIP_TAGS = /* @__PURE__ */ new Set(["script", "style", "noscript", "button", "svg", "nav", "form", "template", "iframe"]);
  var CONTAINER_TAGS = /* @__PURE__ */ new Set(["div", "section", "article", "main", "details", "li", "td", "header"]);
  var AVATAR_HINT = /avatar|profile|icon|emoji|logo|badge|favicon/i;
  function isUiImage(img) {
    const w = parseInt(img.getAttribute("width") || "0", 10);
    const h = parseInt(img.getAttribute("height") || "0", 10);
    if (w && h && w <= 64 && h <= 64) return true;
    const cls = img.className || "";
    const src = img.getAttribute("src") || "";
    if (AVATAR_HINT.test(cls) || AVATAR_HINT.test(img.getAttribute("alt") || "")) return true;
    if (/\/avatar|profile_images|emoji|sprite/i.test(src)) return true;
    return false;
  }
  function imageBlock(img, captionEl) {
    return {
      type: "image",
      src: img.currentSrc || img.getAttribute("src") || "",
      alt: (img.getAttribute("alt") || "").trim(),
      caption: captionEl ? inlineToMd(captionEl) : ""
    };
  }
  function detectLang(pre, codeEl) {
    const cls = codeEl && codeEl.className || pre.className || "";
    const m = /(?:language-|lang-|highlight-source-)([a-z0-9+#]+)/i.exec(cls);
    if (m) return m[1].toLowerCase();
    const label = pre.querySelector('[class*="header"],[class*="label"],[class*="lang"]');
    const t = label ? nodeToText(label) : "";
    if (/^[a-z0-9+#]{2,12}$/i.test(t)) return t.toLowerCase();
    return "";
  }
  function tableBlock(table) {
    const headRow = table.querySelector("thead tr") || table.querySelector("tr");
    const headers = headRow ? Array.from(headRow.children).map((c) => inlineToMd(c)) : [];
    const bodyRows = Array.from(table.querySelectorAll("tbody tr"));
    const rows = (bodyRows.length ? bodyRows : Array.from(table.querySelectorAll("tr")).slice(1)).map((tr) => Array.from(tr.children).map((c) => inlineToMd(c)));
    return { type: "table", headers, rows };
  }
  function mathBlock(el) {
    const ann = el.querySelector('annotation[encoding="application/x-tex"]');
    const tex = ann ? ann.textContent : nodeToText(el);
    return { type: "math", text: tex.trim() };
  }
  function hasBlockChild(el) {
    return Array.from(el.children).some((c) => {
      const t = c.tagName.toLowerCase();
      return !SKIP_TAGS.has(t) && !["span", "a", "strong", "b", "em", "i", "code", "br", "img"].includes(t);
    });
  }
  function collectInlineImages(el, out) {
    for (const img of Array.from(el.querySelectorAll("img"))) {
      if (!isUiImage(img)) out.push(imageBlock(img));
    }
  }
  function walk(node, out, stats, opts) {
    for (const child of Array.from(node.children || [])) {
      const tag = child.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag)) continue;
      if (child.getAttribute && child.getAttribute("aria-hidden") === "true") continue;
      if (opts && opts.skipSelector && child.matches && child.matches(opts.skipSelector)) continue;
      if (child.className && typeof child.className === "string" && /(^|\s)(sr-only|visually-hidden)(\s|$)/.test(child.className)) continue;
      if (child.querySelector && child.querySelector("button") && !child.querySelector("p,ul,ol,pre,table,h1,h2,h3,h4,blockquote")) continue;
      if (child.classList && (child.classList.contains("katex-display") || child.classList.contains("katex"))) {
        if (!child.closest(".katex-display") || child.classList.contains("katex-display")) {
          out.push(mathBlock(child));
          stats.mathCount++;
        }
        continue;
      }
      const m = /^h([1-6])$/.exec(tag);
      if (m) {
        const text = inlineToMd(child);
        if (text) out.push({ type: "h" + m[1], text });
        continue;
      }
      if (tag === "p") {
        const text = inlineToMd(child);
        if (text) out.push({ type: "p", text });
        collectInlineImages(child, out);
        continue;
      }
      if (tag === "ul" || tag === "ol") {
        const items = Array.from(child.children).filter((li) => li.tagName.toLowerCase() === "li").map((li) => inlineToMd(li)).filter(Boolean);
        if (items.length) out.push({ type: tag, items });
        for (const pre of Array.from(child.querySelectorAll("pre"))) {
          out.push({ type: "code", lang: detectLang(pre, pre.querySelector("code")), code: (pre.querySelector("code") || pre).textContent.replace(/\n+$/, "") });
          stats.codeCount++;
        }
        continue;
      }
      if (tag === "pre") {
        const codeEl = child.querySelector("code") || child;
        out.push({ type: "code", lang: detectLang(child, codeEl), code: codeEl.textContent.replace(/\n+$/, "") });
        stats.codeCount++;
        continue;
      }
      if (tag === "table") {
        const tb = tableBlock(child);
        if (tb.rows.length || tb.headers.length) out.push(tb);
        stats.tableCount++;
        continue;
      }
      if (tag === "blockquote") {
        const text = inlineToMd(child);
        if (text) out.push({ type: "quote", text });
        continue;
      }
      if (tag === "figure") {
        const img = child.querySelector("img");
        if (img && !isUiImage(img)) {
          out.push(imageBlock(img, child.querySelector("figcaption")));
          stats.imgCount++;
        } else {
          walk(child, out, stats, opts);
        }
        continue;
      }
      if (tag === "img") {
        if (!isUiImage(child)) {
          out.push(imageBlock(child));
          stats.imgCount++;
        }
        continue;
      }
      if (tag === "hr") {
        out.push({ type: "hr" });
        continue;
      }
      if (tag === "math") {
        out.push(mathBlock(child));
        stats.mathCount++;
        continue;
      }
      if (tag === "dl") {
        const parts = [];
        Array.from(child.children).forEach((n) => {
          const t = nodeToText(n);
          if (t) parts.push(n.tagName.toLowerCase() === "dt" ? "**" + t + "**" : t);
        });
        if (parts.length) out.push({ type: "p", text: parts.join("\uFF1A") });
        continue;
      }
      if (CONTAINER_TAGS.has(tag) || !["span", "a", "strong", "b", "em", "i", "code", "br"].includes(tag)) {
        if (hasBlockChild(child)) {
          walk(child, out, stats, opts);
        } else {
          const text = inlineToMd(child);
          if (text) out.push({ type: "p", text });
          collectInlineImages(child, out);
        }
        continue;
      }
      const inline = inlineToMd(child);
      if (inline) out.push({ type: "p", text: inline });
    }
  }
  function htmlToBlocks(root, opts = {}) {
    const blocks = [];
    const stats = { imgCount: 0, mathCount: 0, tableCount: 0, codeCount: 0 };
    if (!root) return { blocks, stats };
    if (!root.children || !root.children.length) {
      if (root.tagName && root.tagName.toLowerCase() === "img") {
        if (!isUiImage(root)) blocks.push(imageBlock(root));
      } else {
        const t = inlineToMd(root);
        if (t) blocks.push({ type: "p", text: t });
      }
      return { blocks, stats };
    }
    walk(root, blocks, stats, opts);
    return { blocks, stats };
  }

  // src/core/ir.js
  var ROLES = /* @__PURE__ */ new Set(["user", "assistant", "system", "tool"]);
  function createIR({ platform, url = "", title = "", model = null, exportedAt = null, messages = [] }) {
    const ts = exportedAt || (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").slice(0, 19);
    return normalize({
      meta: { version: 1, platform, url, title: title || "\u672A\u547D\u540D\u5BF9\u8BDD", model, exportedAt: ts },
      messages
    });
  }
  function messageKey(m) {
    const t = blocksText(m.blocks);
    return m.role + "|" + t.slice(0, 160) + "|" + t.slice(-80) + "|" + t.length;
  }
  function blocksText(blocks = []) {
    const parts = [];
    for (const b of blocks) {
      switch (b.type) {
        case "code":
          parts.push(b.code);
          break;
        case "table":
          parts.push((b.headers || []).join(" ") + (b.rows || []).map((r) => r.join(" ")).join(" "));
          break;
        case "ul":
        case "ol":
          parts.push((b.items || []).join(" "));
          break;
        case "image":
          parts.push("[" + (b.alt || "image") + "]");
          break;
        default:
          parts.push(b.text || "");
      }
    }
    return parts.join("\n").replace(/\s+/g, " ").trim();
  }
  function normalize(ir) {
    const out = { meta: { ...ir.meta }, messages: [] };
    const seenKeys = [];
    for (const m of ir.messages || []) {
      if (!m || !Array.isArray(m.blocks)) continue;
      const role = ROLES.has(m.role) ? m.role : "assistant";
      const blocks = m.blocks.filter((b) => b && b.type);
      if (!blocks.length) continue;
      if (!blocksText(blocks) && !blocks.some((b) => b.type === "image")) continue;
      const msg = { role, blocks };
      if (m.ts) msg.ts = m.ts;
      if (m.model) msg.model = m.model;
      const key = messageKey(msg);
      if (seenKeys.slice(-4).includes(key)) continue;
      const prev = out.messages[out.messages.length - 1];
      if (prev && prev.role === role) {
        const a = blocksText(prev.blocks);
        const b = blocksText(msg.blocks);
        if (b.length > a.length ? b.startsWith(a.slice(0, 120)) : a.startsWith(b.slice(0, 120))) {
          if (b.length > a.length) out.messages[out.messages.length - 1] = msg;
          seenKeys.push(key);
          continue;
        }
      }
      seenKeys.push(key);
      out.messages.push(msg);
    }
    out.meta.count = out.messages.length;
    return out;
  }

  // src/core/md2blocks.js
  var isDigit = (c) => c >= "0" && c <= "9";
  function headingLevel(line) {
    let n = 0;
    while (n < line.length && line.charAt(n) === "#") n += 1;
    if (n < 1 || n > 6) return 0;
    const rest = line.slice(n);
    if (rest && rest.charAt(0) !== " ") return 0;
    return n;
  }
  function isBullet(line) {
    const t = line.replace(/^\s+/, "");
    return t.slice(0, 2) === "- " || t.slice(0, 2) === "* " || t.slice(0, 2) === "+ ";
  }
  function orderedHead(line) {
    const t = line.replace(/^\s+/, "");
    let i = 0;
    while (i < t.length && isDigit(t.charAt(i))) i += 1;
    if (i === 0) return null;
    if (t.charAt(i) !== "." && t.charAt(i) !== ")") return null;
    if (t.charAt(i + 1) !== " ") return null;
    return i + 2;
  }
  function splitRow(line) {
    let s = line.trim();
    if (s.charAt(0) === "|") s = s.slice(1);
    if (s.charAt(s.length - 1) === "|") s = s.slice(0, -1);
    return s.split("|").map((c) => c.trim());
  }
  function isSepRow(line) {
    const t = line.trim();
    if (t.indexOf("-") < 0 || t.indexOf("|") < 0) return false;
    for (const c of t) {
      if (c !== "|" && c !== "-" && c !== ":" && c !== " ") return false;
    }
    return true;
  }
  var IMG_PREFIX = "![";
  function stripWidgets(src) {
    let out = "";
    let i = 0;
    while (i < src.length) {
      const at = src.indexOf("<AsyncImage", i);
      if (at < 0) {
        out += src.slice(i);
        break;
      }
      out += src.slice(i, at) + "\uFF08\u56FE\u7247\uFF09";
      const end = src.indexOf(">", at);
      i = end < 0 ? src.length : end + 1;
    }
    return out;
  }
  function md2blocks(md) {
    const lines = stripWidgets(String(md == null ? "" : md)).split("\n");
    const blocks = [];
    let i = 0;
    const pushP = (buf) => {
      const text = buf.join("\n").trim();
      if (text) blocks.push({ type: "p", text });
    };
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }
      if (trimmed.slice(0, 3) === "```") {
        const lang = trimmed.slice(3).trim();
        const buf2 = [];
        i += 1;
        while (i < lines.length && lines[i].trim().slice(0, 3) !== "```") {
          buf2.push(lines[i]);
          i += 1;
        }
        i += 1;
        blocks.push({ type: "code", lang, code: buf2.join("\n") });
        continue;
      }
      const hl = headingLevel(trimmed);
      if (hl) {
        const level = hl <= 2 ? 2 : hl === 3 ? 3 : 4;
        blocks.push({ type: "h" + level, text: trimmed.slice(hl).trim() });
        i += 1;
        continue;
      }
      if (trimmed.charAt(0) === "|" && i + 1 < lines.length && isSepRow(lines[i + 1])) {
        const headers = splitRow(lines[i]);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].trim().charAt(0) === "|") {
          rows.push(splitRow(lines[i]));
          i += 1;
        }
        blocks.push({ type: "table", headers, rows });
        continue;
      }
      if (trimmed.charAt(0) === ">") {
        const buf2 = [];
        while (i < lines.length && lines[i].trim().charAt(0) === ">") {
          buf2.push(lines[i].trim().slice(1).trim());
          i += 1;
        }
        blocks.push({ type: "quote", text: buf2.join("\n") });
        continue;
      }
      if (isBullet(line)) {
        const items = [];
        while (i < lines.length && isBullet(lines[i])) {
          items.push(lines[i].replace(/^\s+/, "").slice(2).trim());
          i += 1;
        }
        blocks.push({ type: "ul", items });
        continue;
      }
      if (orderedHead(line)) {
        const items = [];
        while (i < lines.length && orderedHead(lines[i])) {
          items.push(lines[i].replace(/^\s+/, "").slice(orderedHead(lines[i])).trim());
          i += 1;
        }
        blocks.push({ type: "ol", items });
        continue;
      }
      if (trimmed.slice(0, 2) === IMG_PREFIX) {
        const close = trimmed.indexOf("](");
        if (close > 0) {
          const alt = trimmed.slice(2, close);
          const end = trimmed.indexOf(")", close);
          const src = end > 0 ? trimmed.slice(close + 2, end) : "";
          blocks.push({ type: "image", src, alt, caption: "" });
          i += 1;
          continue;
        }
      }
      if (trimmed === "---" || trimmed === "***") {
        blocks.push({ type: "hr" });
        i += 1;
        continue;
      }
      const buf = [];
      while (i < lines.length) {
        const l = lines[i];
        const t = l.trim();
        if (!t) break;
        if (t.slice(0, 3) === "```") break;
        if (headingLevel(t) || isBullet(l) || orderedHead(l) || t.charAt(0) === ">") break;
        if (t.charAt(0) === "|" && i + 1 < lines.length && isSepRow(lines[i + 1])) break;
        buf.push(l);
        i += 1;
      }
      pushP(buf);
    }
    return blocks;
  }

  // src/adapters/chatgpt-api.js
  function conversationId(loc = location) {
    const parts = (loc.pathname || "").split("/").filter(Boolean);
    const i = parts.indexOf("c");
    return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
  }
  async function getSessionToken() {
    try {
      const r = await fetch("/api/auth/session", { credentials: "include", headers: { accept: "*/*" } });
      if (!r.ok) return { error: "session HTTP " + r.status };
      const j = await r.json();
      return j && j.accessToken ? { token: j.accessToken } : { error: "session \u65E0 accessToken" };
    } catch (e) {
      return { error: String(e && e.message ? e.message : e) };
    }
  }
  async function fetchConversation(cid, base = "") {
    const errors = [];
    const auth = await getSessionToken();
    const headers = { accept: "*/*" };
    if (auth.token) {
      headers.Authorization = "Bearer " + auth.token;
      headers["X-Authorization"] = "Bearer " + auth.token;
    } else {
      errors.push("token:" + (auth.error || "n/a"));
    }
    const id = encodeURIComponent(cid);
    const urls = [
      base + "/backend-api/conversation/" + id,
      base + "/backend-api/conversations/" + id + "?include_has_versions=true&num_turns=50"
    ];
    for (const url of urls) {
      try {
        const r = await fetch(url, { credentials: "include", headers });
        if (!r.ok) {
          errors.push(r.status + " " + url.replace(/^https?:\/\/[^/]+/, ""));
          continue;
        }
        const json = await r.json();
        if (json && json.mapping) return { json };
        errors.push("no-mapping keys=" + Object.keys(json || {}).slice(0, 8).join(","));
      } catch (e) {
        errors.push(String(e && e.message ? e.message : e));
      }
    }
    return { error: errors.join(" | ") };
  }
  function dilFallback(msg) {
    const md = msg && msg.metadata && msg.metadata.model_dil_v2 && msg.metadata.model_dil_v2.fallbackMarkdown;
    return typeof md === "string" && md.trim() ? md : null;
  }
  function imageGroupToMd(data, msg) {
    let queries;
    try {
      queries = (JSON.parse(data) || {}).query;
    } catch (e) {
      return "";
    }
    if (!Array.isArray(queries)) return "";
    const dil = msg && msg.metadata && msg.metadata.model_dil_v2;
    const comps = dil && dil.appData && dil.appData.opGenui && dil.appData.opGenui.componentResults;
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const id of Object.keys(comps || {})) {
      const c = comps[id];
      const imgs = c && c.state && Array.isArray(c.state.images) ? c.state.images : [];
      for (const im of imgs) {
        if (!im || !im.image_search_query || queries.indexOf(im.image_search_query) < 0) continue;
        const src = im.content_url || im.url;
        if (!src || seen.has(src)) continue;
        seen.add(src);
        const alt = String(im.title || "image").replace(/[\r\n]+/g, " ").replace(/[\[\]]/g, " ").replace(/\s+/g, " ").trim() || "image";
        const safeSrc = String(src).replace(/\(/g, "%28").replace(/\)/g, "%29");
        out.push("![" + alt + "](" + safeSrc + ")");
      }
    }
    return out.join("\n\n");
  }
  function cleanInteractiveMd(md, msg) {
    let s = md.replace(/<escape>([\s\S]*?)<\/escape>/g, "$1");
    s = s.replace(/\uE200image_group\uE202([^\uE200\uE201]*)\uE201/gu, (m, data) => imageGroupToMd(data, msg));
    s = s.replace(/\uE200url\uE202([^\uE200\uE201\uE202]*)\uE202([^\uE200\uE201\uE202]+)\uE201/gu, "[$1]($2)");
    s = s.replace(/\uE200entity\uE202([^\uE200\uE201]*)\uE201/gu, (m, data) => {
      try {
        const j = JSON.parse(data);
        if (Array.isArray(j) && typeof j[1] === "string") return j[1];
      } catch (e) {
      }
      return "";
    });
    return s.replace(/[\uE200-\uE20F]/g, "");
  }
  function contentToBlocks(msg) {
    const content = msg.content || {};
    const type = content.content_type;
    const parts = content.parts || [];
    if (type === "text") {
      const fb = dilFallback(msg);
      if (fb) return md2blocks(cleanInteractiveMd(fb, msg));
    }
    if (type === "code") {
      const code = typeof parts[0] === "string" ? parts[0] : "";
      return [{ type: "code", lang: content.language || "", code }];
    }
    if (type === "text") {
      return md2blocks(typeof parts[0] === "string" ? parts[0] : "");
    }
    if (type === "multimodal_text") {
      const blocks = [];
      let images = 0;
      for (const p of parts) {
        if (typeof p === "string") {
          blocks.push(...md2blocks(p));
          continue;
        }
        if (p && p.content_type === "image_asset_pointer") images += 1;
      }
      if (images) blocks.push({ type: "note", text: "\uFF08\u672C\u6D88\u606F\u542B " + images + " \u5F20\u56FE\u7247\uFF0C\u63A5\u53E3\u6A21\u5F0F\u6682\u672A\u89E3\u6790\uFF09" });
      return blocks;
    }
    if (type === "thoughts" || type === "reasoning_recap") return [];
    if (typeof parts[0] === "string") return md2blocks(parts[0]);
    return [];
  }
  function jsonToIR(json, url) {
    const mapping = json.mapping || {};
    let id = json.current_node || null;
    const chain = [];
    const seen = /* @__PURE__ */ new Set();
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
      if (role !== "user" && role !== "assistant") continue;
      const blocks = contentToBlocks(msg);
      if (!blocks.length) continue;
      const flat = blocks.map((b) => (b.text || b.code || (b.items || []).join(" ")) + "").join(" ").trim().toLowerCase();
      if (flat === "original custom instructions no longer available") continue;
      if (flat.indexOf("this is a copy of a shared chatgpt chat") === 0) continue;
      if (flat === "new chat") continue;
      const out = { role: role === "system" ? "system" : role, blocks };
      if (msg.create_time) {
        const d = new Date(msg.create_time * 1e3);
        out.ts = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
      }
      messages.push(out);
    }
    return createIR({
      platform: "ChatGPT",
      url,
      title: json.title || "",
      model: json.default_model_slug || null,
      messages
    });
  }

  // src/adapters/turbo.js
  var ENQUEUE = "streamController.enqueue(";
  function payloadFromScript(text) {
    if (!text || text.indexOf(ENQUEUE) < 0) return "";
    const out = [];
    let i = 0;
    while (true) {
      const at = text.indexOf(ENQUEUE, i);
      if (at < 0) break;
      const q = text.indexOf('"', at);
      if (q < 0) break;
      let j = q + 1;
      while (j < text.length) {
        const c = text.charAt(j);
        if (c === "\\") {
          j += 2;
          continue;
        }
        if (c === '"') break;
        j += 1;
      }
      const literal = text.slice(q, j + 1);
      try {
        out.push(JSON.parse(literal));
      } catch {
      }
      i = j + 1;
    }
    return out.join("");
  }
  function payloadFromDocument(doc) {
    const scripts = Array.from((doc || document).querySelectorAll("script"));
    for (const s of scripts) {
      const t = s.textContent || "";
      if (t.indexOf(ENQUEUE) < 0) continue;
      const p = payloadFromScript(t);
      if (p) return p;
    }
    return "";
  }
  function parseFirstValue(raw) {
    const start = raw.search(/[\[{]/);
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < raw.length; i += 1) {
      const c = raw.charAt(i);
      if (inStr) {
        if (esc) {
          esc = false;
          continue;
        }
        if (c === "\\") {
          esc = true;
          continue;
        }
        if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') {
        inStr = true;
        continue;
      }
      if (c === "[" || c === "{") depth += 1;
      else if (c === "]" || c === "}") {
        depth -= 1;
        if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
      }
    }
    return null;
  }
  function decodeFlat(arr) {
    const memo = /* @__PURE__ */ new Map();
    const resolve = (i) => {
      if (typeof i !== "number" || Number.isNaN(i)) return i;
      if (i < 0) return null;
      if (memo.has(i)) return memo.get(i);
      const v = arr[i];
      if (v === null || typeof v === "string" || typeof v === "boolean") return v;
      if (Array.isArray(v)) {
        const out = [];
        memo.set(i, out);
        for (const x of v) out.push(typeof x === "number" ? resolve(x) : x);
        return out;
      }
      if (typeof v === "object") {
        const out = {};
        memo.set(i, out);
        for (const k of Object.keys(v)) {
          const key = k.charAt(0) === "_" ? resolve(parseInt(k.slice(1), 10)) : k;
          const val = v[k];
          out[key] = typeof val === "number" ? resolve(val) : val;
        }
        return out;
      }
      return v;
    };
    return resolve(0);
  }
  function loaderDataFromPayload(payload) {
    if (!payload) return null;
    const arr = parseFirstValue(payload);
    if (!Array.isArray(arr)) return null;
    const root = decodeFlat(arr);
    return root && root.loaderData ? root.loaderData : null;
  }
  function loadLoaderData(text) {
    const payload = payloadFromScript(text);
    return payload ? loaderDataFromPayload(payload) : null;
  }

  // src/adapters/chatgpt-share.js
  function isSharePath(pathname) {
    return String(pathname || "").indexOf("/share/") === 0;
  }
  function shareId(pathname) {
    const parts = String(pathname || "").split("/").filter(Boolean);
    const i = parts.indexOf("share");
    return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
  }
  function pickShareData(ld) {
    if (!ld) return null;
    const key = Object.keys(ld).find((k) => k.indexOf("share") >= 0);
    if (!key) return null;
    const sr = (ld[key] || {}).serverResponse || {};
    return sr.data || null;
  }
  async function extractShare(doc = document) {
    const id = shareId(location.pathname);
    if (!id) return { ir: null, probe: { via: "share-no-id" } };
    try {
      const r = await fetch("/backend-api/share/" + encodeURIComponent(id), {
        credentials: "include",
        headers: { accept: "application/json" }
      });
      if (r.ok) {
        const data2 = await r.json();
        if (data2 && data2.mapping) {
          const ir2 = jsonToIR(data2, location.href);
          if (ir2.messages.length) {
            return { ir: ir2, probe: { via: "share-api", messages: ir2.messages.length, nodes: Object.keys(data2.mapping).length } };
          }
        }
      }
    } catch {
    }
    let data = pickShareData(loaderDataFromPayload(payloadFromDocument(doc)));
    if (!data) {
      try {
        const res = await fetch(location.href, { credentials: "include", headers: { accept: "text/html" } });
        data = pickShareData(loadLoaderData(await res.text()));
      } catch {
      }
    }
    if (!data) return { ir: null, probe: { via: "share-decode-failed" } };
    const ir = jsonToIR(data, location.href);
    return { ir, probe: { via: "share-stream", messages: ir.messages.length, nodes: Object.keys(data.mapping || {}).length } };
  }

  // src/adapters/chatgpt.js
  var meta = {
    id: "chatgpt",
    label: "ChatGPT",
    hosts: ["chatgpt.com", "chat.openai.com"]
  };
  var TIERS = {
    unitKey: "[data-content-search-unit-key]",
    roleAttr: "[data-message-author-role]",
    turnTestId: '[data-testid^="conversation-turn"]',
    article: "main article"
  };
  var USER_BODY_SEL = ["[data-user-message-bubble] .whitespace-pre-wrap", "[data-user-message-bubble]"];
  var ASSISTANT_BODY_SEL = ["[data-markdown-text-style]", "[data-dil-response]"];
  var OLD_BODY_SEL = [".markdown", '[class*="prose"]', "[data-message-id]"];
  function inHidden(el) {
    for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
      if (a.hidden) return true;
      const st = a.getAttribute && a.getAttribute("style");
      if (st && /display\s*:\s*none/i.test(st)) return true;
    }
    return false;
  }
  function roleFromUnit(el) {
    const v = el.getAttribute("data-content-search-unit-key") || "";
    const m = /:(user|assistant)\s*$/.exec(v);
    return m ? m[1] : null;
  }
  function pick(root, selectors) {
    for (const sel of selectors) {
      const hit = root.querySelector(sel);
      if (hit) return hit;
    }
    return null;
  }
  function extract(doc = document) {
    const probe = {};
    for (const [k, sel] of Object.entries(TIERS)) probe[k] = doc.querySelectorAll(sel).length;
    let items = Array.from(doc.querySelectorAll(TIERS.unitKey)).filter((el) => !inHidden(el)).map((el) => ({ el, role: roleFromUnit(el) })).filter((it) => it.role);
    if (!items.length) {
      items = Array.from(doc.querySelectorAll(TIERS.roleAttr)).filter((el) => !inHidden(el)).map((el) => ({
        el,
        role: el.getAttribute("data-message-author-role") === "user" ? "user" : "assistant"
      }));
    }
    if (!items.length) {
      items = Array.from(doc.querySelectorAll(TIERS.turnTestId)).filter((el) => !inHidden(el)).map((turn) => {
        const inner = turn.querySelector("[data-message-author-role]");
        const role = inner && inner.getAttribute("data-message-author-role") === "user" ? "user" : turn.querySelector('[data-message-author-role="user"]') ? "user" : "assistant";
        return { el: inner || turn, role };
      });
    }
    if (!items.length) {
      items = Array.from(doc.querySelectorAll(TIERS.article)).filter((el) => !inHidden(el)).map((a) => ({
        el: a,
        role: a.querySelector('[data-message-author-role="user"]') ? "user" : "assistant"
      }));
    }
    const messages = [];
    const blocksOpts = { skipSelector: "[data-conversation-role]" };
    for (const it of items) {
      const body = it.role === "user" ? pick(it.el, USER_BODY_SEL) : pick(it.el, ASSISTANT_BODY_SEL);
      const root = body || pick(it.el, OLD_BODY_SEL) || it.el;
      const { blocks } = htmlToBlocks(root, blocksOpts);
      if (!blocks.length) continue;
      messages.push({ role: it.role, blocks });
    }
    const title = (doc.title || "").replace(/\s*[-–|]\s*ChatGPT.*$/i, "").trim();
    const modelEl = doc.querySelector('[data-testid="model-switcher-dropdown-button"], [aria-label*="Model"]');
    const model = modelEl ? nodeToText(modelEl).split("\n")[0] : null;
    return {
      ir: createIR({ platform: "ChatGPT", url: doc.location ? doc.location.href : "", title, model, messages }),
      probe
    };
  }
  async function extractAsync(doc = document, opts = {}) {
    if (isSharePath(location.pathname)) {
      const share = await extractShare(doc);
      if (share.ir && share.ir.messages.length) return share;
      const dom2 = extract(doc);
      dom2.probe.via = "dom/share";
      dom2.probe.share = share.probe;
      return dom2;
    }
    const cid = conversationId(location);
    if (cid && !opts.domOnly) {
      const api = await fetchConversation(cid);
      if (api.json) {
        const ir = jsonToIR(api.json, location.href);
        if (ir.messages.length) return { ir, probe: { via: "api", cid, messages: ir.messages.length } };
        const dom3 = extract(doc);
        dom3.probe.via = "dom/api-empty";
        dom3.probe.cid = cid;
        return dom3;
      }
      const dom2 = extract(doc);
      dom2.probe.via = "dom/api-failed";
      dom2.probe.apiError = api.error;
      dom2.probe.cid = cid;
      return dom2;
    }
    const dom = extract(doc);
    dom.probe.via = cid ? "dom" : "dom/no-cid";
    return dom;
  }
  function diagnose(doc = document) {
    const counts = {};
    for (const [k, sel] of Object.entries(TIERS)) {
      try {
        counts[k] = doc.querySelectorAll(sel).length;
      } catch {
        counts[k] = -1;
      }
    }
    const hints = {
      dataTestid: "[data-testid]",
      classMessage: '[class*="message"]',
      classTurn: '[class*="turn"]',
      classMarkdown: '[class*="markdown"]',
      classProse: '[class*="prose"]',
      dataMsgId: "[data-message-id]",
      anyArticle: "article",
      turnKey: "[data-turn-key]",
      userBubble: "[data-user-message-bubble]",
      mdStyle: "[data-markdown-text-style]",
      dilResponse: "[data-dil-response]",
      chatgptCitation: 'a[data-testid="chatgpt-citation"]',
      anyShadowHost: "*"
    };
    const hintCounts = {};
    for (const [k, sel] of Object.entries(hints)) {
      if (k === "anyShadowHost") continue;
      try {
        hintCounts[k] = doc.querySelectorAll(sel).length;
      } catch {
        hintCounts[k] = -1;
      }
    }
    const main = doc.querySelector("main") || doc.body;
    const kids = main ? Array.prototype.slice.call(main.children, 0, 8).map((e) => {
      const cls = typeof e.className === "string" ? e.className : "";
      return e.tagName.toLowerCase() + (cls ? "." + cls.split(" ").slice(0, 3).join(".") : "");
    }) : [];
    const shadows = Array.prototype.slice.call(doc.querySelectorAll("*")).filter((e) => e.shadowRoot).length;
    const text = main && main.innerText || "";
    return {
      url: location.href.slice(0, 120),
      title: (doc.title || "").slice(0, 80),
      cid: conversationId(location),
      counts,
      hints: hintCounts,
      mainChildren: kids,
      shadowRoots: shadows,
      nodes: doc.querySelectorAll("*").length,
      mainTextLen: text.length,
      mainTextHead: text.slice(0, 100).split(String.fromCharCode(10)).join(" ")
    };
  }

  // src/adapters/gemini.js
  var gemini_exports = {};
  __export(gemini_exports, {
    extract: () => extract2,
    meta: () => meta2
  });
  var meta2 = { id: "gemini", label: "Gemini", hosts: ["gemini.google.com"] };
  var TIERS2 = {
    customEls: "user-query, model-response",
    containers: ".conversation-container > *",
    turns: '[data-test-id="conversation-turn"], .conversation-turn'
  };
  function extract2(doc = document) {
    const probe = {};
    for (const [k, sel] of Object.entries(TIERS2)) probe[k] = doc.querySelectorAll(sel).length;
    let turns = Array.from(doc.querySelectorAll(TIERS2.customEls));
    if (!turns.length) turns = Array.from(doc.querySelectorAll(TIERS2.turns));
    const messages = [];
    for (const t of turns) {
      const tag = (t.tagName || "").toLowerCase();
      const role = tag === "user-query" || /user/i.test(t.getAttribute("class") || "") ? "user" : "assistant";
      const body = role === "assistant" ? t.querySelector("message-content") || t.querySelector(".markdown, .model-response-text") || t : t.querySelector(".query-text, .user-query-text") || t;
      const { blocks } = htmlToBlocks(body);
      if (!blocks.length) continue;
      messages.push({ role, blocks });
    }
    const titleEl = doc.querySelector('.conversation-title, [data-test-id="conversation-title"]');
    const title = (titleEl ? nodeToText(titleEl) : "") || (doc.title || "").replace(/\s*[-–|]\s*Gemini.*$/i, "").trim();
    const modelEl = doc.querySelector('bard-mode-switcher, [data-test-id="model-selector"]');
    const model = modelEl ? nodeToText(modelEl).split("\n")[0] : null;
    return {
      ir: createIR({ platform: "Gemini", url: doc.location ? doc.location.href : "", title, model, messages }),
      probe
    };
  }

  // src/adapters/grok.js
  var grok_exports = {};
  __export(grok_exports, {
    extract: () => extract3,
    meta: () => meta3
  });
  var meta3 = { id: "grok", label: "Grok", hosts: ["grok.com", "x.com"] };
  var USER_SEL = '[data-testid="user-message"]';
  var ASSISTANT_SEL = '[data-testid="assistant-message"]';
  var FLEX_SEL = '[class*="items-end"], [class*="items-start"]';
  var BUBBLE_SEL = '.message-bubble, [class*="bubble"]';
  var MARKDOWN_SEL = ".response-content-markdown, .markdown-content, .prose";
  function geometryRole(el, doc) {
    if (typeof el.getBoundingClientRect !== "function") return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const main = doc.querySelector("main") || doc.body;
    if (!main) return null;
    const mr = main.getBoundingClientRect();
    const center = mr.left + mr.width / 2;
    if (r.left > center + 30) return "user";
    if (r.right < center - 30) return "assistant";
    return null;
  }
  function extract3(doc = document) {
    const probe = {
      userTestId: doc.querySelectorAll(USER_SEL).length,
      assistantTestId: doc.querySelectorAll(ASSISTANT_SEL).length,
      flex: doc.querySelectorAll(FLEX_SEL).length,
      bubble: doc.querySelectorAll(BUBBLE_SEL).length
    };
    let items = [];
    if (probe.userTestId || probe.assistantTestId) {
      items = [
        ...Array.from(doc.querySelectorAll(USER_SEL)).map((el) => ({ el, role: "user" })),
        ...Array.from(doc.querySelectorAll(ASSISTANT_SEL)).map((el) => ({ el, role: "assistant" }))
      ].sort((a, b) => a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1);
    } else if (probe.flex) {
      items = Array.from(doc.querySelectorAll(FLEX_SEL)).map((el) => ({
        el,
        role: /items-end/.test(el.className || "") ? "user" : "assistant"
      }));
    } else if (probe.bubble) {
      items = Array.from(doc.querySelectorAll(`${BUBBLE_SEL}, ${MARKDOWN_SEL}`)).map((el) => ({
        el,
        role: el.matches(MARKDOWN_SEL) ? "assistant" : "user"
      }));
    } else {
      const main = doc.querySelector("main") || doc.body;
      items = main ? Array.from(main.querySelectorAll("div")).map((el) => ({ el, role: geometryRole(el, doc) })).filter((x) => x.role).slice(0, 200) : [];
    }
    const messages = [];
    for (const it of items) {
      const body = it.el.querySelector(MARKDOWN_SEL) || it.el;
      const { blocks } = htmlToBlocks(body);
      if (!blocks.length) continue;
      const role = it.role || "assistant";
      messages.push({ role, blocks });
    }
    const title = (doc.title || "").replace(/\s*[-–|]\s*(Grok|xAI).*$/i, "").trim();
    const modelEl = doc.querySelector('[data-testid="model-selector"], [aria-label*="Model"]');
    const model = modelEl ? nodeToText(modelEl).split("\n")[0] : null;
    return {
      ir: createIR({ platform: "Grok", url: doc.location ? doc.location.href : "", title, model, messages }),
      probe
    };
  }

  // src/adapters/index.js
  var adapters = [chatgpt_exports, gemini_exports, grok_exports];
  function hostMatches(host, pattern) {
    return host === pattern || host.endsWith("." + pattern);
  }
  function findAdapter(loc) {
    const host = (loc && loc.hostname || "").toLowerCase();
    const path = (loc && loc.pathname || "").toLowerCase();
    for (const a of adapters) {
      if (!a.meta.hosts.some((h) => hostMatches(host, h))) continue;
      if (a.meta.id === "grok" && host === "x.com" && !path.startsWith("/i/grok")) continue;
      return a;
    }
    return null;
  }

  // src/render/html.js
  var APP_NAME = "ChatPager";
  function toolbarHtml() {
    return `
<div class="toolbar" id="toolbar">
  <strong>${APP_NAME}</strong>
  <button type="button" id="toc-toggle" aria-label="\u6253\u5F00\u4F1A\u8BDD\u76EE\u5F55">\u2630 \u76EE\u5F55</button>
  <label>\u9884\u8BBE
    <select id="c-preset">
      <option value="phone">\u624B\u673A\u9605\u8BFB</option>
      <option value="normal" selected>A4 \u5E38\u89C4</option>
      <option value="large">A4 \u5927\u5B57</option>
      <option value="a3">A3 \u53CC\u680F</option>
    </select>
  </label>
  <label>\u7EB8\u5F20
    <select id="c-paper"><option>A4</option><option>A3</option><option>Letter</option></select>
  </label>
  <label>\u5B57\u53F7 <input id="c-fs" type="range" min="13" max="22" step="0.5"><span class="val" id="v-fs"></span></label>
  <label>\u884C\u8DDD <input id="c-lh" type="range" min="1.4" max="2" step="0.05"><span class="val" id="v-lh"></span></label>
  <label>\u8FB9\u8DDD <input id="c-mg" type="range" min="8" max="30" step="1"><span class="val" id="v-mg"></span></label>
  <label>\u56FE\u9AD8 <input id="c-imgmax" type="range" min="60" max="260" step="10"><span class="val" id="v-imgmax"></span></label>
  <label>\u5206\u9875
    <select id="c-mode">
      <option value="none">\u8FDE\u7EED</option>
      <option value="smart">\u667A\u80FD\uFF08\u6BCF\u95EE\u7B54\u4E0D\u62C6\u5206\uFF09</option>
      <option value="always">\u6BCF\u9898\u65B0\u9875</option>
    </select>
  </label>
  <label><input id="c-pnum" type="checkbox" checked> \u9875\u7801</label>
  <label><input id="c-cols" type="checkbox"> \u53CC\u680F</label>
  <button id="print">\u6253\u5370 / \u5B58 PDF</button>
  <div class="hint">\u5C4F\u5E55\u4E0A\u662F\u8FDE\u7EED\u6587\u6863\uFF0C\u771F\u6B63\u7684\u5206\u9875\u7531\u6D4F\u89C8\u5668\u5728\u6253\u5370\u65F6\u7B97\uFF1B\u9875\u7801\u53EA\u5728 Chrome/Edge 131+ \u751F\u6548\u3002</div>
</div>`;
  }
  function buildShellHtml({ css = "", title = null } = {}) {
    const t = title || "\u5BF9\u8BDD\u5BFC\u51FA";
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(t)}</title>
<style>${css}</style>
<style id="pagerule"></style>
</head>
<body>
${toolbarHtml()}
<div class="layout">
  <aside class="toc" id="toc" aria-label="\u4F1A\u8BDD\u76EE\u5F55">
    <div class="toc-head">
      <span>\u4F1A\u8BDD\u76EE\u5F55 <span class="toc-count" id="toc-count"></span></span>
      <span class="toc-actions">
        <button type="button" id="toc-all">\u5168\u9009</button>
        <button type="button" id="toc-none">\u5168\u4E0D\u9009</button>
      </span>
    </div>
    <ul class="toc-list" id="toc-list"></ul>
  </aside>
  <div class="toc-backdrop" id="toc-backdrop"></div>
  <div class="doc" id="doc"></div>
</div>
</body>
</html>`;
  }

  // src/core/images.js
  var DEFAULTS = { maxEdge: 1600, quality: 0.85, budgetMB: 40 };
  function gmFetchBlob(url) {
    const GMx = typeof GM !== "undefined" && GM.xmlHttpRequest || (typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : null);
    if (!GMx) return null;
    return new Promise((resolve) => {
      const req = typeof GM !== "undefined" && GM.xmlHttpRequest ? GM.xmlHttpRequest.bind(GM) : GM_xmlhttpRequest;
      req({
        method: "GET",
        url,
        responseType: "blob",
        withCredentials: true,
        timeout: 2e4,
        onload: (r) => resolve(r && r.response ? r.response : null),
        onerror: () => resolve(null),
        ontimeout: () => resolve(null)
      });
    });
  }
  async function pageFetchBlob(url) {
    try {
      const r = await fetch(url, { credentials: "include" });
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
  async function shrink(blob, { maxEdge, quality }) {
    try {
      const bmp = await createImageBitmap(blob);
      const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
      if (scale >= 1 && blob.type === "image/jpeg") {
        bmp.close && bmp.close();
        return await toDataUrl(blob);
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close && bmp.close();
      return canvas.toDataURL("image/jpeg", quality);
    } catch {
      return await toDataUrl(blob);
    }
  }
  async function inlineImages(ir, opts = {}) {
    const o = { ...DEFAULTS, ...opts };
    const targets = [];
    for (const m of ir.messages) {
      for (const b of m.blocks) {
        if (b.type === "image" && /^https?:/i.test(b.src || "")) targets.push(b);
      }
    }
    let done = 0, failed = 0, bytes = 0;
    for (const b of targets) {
      let blob = await gmFetchBlob(b.src);
      if (!blob) blob = await pageFetchBlob(b.src);
      if (!blob || !/^image\//.test(blob.type || "")) {
        failed++;
      } else {
        const dataUrl = await shrink(blob, o);
        const size = dataUrl.length * 0.75;
        if (bytes + size > o.budgetMB * 1024 * 1024) {
          failed++;
        } else {
          bytes += size;
          b.src = dataUrl;
        }
      }
      done++;
      if (o.onProgress) o.onProgress(done, targets.length);
    }
    return { total: targets.length, failed, bytes: Math.round(bytes / 1024) };
  }

  // src/shell/fab.js
  function mountFab({ name = "ChatPager", onOpen }) {
    if (document.getElementById("ce-fab-host")) return null;
    const host = document.createElement("div");
    host.id = "ce-fab-host";
    host.style.cssText = "position:fixed;z-index:2147483000;right:14px;bottom:88px;";
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
    :host{all:initial}
    .wrap{position:relative;display:flex;flex-direction:column;align-items:flex-end;gap:6px;
      font:500 13px/1.4 -apple-system,"Noto Sans CJK SC",sans-serif;color:#111}
    .fab{display:flex;align-items:center;gap:6px;padding:9px 13px;border-radius:999px;
      background:rgba(17,24,39,.88);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25);
      cursor:pointer;user-select:none;backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.14)}
    .fab:active{transform:scale(.97)}
    .dot{width:7px;height:7px;border-radius:50%;background:#4ade80}
    .panel{position:absolute;right:0;bottom:52px;width:210px;background:#fff;border-radius:12px;
      box-shadow:0 12px 40px rgba(0,0,0,.22);overflow:hidden;display:none;z-index:3}
    .panel.open{display:block}
    .item{padding:11px 14px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px}
    .item:hover{background:#f3f4f6}
    .item small{color:#6b7280;font-weight:400}
    .hd{padding:9px 14px;font-size:11px;color:#6b7280;border-bottom:1px solid #eef0f3;background:#fafbfc}
    .status{display:none;max-width:280px;padding:8px 10px;border-radius:10px;font-size:11px;font-weight:400;line-height:1.5;
      background:rgba(17,24,39,.92);color:#fff;white-space:pre-wrap;word-break:break-word;
      box-shadow:0 6px 20px rgba(0,0,0,.25)}
    .status.show{display:block}
    .status.err{background:#991b1b}
  `;
    const wrap = document.createElement("div");
    wrap.className = "wrap";
    wrap.innerHTML = `
    <div class="panel" id="panel">
      <div class="hd">${name} \xB7 \u5BFC\u51FA\u5F53\u524D\u5BF9\u8BDD</div>
      <div class="item" data-act="workbench">\u6253\u5F00\u5DE5\u4F5C\u53F0 <small>\u53EF\u8C03\u5B57\u53F7/\u7EB8\u5F20</small></div>
      <div class="item" data-act="print">\u76F4\u63A5\u6253\u5370 <small>\u5B58 PDF</small></div>
      <div class="item" data-act="diag">\u8BCA\u65AD <small>\u590D\u5236\u9875\u9762\u4FE1\u606F</small></div>
    </div>
    <div class="status" id="status"></div>
    <div class="fab" id="fab"><span class="dot"></span>\u5BFC\u51FA</div>
  `;
    root.append(style, wrap);
    document.documentElement.appendChild(host);
    const panel = root.getElementById("panel");
    const status = root.getElementById("status");
    const fab = root.getElementById("fab");
    const setStatus = (text, isErr) => {
      status.textContent = text || "";
      status.className = "status" + (text ? " show" : "") + (isErr ? " err" : "");
    };
    fab.addEventListener("click", (e) => {
      e.stopPropagation();
      panel.classList.toggle("open");
    });
    document.addEventListener("click", () => panel.classList.remove("open"), true);
    panel.addEventListener("click", async (e) => {
      const item = e.target.closest(".item");
      if (!item) return;
      panel.classList.remove("open");
      setStatus("\u63D0\u53D6\u4E2D\u2026");
      try {
        await onOpen(item.dataset.act, { setStatus });
      } catch (err) {
        setStatus("\u5931\u8D25\uFF1A" + (err && err.message ? err.message : err), true);
      }
    });
    return { setStatus, destroy: () => host.remove() };
  }

  // vprint:print-assets
  var PRINT_CSS = ':root{\n  --fs:15px; --lh:1.65; --margin:18mm; --imgmax:200mm; --paperw:210mm;\n  --font-body:"Noto Sans CJK SC","Source Han Sans SC","PingFang SC","Microsoft YaHei",-apple-system,"Segoe UI",sans-serif;\n  --font-mono:"JetBrains Mono","SF Mono",Consolas,"Noto Sans Mono CJK SC",monospace;\n  --ink:#191919; --muted:#6b7280; --line:#e3e6ea; --code-bg:#f6f7f9; --accent:#2563eb;\n}\n*{box-sizing:border-box}\nhtml,body{margin:0;padding:0}\nbody{background:#eceef1;color:var(--ink);font-family:var(--font-body);-webkit-text-size-adjust:100%}\n\n/* \u5DE5\u5177\u680F\uFF1A\u53EA\u5728\u5C4F\u5E55 */\n.toolbar{position:sticky;top:0;z-index:9;background:#fff;border-bottom:1px solid var(--line);\n  padding:8px 12px;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:12.5px}\n.toolbar strong{font-weight:600}\n.toolbar label{display:inline-flex;align-items:center;gap:5px;color:#374151}\n.toolbar select{padding:2px 4px;border:1px solid var(--line);border-radius:4px;background:#fff;font:inherit}\n.toolbar input[type=range]{width:86px}\n.toolbar .val{min-width:2.6em;color:var(--muted);font-variant-numeric:tabular-nums}\n.toolbar button{margin-left:auto;padding:5px 12px;border:0;border-radius:5px;background:var(--accent);color:#fff;font:inherit;cursor:pointer}\n.toolbar #toc-toggle{display:none;margin-left:0;background:#374151}\n.toolbar .hint{flex-basis:100%;color:var(--muted);font-size:11.5px}\n\n/* \u7248\u5FC3\uFF1A\u5DE6\u4FA7\u4F1A\u8BDD\u76EE\u5F55 + \u53F3\u4FA7\u7EB8\u9762 */\n.layout{display:flex;align-items:flex-start;justify-content:center;gap:16px;padding:0 12px}\n.toc{position:sticky;top:56px;flex:0 0 252px;width:252px;max-height:calc(100vh - 74px);overflow:auto;\n  background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px;margin-top:14px;font-size:12.5px}\n.toc-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;font-weight:600}\n.toc-count{color:var(--muted);font-weight:400;font-size:11px}\n.toc-actions{display:flex;gap:6px}\n.toc-actions button{border:1px solid var(--line);background:#f8fafc;border-radius:4px;padding:2px 6px;font-size:11px;cursor:pointer;color:#374151;font-family:inherit}\n.toc-list{list-style:none;margin:0;padding:0}\n.toc-item{display:flex;align-items:flex-start;gap:6px;padding:5px 4px;border-radius:5px;cursor:pointer}\n.toc-item:hover{background:#f3f5f8}\n.toc-item input{margin:2px 0 0;flex:0 0 auto;cursor:pointer}\n.toc-tag{font-weight:600;font-size:11px;flex:0 0 auto;white-space:nowrap;color:#6b7280}\n.toc-item.assistant .toc-tag{color:var(--accent)}\n.toc-text{flex:1 1 auto;color:#4b5563;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;line-height:1.45}\n.toc-item.off .toc-text{color:#9ca3af;text-decoration:line-through}\n.toc-item.off .toc-tag{opacity:.55}\n.toc-empty{padding:16px 8px;color:var(--muted);font-size:12px;text-align:center;list-style:none}\n.toc-backdrop{display:none}\n\n/* \u7EB8\u9762 */\n.doc{background:#fff;width:calc(var(--paperw) - 2 * var(--margin));max-width:100%;\n  margin:14px auto 60px;padding:var(--margin);box-shadow:0 1px 6px rgba(0,0,0,.10)}\n@media (max-width:820px){ .doc{width:auto;padding:14px;margin:8px} }\n\n/* \u624B\u673A\u7AEF\uFF1A\u76EE\u5F55\u53D8\u6210\u5DE6\u4FA7\u62BD\u5C49\uFF0C\u70B9\u5DE5\u5177\u680F\u300C\u2630 \u76EE\u5F55\u300D\u62C9\u51FA */\n@media (max-width:900px){\n  .layout{display:block;padding:0}\n  .toc{position:fixed;left:0;top:0;bottom:0;margin:0;width:min(78vw,300px);max-height:none;z-index:30;\n    border-radius:0 8px 8px 0;border-left:0;transform:translateX(-105%);transition:transform .2s ease;\n    box-shadow:4px 0 24px rgba(0,0,0,.18);padding:14px}\n  .toc.open{transform:translateX(0)}\n  .toc-backdrop{display:block;position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:29;\n    opacity:0;pointer-events:none;transition:opacity .2s}\n  .toc-backdrop.open{opacity:1;pointer-events:auto}\n  .toolbar #toc-toggle{display:inline-flex;align-items:center;gap:4px}\n}\n\n.doc-title{font-size:1.55em;line-height:1.3;margin:0 0 .35em;font-weight:700}\n.meta{color:var(--muted);font-size:.82em;margin:0 0 1.6em;padding-bottom:.8em;border-bottom:1px solid var(--line)}\n.pair{margin:0 0 1.8em}\n.msg{margin:0 0 1.2em}\n.msg:last-child{margin-bottom:0}\n.role{font-size:.78em;color:var(--muted);letter-spacing:.04em;margin:0 0 .3em}\n.msg.assistant .role{color:var(--accent)}\n\n.blk{margin:0}\n.blk + .blk{margin-top:.72em}\nh2,h3,h4{margin:1.15em 0 .5em;line-height:1.35}\nh2{font-size:1.28em} h3{font-size:1.13em} h4{font-size:1.02em}\np{margin:0;text-align:justify;text-align-last:start;overflow-wrap:anywhere}\nul,ol{margin:0;padding-left:1.45em}\nli + li{margin-top:.28em}\ncode.inline{font-family:var(--font-mono);background:#f0f2f5;padding:.08em .32em;border-radius:3px;font-size:.9em}\npre{margin:0;font-family:var(--font-mono);background:var(--code-bg);border:1px solid var(--line);\n  border-radius:4px;padding:.75em .85em;font-size:.85em;line-height:1.5;white-space:pre-wrap;\n  word-break:break-word;overflow:auto}\npre .lang{display:block;font-size:.8em;color:var(--muted);margin-bottom:.4em;font-family:var(--font-body)}\ntable{width:100%;border-collapse:collapse;font-size:.9em}\nth,td{border:1px solid #d6dae0;padding:.38em .55em;text-align:left;vertical-align:top}\nth{background:#f7f8fa;font-weight:600}\nblockquote{margin:0;padding:.5em .9em;border-left:3px solid #cbd5e1;background:#fafbfc;color:#374151}\n.math{text-align:center;font-style:italic;font-size:1.05em;padding:.35em 0;font-family:var(--font-mono)}\n.thinking{background:#f8f9fb;border:1px dashed #d1d5db;color:#4b5563;font-size:.9em;padding:.6em .8em;border-radius:4px}\n.thinking .lbl{display:block;font-size:.85em;color:#9ca3af;margin-bottom:.3em}\n.note{font-size:.86em;color:#92400e;border-left:2px solid #f59e0b;padding-left:.6em}\n.blk-img{margin:.5em 0}\nimg{max-width:100%;max-height:var(--imgmax);object-fit:contain;display:block;margin:0 auto;border-radius:4px}\nfigcaption{text-align:center;color:var(--muted);font-size:.82em;margin-top:.35em}\nhr{border:0;border-top:1px solid var(--line);margin:1.2em 0}\na{color:var(--accent);text-decoration:none}\n\n/* \u6253\u5370\uFF1A\u5206\u9875\u89C4\u5219 */\n@media print{\n  body{background:#fff}\n  .toolbar,.toc,.toc-backdrop,#toc-toggle{display:none !important}\n  .layout{display:block;padding:0}\n  .doc{width:auto;max-width:none;margin:0;padding:0;box-shadow:none}\n  a{color:inherit}\n  pre{overflow:visible}\n  .blk-img,.blk-table,.blk-quote,.blk-code:not(.tall){break-inside:avoid;page-break-inside:avoid}\n  .blk-code.tall{break-inside:auto}\n  .keep{break-inside:avoid;page-break-inside:avoid}\n  .pair.breakpage{break-before:page;page-break-before:always}\n  thead{display:table-header-group}\n  tr{break-inside:avoid;page-break-inside:avoid}\n  p{orphans:3;widows:3}\n  h2,h3,h4{break-after:avoid}\n}\n\n/* A3 \u53CC\u680F\uFF1A\u6807\u9898\u5FC5\u987B\u5728\u5206\u680F\u5BB9\u5668\u5916\u9762\uFF08column-span \u5728\u6253\u5370\u91CC\u4E0D\u751F\u6548\uFF09 */\n.two-col .doc-body{column-count:2;column-gap:14mm}\n@media print{ .two-col .doc-body{column-count:2;column-gap:14mm} }\n';

  // vprint-rt:print-runtime
  function initPrint(win, ir, autoprint) {
    var window2 = win;
    var document2 = win.document;
    var location2 = win.location;
    window2.__CE_IR__ = ir;
    window2.__CE_AUTOPRINT__ = !!autoprint;
    "use strict";
    var IR = window2.__CE_IR__ || { meta: {}, messages: [] };
    var PRESETS = {
      phone: { fs: 17, lh: 1.75, mg: 12, imgmax: 150, mode: "none", pnum: false, cols: false, paper: "A4" },
      normal: { fs: 15, lh: 1.65, mg: 18, imgmax: 200, mode: "none", pnum: true, cols: false, paper: "A4" },
      large: { fs: 19, lh: 1.8, mg: 20, imgmax: 180, mode: "smart", pnum: true, cols: false, paper: "A4" },
      a3: { fs: 15, lh: 1.7, mg: 15, imgmax: 230, mode: "none", pnum: true, cols: true, paper: "A3" }
    };
    var PAGEW = { A4: 210, A3: 297, Letter: 215.9 };
    var PAGEH = { A4: 297, A3: 420, Letter: 279.4 };
    var st = { preset: "normal", paper: "A4", fs: 15, lh: 1.65, mg: 18, imgmax: 200, mode: "none", pnum: true, cols: false };
    function $(id) {
      return document2.getElementById(id);
    }
    function $$(s) {
      return Array.prototype.slice.call(document2.querySelectorAll(s));
    }
    function esc(s) {
      return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    function md(s) {
      var t = esc(s), out = "", i = 0, BT = 96, NLX = 10, STAR = 42, LB = 91;
      while (i < t.length) {
        var c = t.charAt(i), code = t.charCodeAt(i);
        if (code === BT) {
          var j = t.indexOf(String.fromCharCode(BT), i + 1);
          if (j > i) {
            out += '<code class="inline">' + t.slice(i + 1, j) + "</code>";
            i = j + 1;
            continue;
          }
        }
        if (code === STAR && t.slice(i, i + 2) === "**") {
          var k = t.indexOf("**", i + 2);
          if (k > i) {
            out += "<strong>" + t.slice(i + 2, k) + "</strong>";
            i = k + 2;
            continue;
          }
        }
        if (code === LB) {
          var rb = t.indexOf("]", i), lp = t.indexOf("(", rb), rp = t.indexOf(")", lp);
          if (rb > i && lp === rb + 1 && rp > lp) {
            var href = t.slice(lp + 1, rp);
            if (href.slice(0, 4) === "http") {
              out += '<a href="' + href + '">' + t.slice(i + 1, rb) + "</a>";
              i = rp + 1;
              continue;
            }
          }
        }
        out += code === NLX ? "<br>" : c;
        i += 1;
      }
      return out;
    }
    function el(tag, cls, html) {
      var e = document2.createElement(tag);
      if (cls) e.className = cls;
      if (html != null) e.innerHTML = html;
      return e;
    }
    var hiddenMsgs = {};
    function msgSnippet(m) {
      var parts = [];
      var blocks = m.blocks || [];
      for (var i = 0; i < blocks.length && parts.length < 3; i++) {
        var b = blocks[i];
        var t = "";
        if (b.type === "code") t = b.code || "";
        else if (b.type === "ul" || b.type === "ol") t = (b.items || []).join(" ");
        else if (b.type === "table") t = (b.headers || []).join(" ");
        else if (b.type === "image") t = b.alt || "\u56FE\u7247";
        else t = b.text || "";
        t = String(t).replace(/\s+/g, " ").trim();
        if (t) parts.push(t);
      }
      return parts.join(" ");
    }
    function clip(s, n) {
      s = String(s || "");
      return s.length > n ? s.slice(0, n) + "\u2026" : s;
    }
    function toggleMsg(i, on) {
      if (on) delete hiddenMsgs[i];
      else hiddenMsgs[i] = true;
      render();
    }
    function renderToc() {
      var list = $("toc-list");
      if (!list) return;
      list.innerHTML = "";
      var msgs = IR.messages || [];
      var qn = 0, an = 0, shown = 0;
      msgs.forEach(function(m, i) {
        var li = el("li", "toc-item " + (m.role === "user" ? "user" : "assistant") + (hiddenMsgs[i] ? " off" : ""));
        li.setAttribute("data-idx", String(i));
        var cb = document2.createElement("input");
        cb.type = "checkbox";
        cb.checked = !hiddenMsgs[i];
        cb.setAttribute("data-idx", String(i));
        if (cb.checked) shown += 1;
        cb.addEventListener("change", function() {
          toggleMsg(i, cb.checked);
        });
        var tag = document2.createElement("span");
        tag.className = "toc-tag";
        tag.textContent = m.role === "user" ? "\u95EE " + ++qn : "\u7B54 " + ++an;
        var txt = document2.createElement("span");
        txt.className = "toc-text";
        txt.textContent = clip(msgSnippet(m), 40) || "\uFF08\u7A7A\uFF09";
        li.appendChild(cb);
        li.appendChild(tag);
        li.appendChild(txt);
        li.addEventListener("click", function(e) {
          if (e.target === cb) return;
          toggleMsg(i, !cb.checked);
        });
        list.appendChild(li);
      });
      if (!msgs.length) list.appendChild(el("li", "toc-empty", "\u6CA1\u6709\u6D88\u606F"));
      var cnt = $("toc-count");
      if (cnt) cnt.textContent = shown + "/" + msgs.length;
    }
    function setTocOpen(open) {
      var toc = $("toc"), bd = $("toc-backdrop");
      if (toc) toc.classList.toggle("open", !!open);
      if (bd) bd.classList.toggle("open", !!open);
    }
    function blockNode(b) {
      switch (b.type) {
        case "h2":
        case "h3":
        case "h4":
        case "h5":
        case "h6": {
          var lv = b.type === "h2" ? "h2" : b.type === "h3" ? "h3" : "h4";
          return el("div", "blk blk-" + b.type, "<" + lv + ">" + md(b.text) + "</" + lv + ">");
        }
        case "p":
          return el("div", "blk blk-p", "<p>" + md(b.text) + "</p>");
        case "ul":
          return el("div", "blk blk-list", "<ul>" + b.items.map(function(i) {
            return "<li>" + md(i) + "</li>";
          }).join("") + "</ul>");
        case "ol":
          return el("div", "blk blk-list", "<ol>" + b.items.map(function(i) {
            return "<li>" + md(i) + "</li>";
          }).join("") + "</ol>");
        case "code":
          return el("div", "blk blk-code", "<pre>" + (b.lang ? '<span class="lang">' + esc(b.lang) + "</span>" : "") + esc(b.code) + "</pre>");
        case "quote":
          return el("div", "blk blk-quote", "<blockquote>" + md(b.text) + "</blockquote>");
        case "math":
          return el("div", "blk blk-math", '<div class="math">' + esc(b.text) + "</div>");
        case "hr":
          return el("div", "blk", "<hr>");
        case "thinking":
          return el("div", "blk blk-thinking", '<div class="thinking"><span class="lbl">\u601D\u8003\u8FC7\u7A0B</span>' + md(b.text) + "</div>");
        case "note":
          return el("div", "blk blk-note", '<div class="note">' + md(b.text) + "</div>");
        case "image":
          return el("div", "blk blk-img", '<img src="' + esc(b.src) + '" alt="' + esc(b.alt || "") + '">' + (b.caption ? "<figcaption>" + md(b.caption) + "</figcaption>" : ""));
        case "table": {
          var head = "<thead><tr>" + (b.headers || []).map(function(h) {
            return "<th>" + md(h) + "</th>";
          }).join("") + "</tr></thead>";
          var body = "<tbody>" + (b.rows || []).map(function(r) {
            return "<tr>" + r.map(function(c) {
              return "<td>" + md(c) + "</td>";
            }).join("") + "</tr>";
          }).join("") + "</tbody>";
          return el("div", "blk blk-table", "<table>" + head + body + "</table>");
        }
        default:
          return el("div", "blk blk-p", "<p>" + md(b.text || "") + "</p>");
      }
    }
    function render() {
      var doc = $("doc");
      doc.innerHTML = "";
      doc.appendChild(el("h1", "doc-title", esc(IR.meta.title || "\u5BF9\u8BDD")));
      var metaLine = [IR.meta.platform, IR.meta.model, IR.meta.exportedAt].filter(Boolean).join(" \xB7 ");
      doc.appendChild(el("div", "meta", esc(metaLine)));
      var bodyWrap = el("div", "doc-body");
      doc.appendChild(bodyWrap);
      var pairs = [], cur = null;
      (IR.messages || []).forEach(function(m, mi) {
        if (hiddenMsgs[mi]) return;
        if (!cur || m.role === "user") {
          cur = { msgs: [] };
          pairs.push(cur);
        }
        cur.msgs.push(m);
      });
      pairs.forEach(function(p) {
        var pw = el("div", "pair");
        p.msgs.forEach(function(m) {
          var mw = el("div", "msg " + m.role);
          var roleLine = (m.role === "user" ? "\u4F60" : "\u52A9\u624B") + (m.ts ? " \xB7 " + m.ts : "") + (m.model ? " \xB7 " + m.model : "");
          mw.appendChild(el("div", "role", esc(roleLine)));
          var blocks = m.blocks || [];
          var i = 0;
          while (i < blocks.length) {
            var b = blocks[i], next = blocks[i + 1];
            var pairOK = next && ["p", "ul", "ol", "quote"].indexOf(next.type) >= 0;
            if (/^h[2-6]$/.test(b.type) && pairOK) {
              var keep = el("div", "keep");
              keep.appendChild(blockNode(b));
              keep.appendChild(blockNode(next));
              mw.appendChild(keep);
              i += 2;
            } else {
              mw.appendChild(blockNode(b));
              i += 1;
            }
          }
          pw.appendChild(mw);
        });
        bodyWrap.appendChild(pw);
      });
      renderToc();
      apply();
    }
    function pageCSS() {
      var css = "@page{size:" + st.paper + ";margin:" + st.mg + "mm;";
      if (st.pnum) {
        var foot = String(IR.meta.title || "").replace(/"/g, "") + " \xB7 " + String(IR.meta.exportedAt || "").slice(0, 10);
        css += '@bottom-center{content:counter(page) " / " counter(pages);font-size:9pt;color:#777;}';
        css += '@bottom-left{content:"' + foot + '";font-size:8pt;color:#999;}';
      }
      return css + "}";
    }
    function usablePx() {
      return (PAGEH[st.paper] - 2 * st.mg) * 96 / 25.4;
    }
    function applyPagination() {
      var pairs = $$(".pair");
      pairs.forEach(function(p) {
        p.classList.remove("breakpage");
      });
      if (st.mode === "none") return;
      if (st.mode === "always") {
        pairs.forEach(function(p, i) {
          if (i) p.classList.add("breakpage");
        });
        return;
      }
      var doc = $("doc");
      var base = doc.getBoundingClientRect().top + window2.scrollY;
      var limit = usablePx() * 0.95;
      var pageStart = 0;
      pairs.forEach(function(p) {
        var r = p.getBoundingClientRect();
        var top = r.top + window2.scrollY - base;
        var used = top - pageStart;
        if (used > limit * 0.25 && used + r.height > limit) {
          p.classList.add("breakpage");
          pageStart = top;
        }
      });
    }
    function markTall() {
      var limit = usablePx() * 0.92;
      $$(".blk-code, .blk-table, .blk-quote, .blk-img").forEach(function(e) {
        e.classList.toggle("tall", e.getBoundingClientRect().height > limit);
      });
    }
    function apply() {
      var r = document2.documentElement.style;
      r.setProperty("--fs", st.fs + "px");
      r.setProperty("--lh", st.lh);
      r.setProperty("--margin", st.mg + "mm");
      r.setProperty("--imgmax", st.imgmax + "mm");
      r.setProperty("--paperw", PAGEW[st.paper] + "mm");
      document2.body.style.fontSize = "var(--fs)";
      document2.body.style.lineHeight = "var(--lh)";
      document2.body.classList.toggle("two-col", !!st.cols);
      $("pagerule").textContent = pageCSS();
      var map = { fs: "fs", lh: "lh", mg: "mg", imgmax: "imgmax" };
      Object.keys(map).forEach(function(k) {
        var c = $("c-" + k), v = $("v-" + k);
        if (c) c.value = st[k];
        if (v) v.textContent = st[k] + (k === "lh" ? "" : k === "fs" ? "px" : "mm");
      });
      var ps = $("c-preset");
      if (ps) ps.value = st.preset;
      var pp = $("c-paper");
      if (pp) pp.value = st.paper;
      var pm = $("c-mode");
      if (pm) pm.value = st.mode;
      var pn = $("c-pnum");
      if (pn) pn.checked = st.pnum;
      var pc = $("c-cols");
      if (pc) pc.checked = st.cols;
      applyPagination();
    }
    function bindControls() {
      var ps = $("c-preset");
      if (ps) ps.addEventListener("change", function(e) {
        var p = PRESETS[e.target.value];
        if (!p) return;
        st.preset = e.target.value;
        Object.keys(p).forEach(function(k) {
          st[k] = p[k];
        });
        render();
      });
      [["c-fs", "fs", parseFloat], ["c-lh", "lh", parseFloat], ["c-mg", "mg", parseFloat], ["c-imgmax", "imgmax", parseFloat]].forEach(function(t) {
        var e = $(t[0]);
        if (!e) return;
        e.addEventListener("input", function(ev) {
          st[t[1]] = t[2](ev.target.value);
          st.preset = "custom";
          apply();
        });
      });
      var pp = $("c-paper");
      if (pp) pp.addEventListener("change", function(e) {
        st.paper = e.target.value;
        apply();
      });
      var pm = $("c-mode");
      if (pm) pm.addEventListener("change", function(e) {
        st.mode = e.target.value;
        apply();
      });
      var pn = $("c-pnum");
      if (pn) pn.addEventListener("change", function(e) {
        st.pnum = e.target.checked;
        apply();
      });
      var pc = $("c-cols");
      if (pc) pc.addEventListener("change", function(e) {
        st.cols = e.target.checked;
        apply();
      });
      var ta = $("toc-all");
      if (ta) ta.addEventListener("click", function() {
        hiddenMsgs = {};
        render();
      });
      var tn = $("toc-none");
      if (tn) tn.addEventListener("click", function() {
        (IR.messages || []).forEach(function(m, i) {
          hiddenMsgs[i] = true;
        });
        render();
      });
      var tt = $("toc-toggle");
      if (tt) tt.addEventListener("click", function() {
        var toc = $("toc");
        setTocOpen(!(toc && toc.classList.contains("open")));
      });
      var tb = $("toc-backdrop");
      if (tb) tb.addEventListener("click", function() {
        setTocOpen(false);
      });
      var pb = $("print");
      if (pb) pb.addEventListener("click", function() {
        markTall();
        setTimeout(function() {
          window2.print();
        }, 60);
      });
    }
    window2.addEventListener("beforeprint", function() {
      applyPagination();
      markTall();
    });
    window2.__CE = {
      state: st,
      apply,
      render,
      applyPagination,
      markTall,
      renderToc,
      hiddenMsgs,
      set: function(patch) {
        Object.keys(patch).forEach(function(k) {
          st[k] = patch[k];
        });
        apply();
      }
    };
    var q = new URLSearchParams(location2.search);
    var preset = q.get("preset");
    if (preset && PRESETS[preset]) {
      st.preset = preset;
      Object.keys(PRESETS[preset]).forEach(function(k) {
        st[k] = PRESETS[preset][k];
      });
    }
    ["paper", "fs", "lh", "mg", "imgmax", "mode"].forEach(function(k) {
      if (q.get(k)) st[k] = k === "paper" || k === "mode" ? q.get(k) : parseFloat(q.get(k));
    });
    ["pnum", "cols"].forEach(function(k) {
      if (q.get(k) != null) st[k] = q.get(k) === "1";
    });
    render();
    bindControls();
    if (q.get("autoprint") === "1" || window2.__CE_AUTOPRINT__) setTimeout(function() {
      markTall();
      window2.print();
    }, 700);
  }

  // src/shell/userscript.js
  var NAME = "ChatPager";
  var VERSION = "0.4.4";
  var NL = String.fromCharCode(10);
  async function extract4(adapter, doc) {
    if (typeof adapter.extractAsync === "function") return adapter.extractAsync(doc);
    return adapter.extract(doc);
  }
  function short(obj, n) {
    let s;
    try {
      s = JSON.stringify(obj);
    } catch {
      s = String(obj);
    }
    return s.length > n ? s.slice(0, n) + "\u2026" : s;
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
  async function openWorkbench(adapter, mode, setStatus) {
    setStatus("\u63D0\u53D6\u4E2D\u2026");
    const win = window.open("", "_blank");
    if (!win || !win.document) {
      setStatus("\u6D4F\u89C8\u5668\u62E6\u4E86\u65B0\u6807\u7B7E\uFF1A\u8BF7\u5141\u8BB8\u672C\u7AD9\u5F39\u7A97\uFF0C\u518D\u8BD5\u4E00\u6B21", true);
      return;
    }
    try {
      win.document.write('<!doctype html><meta charset="utf-8"><title>ChatPager \u63D0\u53D6\u4E2D\u2026</title><body style="font:14px -apple-system,sans-serif;padding:24px;color:#333">\u6B63\u5728\u63D0\u53D6\u5BF9\u8BDD\u2026</body>');
      win.document.close();
    } catch (e) {
    }
    const abort = (msg) => {
      try {
        win.close();
      } catch (e) {
      }
      setStatus(msg, true);
    };
    let res;
    try {
      res = await extract4(adapter, document);
    } catch (err) {
      abort("\u63D0\u53D6\u51FA\u9519\uFF1A" + (err && err.message ? err.message : err));
      return;
    }
    const { ir, probe } = res;
    if (!ir.messages.length) {
      abort("\u6CA1\u627E\u5230\u6D88\u606F\uFF08" + (probe.via || "dom") + "\uFF09" + NL + short(probe, 180) + NL + "\u70B9\u201C\u8BCA\u65AD\u201D\u53EF\u590D\u5236\u5B8C\u6574\u4FE1\u606F");
      return;
    }
    const stats = { total: 0, failed: 0 };
    if (ir.messages.some((m) => m.blocks.some((b) => b.type === "image"))) {
      setStatus("\u6293\u56FE\u7247\u2026");
      Object.assign(stats, await inlineImages(ir, {
        onProgress: (d, t) => setStatus("\u6293\u56FE\u7247 " + d + "/" + t)
      }));
    }
    try {
      const shell = buildShellHtml({ css: PRINT_CSS, title: ir.meta.title });
      win.document.open();
      win.document.write(shell);
      win.document.close();
      initPrint(win, ir, mode === "print");
    } catch (err) {
      setStatus("\u6E32\u67D3\u51FA\u9519\uFF1A" + (err && err.message ? err.message : err), true);
      return;
    }
    const note = stats.total ? "\uFF0C\u56FE\u7247 " + (stats.total - stats.failed) + "/" + stats.total : "";
    setStatus("\u5DF2\u6253\u5F00\u5DE5\u4F5C\u53F0 \xB7 " + (probe.via || "dom") + " \xB7 " + ir.messages.length + " \u6761" + note);
  }
  async function runDiag(adapter, setStatus) {
    const info = {
      v: VERSION,
      adapter: adapter.meta.id,
      diag: typeof adapter.diagnose === "function" ? adapter.diagnose(document) : { note: "\u8BE5\u5E73\u53F0\u6CA1\u6709\u8BCA\u65AD" }
    };
    const text = JSON.stringify(info, null, 1);
    const ok = await copyText(text);
    setStatus(ok ? "\u8BCA\u65AD\u4FE1\u606F\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F\uFF0C\u53D1\u7ED9\u6211\u5C31\u884C" : "\u590D\u5236\u5931\u8D25\uFF0C\u957F\u6309\u9009\u4E2D\u4E0B\u9762\u6587\u5B57\uFF1A" + NL + short(info, 300), !ok);
    console.log("[" + NAME + "] diag", info);
  }
  function mount() {
    const adapter = findAdapter(location);
    if (!adapter) return;
    mountFab({
      name: NAME,
      onOpen: async (mode, ctx) => {
        if (mode === "diag") return runDiag(adapter, ctx.setStatus);
        return openWorkbench(adapter, mode, ctx.setStatus);
      }
    });
    console.log("[" + NAME + "] mounted on " + adapter.meta.id + " v" + VERSION);
  }
  mount();
  var last = location.pathname;
  setInterval(() => {
    if (location.pathname === last) return;
    last = location.pathname;
    if (document.getElementById("ce-fab-host")) return;
    mount();
  }, 1500);
})();
