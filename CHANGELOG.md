# 更新记录

## [1.1.1] - 2026-12-25

### 变更

- **左侧浮窗按品牌设计稿重做为统一工作台**：图片抓取与静态页生成合并为同一张圆角白卡浮窗（`pg-workbench`），顶部为品牌标识 +「拾页 PageGlean / 视觉灵感 · 收集中」+ 关闭按钮，下方「图片抓取 / 静态页生成」胶囊页签与左侧工具条高亮联动；静态页页签采用单选卡片（单文件 / 本地化资源）、滑动开关选项、图片/样式表/字体统计卡、「本地处理」提示、渐变主按钮与导出进度条；图片页签采用格式胶囊页签、圆角缩略图卡片与圆形勾选角标。
- **右侧操作板只在选中 / 编辑元素时显示**：未选中元素时不再常驻右侧面板，也移除了原来的操作说明文案；取消选择、关闭后自动隐藏，点选或框选元素时重新出现并展示可视化编辑控件。没有标记时不再显示空的「标记列表」，存在标记时才在面板中列出。

### 修复

- **图片抓取不再抓取 JS 等非图片资源**：
  - `<link rel="preload">` 仅在 `as="image"`（或未声明 `as` 且扩展名确为图片）时按图片计入；脚本 / 样式 / 字体的预加载分别归类为 `js` / `css` / `font`，不会进入图片列表，`modulepreload` 同样排除。
  - CSS `background-image` 等计算样式与样式表 `url()` 按扩展名分类：指向 `.js` / `.css` / 字体（woff、ttf 等）/ 音视频的地址一律排除，`@font-face` 中的 `url()` 按字体处理。
  - 最终图片列表再做一次非图片扩展名兜底过滤（js、mjs、css、json、map、html、woff、mp4 等），保证只出现图片。
  - 修复 `<img>` 缺少懒加载属性（`data-src` 等）时把 `null` 解析成 `/null` 伪图片、「无法预览」出现在「其他」页签的问题；空 URL / `null` 属性不再被收集。

### 文档

- 重新生成 GitHub Pages 界面截图（`docs/assets/screenshot-images.png`、`screenshot-html.png`、`screenshot-editor.png`），展示新版工作台浮窗与右侧操作板样式。
- 更新 `docs/USAGE.md`、`README.md` 与项目页说明：右侧操作板按需显示、图片抓取排除脚本等非图片资源、左侧统一工作台浮窗。

## [1.1.0] - 2026-12-25

> 本版本把扩展从「弹窗式图片抓取 / 静态页生成」升级为「点击图标直接进入页面内可视化编辑 + 左侧浮窗工具」，并新增带名称与提示词的标记及面向 AI 的设计交付包。

### 新增

- **页面内可视化编辑器（类 VisBug，`src/content/editor.js`）**
  - 编辑器 UI 运行在带 `data-pg-ui` 的 Shadow DOM 宿主中，与页面样式隔离；`collector.snapshot()` 克隆前会移除所有 `[data-pg-ui]` 节点，导出页面不包含编辑器浮层。
  - **界面形态**：页面左侧竖向胶囊图标工具条（选择 / 框选 / 文字 / 标注 / 移动 / 图片抓取 / 撤销 / 重置 / 静态页导出 / 关闭，均为圆形 SVG 图标按钮，悬停显示名称与快捷键提示）；顶部三个小点作抓手，按住空白处可在视口内拖动（`position: fixed`，不占文档流）。右侧为可视化编辑与标记面板。
  - **选择与可视化改样式**：点选元素后右侧面板用傻瓜式控件编辑，本质写入元素内联 CSS，无需懂 CSS：文字颜色/背景颜色（8 色色板 + 自定义取色器 + 无背景）、字号/行高/字间距/圆角（`−`/`+` 步进）、字重（细/常规/中等/粗/特粗）、对齐（左/中/右）、斜体/下划线/全大写开关、内边距/外边距（步进统一调整四周）、边框（宽度步进 + 实线/虚线/点线 + 颜色）、宽度/高度（步进 + 自适应/铺满）、透明度滑杆，以及折叠的「高级：自定义 CSS」可改任意属性。
  - **文字与删除**：`T` 文字工具或双击文字直接编辑（`contenteditable="plaintext-only"`，失焦或 `Esc` 保存）；`Delete` / `Backspace` 或面板按钮删除元素。
  - **移动**：移动工具（`M`）按住元素拖拽，以 `transform: translate(dx, dy)` 调整位置并记录修改，只做视觉位移，不影响页面原有布局与兄弟元素排版。
  - **撤销 / 重置**：撤销（`Ctrl/Cmd+Z`）逐条回滚样式、文字、移动、删除与标记；重置恢复全部修改并清空标记。
  - **净零修改自动清理**：同一元素同一属性改回原始值时，自动移除该条内联样式与修改项（如斜体开→关、宽度恢复原状），不留在修改清单里。
