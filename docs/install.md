# 安装（用户脚本）

## 1. 装脚本管理器

| 浏览器 | 装什么 |
|---|---|
| Firefox（桌面 / Android） | Tampermonkey 或 Violentmonkey（AMO） |
| Chrome / Edge | Tampermonkey（商店） |
| Safari | Userscripts |

## 2. 装脚本

浏览器里打开：

```
https://raw.githubusercontent.com/ximalu/ChatPager/main/chatexport.user.js
```

脚本管理器会认出 `==UserScript==` 头，弹出安装页 → 安装。
装不上就换镜像：

```
https://cdn.jsdelivr.net/gh/ximalu/ChatPager@main/chatexport.user.js
```

## 3. 用

1. 打开一个**有历史的对话**（地址里有 `/c/xxx`）
2. 右下角出现胶囊「导出」
3. 「打开工作台」→ 新标签页出现可排版文档
4. 调预设 / 字号 / 纸张 → 「打印 / 存 PDF」→ 系统打印 → 另存为 PDF

## 4. 出问题

菜单里有一项「诊断」：点一下会把当前页面的 DOM 指纹复制到剪贴板
（各层选择器命中数、`main` 的子元素结构、shadow root 数量、`/c/` id）。
提 issue 时把它贴上来，比“导不出来”有用得多。

状态条会告诉你本次走的是哪条路：

- `已打开工作台 · api · 6 条` → 走的是平台会话接口（推荐）
- `已打开工作台 · dom · 4 条` → 接口不可用，走 DOM
- `已打开工作台 · dom/api-failed · 4 条` → 接口失败已降级，`apiError` 里有原因
