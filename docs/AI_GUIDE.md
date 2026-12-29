# 给 AI 的设计交付包使用说明

拾页 PageGlean 导出的 `<页面标题>-design.zip` 不只是静态页，而是一份**供 AI 精确理解「改哪里、怎么改」的设计交付包**。本文件说明每个文件的作用、字段结构，以及如何写提示词让 AI 直接照着实现。

---

## 1. ZIP 里有什么

| 文件 | 作用 | 谁看 |
| --- | --- | --- |
| `index.html` | 页面静态化结果，**已包含所有可视化修改**（内联样式、文字、`transform`、删除后的 DOM）；被标记的元素带有 `data-pg-annotation="编号"` 属性 | 浏览器 / AI |
| `annotations.json` | 机器可读的标记与修改清单（字段最全） | AI / 脚本 |
| `ANNOTATIONS.md` | 与 JSON 等价、面向人阅读的报告（按编号列出标记名称、提示词、修改前后对照） | 人 / AI |
| `assets/` | 仅「本地化资源」模式存在：图片、字体、媒体、脚本等本地资源 | 浏览器 |

> 编辑器浮层（左侧工具条、左侧浮窗、右侧面板、页面标记气泡）不会写入 `index.html`，无需担心参考时被 UI 干扰。

---

## 2. `annotations.json` 结构

```json
{
  "schema": "pageglean.annotations/v1",
  "page": {
    "url": "https://example.com/pricing",
    "title": "价格方案 - Example",
    "exportedAt": "2026-12-25T10:15:52.078Z",
    "viewport": { "width": 1440, "height": 900 }
  },
  "annotations": [
    {
      "id": 1,
      "name": "主按钮",
      "prompt": "把这里改成主色按钮 #165DFF，字号加大到 18px，圆角 8px，文案改为「立即咨询」",
      "selector": "html > body:nth-of-type(1) > button:nth-of-type(1)",
      "element": {
        "tag": "button",
        "id": "",
        "classes": "btn primary",
        "selector": "html > body:nth-of-type(1) > button:nth-of-type(1)",
        "text": "立即开始",
        "rect": { "x": 220, "y": 178, "width": 214, "height": 123 }
      },
      "createdAt": "2026-12-25T10:14:30.000Z"
    }
  ],
  "changes": [
    {
      "id": 1,
      "type": "style",
      "property": "font-size",
      "before": "13.3333px",
      "after": "28px",
      "selector": "html > body:nth-of-type(1) > button:nth-of-type(1)",
      "element": { "tag": "button", "classes": "btn primary", "text": "立即开始", "rect": {} }
    }
  ]
}
```

### 2.1 `page`

| 字段 | 说明 |
| --- | --- |
| `url` / `title` | 来源页面地址与标题 |
| `exportedAt` | 导出时间（ISO 8601，UTC） |
| `viewport` | 导出时视口尺寸（像素） |

### 2.2 `annotations[]`（标记）

| 字段 | 说明 |
| --- | --- |
| `id` | 标记编号；对应 `index.html` 中元素的 `data-pg-annotation` 属性值 |
| `name` | 标记名称（页面气泡显示文字，如「主按钮」「导航区」；未填时默认 `标注 #编号`） |
| `prompt` | **给 AI 的提示词 / 修改说明**：当初在标记框里写的内容，是 AI 最需要读的字段 |
| `selector` | 目标元素的 CSS 路径（优先 `#id`，否则 `tag:nth-of-type()` 逐级路径） |
| `element` | 导出时的元素信息：`tag`、`id`、`classes`、`selector`、`text`（前 120 字）、`rect`（文档坐标 x/y + 宽高） |
| `createdAt` | 标记创建时间 |

> 多选状态下一次打标记，会为每个选中元素各生成一条同 `name` / `prompt` 的 `annotations` 记录，各自有独立 `id`。

### 2.3 `changes[]`（已做过的可视化修改）

所有修改都已直接写入 `index.html`；`changes` 用来说明「改了什么、改前是什么」，方便 AI 理解设计意图或反推修改规则。