- **自带标记（标记名称 + 给 AI 的提示词）**
  - 标注工具（`A`）点击元素弹出标记框，可填「标记名称」（如「主按钮」「导航区」，显示在页面胶囊标签气泡上，不填默认 `标注 #编号`）与「给 AI 的提示词」；元素写入 `data-pg-annotation="编号"`。
  - 右侧「标记列表」显示名称、提示词与选择器，可定位元素或删除；页面气泡悬停显示完整名称与提示词。
- **框选与多选（批量操作）**
  - 新增「框选多个」工具（`B`）：拖拽画虚线选框，优先选中完整框住的外层模块，框不完整时回退为相交元素；选择工具下 `Shift+拖拽` 也可框选，`Shift+点击` 可加选 / 取消单个元素。
  - 多选状态下：所有可视化样式控件同时应用到所选每个元素（各元素按自身当前值步进）；移动工具按住任一选中元素（含其内部文字/图标）可一起 `transform` 移动（不改布局）；`Delete` 或面板按钮批量删除（一次撤销全部恢复）；标注工具点击任一选中元素可一次为所选每个元素各添加同名称/提示词的标记。
  - 面板显示已选数量、可单独移除的元素标签与多选提示；所有选中元素均有高亮框，主元素标签显示 `已选 N 个 · 元素信息`。
- **图片抓取（左侧工具条 → 左侧浮窗）**
  - 左侧工具条新增图片图标，点击在左侧弹出「图片抓取」浮窗并自动扫描当前页图片；数据来自 `collectImages()`（`<img>`/`srcset`/懒加载/`video poster`/SVG/`og:image`/CSS 背景与伪元素背景等）。
  - 顶部按文件格式分页签：`全部`、`PNG`、`JPG`、`WEBP`、`SVG`、`GIF`、`AVIF`、`ICO`、`BMP`、`其他`（仅显示实际存在的格式并带数量）；缩略图卡片显示尺寸或格式，无法预览时占位并可继续勾选。
  - 支持单选/取消、全选当前/取消当前、摘要 `共 N 张 / 当前 M / 已选 K`、`下载选中 (ZIP)`（`downloadImages` 链路，命名 `<页面标题>-images.zip`）、`复制 URL 列表`、`重新扫描`。
- **静态页 / 生成 HTML（左侧工具条 → 左侧浮窗）**
  - 左侧工具条下载图标改为打开「静态页 / 生成 HTML」浮窗：可选输出方式（单文件内联 data URI / 本地化 assets 目录）与处理选项（移除 `<script>`、移除 `<iframe>`、下载并内联外部 JS），点击「生成 HTML 并下载 ZIP」执行导出，浮窗底部显示 ZIP 名称与生成结果/失败原因。
  - 选项写入 `chrome.storage.sync` 自动记忆，下次启动编辑器恢复，并随导出生效。
- **设计交付包导出**
  - 复用静态化与下载链路，新增 `captureStatic` 可选字段：`extraFiles: [{ name, content }]`（追加文本文件进 ZIP）、`zipSuffix`（ZIP 文件名后缀）、`exportKind: 'design'`（在 `index.html` 顶部来源注释中说明标注文件）；`src/offscreen/offscreen.js` 同步支持。
  - 下载 `<页面标题>-design.zip`，内含：
    - `index.html`：带修改结果与 `data-pg-annotation` 属性的静态页；
    - `annotations.json`：`schema: pageglean.annotations/v1`，每个标记含 `id` / `name` / `prompt` / `selector` / `element`，另有 `changes` 修改清单（`style` / `text` / `move` / `remove`）；
    - `ANNOTATIONS.md`：按编号列出的标记名称、给 AI 的提示词、元素信息、同元素关联修改，以及完整修改前后对照；
    - 本地化模式另含 `assets/` 目录。

### 变更

