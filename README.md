# 拾页 PageGlean

![拾页 PageGlean](branding/out/promo-marquee-1400x560.png)

官网 / 插件页面（GitHub Pages）：**https://wty9sky.github.io/page-capture-extension/**　·　发布包下载：**[Releases](https://github.com/wty9sky/page-capture-extension/releases)**

一个 Chrome 扩展（Manifest V3），把网页上的图片与样式**收进一个文件夹**，用于设计参考与离线存档：

1. **抓取页面所有图片** —— 包括 `<img>`、`srcset`、懒加载属性、`<video poster>`、SVG、favicon、`og:image`，以及 **CSS 里的背景图/遮罩图/边框图**（`background-image`、`mask-image`、`border-image-source`、`list-style-image`，含 `::before/::after` 伪元素）；只收录图片资源，脚本、样式表、字体、音视频等一律排除。
2. **生成静态 HTML** —— 克隆页面 DOM，将资源引用替换为 token，下载资源后：
   - **单文件模式**：CSS 内联为 `<style>`，图片/字体等内联为 `data:` URI，得到单个可离线打开的 `index.html`；
   - **本地化模式**：资源下载到 `assets/` 目录并以相对路径引用。
   - 最终打包成 **ZIP** 下载。
3. **可视化修改与标注（类 VisBug）** —— 在页面内用可视化按钮改颜色/样式、双击改文字、拖拽移动/删除元素，给元素加带名称与提示词的标记；导出带修改结果的静态页 + `annotations.json` + `ANNOTATIONS.md`，方便 AI 按标记说明精准参考。

## 目录结构

```
page-capture-extension/
├── manifest.json
├── README.md
├── CHANGELOG.md                # 更新日志（版本变更记录）
├── .github/
│   └── workflows/
│       └── release.yml         # push 到 master 自动创建 GitHub Release（构建 ZIP 并上传）
├── docs/                       # GitHub Pages 站点 + 文档
│   ├── index.html              # 插件页面（GitHub Pages 首页）
│   ├── style.css               # 插件页面样式
│   ├── assets/                 # 页面图片与 SVG 流程图（flow.svg）
│   ├── USAGE.md                # 使用文档（面向使用者）
│   └── AI_GUIDE.md             # 给 AI 的设计交付包使用说明（annotations.json / 提示词模板）
├── .gitignore
├── icons/                      # 扩展图标（由 branding/out/logo-512.png 派生）
├── branding/                   # 品牌素材：HTML 设计稿 + 渲染产物
│   ├── brand.css               # 公共设计变量与组件样式
│   ├── screenshot.css          # 商店截图通用版面（popup / 页面 / 表单组件）
│   ├── cover.html              # 大宣传图设计稿（1400×560）
│   ├── small-tile.html         # 小宣传图设计稿（440×280）
│   ├── screenshot.html         # 截图 1：图片抓取（1280×800）
│   ├── screenshot-2.html       # 截图 2：静态页生成
│   ├── screenshot-3.html       # 截图 3：导出结果与目录结构
│   ├── screenshot-4.html       # 截图 4：两种输出模式对比
│   ├── screenshot-5.html       # 截图 5：扫描结果网格
│   ├── icon.html               # Logo 设计稿（512×512，透明背景）
│   └── out/                    # 渲染产物（png）
├── scripts/
│   ├── build.py                # 打包与版本管理（纯标准库）
│   ├── release_notes.py        # 从 CHANGELOG.md 提取版本说明用于 Release notes
│   ├── render_branding.py      # 无头 Chrome 渲染品牌素材 + 派生图标
│   └── gen_icons.py            # 旧版图标生成脚本（纯标准库位图）
├── dist/                       # 打包产物（已忽略）
└── src/
    ├── content/
    │   ├── collector.js        # 页面采集器（图片收集 + DOM 静态化）
    │   └── editor.js           # 页面内编辑器（修改 / 标注 / 移动 / 导出）
    ├── background/
    │   └── service_worker.js   # 点击图标直接注入并启动编辑器；editor ↔ offscreen 中转
    ├── offscreen/
    │   ├── offscreen.html
    │   └── offscreen.js        # 下载资源 / 内联 / 生成 ZIP / 触发下载
    ├── lib/
    │   └── zip.js              # 无依赖 ZIP 生成器（CompressionStream DEFLATE）
```

