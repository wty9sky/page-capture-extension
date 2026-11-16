# 更新记录

## [未发布]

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

### 文档

- README 扩充：目录结构补全、生成选项表、工作原理与消息流图、消息协议表、常见问题（含本次错误排查）、调试指引。
- 新增 `CHANGELOG.md`（本文件）。

## [1.0.0]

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
