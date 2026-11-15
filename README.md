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
├── icons/                 # 扩展图标（scripts/gen_icons.py 生成）
├── scripts/
│   └── gen_icons.py       # 图标生成脚本（可选，纯标准库）
└── src/
    ├── content/
    │   └── collector.js   # 页面采集器（图片收集 + DOM 静态化）
    ├── background/
    │   └── service_worker.js
    ├── offscreen/
    │   ├── offscreen.html
    │   └── offscreen.js   # 下载资源 / 内联 / 生成 ZIP / 触发下载
    ├── lib/
    │   └── zip.js         # 无依赖 ZIP 生成器（CompressionStream DEFLATE）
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

## 使用

- **图片抓取** 标签页：点击「扫描当前页图片」→ 勾选需要的图片 → 「下载选中图片 (ZIP)」或「复制 URL 列表」。可用「最小尺寸」过滤 1×1 跟踪像素。
- **静态页生成** 标签页：选择输出方式与处理选项 → 「生成静态页并下载 ZIP」。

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

## 权限说明

- `activeTab` + `scripting`：向当前页注入采集器（仅在点击扩展时生效）。
- `<all_urls>` 主机权限：用于下载页面引用的跨域资源（图片、样式表、字体等）。
- `downloads`：保存生成的 ZIP。
- `offscreen`：在 offscreen 文档中执行下载与压缩（Service Worker 无 DOM/Blob）。
- `storage`：记住你的选项。

## 说明与限制

- 需要登录态/防盗链保护的资源可能下载失败，失败时会保留原始 URL。
- 默认「移除 `<script>` / `<iframe>`」以保证静态页纯净、可离线预览；如需保留请取消勾选。
- 跨域样式表的文本通过后台请求获取后内联；无法获取时会移除对应 `<link>`。
- 巨型页面（HTML 数十 MB）可能受消息大小限制，属正常边界情况。