## 安装

1. 打开 Chrome，进入 `chrome://extensions`。
2. 右上角打开「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本文件夹 `page-capture-extension`。

> 需要 Chrome 109+（使用了 `chrome.offscreen` 与 `CompressionStream('deflate-raw')`）。
> 修改代码后需在 `chrome://extensions` 点击扩展的「重新加载」，Service Worker 才会跑新代码。

## 使用

完整操作手册见 **[docs/USAGE.md](docs/USAGE.md)**（安装、工具条与左侧浮窗逐项说明、快捷键、可视化控件对照、生成结果结构、常见问题）；给 AI 读取导出包的字段说明与提示词模板见 **[docs/AI_GUIDE.md](docs/AI_GUIDE.md)**。版本变更见 **[CHANGELOG.md](CHANGELOG.md)**。

- **直接点击扩展图标**即可在当前页面注入并打开页面编辑器（无弹窗；原有图片抓取 / 静态页生成面板已合并进页面内工具条）。在受限页面（`chrome://` 等）点击时图标会短暂显示红色 `!` 提示。
- 页面左侧竖向胶囊图标工具条（可拖动位置）：
  - **可视化编辑**：点选元素后才在右侧出现可视化操作板（未选中时隐藏），用**可视化按钮**改颜色/字号/字重/对齐/间距/边框/圆角/透明度（高级区可写任意 CSS）、按 `T` 或双击改文字、按 `A` 添加带名称与提示词的标记、按 `M` 拖拽移动（`transform` 位移，不改原布局）、`Delete` 删除元素；按 `B` 框选多个元素（或选择工具下 `Shift+拖拽`、`Shift+点击` 加选），多选后可批量改样式、一起拖动、统一打标记或删除。
  - **图片抓取**（图片图标）：左侧统一工作台浮窗切到「图片抓取」页签，顶部按图片格式（全部 / PNG / JPG / WEBP / SVG / GIF / AVIF / ICO / BMP / 其他）分页签，勾选卡片后「下载选中图片 (ZIP)」或「复制 URL 列表」；脚本、样式表、字体、音视频等非图片资源不收录。
  - **静态页 / 生成 HTML**（下载图标）：左侧统一工作台浮窗切到「静态页生成」页签，单选卡片选择单文件 / 本地化资源，开关设置处理选项，统计卡显示图片/样式表/字体数量，点击「生成静态页并下载 ZIP」。

### 标注导出包

导出文件名为 `<页面标题>-design.zip`，沿用左侧「静态页 / 生成 HTML」浮窗中的输出方式与处理选项：

```
<页面标题>-design.zip
├── index.html         # 带修改结果的静态页（标注元素带 data-pg-annotation="编号"）
├── ANNOTATIONS.md     # 标注说明 + 修改前后对照（给 AI / 评审阅读）
├── annotations.json   # 同内容的机器可读版本（schema: pageglean.annotations/v1）
└── assets/...         # 本地化模式下才有
```

`annotations.json` 结构：

```json
{
  "schema": "pageglean.annotations/v1",
  "page": { "url": "...", "title": "...", "exportedAt": "...", "viewport": { "width": 1440, "height": 900 } },
  "annotations": [{ "id": 1, "name": "主按钮", "prompt": "这里要改成主色按钮，字号加大、圆角 8px", "selector": "html > body:nth-of-type(1) > button:nth-of-type(1)", "element": { "tag": "button", "classes": "btn primary", "text": "立即开始", "rect": {} } }],
  "changes": [{ "id": 1, "type": "style", "property": "font-size", "before": "13px", "after": "28px", "selector": "..." }]
}
```