| `type` | 含义 | 额外字段 |
| --- | --- | --- |
| `style` | 样式修改（写入元素内联 CSS） | `property`（CSS 属性名）、`before`（改前生效值）、`after`（改后值） |
| `text` | 文字修改 | `before`、`after`（前后文本，截取前 300 字） |
| `move` | 拖拽移动 | `property: "transform"`、`before`、`after`（如 `translate(60px, 40px)`） |
| `remove` | 删除元素 | `removedHtml`（被删元素的 HTML 前 600 字） |

每条 `change` 也带 `selector` 与 `element`，可用于和同元素的 `annotation` 关联（两者 `selector` 相同）。

---

## 3. 如何把标记对应到页面

1. **最可靠：`data-pg-annotation` 属性**。在 `index.html` 里搜索 `data-pg-annotation="1"`，命中的元素就是标记 `id: 1` 的目标；若一个元素同时被多个标记命中，属性值为逗号分隔（如 `data-pg-annotation="1,3"`）。
2. **CSS 选择器**：`annotations[].selector` / `changes[].selector` 可直接用于 `document.querySelector()` 或静态 HTML 解析。
3. **元素摘要**：`element.tag / id / classes / text / rect` 用于人工核对与定位（页面有动态改动导致选择器漂移时作为兜底）。

---

## 4. 推荐给 AI 的提示词模板

把 `ANNOTATIONS.md`（或 `annotations.json`）和 `index.html` 一起提供给 AI，并附上类似指令：

```text
你拿到了一个网页设计交付包：
- index.html 是已经做过可视化修改的静态页面；
- ANNOTATIONS.md / annotations.json 是按编号的标记，每个标记包含 name（标记名称）、prompt（给 AI 的提示词）、selector 和元素信息；
- index.html 中被标记的元素带 data-pg-annotation="编号" 属性，可据此精确对应；
- changes 列出了已经改过的样式 / 文字 / 移动 / 删除，仅供理解设计意图。

请按以下步骤工作：
1. 先按 annotation id 逐个读取 name 和 prompt，找到 data-pg-annotation 对应的元素；
2. 如果 prompt 要求的效果还没有在页面上实现，就按 prompt 修改对应元素（可参考 changes 里已有的改法保持风格一致）；
3. 实现时保持页面现有结构与响应式布局，不要改动标注之外的元素；
4. 完成后按标记编号逐条说明你做了哪些修改、还有哪些需要确认。
```

### 直接用单条标记举例

```text
请参考 annotations.json 中的标记 #1（name: 主按钮，prompt: 把这里改成主色按钮 #165DFF，字号加大到 18px，圆角 8px，文案改为「立即咨询」）。
在 index.html 里找到 data-pg-annotation="1" 对应的元素，按 prompt 实现；不要修改其他元素。
```

---

## 5. 常见使用场景

| 场景 | 做法 |
| --- | --- |
| 让 AI 按设计评审意见改代码 | 在页面上标出每个要改的模块，写清标记名称与提示词，导出后把 ZIP 解压交给 AI |
| 让 AI 复刻某段样式 | 在页面上用可视化控件把目标效果改好，给元素加标记说明「按此效果实现到项目里」，导出包中的 `index.html` 与 `changes` 即为效果与改法 |
| 批量改多个同类模块 | 用框选（`B`）选中多个卡片 → 按 `A` 打一次标记，所有选中元素各生成一条同提示词标记，AI 可批量处理 |
| 图片素材整理 | 用左侧「图片抓取」浮窗按 PNG / JPG / WEBP / SVG 页签勾选，下载 `<标题>-images.zip` 与页面参考一起使用 |

---

## 6. 注意事项

- `index.html` 是静态快照：由原站脚本运行时才出现的内容、iframe 内内容、Shadow DOM 内内容不会出现在静态页中。
- 样式修改以**内联样式**写在元素上；若目标项目使用 CSS 类 / 设计 token，请让 AI 将 `changes` 里的 `style` 项（`property` + `after`）转写为项目的样式规范。
- 拖拽移动只写 `transform: translate(...)`，不会改变文档流；如需在目标项目中真正调整布局（如换位置），请在提示词中说明。
- 删除元素只保留 `changes[].removedHtml` 摘要（前 600 字符用于定位），完整原页面请以重新导出的原始快照为准。
- 每次导出都会重新生成新的 `id`（从 1 开始递增），请以同一次导出的 `index.html` + `annotations.json` 配套使用。
