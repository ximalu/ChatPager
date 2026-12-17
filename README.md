# ChatPager

把 AI 对话导出成**能排版、能打印**的文档——不是把文字倒出来，而是让它落在一张合适的纸上。

全程本地：不经过任何服务器，不上传对话，不需要账号。

## 现在能用吗

能用一半：提取、排版、打印链路已通，但**只在离线夹具上验证过**，真实站点正在对。

| 阶段 | 内容 | 状态 |
|---|---|---|
| M0 | 打印页打样（预设 / 纸张 / 字号 / 分页 / 图片限高） | ✅ |
| M1 | IR + 三个适配器 + HTML/MD 输出 + 测试 | ✅ |
| M2 | 用户脚本壳（悬浮入口 → 工作台）+ 诊断 | ✅ 真机验证中 |
| M3 | 扩展壳（MV3 / Firefox）+ DOCX + 商店 | 待做 |

## 安装（用户脚本，手机与桌面通用）

1. 装脚本管理器：Tampermonkey（支持 Firefox for Android / Chrome / Edge / Safari）
2. 点这个链接安装脚本：
   **https://raw.githubusercontent.com/ximalu/ChatPager/main/chatexport.user.js**
   （装不上就用 jsDelivr 镜像：https://cdn.jsdelivr.net/gh/ximalu/ChatPager@main/chatexport.user.js ）
3. 打开一个已有历史的对话（ChatGPT / Gemini / Grok）
4. 右下角点「导出」→「打开工作台」

> 用户脚本是当前阶段的分发方式：不需要签名、不需要商店审核，手机上也能用。
> 后续会出正式扩展。

## 它跟别的导出扩展不一样在哪

市面上多数同类工具做的是「把对话变成一堆文字」，然后交给 jsPDF 或截图去拼。结果是：

- 文本不可选（截图路线）
- 分页难看，代码块和图片被拦腰切断
- 中文要嵌几 MB 字体，或者干脆豆腐块

ChatPager 走的是**浏览器自己的打印引擎**：把对话渲染成一份干净的 HTML，用 `@page` 控制纸张和页边距，
分页交给浏览器（同一引擎下预览即所得），所以文本可选、中文零成本、PDF 体积小。

在此之上做了三件别人没做的事：

1. **排版预设**：手机阅读 / A4 常规 / A4 大字（给老人打印）/ A3 双栏，一键切
2. **智能分页**：短问答自动连排，长回答才断页（实测 12 对短问答：硬分页 12 页 → 智能 5 页）
3. **失败可诊断**：提取不到内容时，界面直接给出「哪一层选择器命中几个」，而不是白屏

## 架构

```
extract(adapter: DOM | API) → IR → render → {HTML → PDF, MD, DOCX, JSON}
```

- **IR 是中枢**：`{meta, messages[{role, ts, blocks[]}]}`，`blocks` 是 h2/p/ul/ol/code/table/math/quote/image/hr/thinking/note。
  JSON 导出就是 IR 本身，所以「导出 → 再导入 → 改完再出」天然成立。
- **适配器只写 IR**，不认识 Markdown；**输出器只读 IR**，不认识平台 DOM。
- **提取三层**：平台自有会话接口 → DOM 选择器递进 → 诊断计数。接口优先是因为
  虚拟列表只渲染可见消息，爬 DOM 永远拿不全。

```
src/core/       text · html2blocks · md2blocks · ir · images
src/adapters/   chatgpt (+chatgpt-api) · gemini · grok
src/render/     html · markdown
src/assets/     print.css · print.js（渲染 + 参数 + 分页）
src/shell/      userscript.js · fab.js（页内悬浮入口）
```

## 开发

```bash
npm install
npm test                                       # 15 项：提取/解析/输出/打印页
node tools/build-userscript.mjs                # 打包 → out/chatexport.user.js
node tools/build.mjs chatgpt                   # 夹具 → out/chatgpt.html + .md
node tools/render.mjs out/chatgpt.html         # 四种预设出 PDF
node tools/test-userscript.mjs                 # 真实 Chromium 里模拟“点导出→工作台”
```