- `annotations[].name`：标记名称（页面标签气泡上显示的文字，可自由命名，未填时默认 `标注 #编号`）。
- `annotations[].prompt`：给 AI 的提示词 / 修改说明（标记里填写的内容）。
- `annotations[].id`：内部编号，对应 `index.html` 元素上的 `data-pg-annotation` 属性。

`changes[].type` 取值：`style`（样式）、`text`（文字）、`move`（移动，`property: "transform"`）、`remove`（删除，含 `removedHtml`）。

> 如何让 AI 按标记改代码、字段逐项说明、提示词模板与常见场景，见 **[docs/AI_GUIDE.md](docs/AI_GUIDE.md)**。

### 生成选项

| 选项 | 说明 |
| --- | --- |
| 单文件（资源内联 data URI） | 所有图片/字体/媒体以 base64 内联进 `index.html`，单文件即可离线打开（文件体积大） |
| 本地化资源（assets 目录） | 图片落到 `assets/img`、字体 `assets/font`、媒体 `assets/media`、脚本 `assets/js`，其余 `assets/misc` |
| 移除 `<script>` | 默认开启，保证静态页纯净；关闭后脚本保留 |
| 移除 `<iframe>` | 默认开启，外嵌内容不会出现在静态页中 |
| 内联外部脚本 | 关闭时 `<script src>` 保持原外链；开启后会下载并内联/本地化 |

> 选项在左侧「静态页 / 生成 HTML」浮窗内切换，通过 `chrome.storage.sync` 自动记住，下次启动编辑器恢复。

## 工作原理

![工作流程图](docs/assets/flow.svg)

（以上流程图使用纯 SVG 绘制，源文件 [`docs/assets/flow.svg`](docs/assets/flow.svg)。）

1. `src/background/service_worker.js` 监听 `chrome.action.onClicked`，用 `chrome.scripting.executeScript` 注入 `src/content/collector.js` 与 `src/content/editor.js`（无 `content_scripts` 静态声明，仅在点击图标时注入），然后调用 `window.__PageEditor.open()`；扩展没有 popup 页面。
2. 编辑器内的图片抓取直接调用 `window.__PageCapture.collectImages()`；静态页导出调用 `snapshot()` 克隆 `document.documentElement`，把每个外部资源引用替换成占位 token `__PCCAP_<id>__`，同时返回资源清单 `resources: [{ id, url, kind, ext, mime }]`，`kind ∈ {img, css, js, font, media}`。
3. 编辑器把快照、输出选项与标注文件（`extraFiles`）发给 **background**；background 负责创建/复用 offscreen 文档（`chrome.offscreen`，reason `BLOBS`），确认其监听器就绪后再转发任务。Service Worker 没有 DOM/Blob，所以重活在 offscreen 里做。
4. offscreen 依次：拉取外部 CSS 文本并把 `<link>` 换成内联 `<style>`（CSS 内部 `url()` 也 token 化）→ 并发下载二进制资源（并发度 6）→ token 替换为 `data:` URI 或相对路径 → 按选项清理 `<script>/<iframe>/<base>/CSP meta` → 用 `src/lib/zip.js` 打 ZIP → `chrome.downloads` 保存。

### 消息协议

| 方向 | 消息体 | 说明 |
| --- | --- | --- |
| editor → background | `{ target:'background', type:'captureStatic'\|'downloadImages', payload }` | 发起任务；`captureStatic.payload` 可选 `extraFiles:[{name,content}]`、`zipSuffix`、`exportKind:'design'` |
| background → offscreen | `{ target:'offscreen', type:'ping' }` | 就绪探测，offscreen 回 `{ pong:true }` |
| background → offscreen | `{ target:'offscreen', type:'captureStatic'\|'downloadImages', payload }` | 投递任务，返回 `{ ok, data }` 或 `{ ok:false, error }` |
| offscreen → popup（legacy 广播） | `{ target:'popup', type:'progress', phase, message, current?, total? }` | `phase ∈ {init, css, resources, images, zip, error}`；已无 popup 页面消费，任务完成以 `sendResponse` 返回给编辑器 |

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