- **去掉 popup 弹窗，点击扩展图标直接启动编辑器**：`manifest.json` 移除 `action.default_popup`；`src/background/service_worker.js` 监听 `chrome.action.onClicked`，直接向当前页注入 `collector.js` + `editor.js` 并调用 `window.__PageEditor.open()`；受限页面无法注入时扩展图标短暂显示红色 `!` 与原因提示。删除 `src/popup/` 目录，原 popup 中的图片抓取 / 静态页生成面板全部合并进编辑器左侧工具条与浮窗。
- **左侧浮窗交互**：图片抓取与静态页浮窗互斥显示（打开一个自动关闭另一个）；切换到任意编辑工具（工具条图标或 `V/B/T/A/M` 快捷键）、在页面上点击/框选/拖拽、选择或取消元素、从标记列表定位、撤销、重置、删除元素时，两个浮窗都会自动收起；浮窗本身不进入导出的 HTML。
- 快捷键：`V` 选择、`B` 框选、`T` 文字、`A` 标记、`M` 移动、`Delete/Backspace` 删除、`Ctrl/Cmd+Z` 撤销、`Esc` 取消选择/退出工具。

### 文档

- **流程图改用 SVG 实现**：新增 `docs/assets/flow.svg`（启动 → 编辑器 → 左侧浮窗 / 可视化编辑 / 标记 → background → offscreen → 产物），README 与 `docs/USAGE.md` 均内嵌该 SVG 工作流程图。
- **插件页面（GitHub Pages）**：新增 `docs/index.html`、`docs/style.css` 与 `docs/assets/`（Logo、宣传图、真实界面截图），作为 GitHub Pages 首页，包含功能介绍、SVG 流程图、截图、安装步骤、快捷键、文档与更新日志入口。
- **每次提交自动发布 Release**：新增 `.github/workflows/release.yml`，push 到 `master` 时自动读取 `manifest.json` 版本构建 ZIP 并创建 GitHub Release；若该版本已发布，自动取下一个可用补丁版本发布（不产生额外提交）。新增 `scripts/release_notes.py` 从 `CHANGELOG.md` 提取当前版本说明作为 Release notes。
- 重写 `README.md`：功能总览、使用方式、标注导出包与 `annotations.json` 字段说明、生成选项、工作原理与消息流图（SVG）、消息协议、打包发布与自动 Release、权限与常见问题、调试说明、更新日志摘要。
- 重写 `docs/USAGE.md`：安装、三十秒上手、界面总览、编辑器左侧浮窗（图片抓取 / 静态页生成）、可视化样式面板对照表、框选多选、标记名称与提示词、导出 ZIP 结构、两种模式选型、常见问题、限制与数据处理、更新与卸载、版本与更新日志。
- 新增 `docs/AI_GUIDE.md`：面向 AI 的设计交付包使用说明（文件分工、`annotations.json` 字段、`changes` 类型、`data-pg-annotation` 对应方法、示例提示词模板）。
- 更新 `CHANGELOG.md`（本文件）记录 1.1.0 完整变更。

### 发布

- 版本号：`1.1.0`（新功能，minor 递增）。
- 打包产物：`dist/page-capture-extension-v1.1.0.zip`（10 个文件，约 63 KB，根目录直接包含 `manifest.json`）。
- 打包内容仅含运行所需文件：`manifest.json`、`src/`（background / content / offscreen / lib）、`icons/`；`README.md`、`CHANGELOG.md`、`docs/`、`branding/`、`scripts/`、`dist/` 不入包。

## [1.0.1] - 2026-11-16

### 修复

- **修复生成静态页失败并提示 `Could not establish connection. Receiving end does not exist.`**
  - 原因：`chrome.offscreen.createDocument()` 的 Promise 只表示文档已创建，不保证文档内 `offscreen.js` 的 `chrome.runtime.onMessage` 监听器已执行；此前进度条刚出现就立刻投递任务，此刻还没有接收端，消息被拒。首次点击必现、第二次点击往往成功，是该竞态的典型特征。
  - 处理：background 新增 `ping` 握手（`waitOffscreenReady`，30ms 起指数退避、上限 200ms、总时限 3s），确认接收端就绪后再投递；`sendToOffscreen` 对 `Receiving end does not exist` / `message channel closed` 自动重试 3 次（每次重试前重新握手）。
  - offscreen 文档新增 `ping` 应答，立即返回 `{ pong: true }`。
  - `ensureOffscreen()` 增加并发保护（同一时刻只创建一次），并忽略 `Only a single offscreen document may be created`，兼容 Chrome 109–115 无 `chrome.runtime.getContexts` 的场景。
  - 握手始终失败时给出可读错误信息（引导重新加载扩展），不再直接抛出底层错误文本。