夹具在 `fixtures/`，是三个平台的真实 DOM 结构（不是截图），有疑问直接改夹具加断言。

## 已知限制

- 真实站点的 DOM 会变，适配器需要维护；这也是为什么先做接口优先。
- `@page` 页边距框（页码 / 页脚文字）只有 Chrome / Edge 131+ 支持，Firefox 会忽略。
- 手机上的 PDF 文件名由系统打印决定，无法控制。
- 公式目前按纯文本输出，KaTeX 渲染待做。

## 许可

MIT。随便用，注明出处即可。

## 履历

### 2026-12-17（0.4.4）
- 接口路径支持 ChatGPT「Intelligent UI」（DIL）回复：`content.parts` 里是 `<box>`/`<row>` 组件源码，
  改用 ChatGPT 自己存的 `metadata.model_dil_v2.fallbackMarkdown`（参考 pionxzh/chatgpt-exporter，未登录/分享页同样生效）
- fallbackMarkdown 控制符清理：`<escape>` 解包、`url` 标记转链接、`entity` 取名字、`image_group` 用
  `componentResults.state.images`（AsyncImage 搜到的图）补回成图片，其余私有区标记丢掉 — 插图不再丢
- 修 md2blocks 死循环：以 `|` 开头但不是表格的行（例如折行的图片 alt）曾被外层循环卡住；现在只有后面跟分隔行才当表格

### 2026-12-17（0.4.3）
- 工作台加「会话目录」侧栏：问题和回答各自独立勾选（问 1 / 答 1 编号 + 摘要），可全选/全不选，
  勾选只过滤 IR 渲染，排版参数与打印随之生效；桌面常驻左侧，手机端变成左侧抽屉（工具栏「☰ 目录」拉出，点遮罩收起）
- 新增 `tools/test-toc.mjs` 端到端回归（4 条消息的勾选/整行点击/全选全不选/打印隐藏/手机抽屉）

### 2026-12-17（0.4.2）
- 修 ChatGPT 上「工作台能打开但没内容」：about:blank 新标签继承了页面 CSP（script-src nonce），
  内联 `<script>` 全被拦，打印运行时根本没执行。改为壳不带脚本，由用户脚本直接调 `initPrint(win, ir)` 在新标签 document 上渲染；
  新增带 CSP 的 E2E 回归（tools/test-userscript-csp.mjs）

### 2026-12-17（0.4.1）
- ChatGPT 2026-11 app-shell 新前端适配：按 `[data-content-search-unit-key]` 的 `<turn>:<index>:<role>` 判角色，
  正文取 `[data-user-message-bubble]` / `[data-markdown-text-style]`；隐藏的旧会话容器（display:none）不再混入
- 接口优先补认证：`/api/auth/session` 取 accessToken 带 Bearer（只带 cookie 会 404），并试新端点
  `/backend-api/conversations/<id>?include_has_versions=true`
- 修复悬浮面板：状态/报错提示移到菜单面板外（原来一点就收起看不到任何反馈）；同步预开空标签页，
  避免 await 后丢用户手势被弹窗拦截

### 2026-12-02
- M0：打印页打样（4 预设、A4/A3、字号/行距/边距、长图限高、长代码跨页断行）
- M1：IR + ChatGPT/Gemini/Grok 适配器（jsdom 夹具测试）、HTML/MD 输出器
- M1.5：智能分页（实测 12 对短问答 12 → 5 页）；A3 双栏标题移出 multicol 容器
- M2：用户脚本壳（Shadow DOM 悬浮入口 → 新标签工作台）、图片内联（GM 跨域抓取 + 降采样）
- M2.5：真机首轮探测全 0 → 加「接口优先」提取（`/backend-api/conversation/<id>`）与页面诊断
- M2.6：分享页支持——`/backend-api/share/<id>` 免登录 JSON（首选）+ React Router 流式负载解码（兜底）；
  过滤平台噪音消息与 `<AsyncImage>` 组件标签
- 修：行内解析无限递归、虚拟列表截断重复、代码块工具条被当正文、`window.open(blob:)` 被拦