**版本号规则**：只有**功能变更**（采集逻辑、静态化、交互、修复行为问题）才升版本号；改名、图标、宣传素材、文档、构建脚本等调整不单独升版本，直接随当前版本发布。

### 自动发布（Release）与插件页面（GitHub Pages）

- **每次 push 到 `master` 自动发布 Release**：由 `.github/workflows/release.yml` 完成 —— 读取 `manifest.json` 版本 `vX.Y.Z`；若该版本还没有 Release，则构建扩展 ZIP 并创建 `vX.Y.Z` Release；若已发布过，则自动取下一个可用补丁版本 `vX.Y.(Z+1)` 构建并发布（不产生额外提交，避免与本地分支分叉）。Release 说明优先取 `CHANGELOG.md` 对应版本小节（`scripts/release_notes.py`），并附带构建产物 `dist/page-capture-extension-v*.zip`。
- **插件页面**：`docs/` 目录即 GitHub Pages 站点（Settings → Pages → Branch `master` / `/docs`），访问 https://wty9sky.github.io/page-capture-extension/ 。页面包含功能介绍、SVG 工作流程图（`docs/assets/flow.svg`）、真实界面截图、安装步骤、快捷键、文档与更新日志入口；每次 push 后自动更新。

## 品牌素材（商店上架用）

品牌视觉统一在 `branding/` 里用 HTML + CSS 绘制，再由脚本用无头 Chrome 截图导出；改版只需改 HTML 后重新渲染，无需位图工具。

| 素材 | 文件 | 尺寸 | 商店用途 |
| --- | --- | --- | --- |
| 大宣传图 | `branding/out/promo-marquee-1400x560.png` | 1400×560 | 宣传图块（Marquee） |
| 小宣传图 | `branding/out/promo-small-440x280.png` | 440×280 | 小宣传图块（Small promo tile） |
| 商店截图 1 | `branding/out/screenshot-1-1280x800.png` | 1280×800 | 图片抓取面板 + 导出结果 |
| 商店截图 2 | `branding/out/screenshot-2-1280x800.png` | 1280×800 | 静态页生成面板（输出方式 / 选项 / 进度） |
| 商店截图 3 | `branding/out/screenshot-3-1280x800.png` | 1280×800 | 导出目录结构与来源信息 |
| 商店截图 4 | `branding/out/screenshot-4-1280x800.png` | 1280×800 | 单文件 vs 本地化模式对比 |
| 商店截图 5 | `branding/out/screenshot-5-1280x800.png` | 1280×800 | 扫描结果网格（15 张缩略图） |
| Logo 母版 | `branding/out/logo-512.png` | 512×512 | 派生 `icons/icon128.png` 等图标 |

```bash
python3 scripts/render_branding.py              # 渲染全部素材 + 同步 icons/icon16|48|128.png
python3 scripts/render_branding.py --no-icons    # 只渲染素材，不动 icons/
python3 scripts/render_branding.py --only tile   # 只渲染文件名匹配的素材
```

> 依赖本机 Chrome / Chromium（脚本自动查找）。透明 Logo 通过 `--default-background-color=00000000` 保留 alpha 通道。

### 品牌规范

- 主色 `#165DFF`，深色 `#0E42D2`，中性色 `#1D2129 / #4E5969 / #86909C`。
- 标识：蓝色圆角方块 + 白色相框（太阳 + 山），与扩展图标一致，小尺寸下仍清晰。
- 命名：中文「拾页」，英文「PageGlean」；一句话定位「把网页的图片和样式收进一个文件夹」。

## 更新日志

完整更新记录见 **[CHANGELOG.md](CHANGELOG.md)**，近期版本摘要：

### 1.1.1（2026-12-25）

