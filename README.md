# 页面设计参考捕获 (Page Capture)

一个 Chrome 扩展（Manifest V3），用于把「当前页面」快速转成可用于设计参考的离线素材：

1. **抓取页面所有图片** —— 包括 `<img>`、`srcset`、懒加载属性、`<video poster>`、SVG、favicon、`og:image`，以及 **CSS 里的背景图/遮罩图/边框图**（`background-image`、`mask-image`、`border-image-source`、`list-style-image`，含 `::before/::after` 伪元素）。
2. **生成静态 HTML** —— 克隆页面 DOM，将资源引用替换为 token，下载资源后：
   - **单文件模式**：CSS 内联为 `<style>`，图片/字体等内联为 `data:` URI，得到单个可离线打开的 `index.html`；
   - **本地化模式**：资源下载到 `assets/` 目录并以相对路径引用。
   - 最终打包成 **ZIP** 下载。

## 目录结构

```
page-capture-extension/
├── manifest.json
├── README.md
├── CHANGELOG.md                # 更新记录
├── .gitignore
├── icons/                      # 扩展图标（scripts/gen_icons.py 生成）
├── scripts/
│   ├── build.py                # 打包与版本管理（纯标准库）
│   └── gen_icons.py            # 图标生成脚本（可选，纯标准库）
├── dist/                       # 打包产物（已忽略）
└── src/
    ├── content/
    │   └── collector.js        # 页面采集器（图片收集 + DOM 静态化）
    ├── background/
    │   └── service_worker.js   # popup ↔ offscreen 中转 + offscreen 生命周期管理
    ├── offscreen/
    │   ├── offscreen.html
    │   └── offscreen.js        # 下载资源 / 内联 / 生成 ZIP / 触发下载
    ├── lib/
    │   └── zip.js              # 无依赖 ZIP 生成器（CompressionStream DEFLATE）
    └── popup/
        ├── popup.html
        ├── popup.css
        └── popup.js
```

## 安装

1. 打开 Chrome，进入 `chrome://extensions`。
2. 右上角打开「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本文件夹 `page-capture-extension`。

> 需要 Chrome 109+（使用了 `chrome.offscreen` 与 `CompressionStream('deflate-raw')`）。
> 修改代码后需在 `chrome://extensions` 点击扩展的「重新加载」，Service Worker 才会跑新代码。

## 使用

- **图片抓取** 标签页：点击「扫描当前页图片」→ 勾选需要的图片 → 「下载选中图片 (ZIP)」或「复制 URL 列表」。可用「最小尺寸」过滤 1×1 跟踪像素。
- **静态页生成** 标签页：选择输出方式与处理选项 → 「生成静态页并下载 ZIP」。

### 生成选项

| 选项 | 说明 |
| --- | --- |
| 单文件（资源内联 data URI） | 所有图片/字体/媒体以 base64 内联进 `index.html`，单文件即可离线打开（文件体积大） |
| 本地化资源（assets 目录） | 图片落到 `assets/img`、字体 `assets/font`、媒体 `assets/media`、脚本 `assets/js`，其余 `assets/misc` |
| 移除 `<script>` | 默认开启，保证静态页纯净；关闭后脚本保留 |
| 移除 `<iframe>` | 默认开启，外嵌内容不会出现在静态页中 |
| 内联外部脚本 | 关闭时 `<script src>` 保持原外链；开启后会下载并内联/本地化 |

> 选项通过 `chrome.storage.sync` 记忆，下次打开 popup 自动恢复。

## 工作原理

```
popup ──① 注入 / 调用──▶ 页面（content script）
  │                        collectImages()   → { images: [...] }
  │                        snapshot()        → { html, resources, title, url, ... }
  │
  ├─② runtime.sendMessage──▶ background service worker
  │                            ensureOffscreen() + ping 握手
  └─③ runtime.sendMessage──▶ offscreen 文档（DOM / Blob / fetch / ZIP）
                              进度 ──④ target:'popup'──▶ popup 进度条
                              产物 ──⑤ chrome.downloads──▶ 下载 ZIP
```

1. `popup.js` 用 `chrome.scripting.executeScript` 注入 `src/content/collector.js`（无 `content_scripts` 静态声明，仅在点击扩展时注入），然后在页面里调用 `window.__PageCapture` 的两个入口。
2. `snapshot()` 克隆 `document.documentElement`，把每个外部资源引用替换成占位 token `__PCCAP_<id>__`，同时返回资源清单 `resources: [{ id, url, kind, ext, mime }]`，`kind ∈ {img, css, js, font, media}`。
3. `popup` 把快照和选项发给 **background**；background 负责创建/复用 offscreen 文档（`chrome.offscreen`，reason `BLOBS`），确认其监听器就绪后再转发任务。Service Worker 没有 DOM/Blob，所以重活在 offscreen 里做。
4. offscreen 依次：拉取外部 CSS 文本并把 `<link>` 换成内联 `<style>`（CSS 内部 `url()` 也 token 化）→ 并发下载二进制资源（并发度 6）→ token 替换为 `data:` URI 或相对路径 → 按选项清理 `<script>/<iframe>/<base>/CSP meta` → 用 `src/lib/zip.js` 打 ZIP → `chrome.downloads` 保存。

