# 拾页 PageGlean

一个 Chrome 扩展（Manifest V3），用来把网页上的图片与样式**收进一个文件夹**，并在页面内直接修改、标注后导出可离线打开的静态页与面向 AI 的设计交付包。

相关文档：

- 插件页面（GitHub Pages）：[wty9sky.github.io/page-capture-extension](https://wty9sky.github.io/page-capture-extension/)
- 发布包下载：[Releases](https://github.com/wty9sky/page-capture-extension/releases)
- 使用手册：[docs/USAGE.md](docs/USAGE.md)
- 给 AI 的交付包指南：[docs/AI_GUIDE.md](docs/AI_GUIDE.md)
- 更新记录：[CHANGELOG.md](CHANGELOG.md)

## 功能说明

### 1. 页面内可视化编辑与标注（类 VisBug）

点击扩展图标，直接在**当前页面**启动编辑器，不需要先在弹窗里切换模式：

- **左侧竖向图标工具条**（可按住空白处拖动）：选择 `V`、框选 `B`、文字 `T`、标注 `A`、移动 `M`、图片抓取、撤销、重置、静态页导出、关闭。
- **可视化改样式**：选中元素后，右侧才出现操作板；不写 CSS 也能改文字颜色、背景色、字号、字重、行高、字间距、对齐、斜体/下划线/全大写、圆角、内边距、外边距、边框、宽度/高度（含自适应、铺满）、透明度；高级区可填写任意 CSS 属性。所有修改本质是写入该元素的内联样式，可逐条撤销。
- **改文字 / 删除 / 移动**：`T` 或双击直接编辑文字；`Delete` 删除元素；`M` 拖拽元素，通过 `transform: translate(dx, dy)` 做视觉位移，不影响页面原有布局与兄弟元素排版。
- **框选与多选**：`B` 或 `Shift+拖拽` 画框选中多个元素，`Shift+点击` 加选/取消；多选后可批量改样式、一起拖动、批量删除、一次为所有选中元素添加同内容标记。
- **自带标记（给 AI 的提示词）**：`A` 点击元素，填写「标记名称」与「给 AI 的提示词」；页面显示带名称的气泡标签，元素写入 `data-pg-annotation="编号"`。没有标记时不显示多余的标记列表。
- **撤销 / 重置**：逐条回滚样式、文字、移动、删除与标记；改回原始值的修改会自动清理，不留在修改清单里。

### 2. 图片抓取

从工具条图片图标打开左侧工作台浮窗的「图片抓取」页签：

- 扫描范围：`<img>`（`src` / `currentSrc` / `srcset` / 懒加载属性）、`<source>`、`<video poster>`、`<input type="image">`、SVG `<image>` / `<use>`、`<link rel="icon">`、`<link rel="preload" as="image">`、`og:image` / `twitter:image`，以及 CSS 的 `background-image`、`mask-image`、`border-image-source`、`list-style-image`（含 `::before` / `::after` 伪元素）和样式表 `url()`。
- **只收录图片**：脚本（`.js` / `.mjs`）、样式表、字体、音视频等非图片地址按扩展名分类并排除；`<link rel="preload" as="script">`、`modulepreload`、CSS 中指向字体/脚本的 `url()` 都不会进入图片列表；缺少值的懒加载属性不会生成伪条目。
- 按文件格式分页签（全部 / PNG / JPG / WEBP / SVG / GIF / AVIF / ICO / BMP / 其他），支持全选当前、取消当前、单选；可「下载选中图片 (ZIP)」或「复制 URL 列表」，`重新扫描` 可重新收集懒加载后的图片。

### 3. 静态页 / 生成 HTML

从工具条静态页图标打开左侧工作台的「静态页生成」页签：

- **输出方式**：单文件（资源内联为 `data:` URI，一个 `index.html` 离线可开）或本地化资源（资源输出到 `assets/` 目录，HTML 用相对路径引用）。
- **处理选项**：移除 `<script>`、移除 `<iframe>`、下载并内联外部 JS；选项写入 `chrome.storage.sync` 自动记住。
- 页签内显示页面图片 / 样式表 / 字体统计与「本地处理」说明，导出时显示进度，完成后提示文件数量、体积并自动下载 ZIP。

### 4. 设计交付包（给 AI 参考）

编辑器里的静态页导出会生成 `<页面标题>-design.zip`：

```
<页面标题>-design.zip
├── index.html         # 带修改结果的静态页（标注元素带 data-pg-annotation="编号"）
├── ANNOTATIONS.md     # 标注说明 + 修改前后对照（人 / AI 可读）
├── annotations.json   # 同内容的机器可读版本（schema: pageglean.annotations/v1）
└── assets/...         # 本地化模式下才有
```

`annotations.json` 主要字段：

```json
{
  "schema": "pageglean.annotations/v1",
  "page": { "url": "...", "title": "...", "exportedAt": "...", "viewport": { "width": 1440, "height": 900 } },
  "annotations": [{ "id": 1, "name": "主按钮", "prompt": "这里要改成主色按钮，字号加大、圆角 8px", "selector": "html > body:nth-of-type(1) > button:nth-of-type(1)", "element": { "tag": "button", "classes": "btn primary", "text": "立即开始", "rect": {} } }],
  "changes": [{ "id": 1, "type": "style", "property": "font-size", "before": "13px", "after": "28px", "selector": "..." }]
}
```

- `annotations[].name`：标记名称（页面气泡显示的文字，未填默认 `标注 #编号`）。
- `annotations[].prompt`：给 AI 的提示词 / 修改说明。
- `annotations[].id`：对应 `index.html` 元素上的 `data-pg-annotation` 属性。
- `changes[].type`：`style`（样式）、`text`（文字）、`move`（移动，`property: "transform"`）、`remove`（删除，含 `removedHtml`）。

字段逐项说明、按标记改代码的方法与提示词模板见 **[docs/AI_GUIDE.md](docs/AI_GUIDE.md)**。

## 开发思路

- **点击即用，无常驻 content script**：扩展不声明静态 `content_scripts`，也不使用 popup。`chrome.action.onClicked` 触发时通过 `chrome.scripting.executeScript` 注入采集器与编辑器，再调用 `window.__PageEditor.open()`；平时对页面零侵入，受限页面注入失败时用扩展图标红色 `!` 给出反馈。
- **编辑器 UI 完全隔离**：整个界面放在带 `data-pg-ui` 的 Shadow DOM 宿主中（固定定位、不占文档流），既避免页面样式污染编辑器，也避免编辑器样式影响页面；`snapshot()` 克隆 DOM 后先移除所有 `[data-pg-ui]` 节点，导出的 `index.html` 里不会出现编辑器浮层。
- **可视化编辑 = 最小化内联样式改动**：不引入框架、不重写页面 HTML，只对选中元素写入具体 CSS 内联属性，天然可撤销、可回滚；同一属性改回原值时自动删除该内联样式与修改记录（净零清理）。移动使用 `transform: translate()`，只改变视觉位置，不触发页面重排、不改变原布局。
- **右侧操作板按需出现**：未选中元素时不常驻右侧面板，减少对页面的遮挡，也让编辑器的初始状态只有一条工具条；选中或框选元素后才展示样式控件，无标记时不渲染空的标记列表。
- **统一工作台浮窗**：图片抓取与静态页生成不是两套独立面板，而是同一个左侧浮窗的两个页签，打开一个自动收起另一个，切换到任意编辑工具、页面点击、撤销、重置时自动关闭；页签与工具条图标高亮双向联动。
- **标记是结构化的提示词**：标记不仅是一个编号，而是「名称 + 给 AI 的提示词 + 稳定选择器 + 元素信息」，同时在导出页里写入 `data-pg-annotation`，并附 `changes` 前后对照，让 AI 能准确对应到目标元素与修改内容；导出格式用 `schema` 字段标明版本，便于后续演进。
- **静态化采用「克隆 + token 化」两步法**：`collector.snapshot()` 克隆 `document.documentElement`，把所有外部资源引用替换为 `__PCCAP_<id>__` 占位符并返回资源清单；真正的下载、内联和 ZIP 打包放在 offscreen 文档里完成，避免在页面上下文做耗时网络请求。
- **为什么用 offscreen**：MV3 Service Worker 没有 DOM / Blob，无法解析样式表和生成 ZIP；`chrome.offscreen` 文档（reason `BLOBS`）承担资源下载、CSS 内联、ZIP 压缩与 `chrome.downloads` 触发。`createDocument()` 返回不保证脚本已就绪，因此 background 用 `ping` 握手（指数退避 + 超时）确认接收端就绪后再发任务，并对竞态错误自动重试。
- **图片抓取只抓图片**：资源收集阶段按标签与来源标注 `kind`（`img / css / js / font / media`），`<link rel="preload">` 按 `as` 属性区分预加载类型，CSS `url()` 按扩展名与 `@font-face` 规则分类；最终图片列表再按非图片扩展名集合兜底过滤，从源头避免把脚本、字体等当作图片下载。
- **零依赖实现**：ZIP 用浏览器自带的 `CompressionStream('deflate-raw')` 与自写 `src/lib/zip.js` 生成；构建脚本 `scripts/build.py`、发布说明提取 `scripts/release_notes.py` 只用 Python 标准库，不引入 node_modules。

## 工作原理

![工作流程图](docs/assets/flow.svg)

（流程图为纯 SVG，源文件 [`docs/assets/flow.svg`](docs/assets/flow.svg)。）

1. `src/background/service_worker.js` 监听 `chrome.action.onClicked`，注入 `src/content/collector.js` 与 `src/content/editor.js`，调用 `window.__PageEditor.open()`；扩展没有 popup 页面。
2. 图片抓取直接调用 `window.__PageCapture.collectImages()`；静态页导出调用 `snapshot()` 克隆 `document.documentElement`，把外部资源引用替换成占位 token `__PCCAP_<id>__`，返回资源清单 `resources: [{ id, url, kind, ext, mime }]`，`kind ∈ {img, css, js, font, media}`。
3. 编辑器把快照、输出选项与标注文件（`extraFiles`）发给 background；background 创建 / 复用 offscreen 文档并确认其监听器就绪后转发任务。
4. offscreen 依次：拉取外部 CSS 文本并把 `<link>` 换成内联 `<style>`（CSS 内 `url()` 同样 token 化）→ 并发下载二进制资源（并发度 6）→ token 替换为 `data:` URI 或相对路径 → 按选项清理 `<script>` / `<iframe>` / `<base>` / CSP meta → 用 `src/lib/zip.js` 打 ZIP → `chrome.downloads` 保存。

### 消息协议

| 方向 | 消息体 | 说明 |
| --- | --- | --- |
| editor → background | `{ target:'background', type:'captureStatic'\|'downloadImages', payload }` | 发起任务；`captureStatic.payload` 可选 `extraFiles:[{name,content}]`、`zipSuffix`、`exportKind:'design'` |
| background → offscreen | `{ target:'offscreen', type:'ping' }` | 就绪探测，offscreen 回 `{ pong:true }` |
| background → offscreen | `{ target:'offscreen', type:'captureStatic'\|'downloadImages', payload }` | 投递任务，返回 `{ ok, data }` 或 `{ ok:false, error }` |
| offscreen → 广播（legacy） | `{ target:'popup', type:'progress', phase, message, current?, total? }` | `phase ∈ {init, css, resources, images, zip, error}`；已无 popup 页面消费，任务结果通过 `sendResponse` 返回编辑器 |

> background 用「`ping` 握手 + 退避重试」等待 offscreen 就绪；`createDocument()` 返回时文档内脚本不一定执行完，直接发消息会得到 `Receiving end does not exist`。

## 目录结构

```
page-capture-extension/
├── manifest.json               # MV3 清单（无 default_popup，按需注入）
├── README.md
├── CHANGELOG.md                # 更新日志
├── .github/workflows/
│   └── release.yml             # push 到 master 自动构建并发布 GitHub Release
├── docs/
│   ├── USAGE.md                # 使用手册
│   ├── AI_GUIDE.md             # 给 AI 的交付包说明
│   └── assets/flow.svg         # 工作流程图（SVG）
├── icons/                      # 扩展图标（icon16 / icon48 / icon128）
├── scripts/
│   ├── build.py                # 版本管理与打包（纯标准库）
│   └── release_notes.py        # 从 CHANGELOG.md 提取 Release notes
├── dist/                       # 打包产物（已 gitignore）
└── src/
    ├── background/
    │   └── service_worker.js   # 点击图标注入并启动编辑器；editor ↔ offscreen 中转
    ├── content/
    │   ├── collector.js        # 图片收集 + DOM 静态化快照
    │   └── editor.js           # 页面内编辑器（可视化修改 / 标记 / 移动 / 工作台浮窗 / 导出）
    ├── offscreen/
    │   ├── offscreen.html
    │   └── offscreen.js        # 下载资源 / 内联 / 生成 ZIP / 触发下载
    └── lib/
        └── zip.js              # 无依赖 ZIP 生成器（CompressionStream DEFLATE）
```

## 本地安装与开发

1. 打开 Chrome，进入 `chrome://extensions`。
2. 打开「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本目录 `page-capture-extension`。
4. 修改代码后在扩展卡片上点击「重新加载」，Service Worker 与注入脚本才会运行新代码。

也可以打开插件页面，点击「直接下载最新版 ZIP」（固定链接 `https://github.com/wty9sky/page-capture-extension/releases/latest/download/page-capture-extension.zip`，始终指向最新 Release）下载并解压后加载。

> 需要 Chrome 109+（使用 `chrome.offscreen` 与 `CompressionStream('deflate-raw')`）。

### 打包与版本管理

`scripts/build.py` 纯标准库、零依赖，打包内容仅含 `manifest.json`、`src/`、`icons/`：

```bash
# 打包（生成 dist/page-capture-extension-v<版本>.zip）
python3 scripts/build.py

# 更新版本号后打包
python3 scripts/build.py --bump patch   # 1.0.0 -> 1.0.1
python3 scripts/build.py --bump minor   # 1.0.0 -> 1.1.0
python3 scripts/build.py --bump major   # 1.0.0 -> 2.0.0

# 直接指定版本
python3 scripts/build.py --version 1.2.0

# 仅更新版本、不打包
python3 scripts/build.py --bump patch --no-pack

# 额外生成 .crx（需本机 Chrome；首次会生成 key.pem 私钥，勿提交）
python3 scripts/build.py --crx
```

**版本号规则**：只有**功能变更**（采集逻辑、静态化、交互、行为修复）才升版本号；改名、图标、品牌素材、文档、构建脚本等调整不单独升版本，直接随当前版本发布；`CHANGELOG.md` 的对应小节即 Release 说明。`dist/`、`*.pem`、`__pycache__/`、`.tmp-*/`、系统与编辑器文件等已加入 `.gitignore`。

**自动发布**：`.github/workflows/release.yml` 在每次 push 到 `master` 时运行 —— 读取 `manifest.json` 版本 `vX.Y.Z`；若该版本尚未发布则构建并创建 Release；若已存在则自动取下一个可用补丁版本 `vX.Y.(Z+1)` 构建发布（不产生额外提交）。

## 权限说明

- `activeTab` + `scripting`：向当前页注入采集器与编辑器（仅在点击扩展时生效）。
- `<all_urls>` 主机权限：下载页面引用的跨域资源（图片、样式表、字体等）。
- `downloads`：保存生成的 ZIP。
- `offscreen`：在 offscreen 文档中执行下载与压缩（Service Worker 无 DOM/Blob）。
- `storage`：记住生成选项。

## 说明与限制

- 需要登录态 / 防盗链保护的资源可能下载失败，失败时会保留原始 URL。
- 默认移除 `<script>` / `<iframe>` 以保证静态页纯净、可离线预览；如需保留请关闭对应选项。
- 跨域样式表文本通过后台请求获取后内联；无法获取时会移除对应 `<link>`。
- 巨型页面（HTML 数十 MB）可能受消息大小限制。
- 采集器运行在 isolated world，只能读取 DOM 与计算样式，读不到页面内部 JS 状态；纯 canvas / WebGL 渲染的内容不会被静态化。
- `chrome://`、Chrome 网上应用店、PDF 预览、新标签页等受限页面无法注入脚本，点击扩展图标会短暂显示红色 `!`。

## 调试

- **background**：`chrome://extensions` → 本扩展 →「Service Worker」旁的「检查」，可看到启动注入或转发失败的真实错误。
- **offscreen**：错误会通过 `{ target:'popup', phase:'error' }` 广播（编辑器不消费进度消息）；进一步排查可用 `chrome://inspect` 的页面列表查找该文档，或临时在 `src/offscreen/offscreen.js` 加 `console` 输出。
- **采集器**：在目标页面按 F12 → Console 执行 `window.__PageCapture.snapshot()` 可观察快照结构；执行 `window.__PageCapture.collectImages()` 可确认图片收集结果。