- 左侧浮窗按品牌设计稿重做为统一工作台（圆角白卡 + 品牌头图 + 图片抓取 / 静态页生成胶囊页签 + 渐变主按钮 / 单选卡片 / 开关 / 统计卡 / 进度条）。
- 右侧操作板只在选中或正在编辑元素时显示，未选中时隐藏并移除说明文案；没有标记时不显示空的标记列表。
- 图片抓取不再抓取 JS 等非图片资源：`<link rel="preload">` 仅 `as="image"` 计入，CSS `url()` 中的脚本/字体/音视频被排除，并修复缺失懒加载属性时产生 `/null` 伪图片的问题。
- 更新 GitHub Pages 界面截图与使用文档。

### 1.1.0（2026-12-25）

- 新增页面内可视化编辑器（类 VisBug）：左侧竖向胶囊图标工具条，右侧傻瓜式样式控件（颜色/字号/字重/对齐/间距/边框/圆角/透明度 + 自定义 CSS）、`T`/双击改文字、`M` 拖拽移动（transform，不改布局）、删除、撤销/重置。
- 新增自带标记：标记名称 + 给 AI 的提示词，页面胶囊气泡显示名称，导出 `annotations.json`（`name` / `prompt`）+ `ANNOTATIONS.md`，元素写入 `data-pg-annotation`。
- 新增框选多选：`B` 框选、`Shift+拖拽` 框选、`Shift+点击` 加选，多选后可批量改样式、一起拖动、批量删除、一次打多标记。
- 原「图片抓取」「静态页生成」合并进左侧工具条 → 左侧浮窗：图片抓取按 PNG/JPG/WEBP/SVG 等格式页签浏览下载；静态页浮窗设置输出方式/处理选项并导出 HTML + 标注 ZIP；浮窗随切换其它功能自动关闭。
- 去掉 popup：点击扩展图标直接启动编辑器（受限页面图标显示红色 `!`）。

### 1.0.1（2026-11-16）

- 修复首次生成静态页报 `Could not establish connection. Receiving end does not exist.`（offscreen ping 握手 + 重试）。
- 修复 CSS `url()` 注册失败时输出非法占位符 `url("__PCCAP_null__")`。
- 更名「拾页 PageGlean」，新图标、`branding/` 素材、README / USAGE / CHANGELOG 文档体系。

### 1.0.0（2026-09-23）

- 初始版本：图片抓取（含 CSS 背景/伪元素/懒加载等）、静态页生成（单文件内联 / 本地化 assets）、零依赖 ZIP、popup 选项持久化。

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
| 导出耗时较久但仍有文件下载 | 任务在 offscreen 中继续执行，浮窗底部显示生成结果，完成后自动下载 ZIP。 |
| 点击扩展图标图标出现红色 `!` | 当前页面受限（`chrome://`、网上应用店、PDF 预览等）无法注入脚本，请换普通 http/https 页面。 |

## 说明与限制

- 需要登录态/防盗链保护的资源可能下载失败，失败时会保留原始 URL。
- 默认「移除 `<script>` / `<iframe>`」以保证静态页纯净、可离线预览；如需保留请取消勾选。
- 跨域样式表的文本通过后台请求获取后内联；无法获取时会移除对应 `<link>`。
- 巨型页面（HTML 数十 MB）可能受消息大小限制，属正常边界情况。
- 采集器注入到 isolated world，只看得到 DOM 与可计算的样式，读不到页面内部 JS 状态；纯 canvas/WebGL 渲染的内容不会被静态化。

## 调试

- **background**：`chrome://extensions` → 本扩展 →「Service Worker」旁的「检查」，可看到启动注入或转发失败的真实错误。
- **offscreen**：错误会通过 `{ target:'popup', phase:'error' }` 发出（编辑器节点不消费进度消息）；进一步排查可用 `chrome://inspect` 的页面列表查找该文档，或临时在 `src/offscreen/offscreen.js` 加 `console` 输出。
- **采集器**：在目标页面按 F12 → Console，手动执行 `window.__PageCapture.snapshot()` 可观察快照结构。