### 消息协议

| 方向 | 消息体 | 说明 |
| --- | --- | --- |
| popup → background | `{ target:'background', type:'captureStatic'\|'downloadImages', payload }` | 发起任务 |
| background → offscreen | `{ target:'offscreen', type:'ping' }` | 就绪探测，offscreen 回 `{ pong:true }` |
| background → offscreen | `{ target:'offscreen', type:'captureStatic'\|'downloadImages', payload }` | 投递任务，返回 `{ ok, data }` 或 `{ ok:false, error }` |
| offscreen → popup | `{ target:'popup', type:'progress', phase, message, current?, total? }` | `phase ∈ {init, css, resources, images, zip, error}` |

> background 用「`ping` 握手 + 退避重试」等待 offscreen 就绪。`createDocument()` 返回时文档内脚本不一定执行完，直接发消息会得到 `Receiving end does not exist`。

## 打包与版本管理

仓库提供 `scripts/build.py`（纯标准库、零依赖），支持版本号更新与打包：

```bash
# 打包（生成 dist/page-capture-extension-v1.0.0.zip，可直接上传 Chrome 网上应用店）
python3 scripts/build.py

# 更新版本号后打包
python3 scripts/build.py --bump patch   # 1.0.0 -> 1.0.1
python3 scripts/build.py --bump minor   # 1.0.0 -> 1.1.0
python3 scripts/build.py --bump major   # 1.0.0 -> 2.0.0

# 直接指定版本
python3 scripts/build.py --version 1.2.0

# 仅更新版本、不打包
python3 scripts/build.py --bump patch --no-pack

# 额外生成 .crx（需本机 Chrome；首次会生成 key.pem 私钥，请妥善保存、勿提交）
python3 scripts/build.py --crx
```

> 生成的 ZIP 根目录直接包含 `manifest.json`，结构符合 Chrome 网上应用店上传要求。
> `dist/`、`*.pem`、`__pycache__/` 等已加入 `.gitignore`。
> 版本变更请在 `CHANGELOG.md` 同步记录。

## 权限说明

- `activeTab` + `scripting`：向当前页注入采集器（仅在点击扩展时生效）。
- `<all_urls>` 主机权限：用于下载页面引用的跨域资源（图片、样式表、字体等）。
- `downloads`：保存生成的 ZIP。
- `offscreen`：在 offscreen 文档中执行下载与压缩（Service Worker 无 DOM/Blob）。
- `storage`：记住你的选项。

## 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| `生成失败：Could not establish connection. Receiving end does not exist.` | offscreen 文档尚未就绪或已失效。当前版本已内置 ping 握手与重试；若仍出现，到 `chrome://extensions` 重新加载扩展后重试。 |
| `Cannot access a chrome:// URL` / `The extensions gallery cannot be scripted` | 受限页面无法注入脚本（`chrome://`、Chrome 网上应用店、PDF 预览、新标签页等），换普通 http/https 页面。 |
| 提示「采集页面 DOM…」后无反应 | 页面可能有极重的同步脚本或已崩溃；刷新页面后重试。 |
| 静态页里样式缺失 | 跨域样式表文本取不到时该 `<link>` 会被移除；可尝试在目标站点已登录状态下重试。 |
| 部分图片显示为原 URL / 未下载成功 | 触发了防盗链或需要特定 Cookie/Referer，失败项会保留原始 URL。 |
| ZIP 内 `index.html` 体积巨大 | 单文件模式把资源全部 base64 内联，属预期行为；改用「本地化资源」模式可减小 HTML。 |
| 关掉 popup 后进度消失但仍有文件下载 | 任务在 offscreen 中继续执行，popup 只是进度显示器。 |
| 进度条百分比不前进 | 资源数很少或全部命中缓存时进度跳变较快，属正常。 |

## 说明与限制

- 需要登录态/防盗链保护的资源可能下载失败，失败时会保留原始 URL。
- 默认「移除 `<script>` / `<iframe>`」以保证静态页纯净、可离线预览；如需保留请取消勾选。
- 跨域样式表的文本通过后台请求获取后内联；无法获取时会移除对应 `<link>`。
- 巨型页面（HTML 数十 MB）可能受消息大小限制，属正常边界情况。
- 采集器注入到 isolated world，只看得到 DOM 与可计算的样式，读不到页面内部 JS 状态；纯 canvas/WebGL 渲染的内容不会被静态化。

## 调试

- **popup**：在 popup 上右键 →「检查」，查看 `popup.js` 的报错。
- **background**：`chrome://extensions` → 本扩展 →「Service Worker」旁的「检查」，可看到转发失败的真实错误。
- **offscreen**：错误会通过 `{ target:'popup', phase:'error' }` 回显到进度条；进一步排查可用 `chrome://inspect` 的页面列表查找该文档，或临时在 `src/offscreen/offscreen.js` 加 `console` 输出。
- **采集器**：在目标页面按 F12 → Console，手动执行 `window.__PageCapture.snapshot()` 可观察快照结构。