- 修复 CSS 中 `url()` 无法注册为资源时输出非法占位符 `url("__PCCAP_null__")` 的问题（残留会破坏静态页样式），现在保留原始 `url(...)`。

### 变更

- background 中 `captureStatic` 与 `downloadImages` 的转发逻辑合并为单一路径，统一走「确保就绪 → 投递 → 重试」流程。

### 品牌（不单独占版本号）

- 更名：产品名由「页面设计参考捕获 (Page Capture)」改为「拾页 PageGlean」，定位一句话为「把网页的图片和样式收进一个文件夹」。同步更新 `manifest.json` 的 `name` / `short_name` / `description` / `action.default_title`、popup 标题与 README。
- 扩展图标改为由新 Logo 母版派生（`icons/icon16|48|128.png`），与宣传素材视觉统一。
- 新增 `branding/`：`brand.css`、`screenshot.css`、`cover.html`（1400×560）、`small-tile.html`（440×280）、`screenshot.html` + `screenshot-2~5.html`（1280×800）、`icon.html`（512×512 透明）；`scripts/render_branding.py` 用无头 Chrome 渲染并派生图标。产物输出到 `branding/out/`。

### 文档

- README 扩充：目录结构补全、生成选项表、工作原理与消息流图、消息协议表、常见问题（含本次错误排查）、调试指引；新增「品牌素材（商店上架用）」章节与品牌规范。
- 新增 `docs/USAGE.md` 使用文档：安装、三十秒上手、面板元素对照、大图预览快捷键、可抓取的图片清单、选项说明、ZIP 结构、两种模式选型、常见问题、限制与数据处理、更新与卸载。
- 新增 `CHANGELOG.md`（本文件）。

### 发布

- 版本号：`1.0.1`（仅功能修复占版本号；品牌、图标、宣传素材与文档调整不单独升版本）。
- 打包产物：`dist/page-capture-extension-v1.0.1.zip`（12 个文件，41.8 KB，根目录直接包含 `manifest.json`）。
- 打包内容仅含运行所需文件：`manifest.json`、`src/`、`icons/`；`README.md`、`CHANGELOG.md`、`branding/`、`scripts/`、`dist/` 不入包。

## [1.0.0] - 2026-09-23

初始版本。

### 新增

- **图片抓取**：收集 `<img>`/`currentSrc`/`srcset`/懒加载属性（`data-src`、`data-original`、`data-lazy` 等）、`<source>`、`<video poster>`、`<audio>`、`<input type=image>`、`<embed>`/`<object>`、`<link rel=icon|apple-touch-icon|preload>`、SVG `<image>`/`<use>`、`og:image`/`twitter:image`，以及计算样式中的 `background-image`、`mask-image`、`border-image-source`、`list-style-image`（含 `::before`/`::after` 伪元素）与可读样式表内的 `url()`。
- 图片网格预览、大图查看器（键盘左右切换 / Esc 关闭）、最小尺寸过滤、批量选择、下载 ZIP、复制 URL 列表。
- **静态页生成**：`document.documentElement` 克隆 + 资源引用 token 化（`__PCCAP_<id>__`），支持「单文件内联 data URI」与「本地化 assets 目录」两种模式。
- 外部 CSS 拉取并内联为 `<style>`（其内部 `url()` 一并 token 化），跨域取不到时移除该 `<link>`。
- 可选移除 `<script>` / `<iframe>`，清理 `<base>` 与 CSP `<meta>`，并在 HTML 顶部写入来源（URL / 标题 / 捕获时间）注释。
- `src/lib/zip.js`：零依赖 ZIP 生成器（`CompressionStream('deflate-raw')`，不支持或压缩无收益时回退 STORE）。
- 进度回传：`init` / `css` / `resources` / `images` / `zip` / `error` 分阶段显示在 popup 进度条。
- 选项持久化（`chrome.storage.sync`）：输出模式、移除脚本、移除 iframe、内联脚本。
- `scripts/build.py`：版本号递增（major/minor/patch/指定）与 ZIP 打包、可选 `.crx` 生成；`scripts/gen_icons.py` 生成图标。
