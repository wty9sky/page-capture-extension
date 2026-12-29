/*
 * 页面编辑器（content script，isolated world，类 VisBug）。
 * 通过 chrome.scripting.executeScript 注入，提供：
 *   - 选择 / 编辑元素（双击编辑文字、右侧面板改样式、删除元素）
 *   - 编号标注（点元素写说明，页面留下编号气泡）
 *   - 拖拽移动元素
 *   - 撤销 / 重置
 *   - 导出：修改后的静态页 index.html + annotations.json + ANNOTATIONS.md（ZIP）
 *
 * 所有编辑器 UI 都放在带 data-pg-ui 的宿主里（Shadow DOM 隔离样式），
 * collector.snapshot() 会在克隆前移除这些节点，避免污染导出页面。
 */
(function () {
  if (window.__PageEditor) return;
  'use strict';

  var HOST_ID = 'pg-editor-host';

  var TEXT_SWATCHES = ['#1D2129', '#4E5969', '#86909C', '#165DFF', '#00B42A', '#FF7D00', '#F53F3F', '#FFFFFF'];
  var BG_SWATCHES = ['transparent', '#FFFFFF', '#F7F8FA', '#F2F3F5', '#E8F3FF', '#165DFF', '#1D2129', '#FFF7E8'];
  var WEIGHT_OPTIONS = [[300, '细'], [400, '常规'], [500, '中等'], [600, '粗'], [700, '特粗']];
  var ALIGN_OPTIONS = [['left', '左对齐'], ['center', '居中'], ['right', '右对齐']];

  var ICONS = {
    select: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3l6.6 16.2 2.3-6.4 6.4-2.3L5 3z"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M9 9l6.5 2.8-2.7 1-1 2.7L9 9z"/></svg>',
    text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/></svg>',
    annotate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v6h6"/><path d="M4.5 15a8 8 0 1 0 1.8-8.5L4 10"/></svg>',
    export: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/></svg>',
    html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/></svg>',
    images: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 16l-4.5-4.5L8 20"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  var SHADOW_CSS = [
    ':host { all: initial; }',
    '*, *::before, *::after { box-sizing: border-box; }',
    '.pg-root { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;',
    '  font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;',
    '  color: #1D2129; text-align: left; letter-spacing: normal; }',
    '.pg-root button { font-family: inherit; }',
    '/* 高亮框 */',
    '.pg-hl { position: fixed; display: none; pointer-events: none; border: 2px solid #165DFF;',
    '  background: rgba(22,93,255,.08); border-radius: 2px; z-index: 1; }',
    '.pg-hl-hover { border-style: dashed; border-color: #4080FF; background: rgba(64,128,255,.06); }',
    '.pg-hl-extra { border-color: #4080FF; background: rgba(64,128,255,.07); }',
    '.pg-marquee { position: fixed; display: none; border: 1.5px dashed #165DFF; background: rgba(22,93,255,.08);',
    '  border-radius: 3px; pointer-events: none; z-index: 5; }',
    '.pg-hl-tag { position: absolute; left: -2px; top: -24px; padding: 1px 6px; background: #165DFF; color: #fff;',
    '  font-size: 11px; line-height: 20px; border-radius: 3px 3px 3px 0; white-space: nowrap; max-width: 320px;',
    '  overflow: hidden; text-overflow: ellipsis; }',
    '.pg-hl-hover .pg-hl-tag { background: #4080FF; }',
    '/* 标记气泡 */',
    '.pg-pins { position: fixed; inset: 0; pointer-events: none; z-index: 3; }',
    '.pg-pin { position: fixed; height: 24px; max-width: 190px; padding: 0 9px; border-radius: 999px; background: #165DFF;',
    '  color: #fff; font-size: 11px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;',
    '  box-shadow: 0 3px 10px rgba(22,93,255,.42); border: 2px solid #fff; pointer-events: auto; cursor: pointer;',
    '  user-select: none; transition: transform .12s; transform-origin: left center; }',
    '.pg-pin:hover { transform: scale(1.06); }',
    '.pg-pin-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 164px; }',
    '/* 工具条：左侧竖向胶囊（类 VisBug） */',
    '.pg-toolbar { position: fixed; left: 16px; top: 88px; pointer-events: auto; display: flex; flex-direction: column;',
    '  align-items: center; gap: 6px; padding: 10px 6px 8px; background: rgba(255,255,255,.97); border: 1px solid #E5E6EB;',
    '  border-radius: 999px; box-shadow: 0 8px 28px rgba(29,33,41,.18); z-index: 10; backdrop-filter: blur(8px);',
    '  cursor: grab; touch-action: none; }',
    '.pg-toolbar.pg-dragging { cursor: grabbing; }',
    '.pg-grip { display: flex; align-items: center; justify-content: center; gap: 2px; height: 6px; width: 100%;',
    '  flex: none; pointer-events: none; }',
    '.pg-grip i { width: 3px; height: 3px; border-radius: 50%; background: #C9CDD4; display: block; }',
    '.pg-toolbar:hover .pg-grip i { background: #86909C; }',
    '.pg-toolbar .pg-tool, .pg-toolbar .pg-btn { position: relative; width: 40px; height: 40px; padding: 0; flex: none;',
    '  border: none; background: transparent; border-radius: 50%; display: flex; align-items: center; justify-content: center;',
    '  color: #1D2129; cursor: pointer; transition: background .15s, color .15s, transform .12s; }',
    '.pg-toolbar .pg-tool svg, .pg-toolbar .pg-btn svg { width: 20px; height: 20px; display: block; pointer-events: none; }',
    '.pg-toolbar .pg-tool:hover, .pg-toolbar .pg-btn:hover { background: #F2F3F5; color: #165DFF; }',
    '.pg-toolbar .pg-tool:active, .pg-toolbar .pg-btn:active { transform: scale(.94); }',
    '.pg-toolbar .pg-tool.active { background: #165DFF; color: #fff; box-shadow: 0 4px 12px rgba(22,93,255,.38); }',
    '.pg-toolbar .pg-btn.active { background: #165DFF; color: #fff; box-shadow: 0 4px 12px rgba(22,93,255,.38); }',
    '.pg-toolbar .pg-btn.active:hover { background: #4080FF; color: #fff; }',
    '.pg-toolbar .pg-btn-primary { background: #165DFF; color: #fff; box-shadow: 0 4px 12px rgba(22,93,255,.32); }',
    '.pg-toolbar .pg-btn-primary:hover { background: #4080FF; color: #fff; }',
    '.pg-toolbar .pg-btn-primary.active { box-shadow: 0 0 0 3px rgba(22,93,255,.25), 0 4px 12px rgba(22,93,255,.32); }',
    '.pg-toolbar .pg-btn:disabled { opacity: .35; cursor: not-allowed; }',
    '.pg-toolbar .pg-btn-primary:disabled { opacity: .55; }',
    '.pg-toolbar .pg-btn:disabled:hover { background: transparent; color: #1D2129; }',
    '.pg-toolbar .pg-btn-primary:disabled:hover { background: #165DFF; color: #fff; }',
    '.pg-divider { width: 22px; height: 1px; background: #E5E6EB; margin: 1px 0; flex: none; }',
    '/* 悬停提示：显示在按钮右侧 */',
    '.pg-toolbar [data-tip]::after { content: attr(data-tip); position: absolute; left: calc(100% + 12px); top: 50%;',
    '  transform: translateY(-50%) translateX(-4px); padding: 4px 9px; border-radius: 6px; background: rgba(29,33,41,.92);',
    '  color: #fff; font-size: 11px; line-height: 1.4; white-space: nowrap; pointer-events: none; opacity: 0;',
    '  transition: opacity .12s, transform .12s; z-index: 40; }',
    '.pg-toolbar [data-tip]:hover::after { opacity: 1; transform: translateY(-50%) translateX(0); }',
    '.pg-btn { border: 1px solid transparent; background: transparent; border-radius: 7px; padding: 5px 10px;',
    '  font-size: 12px; color: #4E5969; cursor: pointer; white-space: nowrap; line-height: 18px; }',
    '.pg-btn:hover { background: #F2F3F5; color: #1D2129; }',
    '.pg-btn:disabled { opacity: .45; cursor: not-allowed; }',
    '.pg-btn:disabled:hover { background: transparent; color: #4E5969; }',
    '.pg-btn-primary { background: #165DFF; color: #fff; }',
    '.pg-btn-primary:hover { background: #4080FF; color: #fff; }',
    '.pg-status { font-size: 11px; color: #86909C; white-space: nowrap; }',
    '/* 右侧面板 */',
    '.pg-panel { position: fixed; top: 16px; right: 16px; width: 306px; max-height: calc(100vh - 32px);',
    '  background: #fff; border: 1px solid #E5E6EB; border-radius: 12px; box-shadow: 0 8px 28px rgba(29,33,41,.18);',
    '  pointer-events: auto; display: none; flex-direction: column; overflow: hidden; z-index: 9; }',
    '.pg-panel.show { display: flex; }',
    '.pg-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px;',
    '  padding: 10px 12px; border-bottom: 1px solid #F2F3F5; flex: none; }',
    '.pg-panel-title { font-size: 12px; font-weight: 600; color: #165DFF; white-space: nowrap; }',
    '.pg-panel-scroll { overflow-y: auto; padding: 12px; }',
    '.pg-sec + .pg-sec { margin-top: 14px; padding-top: 14px; border-top: 1px solid #F2F3F5; }',
    '.pg-sec-title { font-size: 12px; font-weight: 600; color: #1D2129; margin-bottom: 8px;',
    '  display: flex; justify-content: space-between; align-items: center; gap: 8px; }',
    '.pg-sec-title .pg-count { font-weight: 400; color: #86909C; font-size: 11px; }',
    '.pg-empty { font-size: 12px; color: #86909C; line-height: 1.6; background: #F7F8FA; border-radius: 8px; padding: 10px; }',
    '.pg-el-name { font-size: 12px; font-weight: 600; color: #165DFF; font-family: ui-monospace, Menlo, Consolas, monospace;',
    '  word-break: break-all; line-height: 1.4; }',
    '.pg-el-sub { margin-top: 3px; font-size: 11px; color: #4E5969; word-break: break-word; }',
    '.pg-el-sub .pg-dim { color: #86909C; margin-right: 6px; }',
    '/* 可视化样式控件（傻瓜式，无需懂 CSS） */',
    '.pg-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; }',
    '.pg-row-label { width: 54px; flex: none; font-size: 11px; color: #86909C; }',
    '.pg-row-ctrl { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
    '.pg-stepper { display: inline-flex; align-items: center; gap: 4px; background: #F7F8FA; border-radius: 6px; padding: 2px; }',
    '.pg-step-btn { width: 24px; height: 24px; border: 1px solid #E5E6EB; border-radius: 5px; background: #fff; color: #4E5969;',
    '  cursor: pointer; font-size: 14px; line-height: 1; display: inline-flex; align-items: center; justify-content: center;',
    '  padding: 0; flex: none; }',
    '.pg-step-btn:hover { border-color: #165DFF; color: #165DFF; }',
    '.pg-step-val { min-width: 44px; text-align: center; font-size: 12px; color: #1D2129; white-space: nowrap; padding: 0 2px; }',
    '.pg-seg { display: flex; flex-wrap: wrap; gap: 4px; }',
    '.pg-seg-btn { padding: 3px 8px; border: 1px solid #E5E6EB; border-radius: 6px; background: #fff; font-size: 11px;',
    '  color: #4E5969; cursor: pointer; white-space: nowrap; line-height: 16px; }',
    '.pg-seg-btn:hover { border-color: #165DFF; color: #165DFF; }',
    '.pg-seg-btn.active { background: #E8F3FF; border-color: #165DFF; color: #165DFF; font-weight: 600; }',
    '.pg-swatches { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }',
    '.pg-swatch { width: 20px; height: 20px; border-radius: 50%; border: 1px solid #C9CDD4; cursor: pointer; padding: 0; flex: none; }',
    '.pg-swatch.active { box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px #165DFF; }',
    '.pg-swatch-none { position: relative; overflow: hidden; background: #fff !important; }',
    '.pg-swatch-none::after { content: ""; position: absolute; left: 50%; top: 50%; width: 24px; height: 1.5px;',
    '  background: #F53F3F; transform: translate(-50%, -50%) rotate(-45deg); }',
    '.pg-swatch-custom { width: 28px; height: 20px; padding: 0 1px; border: 1px solid #E5E6EB; border-radius: 4px; cursor: pointer; background: #fff; }',
    '.pg-border-ctrl { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; width: 100%; }',
    '.pg-border-ctrl .pg-step-val { min-width: 30px; }',
    '.pg-border-ctrl select { height: 26px; border: 1px solid #E5E6EB; border-radius: 5px; font-size: 11px; color: #1D2129; background: #fff; outline: none; padding: 0 3px; }',
    '.pg-border-ctrl select:focus { border-color: #165DFF; }',
    '.pg-border-ctrl input[type=color] { width: 28px; height: 26px; padding: 1px; border: 1px solid #E5E6EB; border-radius: 5px; background: #fff; cursor: pointer; }',
    '.pg-range { flex: 1; min-width: 70px; accent-color: #165DFF; }',
    '.pg-range-val { width: 36px; font-size: 11px; color: #4E5969; text-align: right; flex: none; }',
    '.pg-mini { padding: 2px 6px; border: 1px solid #E5E6EB; border-radius: 5px; background: #fff; color: #4E5969;',
    '  font-size: 11px; cursor: pointer; line-height: 16px; white-space: nowrap; }',
    '.pg-mini:hover { border-color: #165DFF; color: #165DFF; }',
    '.pg-adv { margin-top: 12px; border-top: 1px solid #F2F3F5; padding-top: 8px; }',
    '.pg-adv summary { font-size: 11px; color: #4E5969; cursor: pointer; user-select: none; outline: none; }',
    '.pg-adv summary:hover { color: #165DFF; }',
    '.pg-custom { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; }',
    '.pg-custom input { height: 26px; padding: 2px 6px; border: 1px solid #E5E6EB; border-radius: 5px; font-size: 12px;',
    '  color: #1D2129; outline: none; background: #fff; }',
    '.pg-custom input:focus { border-color: #165DFF; }',
    '.pg-custom .pg-btn { border-color: #165DFF; color: #165DFF; text-align: center; }',
    '.pg-adv-hint { margin-top: 6px; font-size: 10px; color: #86909C; line-height: 1.5; }',
    '.pg-actions { display: flex; gap: 6px; margin-top: 10px; }',
    '.pg-actions .pg-btn { flex: 1; border-color: #E5E6EB; text-align: center; }',
    '.pg-actions .pg-btn-danger:hover { border-color: #F53F3F; color: #F53F3F; background: #FFF2F2; }',
    '.pg-sel-list { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; max-height: 88px; overflow-y: auto; }',
    '.pg-sel-chip { display: inline-flex; align-items: center; gap: 2px; padding: 2px 3px 2px 7px; background: #E8F3FF;',
    '  color: #165DFF; border-radius: 5px; font-size: 11px; max-width: 100%; line-height: 16px; }',
    '.pg-sel-chip-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.pg-chip-x { border: none; background: none; color: #165DFF; cursor: pointer; font-size: 13px; line-height: 1;',
    '  padding: 0 2px; }',
    '.pg-chip-x:hover { color: #F53F3F; }',
    '.pg-multi-hint { margin-top: 8px; font-size: 11px; color: #4E5969; background: #F7F8FA; border-radius: 6px;',
    '  padding: 6px 8px; line-height: 1.5; }',
    '/* 标注列表 */',
    '.pg-ann-item { display: flex; gap: 8px; padding: 8px; border: 1px solid #E5E6EB; border-radius: 8px; cursor: pointer; }',
    '.pg-ann-item + .pg-ann-item { margin-top: 6px; }',
    '.pg-ann-item:hover { border-color: #165DFF; background: #F7F9FF; }',
    '.pg-ann-badge { flex: none; width: 20px; height: 20px; border-radius: 50%; background: #165DFF; color: #fff;',
    '  font-size: 11px; font-weight: 600; display: flex; align-items: center; justify-content: center; }',
    '.pg-ann-body { flex: 1; min-width: 0; }',
    '.pg-ann-name { font-size: 12px; font-weight: 600; color: #1D2129; word-break: break-word; }',
    '.pg-ann-note { font-size: 12px; color: #4E5969; word-break: break-word; white-space: pre-wrap; margin-top: 2px; }',
    '.pg-ann-sel { margin-top: 3px; font-size: 10px; color: #86909C;',
    '  font-family: ui-monospace, Menlo, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.pg-ann-del { flex: none; border: none; background: none; color: #86909C; cursor: pointer; font-size: 15px;',
    '  padding: 0 2px; height: 20px; line-height: 18px; }',
    '.pg-ann-del:hover { color: #F53F3F; }',
    '/* 左侧工作台浮窗（图片抓取 / 静态页生成，参照设计稿样式） */',
    '.pg-workbench { position: fixed; left: 86px; top: 16px; width: 372px; max-height: calc(100vh - 32px); background: #fff;',
    '  border: 1px solid #EEF0F4; border-radius: 22px; box-shadow: 0 18px 48px rgba(29,33,41,.18); pointer-events: auto;',
    '  display: none; flex-direction: column; overflow: hidden; z-index: 8; }',
    '.pg-wb-head { display: flex; align-items: center; gap: 10px; padding: 16px 18px 12px; flex: none; }',
    '.pg-wb-logo { width: 36px; height: 36px; border-radius: 10px; background: linear-gradient(135deg, #4080FF, #165DFF);',
    '  color: #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 6px 14px rgba(22,93,255,.28); flex: none; }',
    '.pg-wb-logo svg { width: 20px; height: 20px; display: block; }',
    '.pg-wb-titles { flex: 1; min-width: 0; }',
    '.pg-wb-title { font-size: 15px; font-weight: 700; color: #1D2129; line-height: 1.3; }',
    '.pg-wb-sub { font-size: 11px; color: #86909C; margin-top: 1px; }',
    '.pg-wb-close { width: 28px; height: 28px; border: none; background: transparent; border-radius: 8px; color: #86909C;',
    '  font-size: 20px; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; line-height: 1; }',
    '.pg-wb-close:hover { background: #F2F3F5; color: #1D2129; }',
    '.pg-wb-tabs { display: flex; gap: 8px; padding: 2px 18px 12px; flex: none; }',
    '.pg-wb-tab { flex: 1; height: 38px; border-radius: 10px; border: 1px solid #E5E6EB; background: #F7F8FA; color: #4E5969;',
    '  font-size: 12.5px; font-weight: 600; cursor: pointer; transition: all .16s; font-family: inherit; }',
    '.pg-wb-tab:hover { color: #165DFF; border-color: #BFD6FF; background: #F2F7FF; }',
    '.pg-wb-tab.active { background: linear-gradient(135deg, #4080FF, #165DFF); border-color: #165DFF; color: #fff;',
    '  box-shadow: 0 6px 14px rgba(22,93,255,.28); }',
    '.pg-wb-body { overflow-y: auto; padding: 2px 18px 16px; flex: 1; }',
    '.pg-wb-sec-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 10px 0 8px; }',
    '.pg-wb-sec { font-size: 12px; color: #86909C; font-weight: 500; margin: 12px 0 8px; }',
    '.pg-wb-sec-row .pg-wb-sec { margin: 0; }',
    '/* 静态页选项卡片 */',
    '.pg-opt-card { display: flex; align-items: flex-start; gap: 10px; padding: 12px; border: 1.5px solid #E5E6EB; border-radius: 14px;',
    '  background: #fff; cursor: pointer; transition: all .16s; margin-bottom: 10px; }',
    '.pg-opt-card:hover { border-color: #BFD6FF; }',
    '.pg-opt-card.active { border-color: #165DFF; background: #F4F8FF; box-shadow: 0 0 0 3px rgba(22,93,255,.08); }',
    '.pg-opt-card input[type=radio] { display: none; }',
    '.pg-radio-dot { width: 18px; height: 18px; border-radius: 50%; border: 1.5px solid #C9CDD4; margin-top: 1px; flex: none;',
    '  position: relative; background: #fff; }',
    '.pg-opt-card.active .pg-radio-dot { border-color: #165DFF; }',
    '.pg-opt-card.active .pg-radio-dot::after { content: ""; position: absolute; inset: 3px; border-radius: 50%; background: #165DFF; }',
    '.pg-opt-title { display: block; font-size: 13px; font-weight: 600; color: #1D2129; line-height: 1.4; }',
    '.pg-opt-desc { display: block; font-size: 11px; color: #86909C; margin-top: 2px; line-height: 1.5; }',
    '/* 处理选项开关 */',
    '.pg-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; }',
    '.pg-toggle-label { font-size: 12.5px; color: #1D2129; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }',
    '.pg-code-tag { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; color: #4E5969; background: #F2F3F5;',
    '  padding: 1px 6px; border-radius: 4px; }',
    '.pg-switch { position: relative; width: 38px; height: 22px; flex: none; cursor: pointer; display: inline-block; }',
    '.pg-switch input { position: absolute; opacity: 0; width: 0; height: 0; }',
    '.pg-switch-track { position: absolute; inset: 0; border-radius: 999px; background: #E5E6EB; transition: background .16s; }',
    '.pg-switch-track::after { content: ""; position: absolute; width: 18px; height: 18px; top: 2px; left: 2px; border-radius: 50%;',
    '  background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.2); transition: transform .16s; }',
    '.pg-switch input:checked + .pg-switch-track { background: #165DFF; }',
    '.pg-switch input:checked + .pg-switch-track::after { transform: translateX(16px); }',
    '/* 页面统计卡片 */',
    '.pg-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 14px 0 12px; }',
    '.pg-stat { background: #F7F8FA; border-radius: 12px; padding: 10px 6px; text-align: center; }',
    '.pg-stat b { display: block; font-size: 16px; color: #165DFF; font-weight: 700; line-height: 1.25; }',
    '.pg-stat span { font-size: 10.5px; color: #86909C; }',
    '.pg-info-box { font-size: 11px; color: #86909C; line-height: 1.65; background: #F7F8FA; border-radius: 10px; padding: 10px 12px; margin-top: 10px; }',
    '.pg-info-box b { color: #4E5969; }',
    '/* 导出进度 */',
    '.pg-progress { margin-top: 12px; }',
    '.pg-progress-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: #4E5969; margin-bottom: 6px; }',
    '.pg-progress-meta span:last-child { color: #86909C; flex: none; }',
    '.pg-progress-bar { height: 6px; background: #E8F3FF; border-radius: 999px; overflow: hidden; }',
    '.pg-progress-inner { height: 100%; width: 0; background: linear-gradient(90deg, #4080FF, #165DFF); border-radius: 999px; transition: width .35s ease; }',
    '.pg-wb-primary { width: 100%; height: 44px; border: none; border-radius: 12px; background: linear-gradient(135deg, #4080FF, #165DFF);',
    '  color: #fff; font-size: 14px; font-weight: 700; cursor: pointer; box-shadow: 0 8px 20px rgba(22,93,255,.32); margin-top: 14px;',
    '  transition: filter .16s, opacity .16s; font-family: inherit; }',
    '.pg-wb-primary:hover { filter: brightness(1.05); }',
    '.pg-wb-primary:disabled { opacity: .62; cursor: default; box-shadow: none; }',
    '.pg-wb-secondary { height: 40px; border-radius: 12px; border: 1.5px solid #E5E6EB; background: #fff; color: #4E5969;',
    '  font-weight: 600; font-size: 12.5px; cursor: pointer; font-family: inherit; transition: all .16s; }',
    '.pg-wb-secondary:hover { border-color: #165DFF; color: #165DFF; }',
    '.pg-wb-secondary:disabled { opacity: .45; cursor: not-allowed; }',
    '.pg-wb-foot { display: flex; gap: 8px; margin-top: 14px; }',
    '.pg-wb-foot .pg-wb-primary { margin-top: 0; flex: 1.5; }',
    '.pg-wb-foot .pg-wb-secondary { flex: 1; }',
    '.pg-wb-zip { margin-top: 10px; font-size: 11px; color: #86909C; line-height: 1.5; word-break: break-word; }',
    '/* 图片格式页签 / 卡片 */',
    '.pg-img-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }',
    '.pg-img-tab { border: 1px solid #E5E6EB; background: #F7F8FA; color: #4E5969; border-radius: 999px; padding: 4px 10px;',
    '  font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; line-height: 16px; font-family: inherit; transition: all .15s; }',
    '.pg-img-tab span { font-size: 10px; color: #86909C; }',
    '.pg-img-tab:hover { border-color: #165DFF; color: #165DFF; }',
    '.pg-img-tab.active { background: linear-gradient(135deg, #4080FF, #165DFF); border-color: #165DFF; color: #fff; font-weight: 600; box-shadow: 0 4px 10px rgba(22,93,255,.25); }',
    '.pg-img-tab.active span { color: rgba(255,255,255,.86); }',
    '.pg-img-bar { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; flex-wrap: wrap; }',
    '.pg-img-summary { margin-left: auto; font-size: 11px; color: #86909C; white-space: nowrap; }',
    '.pg-img-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; align-items: start; }',
    '.pg-img-card { position: relative; border: 1px solid #E5E6EB; border-radius: 12px; overflow: hidden; background: #F7F8FA;',
    '  cursor: pointer; transition: border-color .15s, box-shadow .15s; }',
    '.pg-img-card:hover { border-color: #4080FF; }',
    '.pg-img-card.selected { border-color: #165DFF; box-shadow: 0 0 0 2px rgba(22,93,255,.25); }',
    '.pg-img-thumb { height: 84px; display: flex; align-items: center; justify-content: center; background: #fff; position: relative; }',
    '.pg-img-thumb-img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }',
    '.pg-img-broken { display: none; font-size: 11px; color: #86909C; }',
    '.pg-img-card .pg-img-check { position: absolute; top: 6px; left: 6px; width: 18px; height: 18px; border-radius: 50%;',
    '  background: rgba(29,33,41,.35); color: #fff; font-size: 11px; display: flex; align-items: center; justify-content: center; line-height: 1; }',
    '.pg-img-card.selected .pg-img-check { background: #165DFF; box-shadow: 0 2px 6px rgba(22,93,255,.4); }',
    '.pg-img-meta { padding: 5px 7px; background: #fff; font-size: 10px; color: #86909C; white-space: nowrap; overflow: hidden;',
    '  text-overflow: ellipsis; border-top: 1px solid #F2F3F5; }',
    '.pg-img-empty { padding: 26px 8px; text-align: center; color: #86909C; font-size: 12px; }',
    '/* 标记输入框 */',
    '.pg-composer-slot { position: fixed; inset: 0; pointer-events: none; z-index: 20; }',
    '.pg-composer { position: fixed; width: 284px; padding: 10px; background: #fff; border: 1px solid #E5E6EB;',
    '  border-radius: 10px; box-shadow: 0 8px 28px rgba(29,33,41,.22); pointer-events: auto; }',
    '.pg-composer-head { font-size: 11px; color: #86909C; margin-bottom: 6px; overflow: hidden;',
    '  text-overflow: ellipsis; white-space: nowrap; }',
    '.pg-composer-name { width: 100%; height: 30px; margin-bottom: 6px; padding: 4px 8px; border: 1px solid #E5E6EB;',
    '  border-radius: 6px; font-size: 12px; font-family: inherit; color: #1D2129; outline: none; display: block; }',
    '.pg-composer-name:focus { border-color: #165DFF; }',
    '.pg-composer textarea { width: 100%; min-height: 70px; resize: vertical; border: 1px solid #E5E6EB; border-radius: 6px;',
    '  padding: 6px 8px; font: 12px/1.5 inherit; font-family: inherit; color: #1D2129; outline: none; display: block; }',
    '.pg-composer textarea:focus { border-color: #165DFF; }',
    '.pg-composer-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 8px; }',
    '.pg-composer-actions button { padding: 4px 10px; border-radius: 6px; font-size: 12px; border: 1px solid #E5E6EB;',
    '  background: #fff; cursor: pointer; color: #4E5969; }',
    '.pg-composer-actions button:hover { border-color: #C9CDD4; color: #1D2129; }',
    '.pg-composer-actions .pg-ok { background: #165DFF; border-color: #165DFF; color: #fff; }',
    '.pg-composer-actions .pg-ok:hover { background: #4080FF; border-color: #4080FF; color: #fff; }',
    '/* 提示条 */',
    '.pg-toast { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%) translateY(8px);',
    '  background: rgba(29,33,41,.92); color: #fff; padding: 7px 14px; border-radius: 8px; font-size: 12px;',
    '  opacity: 0; transition: opacity .2s, transform .2s; pointer-events: none; max-width: 70vw; text-align: center;',
    '  z-index: 30; }',
    '.pg-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }'
  ].join('\n');

  var state = {
    active: false,
    tool: 'select', // select | box | text | annotate | move
    selection: [],
    selected: null,
    hover: null,
    annotations: [],
    changes: [],
    history: [],
    nextAnnId: 1,
    changeSeq: 0,
    editingText: null,
    composing: null,
    moveDrag: null,
    boxDrag: null,
    toolbarDrag: null,
    workbench: { open: false, tab: 'images' },
    imagePanel: { loading: false, busy: false, loaded: false, images: [], selected: new Set(), tab: 'ALL' },
    htmlPanel: { status: '', stats: null, progress: null },
    moveJustEnded: false,
    boxJustEnded: false,
    exporting: false,
    config: { options: { mode: 'inline', removeScripts: true, removeIframes: true, inlineJs: false } }
  };

  var changeIndex = new Map();   // el -> { prop -> changeEntry }
  var moveIndex = new Map();     // el -> changeEntry
  var moveOffsets = new WeakMap(); // el -> { dx, dy, origInline, origPriority, origComputed }
  var annotatedEls = new Set();
  var overlayRaf = 0;
  var toastTimer = 0;

  var host = null;
  var shadow = null;
  var ui = {};
  var listenersBound = false;

  // ==================== 基础工具 ====================

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function truncate(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function cssEsc(s) {
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(s);
    return String(s).replace(/([^\w-])/g, '\\$1');
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) {
      var idSel = '#' + cssEsc(el.id);
      try { if (document.querySelectorAll(idSel).length === 1) return idSel; } catch (e) { /* ignore */ }
    }
    var parts = [];
    var cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur.id) {
        var s = '#' + cssEsc(cur.id);
        try {
          if (document.querySelectorAll(s).length === 1) { parts.unshift(s); break; }
        } catch (e) { /* ignore */ }
      }
      var tag = cur.tagName.toLowerCase();
      var parent = cur.parentElement;
      if (!parent) { parts.unshift(tag); break; }
      var idx = 1;
      var sib = cur;
      while ((sib = sib.previousElementSibling)) {
        if (sib.tagName === cur.tagName) idx++;
      }
      parts.unshift(tag + ':nth-of-type(' + idx + ')');
      cur = parent;
    }
    if (cur === document.documentElement) parts.unshift('html');
    return parts.join(' > ');
  }

  function describeElement(el) {
    if (!el || el.nodeType !== 1) return null;
    var rect = el.getBoundingClientRect();
    var cls = typeof el.className === 'string' ? el.className.trim() : '';
    var text = '';
    try { text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); } catch (e) { text = ''; }
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      classes: cls,
      selector: cssPath(el),
      text: truncate(text, 120),
      rect: {
        x: Math.round(rect.left + window.scrollX),
        y: Math.round(rect.top + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      }
    };
  }

  function shortDesc(el) {
    if (!el || el.nodeType !== 1) return '';
    var rect = el.getBoundingClientRect();
    var name = el.tagName.toLowerCase();
    if (el.id) name += '#' + el.id;
    else if (typeof el.className === 'string' && el.className.trim()) {
      name += '.' + el.className.trim().split(/\s+/)[0];
    }
    return name + ' · ' + Math.round(rect.width) + '×' + Math.round(rect.height);
  }

  function colorToHex(v) {
    if (!v) return '#000000';
    v = String(v).trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    if (/^#[0-9a-f]{3}$/.test(v)) return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(v);
    if (!m) return '#000000';
    function h(n) {
      n = Math.max(0, Math.min(255, parseInt(n, 10)));
      return ('0' + n.toString(16)).slice(-2);
    }
    return '#' + h(m[1]) + h(m[2]) + h(m[3]);
  }

  function isUiEvent(e) {
    var path = e.composedPath ? e.composedPath() : [e.target];
    for (var i = 0; i < path.length; i++) {
      var n = path[i];
      if (n && n.nodeType === 1 && n.hasAttribute && n.hasAttribute('data-pg-ui')) return true;
    }
    return false;
  }

  function pickTarget(node) {
    if (!node) return null;
    if (node.nodeType !== 1) node = node.parentElement;
    if (!node) return null;
    if (node.closest && node.closest('[data-pg-ui]')) return null;
    return node;
  }

  function sendMsg(msg) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.runtime.sendMessage(msg, function (res) {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          resolve(res);
        });
      } catch (e) { reject(e); }
    });
  }

  // ==================== UI 构建 ====================

  function buildUi() {
    if (host) return;
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-pg-ui', 'true');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<style>' + SHADOW_CSS + '</style>' +
      '<div class="pg-root">' +
        '<div class="pg-hl pg-hl-hover"><span class="pg-hl-tag"></span></div>' +
        '<div class="pg-hl pg-hl-sel"><span class="pg-hl-tag"></span></div>' +
        '<div class="pg-extra-hls"></div>' +
        '<div class="pg-marquee"></div>' +
        '<div class="pg-pins"></div>' +
        '<div class="pg-toolbar" role="toolbar" aria-label="拾页标注工具条">' +
          '<div class="pg-grip"><i></i><i></i><i></i></div>' +
          '<button class="pg-tool" data-action="tool" data-tool="select" data-tip="选择 / 编辑 (V)" aria-label="选择">' + ICONS.select + '</button>' +
          '<button class="pg-tool" data-action="tool" data-tool="box" data-tip="框选多个元素 / Shift 拖拽 (B)" aria-label="框选多个">' + ICONS.box + '</button>' +
          '<button class="pg-tool" data-action="tool" data-tool="text" data-tip="编辑文字 (T)" aria-label="编辑文字">' + ICONS.text + '</button>' +
          '<button class="pg-tool" data-action="tool" data-tool="annotate" data-tip="添加标记 / 给 AI 提示词 (A)" aria-label="添加标记">' + ICONS.annotate + '</button>' +
          '<button class="pg-tool" data-action="tool" data-tool="move" data-tip="拖拽移动，不改布局 (M)" aria-label="移动">' + ICONS.move + '</button>' +
          '<span class="pg-divider"></span>' +
          '<button class="pg-btn" data-action="open-images" data-tip="图片抓取（按格式分类）" aria-label="图片抓取">' + ICONS.images + '</button>' +
          '<button class="pg-btn" data-action="undo" data-tip="撤销 (Ctrl/Cmd+Z)" aria-label="撤销">' + ICONS.undo + '</button>' +
          '<button class="pg-btn" data-action="reset" data-tip="重置全部修改与标记" aria-label="重置">' + ICONS.reset + '</button>' +
          '<span class="pg-divider"></span>' +
          '<button class="pg-btn pg-btn-primary" data-action="export" data-tip="静态页 / 生成 HTML" aria-label="静态页 / 生成 HTML">' + ICONS.export + '</button>' +
          '<span class="pg-divider"></span>' +
          '<button class="pg-btn" data-action="close" data-tip="关闭编辑器" aria-label="关闭">' + ICONS.close + '</button>' +
        '</div>' +
        '<div class="pg-panel" data-role="panel">' +
          '<div class="pg-panel-head">' +
            '<span class="pg-panel-title">拾页·标注</span>' +
            '<span class="pg-status" data-role="status">标注 0 · 修改 0</span>' +
          '</div>' +
          '<div class="pg-panel-scroll">' +
            '<section class="pg-sec" data-role="sel-sec"></section>' +
            '<section class="pg-sec" data-role="ann-sec"></section>' +
          '</div>' +
        '</div>' +
        '<div class="pg-workbench" data-role="workbench"></div>' +
        '<div class="pg-composer-slot"></div>' +
        '<div class="pg-toast"></div>' +
      '</div>';

    ui.root = shadow.querySelector('.pg-root');
    ui.hoverBox = shadow.querySelector('.pg-hl-hover');
    ui.hoverTag = ui.hoverBox.querySelector('.pg-hl-tag');
    ui.selBox = shadow.querySelector('.pg-hl-sel');
    ui.selTag = ui.selBox.querySelector('.pg-hl-tag');
    ui.extraHls = shadow.querySelector('.pg-extra-hls');
    ui.marquee = shadow.querySelector('.pg-marquee');
    ui.pins = shadow.querySelector('.pg-pins');
    ui.toolbar = shadow.querySelector('.pg-toolbar');
    ui.status = shadow.querySelector('[data-role="status"]');
    ui.panel = shadow.querySelector('[data-role="panel"]');
    ui.selSec = shadow.querySelector('[data-role="sel-sec"]');
    ui.annSec = shadow.querySelector('[data-role="ann-sec"]');
    ui.composerSlot = shadow.querySelector('.pg-composer-slot');
    ui.toast = shadow.querySelector('.pg-toast');
    ui.exportBtn = shadow.querySelector('[data-action="export"]');
    ui.undoBtn = shadow.querySelector('[data-action="undo"]');
    ui.imagesBtn = shadow.querySelector('[data-action="open-images"]');
    ui.workbench = shadow.querySelector('[data-role="workbench"]');
    ui.tools = Array.prototype.slice.call(shadow.querySelectorAll('.pg-tool'));

    shadow.addEventListener('click', onShadowClick);
    shadow.addEventListener('change', onShadowChange);
    shadow.addEventListener('input', onShadowInput);
    shadow.addEventListener('keydown', onShadowKeydown);
    shadow.addEventListener('mousedown', onShadowMousedown);
    shadow.addEventListener('error', onShadowImageError, true);

    document.documentElement.appendChild(host);
  }

  function onShadowClick(e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) return;
    var action = t.getAttribute('data-action');
    e.preventDefault();
    e.stopPropagation();
    switch (action) {
      case 'tool': setTool(t.getAttribute('data-tool')); break;
      case 'undo': undo(); break;
      case 'reset': resetAll(); break;
      case 'export': toggleHtmlPanel(); break;
      case 'html-close':
      case 'img-close':
      case 'wb-close':
        closeWorkbench();
        break;
      case 'wb-tab': switchWorkbenchTab(t.getAttribute('data-tab')); break;
      case 'html-export': doExport(); break;
      case 'close': closeEditor(); break;
      case 'compose-ok': confirmComposer(); break;
      case 'compose-cancel': cancelComposer(); break;
      case 'focus-ann': focusAnnotation(parseInt(t.getAttribute('data-id'), 10)); break;
      case 'del-ann': deleteAnnotation(parseInt(t.getAttribute('data-id'), 10)); break;
      case 'remove-el': removeSelected(); break;
      case 'edit-text': if (state.selected) startTextEdit(state.selected); break;
      case 'deselect': selectEl(null); break;
      case 'seg':
      case 'swatch':
      case 'reset-prop':
      case 'set-style': {
        var prop = t.dataset.prop;
        var val = action === 'reset-prop' ? '' : (t.dataset.value || '');
        applyStyleToSelection(prop, val);
        renderSelectedSection();
        break;
      }
      case 'step': applyStep(t); break;
      case 'spacing': applySpacing(t); break;
      case 'toggle-style': toggleStyle(t); break;
      case 'border-step': stepBorder(t); break;
      case 'custom-apply': applyCustomCss(); break;
      case 'drop-sel': {
        var idx = parseInt(t.getAttribute('data-idx'), 10);
        var arr = selEls();
        if (idx >= 0 && idx < arr.length) {
          arr.splice(idx, 1);
          setSelection(arr);
        }
        break;
      }
      case 'open-images': toggleImagesPanel(); break;
      case 'img-rescan': scanImages(); break;
      case 'img-tab':
        state.imagePanel.tab = t.getAttribute('data-tab') || 'ALL';
        renderWorkbench();
        break;
      case 'img-toggle': toggleImageCard(t); break;
      case 'img-select-all': selectImagesInTab(true); break;
      case 'img-select-none': selectImagesInTab(false); break;
      case 'img-download': downloadSelectedImages(); break;
      case 'img-copy': copySelectedImageUrls(); break;
    }
  }

  function onShadowMousedown(e) {
    if (e.button !== 0) return;
    if (!ui.toolbar || !ui.toolbar.contains(e.target)) return;
    if (e.target.closest && e.target.closest('button')) return;
    var r = ui.toolbar.getBoundingClientRect();
    state.toolbarDrag = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: r.left,
      origTop: r.top,
      width: r.width,
      height: r.height
    };
    ui.toolbar.classList.add('pg-dragging');
    e.preventDefault();
    e.stopPropagation();
  }

  function updateToolbarDrag(e) {
    var d = state.toolbarDrag;
    if (!d) return;
    var left = d.origLeft + (e.clientX - d.startX);
    var top = d.origTop + (e.clientY - d.startY);
    left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - d.width - 8));
    top = Math.min(Math.max(8, top), Math.max(8, window.innerHeight - d.height - 8));
    ui.toolbar.style.left = left + 'px';
    ui.toolbar.style.top = top + 'px';
  }

  function endToolbarDrag() {
    if (!state.toolbarDrag) return;
    state.toolbarDrag = null;
    if (ui.toolbar) ui.toolbar.classList.remove('pg-dragging');
  }

  function onShadowChange(e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.htmlOpt) {
      var key = t.dataset.htmlOpt;
      if (key === 'removeScripts' || key === 'removeIframes' || key === 'inlineJs') {
        state.config.options[key] = !!t.checked;
        saveOptions();
      }
      return;
    }
    if (t && t.name === 'pg-mode') {
      state.config.options.mode = t.value === 'assets' ? 'assets' : 'inline';
      saveOptions();
      renderWorkbench();
      return;
    }
    if (!t || !t.dataset || !selEls().length) return;
    if (t.dataset.visual === 'border-style') {
      applyBorderToSelection({ style: t.value });
      renderSelectedSection();
      return;
    }
    if (t.dataset.visual === 'border-color') {
      renderSelectedSection();
      return;
    }
    if (t.type === 'color') {
      renderSelectedSection();
      return;
    }
    if (t.type === 'range') return;
    if (t.dataset.prop) {
      applyStyleToSelection(t.dataset.prop, String(t.value == null ? '' : t.value).trim());
      renderSelectedSection();
    }
  }

  function onShadowInput(e) {
    var t = e.target;
    if (!t || !t.dataset || !selEls().length) return;
    if (t.type === 'color') {
      if (t.dataset.visual === 'border-color') {
        applyBorderToSelection({ color: t.value });
        return;
      }
      if (t.dataset.prop) applyStyleToSelection(t.dataset.prop, t.value);
      return;
    }
    if (t.type === 'range' && t.dataset.visual === 'opacity') {
      applyStyleToSelection('opacity', t.value);
      var val = ui.selSec && ui.selSec.querySelector('[data-role="opacity-val"]');
      if (val) val.textContent = Math.round(parseFloat(t.value) * 100) + '%';
    }
  }

  function onShadowKeydown(e) {
    var t = e.target;
    if (!t) return;
    if (t.classList && t.classList.contains('pg-composer-name')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelComposer();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var ta0 = ui.composerSlot.querySelector('.pg-composer-input');
        if (ta0) ta0.focus();
      }
      return;
    }
    if (t.classList && t.classList.contains('pg-composer-input')) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelComposer(); }
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); confirmComposer(); }
      return;
    }
    if (t.classList && (t.classList.contains('pg-custom-prop') || t.classList.contains('pg-custom-val')) && e.key === 'Enter') {
      e.preventDefault();
      applyCustomCss();
    }
  }

  function onShadowImageError(e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('pg-img-thumb-img')) {
      t.style.display = 'none';
      var ph = t.parentNode && t.parentNode.querySelector('.pg-img-broken');
      if (ph) ph.style.display = 'block';
    }
  }

  // ==================== 图片抓取面板（整合在编辑器工具条） ====================

  function imgFormatLabel(img) {
    var ext = String((img && img.ext) || '').toLowerCase();
    if (!ext && img && img.mime) ext = String(img.mime).split('/')[1] || '';
    if (ext === 'jpeg') ext = 'jpg';
    if (ext === 'svg+xml') ext = 'svg';
    if (!ext) return '其他';
    return ext.toUpperCase();
  }

  function formatCounts(images) {
    var map = {};
    images.forEach(function (img) {
      var f = imgFormatLabel(img);
      map[f] = (map[f] || 0) + 1;
    });
    var order = ['PNG', 'JPG', 'WEBP', 'SVG', 'GIF', 'AVIF', 'ICO', 'BMP'];
    var keys = Object.keys(map).sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });
    var out = [['ALL', images.length]];
    keys.forEach(function (k) { out.push([k, map[k]]); });
    return out;
  }

  function currentTabImages() {
    var p = state.imagePanel;
    if (p.tab === 'ALL') return p.images;
    return p.images.filter(function (img) { return imgFormatLabel(img) === p.tab; });
  }

  function updateImgSummary() {
    var p = state.imagePanel;
    if (!state.workbench.open || state.workbench.tab !== 'images' || !ui.workbench) return;
    var el = ui.workbench.querySelector('[data-role="img-summary"]');
    if (el) {
      el.textContent = '共 ' + p.images.length + ' 张 / 当前 ' + currentTabImages().length +
        ' / 已选 ' + p.selected.size;
    }
    var btn = ui.workbench.querySelector('[data-action="img-download"]');
    if (btn) btn.disabled = p.selected.size === 0 || p.busy;
    var copyBtn = ui.workbench.querySelector('[data-action="img-copy"]');
    if (copyBtn) copyBtn.disabled = p.selected.size === 0;
  }

  function buildImagesHtml() {
    var p = state.imagePanel;
    var headRow = '<div class="pg-wb-sec-row"><span class="pg-wb-sec">文件格式</span>' +
      '<button type="button" class="pg-mini" data-action="img-rescan">重新扫描</button></div>';
    if (p.loading) {
      return headRow + '<div class="pg-img-empty">正在扫描页面图片…</div>';
    }
    var images = p.images;
    var formats = formatCounts(images);
    if (p.tab !== 'ALL' && !formats.some(function (f) { return f[0] === p.tab; })) p.tab = 'ALL';
    var list = currentTabImages();

    var tabsHtml = formats.map(function (f) {
      var key = f[0];
      return '<button type="button" class="pg-img-tab' + (p.tab === key ? ' active' : '') +
        '" data-action="img-tab" data-tab="' + esc(key) + '">' +
        esc(key === 'ALL' ? '全部' : key) + '<span>' + f[1] + '</span></button>';
    }).join('');

    var cardsHtml = list.map(function (img) {
      var sel = p.selected.has(img.url);
      var dim = img.width && img.height ? (img.width + '×' + img.height) : imgFormatLabel(img);
      return '<div class="pg-img-card' + (sel ? ' selected' : '') + '" data-action="img-toggle" data-url="' +
          esc(img.url) + '" title="' + esc(img.url) + '">' +
        '<div class="pg-img-thumb">' +
          '<img class="pg-img-thumb-img" src="' + esc(img.url) + '" alt="" loading="lazy">' +
          '<span class="pg-img-broken">无法预览</span>' +
        '</div>' +
        '<span class="pg-img-check">' + (sel ? '✓' : '') + '</span>' +
        '<div class="pg-img-meta">' + esc(dim) + '</div>' +
      '</div>';
    }).join('');

    return headRow +
      (images.length ? '<div class="pg-img-tabs">' + tabsHtml + '</div>'
        : '<div class="pg-img-empty">未找到图片</div>') +
      '<div class="pg-img-bar">' +
        '<button type="button" class="pg-mini" data-action="img-select-all">全选当前</button>' +
        '<button type="button" class="pg-mini" data-action="img-select-none">取消当前</button>' +
        '<span class="pg-img-summary" data-role="img-summary"></span>' +
      '</div>' +
      (images.length && list.length ? '<div class="pg-img-grid">' + cardsHtml + '</div>'
        : (images.length ? '<div class="pg-img-empty">当前格式下没有图片</div>' : '')) +
      '<div class="pg-wb-foot">' +
        '<button type="button" class="pg-wb-primary" data-action="img-download"' +
          (p.busy ? ' disabled' : '') + '>' + (p.busy ? '下载中…' : '下载选中图片 (ZIP)') + '</button>' +
        '<button type="button" class="pg-wb-secondary" data-action="img-copy">复制 URL 列表</button>' +
      '</div>' +
      '<div class="pg-info-box"><b>本地处理：</b>图片通过扩展直接下载，不经过任何服务器；按扩展名 / MIME 自动分格式页签，下载失败的项目会在静态页中保留原始 URL。</div>';
  }

  function computePageStats() {
    var images = 0, styles = 0, fonts = 0;
    try {
      if (window.__PageCapture && typeof window.__PageCapture.collectImages === 'function') {
        var res = window.__PageCapture.collectImages();
        images = res && res.images ? res.images.length : 0;
      } else {
        images = document.images.length;
      }
    } catch (e) { images = document.images.length; }
    try { styles = document.styleSheets.length; } catch (e) { styles = 0; }
    try {
      if (document.fonts && typeof document.fonts.size === 'number') {
        fonts = document.fonts.size;
      } else {
        var faces = 0;
        for (var i = 0; i < document.styleSheets.length; i++) {
          try {
            var rules = document.styleSheets[i].cssRules || [];
            for (var j = 0; j < rules.length; j++) {
              if (rules[j].constructor && rules[j].constructor.name === 'CSSFontFaceRule') faces++;
            }
          } catch (e2) { /* ignore */ }
        }
        fonts = faces;
      }
    } catch (e) { fonts = 0; }
    return { images: images, styles: styles, fonts: fonts };
  }

  function toggleRowHtml(key, labelHtml, checked) {
    return '<div class="pg-toggle-row"><span class="pg-toggle-label">' + labelHtml + '</span>' +
      '<label class="pg-switch"><input type="checkbox" data-html-opt="' + key + '"' + opt(checked) + '>' +
      '<span class="pg-switch-track"></span></label></div>';
  }

  function buildHtmlHtml() {
    var o = state.config.options;
    var st = state.htmlPanel.stats || { images: 0, styles: 0, fonts: 0 };
    var pr = state.htmlPanel.progress;
    var modeInline = o.mode !== 'assets';
    var html =
      '<div class="pg-wb-sec">输出方式</div>' +
      '<label class="pg-opt-card' + (modeInline ? ' active' : '') + '">' +
        '<input type="radio" name="pg-mode" value="inline"' + (modeInline ? ' checked' : '') + '>' +
        '<span class="pg-radio-dot"></span>' +
        '<span><span class="pg-opt-title">单文件</span>' +
        '<span class="pg-opt-desc">资源内联为 data URI，一个文件即可离线打开</span></span>' +
      '</label>' +
      '<label class="pg-opt-card' + (!modeInline ? ' active' : '') + '">' +
        '<input type="radio" name="pg-mode" value="assets"' + (!modeInline ? ' checked' : '') + '>' +
        '<span class="pg-radio-dot"></span>' +
        '<span><span class="pg-opt-title">本地化资源</span>' +
        '<span class="pg-opt-desc">输出 assets 目录，体积更小、可替换</span></span>' +
      '</label>' +
      '<div class="pg-wb-sec">处理选项</div>' +
      toggleRowHtml('removeScripts', '移除 <span class="pg-code-tag">&lt;script&gt;</span> 标签', o.removeScripts !== false) +
      toggleRowHtml('removeIframes', '移除 <span class="pg-code-tag">&lt;iframe&gt;</span> 标签', o.removeIframes !== false) +
      toggleRowHtml('inlineJs', '下载并内联外部 JS', o.inlineJs === true) +
      '<div class="pg-stats">' +
        '<div class="pg-stat"><b>' + st.images + '</b><span>图片</span></div>' +
        '<div class="pg-stat"><b>' + st.styles + '</b><span>样式表</span></div>' +
        '<div class="pg-stat"><b>' + st.fonts + '</b><span>字体</span></div>' +
      '</div>' +
      '<div class="pg-info-box"><b>本地处理：</b>资源通过扩展直接下载，不经过任何服务器；下载失败的项目会保留原始 URL。导出包含 index.html（含修改与 <code>data-pg-annotation</code> 标记）+ annotations.json + ANNOTATIONS.md' +
        (modeInline ? '。' : '，另含 assets/ 目录。') + '</div>' +
      (pr ? '<div class="pg-progress">' +
        '<div class="pg-progress-meta"><span data-role="export-progress-text">' + esc(pr.text || '') + '</span>' +
        '<span data-role="export-progress-percent">' + Math.round(pr.percent || 0) + '%</span></div>' +
        '<div class="pg-progress-bar"><div class="pg-progress-inner" style="width:' + Math.max(0, Math.min(100, pr.percent || 0)) + '%"></div></div>' +
      '</div>' : '') +
      '<button type="button" class="pg-wb-primary" data-action="html-export"' + (state.exporting ? ' disabled' : '') + '>' +
        (state.exporting ? '正在生成…' : '生成静态页并下载 ZIP') + '</button>' +
      '<div class="pg-wb-zip" data-role="html-status">' +
        esc(state.htmlPanel.status || ('ZIP 名称：' + truncate(document.title || 'page', 40) + '-design.zip')) +
      '</div>';
    return html;
  }

  function renderWorkbench() {
    if (!ui.workbench) return;
    var wb = state.workbench;
    if (!wb.open) {
      ui.workbench.style.display = 'none';
      ui.workbench.innerHTML = '';
      if (ui.imagesBtn) ui.imagesBtn.classList.remove('active');
      if (ui.exportBtn) ui.exportBtn.classList.remove('active');
      return;
    }
    ui.workbench.style.display = 'flex';
    if (ui.imagesBtn) ui.imagesBtn.classList.toggle('active', wb.tab === 'images');
    if (ui.exportBtn) ui.exportBtn.classList.toggle('active', wb.tab === 'html');
    var body = wb.tab === 'images' ? buildImagesHtml() : buildHtmlHtml();
    ui.workbench.innerHTML =
      '<div class="pg-wb-head">' +
        '<span class="pg-wb-logo">' + ICONS.images + '</span>' +
        '<div class="pg-wb-titles"><div class="pg-wb-title">拾页 PageGlean</div>' +
          '<div class="pg-wb-sub">视觉灵感 · 收集中</div></div>' +
        '<button type="button" class="pg-wb-close" data-action="wb-close" title="关闭">×</button>' +
      '</div>' +
      '<div class="pg-wb-tabs">' +
        '<button type="button" class="pg-wb-tab' + (wb.tab === 'images' ? ' active' : '') +
          '" data-action="wb-tab" data-tab="images">图片抓取</button>' +
        '<button type="button" class="pg-wb-tab' + (wb.tab === 'html' ? ' active' : '') +
          '" data-action="wb-tab" data-tab="html">静态页生成</button>' +
      '</div>' +
      '<div class="pg-wb-body">' + body + '</div>';
    if (wb.tab === 'images') updateImgSummary();
  }

  function closeWorkbench() {
    if (!state.workbench.open) return false;
    state.workbench.open = false;
    if (!state.exporting) {
      state.htmlPanel.status = '';
      state.htmlPanel.progress = null;
    }
    renderWorkbench();
    return true;
  }

  function closeFlyouts() {
    return closeWorkbench();
  }

  function openWorkbench(tab, forceScan) {
    var wb = state.workbench;
    wb.open = true;
    wb.tab = tab === 'html' ? 'html' : 'images';
    if (wb.tab === 'images') {
      if (forceScan || !state.imagePanel.loaded) scanImages();
      else renderWorkbench();
    } else {
      if (!state.exporting) {
        state.htmlPanel.status = '';
        state.htmlPanel.progress = null;
      }
      state.htmlPanel.stats = computePageStats();
      renderWorkbench();
    }
  }

  function toggleImagesPanel() {
    var wb = state.workbench;
    if (wb.open && wb.tab === 'images') {
      closeWorkbench();
      return;
    }
    openWorkbench('images', true);
  }

  function toggleHtmlPanel() {
    var wb = state.workbench;
    if (wb.open && wb.tab === 'html') {
      closeWorkbench();
      return;
    }
    openWorkbench('html', false);
  }

  function switchWorkbenchTab(tab) {
    var wb = state.workbench;
    if (!wb.open) return;
    tab = tab === 'html' ? 'html' : 'images';
    if (wb.tab === tab) return;
    wb.tab = tab;
    if (tab === 'images') {
      if (!state.imagePanel.loaded) scanImages();
      else renderWorkbench();
    } else {
      if (!state.exporting) {
        state.htmlPanel.status = '';
        state.htmlPanel.progress = null;
      }
      state.htmlPanel.stats = computePageStats();
      renderWorkbench();
    }
  }

  function scanImages() {
    var p = state.imagePanel;
    p.loading = true;
    p.busy = false;
    p.loaded = false;
    renderWorkbench();
    setTimeout(function () {
      try {
        if (!window.__PageCapture || typeof window.__PageCapture.collectImages !== 'function') {
          throw new Error('采集器未就绪，请从左下角扩展图标重新启动编辑器');
        }
        var res = window.__PageCapture.collectImages();
        p.images = (res && res.images) || [];
        p.selected = new Set(p.images.map(function (i) { return i.url; }));
        p.tab = 'ALL';
      } catch (e) {
        p.images = [];
        p.selected = new Set();
        toast('图片扫描失败：' + ((e && e.message) || e), 3200);
      }
      p.loading = false;
      p.loaded = true;
      renderWorkbench();
      if (p.images.length) toast('已扫描到 ' + p.images.length + ' 张图片，按格式分类显示');
    }, 20);
  }

  function toggleImageCard(card) {
    if (!card) return;
    var url = card.getAttribute('data-url');
    if (!url) return;
    var p = state.imagePanel;
    if (p.selected.has(url)) p.selected.delete(url);
    else p.selected.add(url);
    var sel = p.selected.has(url);
    card.classList.toggle('selected', sel);
    var chk = card.querySelector('.pg-img-check');
    if (chk) chk.textContent = sel ? '✓' : '';
    updateImgSummary();
  }

  function selectImagesInTab(select) {
    var p = state.imagePanel;
    currentTabImages().forEach(function (img) {
      if (select) p.selected.add(img.url);
      else p.selected.delete(img.url);
    });
    renderWorkbench();
  }

  async function downloadSelectedImages() {
    var p = state.imagePanel;
    if (p.busy) return;
    var chosen = p.images.filter(function (img) { return p.selected.has(img.url); });
    if (!chosen.length) { toast('请先选择要下载的图片'); return; }
    p.busy = true;
    renderWorkbench();
    toast('正在打包下载 ' + chosen.length + ' 张图片…', 4000);
    try {
      var res = await sendMsg({
        target: 'background',
        type: 'downloadImages',
        payload: {
          images: chosen,
          tabTitle: document.title || '',
          tabUrl: location.href
        }
      });
      if (res && res.ok && res.data && res.data.ok) {
        toast('已下载 ' + res.data.fileCount + ' 张图片（ZIP）');
      } else {
        var err = (res && res.error) || (res && res.data && res.data.error) || '未知错误';
        toast('下载失败：' + err, 4000);
      }
    } catch (e) {
      toast('下载失败：' + ((e && e.message) || e), 4000);
    } finally {
      p.busy = false;
      if (state.workbench.open) renderWorkbench();
    }
  }

  function copySelectedImageUrls() {
    var p = state.imagePanel;
    var urls = p.images.filter(function (img) { return p.selected.has(img.url); }).map(function (img) { return img.url; });
    if (!urls.length) { toast('请先选择要复制的图片'); return; }
    var text = urls.join('\n');
    function fallbackCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        if (ok) toast('已复制 ' + urls.length + ' 个 URL');
        else toast('复制失败，请检查页面权限', 3200);
      } catch (e) {
        toast('复制失败', 3200);
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('已复制 ' + urls.length + ' 个 URL');
      }, fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function opt(checked) {
    return checked ? ' checked' : '';
  }

  function syncOptionsFromPanel() {
    if (!ui.workbench || !state.workbench.open || state.workbench.tab !== 'html') return;
    var modeInput = ui.workbench.querySelector('input[name="pg-mode"]:checked');
    if (modeInput) state.config.options.mode = modeInput.value === 'assets' ? 'assets' : 'inline';
    ['removeScripts', 'removeIframes', 'inlineJs'].forEach(function (key) {
      var cb = ui.workbench.querySelector('[data-html-opt="' + key + '"]');
      if (cb) state.config.options[key] = !!cb.checked;
    });
    saveOptions();
  }

  function loadSavedOptions() {
    try {
      if (!chrome.storage || !chrome.storage.sync) return;
      chrome.storage.sync.get(['mode', 'removeScripts', 'removeIframes', 'inlineJs'], function (stored) {
        if (chrome.runtime.lastError || !stored) return;
        if (stored.mode === 'inline' || stored.mode === 'assets') state.config.options.mode = stored.mode;
        if (typeof stored.removeScripts === 'boolean') state.config.options.removeScripts = stored.removeScripts;
        if (typeof stored.removeIframes === 'boolean') state.config.options.removeIframes = stored.removeIframes;
        if (typeof stored.inlineJs === 'boolean') state.config.options.inlineJs = stored.inlineJs;
        if (state.workbench.open && state.workbench.tab === 'html') renderWorkbench();
      });
    } catch (e) { /* ignore */ }
  }

  function saveOptions() {
    try {
      if (!chrome.storage || !chrome.storage.sync) return;
      chrome.storage.sync.set({
        mode: state.config.options.mode,
        removeScripts: state.config.options.removeScripts,
        removeIframes: state.config.options.removeIframes,
        inlineJs: state.config.options.inlineJs
      });
    } catch (e) { /* ignore */ }
  }

  function toast(msg, ms) {
    if (!ui.toast) return;
    ui.toast.textContent = msg;
    ui.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast.classList.remove('show'); }, ms || 2600);
  }

  // ==================== 面板渲染 ====================

  function styleInfo(el, prop) {
    var cs = getComputedStyle(el);
    var inline = el.style.getPropertyValue(prop);
    var computed = (cs.getPropertyValue(prop) || '').trim();
    return { inline: inline, computed: computed, raw: inline || computed };
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function fmtPx(n) {
    return round2(n) + 'px';
  }

  function getNumeric(el, prop) {
    var cs = getComputedStyle(el);
    var inline = el.style.getPropertyValue(prop);
    var computed = (cs.getPropertyValue(prop) || '').trim();
    var raw = (prop === 'width' || prop === 'height' || prop === 'line-height') ? (computed || inline) : (inline || computed);
    if (prop === 'border-radius' && /%/.test(inline)) raw = computed;
    var v = parseFloat(raw);
    if (isFinite(v)) return v;
    if (prop === 'width' || prop === 'height') {
      var r = el.getBoundingClientRect();
      return Math.round(prop === 'width' ? r.width : r.height);
    }
    if (prop === 'line-height') return 20;
    return 0;
  }

  function colorInfo(el, prop) {
    var raw = styleInfo(el, prop).raw;
    var transparent = /^transparent$/i.test(raw) ||
      /rgba?\([^)]*[,/]\s*0(?:\.0+)?\s*\)$/i.test(raw.replace(/\s+/g, ' '));
    return { hex: colorToHex(raw), transparent: transparent };
  }

  function spacingRawNums(el, prop) {
    var raw = styleInfo(el, prop).raw;
    var nums = String(raw).match(/-?\d+(?:\.\d+)?/g);
    if (!nums || !nums.length) return [0, 0, 0, 0];
    var v = nums.map(Number);
    if (v.length === 1) return [v[0], v[0], v[0], v[0]];
    if (v.length === 2) return [v[0], v[1], v[0], v[1]];
    if (v.length === 3) return [v[0], v[1], v[2], v[1]];
    return [v[0], v[1], v[2], v[3]];
  }

  function spacingTextFrom(nums) {
    var t = fmtPx(nums[0]), r = fmtPx(nums[1]), b = fmtPx(nums[2]), l = fmtPx(nums[3]);
    if (nums[0] === nums[1] && nums[1] === nums[2] && nums[2] === nums[3]) return t;
    if (nums[0] === nums[2] && nums[1] === nums[3]) return t + ' ' + r;
    return t + ' ' + r + ' ' + b + ' ' + l;
  }

  function spacingText(el, prop) {
    return spacingTextFrom(spacingRawNums(el, prop));
  }

  function readBorder(el) {
    var cs = getComputedStyle(el);
    var w = parseFloat(el.style.borderTopWidth || cs.borderTopWidth);
    if (!isFinite(w)) w = 0;
    var st = (el.style.borderTopStyle || cs.borderTopStyle || 'solid').toLowerCase();
    if (st !== 'dashed' && st !== 'dotted' && st !== 'double') st = 'solid';
    var visible = w > 0 && cs.borderTopStyle !== 'none' && cs.borderTopStyle !== 'hidden';
    var color = (visible || el.style.borderTopColor) ? colorToHex(el.style.borderTopColor || cs.borderTopColor) : '#E5E6EB';
    return { width: round2(w), style: st, color: color };
  }

  function rowHtml(label, ctrl) {
    return '<div class="pg-row"><div class="pg-row-label">' + esc(label) + '</div>' +
      '<div class="pg-row-ctrl">' + ctrl + '</div></div>';
  }

  function stepperCtl(action, prop, delta, unit, min, max, text) {
    return '<div class="pg-stepper">' +
      '<button type="button" class="pg-step-btn" data-action="' + action + '" data-prop="' + prop + '" data-delta="-' + delta +
        '" data-unit="' + unit + '" data-min="' + min + '" data-max="' + max + '" title="减小">−</button>' +
      '<span class="pg-step-val">' + esc(text) + '</span>' +
      '<button type="button" class="pg-step-btn" data-action="' + action + '" data-prop="' + prop + '" data-delta="' + delta +
        '" data-unit="' + unit + '" data-min="' + min + '" data-max="' + max + '" title="增大">+</button>' +
    '</div>';
  }

  function stepperRow(label, prop, delta, unit, min, max, text) {
    return rowHtml(label, stepperCtl('step', prop, delta, unit, min, max, text));
  }

  function segHtml(prop, options, current) {
    return '<div class="pg-seg">' + options.map(function (o) {
      var val = o[0], label = o[1];
      var active = String(current) === String(val);
      return '<button type="button" class="pg-seg-btn' + (active ? ' active' : '') +
        '" data-action="seg" data-prop="' + prop + '" data-value="' + esc(val) + '">' + esc(label) + '</button>';
    }).join('') + '</div>';
  }

  function toggleBtnHtml(prop, on, off, label, active) {
    return '<button type="button" class="pg-seg-btn' + (active ? ' active' : '') +
      '" data-action="toggle-style" data-prop="' + prop + '" data-on="' + on + '" data-off="' + off + '">' +
      esc(label) + '</button>';
  }

  function swatchRow(label, prop, list, info) {
    var buttons = list.map(function (v) {
      var isNone = v === 'transparent';
      var active = isNone ? info.transparent : (!info.transparent && v.toLowerCase() === info.hex);
      return '<button type="button" class="pg-swatch' + (isNone ? ' pg-swatch-none' : '') + (active ? ' active' : '') +
        '" data-action="swatch" data-prop="' + prop + '" data-value="' + v + '" title="' + (isNone ? '无背景' : v) + '"' +
        (isNone ? '' : ' style="background:' + v + '"') + '></button>';
    }).join('');
    buttons += '<input type="color" class="pg-swatch-custom" data-prop="' + prop + '" value="' + info.hex + '" title="自定义颜色">';
    return rowHtml(label, '<div class="pg-swatches">' + buttons + '</div>');
  }

  function borderCtrlHtml(b) {
    var styleOptions = [['solid', '实线'], ['dashed', '虚线'], ['dotted', '点线']];
    return '<div class="pg-border-ctrl">' +
      '<button type="button" class="pg-step-btn" data-action="border-step" data-delta="-1" title="减小边框">−</button>' +
      '<span class="pg-step-val">' + (b.width > 0 ? fmtPx(b.width) : '无') + '</span>' +
      '<button type="button" class="pg-step-btn" data-action="border-step" data-delta="1" title="增大边框">+</button>' +
      '<select data-visual="border-style" title="边框线型">' +
        styleOptions.map(function (o) {
          return '<option value="' + o[0] + '"' + (b.style === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') +
      '</select>' +
      '<input type="color" data-visual="border-color" value="' + b.color + '" title="边框颜色">' +
    '</div>';
  }

  function toggleStyle(t) {
    var prop = t.dataset.prop, on = t.dataset.on, off = t.dataset.off;
    selEls().forEach(function (el) {
      var cs = getComputedStyle(el);
      var active = false;
      if (prop === 'font-style') active = /italic|oblique/i.test(cs.fontStyle);
      else if (prop === 'text-transform') active = /uppercase/i.test(cs.textTransform);
      else if (prop === 'text-decoration') active = /underline/i.test(cs.textDecorationLine || cs.textDecoration || '');
      applyStyleChange(el, prop, active ? off : on);
    });
    renderSelectedSection();
  }

  function applyStep(t) {
    var prop = t.dataset.prop;
    var delta = parseFloat(t.dataset.delta) || 0;
    var unit = t.dataset.unit == null ? 'px' : t.dataset.unit;
    var min = parseFloat(t.dataset.min);
    var max = parseFloat(t.dataset.max);
    selEls().forEach(function (el) {
      var cur = getNumeric(el, prop);
      var next = cur + delta;
      if (isFinite(min)) next = Math.max(min, next);
      if (isFinite(max)) next = Math.min(max, next);
      next = round2(next);
      var value = (unit === '') ? String(next) : (String(next) + unit);
      applyStyleChange(el, prop, value);
    });
    renderSelectedSection();
  }

  function applySpacing(t) {
    var prop = t.dataset.prop;
    var delta = parseFloat(t.dataset.delta) || 0;
    var min = parseFloat(t.dataset.min);
    if (!isFinite(min)) min = 0;
    selEls().forEach(function (el) {
      var nums = spacingRawNums(el, prop).map(function (v) {
        return round2(Math.max(min, v + delta));
      });
      applyStyleChange(el, prop, spacingTextFrom(nums));
    });
    renderSelectedSection();
  }

  function applyBorder(el, patch) {
    var b = readBorder(el);
    if (typeof patch.width === 'number') b.width = Math.max(0, Math.min(99, patch.width));
    if (patch.style) b.style = patch.style;
    if (patch.color) b.color = patch.color;
    applyStyleChange(el, 'border', b.width + 'px ' + b.style + ' ' + b.color);
  }

  function applyBorderToSelection(patch) {
    selEls().forEach(function (el) { applyBorder(el, patch); });
  }

  function stepBorder(t) {
    var delta = parseFloat(t.dataset.delta) || 0;
    selEls().forEach(function (el) {
      var b = readBorder(el);
      var next = Math.max(0, Math.min(99, Math.round(b.width) + delta));
      if (next !== b.width) applyBorder(el, { width: next });
    });
    renderSelectedSection();
  }

  function applyCustomCss() {
    if (!selEls().length || !ui.selSec) return;
    var pIn = ui.selSec.querySelector('.pg-custom-prop');
    var vIn = ui.selSec.querySelector('.pg-custom-val');
    var prop = pIn ? pIn.value.trim().toLowerCase() : '';
    var val = vIn ? vIn.value.trim() : '';
    if (!/^[a-z][a-z0-9-]*$/.test(prop) || !val) {
      toast('请输入合法的 CSS 属性名和值，例如：box-shadow / 0 4px 12px rgba(0,0,0,.2)');
      return;
    }
    applyStyleToSelection(prop, val);
    toast('已应用 ' + prop + ': ' + val);
  }

  function renderSelectedSection() {
    if (!ui.selSec) return;
    var sel = selEls();
    if (state.selection.length !== sel.length) {
      state.selection = sel;
      state.selected = sel[0] || null;
    }
    var el = sel[0] || null;
    if (ui.panel) ui.panel.classList.toggle('show', sel.length > 0);
    if (!el) {
      state.selected = null;
      ui.selSec.innerHTML = '';
      return;
    }
    var multi = sel.length > 1;
    var cs = getComputedStyle(el);
    var name = shortDesc(el);
    var text = '';
    try { text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); } catch (e) { text = ''; }

    var weight = parseInt(cs.fontWeight, 10);
    if (!isFinite(weight)) weight = 400;
    var nearestW = WEIGHT_OPTIONS[0][0], best = Infinity;
    WEIGHT_OPTIONS.forEach(function (o) {
      var d = Math.abs(o[0] - weight);
      if (d < best) { best = d; nearestW = o[0]; }
    });
    var align = (styleInfo(el, 'text-align').raw || 'left').trim();
    if (align === 'start') align = 'left';
    if (align === 'end') align = 'right';

    var textColor = colorInfo(el, 'color');
    var bgColor = colorInfo(el, 'background-color');
    var fontSize = getNumeric(el, 'font-size');
    var lineH = getNumeric(el, 'line-height');
    var letter = getNumeric(el, 'letter-spacing');
    var radius = getNumeric(el, 'border-radius');
    var opRaw = parseFloat(styleInfo(el, 'opacity').raw);
    if (!isFinite(opRaw)) opRaw = 1;
    var op = Math.max(0, Math.min(1, opRaw));
    var b = readBorder(el);
    var widthText = styleInfo(el, 'width').inline || fmtPx(getNumeric(el, 'width'));
    var heightText = styleInfo(el, 'height').inline || fmtPx(getNumeric(el, 'height'));
    var italicOn = /italic|oblique/i.test(cs.fontStyle);
    var underlineOn = /underline/i.test(cs.textDecorationLine || cs.textDecoration || '');
    var upperOn = /uppercase/i.test(cs.textTransform);

    var headerHtml;
    if (multi) {
      var chips = sel.map(function (s, idx) {
        return '<span class="pg-sel-chip" title="' + esc(shortDesc(s)) + '"><span class="pg-sel-chip-text">' +
          esc(shortDesc(s)) + '</span><button type="button" class="pg-chip-x" data-action="drop-sel" data-idx="' + idx + '" title="从选择中移除">×</button></span>';
      }).join('');
      headerHtml =
        '<div class="pg-sec-title">已选 ' + sel.length + ' 个元素' +
          '<button class="pg-btn" data-action="deselect" style="padding:1px 6px;font-size:11px">取消选择</button>' +
        '</div>' +
        '<div class="pg-sel-list">' + chips + '</div>' +
        '<div class="pg-multi-hint">下面的样式修改会<b>同时应用到所选 ' + sel.length + ' 个元素</b>；切换「移动」工具（M）后可按住任一选中元素一起拖动；按 Delete 可批量删除。</div>' +
        '<div class="pg-actions">' +
          '<button class="pg-btn pg-btn-danger" data-action="remove-el">删除所选 ' + sel.length + ' 个</button>' +
        '</div>';
    } else {
      headerHtml =
        '<div class="pg-sec-title">已选元素' +
          '<button class="pg-btn" data-action="deselect" style="padding:1px 6px;font-size:11px">取消选择</button>' +
        '</div>' +
        '<div class="pg-el-name">' + esc(name) + '</div>' +
        '<div class="pg-el-sub"><span class="pg-dim">' + esc(el.tagName.toLowerCase()) +
          (el.id ? '#' + esc(el.id) : '') + '</span>' +
          (text ? '“' + esc(truncate(text, 46)) + '”' : '（无文字）') + '</div>' +
        '<div class="pg-actions">' +
          '<button class="pg-btn" data-action="edit-text">编辑文字</button>' +
          '<button class="pg-btn pg-btn-danger" data-action="remove-el">删除元素</button>' +
        '</div>';
    }

    var html =
      headerHtml +
      swatchRow('文字颜色', 'color', TEXT_SWATCHES, textColor) +
      swatchRow('背景颜色', 'background-color', BG_SWATCHES, bgColor) +
      stepperRow('字号', 'font-size', 1, 'px', 6, 300, fmtPx(fontSize)) +
      rowHtml('字重', segHtml('font-weight', WEIGHT_OPTIONS, nearestW)) +
      stepperRow('行高', 'line-height', 2, 'px', 8, 300, fmtPx(lineH)) +
      stepperRow('字间距', 'letter-spacing', 0.5, 'px', -20, 100, fmtPx(letter)) +
      rowHtml('对齐', segHtml('text-align', ALIGN_OPTIONS, align)) +
      rowHtml('文字样式', '<div class="pg-seg">' +
        toggleBtnHtml('font-style', 'italic', 'normal', '斜体', italicOn) +
        toggleBtnHtml('text-decoration', 'underline', 'none', '下划线', underlineOn) +
        toggleBtnHtml('text-transform', 'uppercase', 'none', '全大写', upperOn) +
        '</div>') +
      stepperRow('圆角', 'border-radius', 2, 'px', 0, 999, fmtPx(radius)) +
      rowHtml('内边距', stepperCtl('spacing', 'padding', 4, 'px', 0, 999, spacingText(el, 'padding'))) +
      rowHtml('外边距', stepperCtl('spacing', 'margin', 4, 'px', 0, 999, spacingText(el, 'margin'))) +
      rowHtml('边框', borderCtrlHtml(b)) +
      rowHtml('宽度', stepperCtl('step', 'width', 8, 'px', 0, 5000, widthText) +
        '<button type="button" class="pg-mini" data-action="reset-prop" data-prop="width" title="清除固定宽度，恢复自适应">自适应</button>' +
        '<button type="button" class="pg-mini" data-action="set-style" data-prop="width" data-value="100%" title="宽度铺满父容器">铺满</button>') +
      rowHtml('高度', stepperCtl('step', 'height', 8, 'px', 0, 5000, heightText) +
        '<button type="button" class="pg-mini" data-action="reset-prop" data-prop="height" title="清除固定高度，恢复自适应">自适应</button>') +
      rowHtml('透明度', '<input type="range" class="pg-range" data-visual="opacity" data-prop="opacity" min="0" max="1" step="0.05" value="' + op + '">' +
        '<span class="pg-range-val" data-role="opacity-val">' + Math.round(op * 100) + '%</span>') +
      '<details class="pg-adv"><summary>高级：自定义 CSS</summary>' +
        '<div class="pg-custom">' +
          '<input type="text" class="pg-custom-prop" placeholder="CSS 属性，如 box-shadow" spellcheck="false">' +
          '<input type="text" class="pg-custom-val" placeholder="值，如 0 4px 12px rgba(0,0,0,.2)" spellcheck="false">' +
          '<button type="button" class="pg-btn" data-action="custom-apply">应用</button>' +
        '</div>' +
        '<div class="pg-adv-hint">上面的可视化按钮会直接修改元素样式；熟悉 CSS 时也可以在这里改任意属性。</div>' +
      '</details>';
    ui.selSec.innerHTML = html;
  }

  function renderAnnotationsSection() {
    if (!ui.annSec) return;
    if (!state.annotations.length) {
      ui.annSec.style.display = 'none';
      ui.annSec.innerHTML = '';
      return;
    }
    ui.annSec.style.display = '';
    var html = '<div class="pg-sec-title">标记列表' +
      '<span class="pg-count">标记 ' + state.annotations.length + ' · 修改 ' + state.changes.length + '</span></div>';
    state.annotations.slice().sort(function (a, b) { return a.id - b.id; }).forEach(function (a) {
      html += '<div class="pg-ann-item" data-action="focus-ann" data-id="' + a.id + '">' +
        '<span class="pg-ann-badge">' + a.id + '</span>' +
        '<div class="pg-ann-body">' +
          '<div class="pg-ann-name">' + esc(a.name || ('标注 #' + a.id)) + '</div>' +
          (a.prompt ? '<div class="pg-ann-note">' + esc(a.prompt) + '</div>' : '') +
          '<div class="pg-ann-sel" title="' + esc(a.selector) + '">' + esc(a.selector) + '</div>' +
        '</div>' +
        '<button class="pg-ann-del" data-action="del-ann" data-id="' + a.id + '" title="删除标记">×</button>' +
      '</div>';
    });
    ui.annSec.innerHTML = html;
  }

  function renderPanel() {
    renderSelectedSection();
    renderAnnotationsSection();
    updateToolbar();
  }

  function updateToolbar() {
    if (!ui.root) return;
    ui.tools.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tool') === state.tool);
    });
    ui.status.textContent = '标记 ' + state.annotations.length + ' · 修改 ' + state.changes.length;
    ui.undoBtn.disabled = state.history.length === 0;
    ui.exportBtn.disabled = state.exporting || !state.active;
    ui.exportBtn.setAttribute('data-tip', state.exporting ? '正在生成 HTML…' : '静态页 / 生成 HTML');
  }

  function scheduleOverlay() {
    if (overlayRaf) return;
    overlayRaf = requestAnimationFrame(function () {
      overlayRaf = 0;
      refreshOverlays();
    });
  }

  function positionBox(box, tagEl, el, label) {
    if (!el || !el.isConnected) {
      box.style.display = 'none';
      return null;
    }
    var r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = Math.max(0, r.width) + 'px';
    box.style.height = Math.max(0, r.height) + 'px';
    tagEl.textContent = label || shortDesc(el);
    tagEl.style.top = r.top < 28 ? '2px' : '-24px';
    return r;
  }

  function refreshOverlays() {
    if (!state.active || !ui.root) return;
    var connected = state.selection.filter(function (el) { return el && el.isConnected; });
    if (connected.length !== state.selection.length) {
      state.selection = connected;
      state.selected = connected[0] || null;
      renderSelectedSection();
      updateToolbar();
    }
    if (state.selected && !state.selected.isConnected) state.selected = null;
    if (state.hover && !state.hover.isConnected) state.hover = null;

    var multi = state.selection.length > 1;
    positionBox(ui.selBox, ui.selTag, state.selected,
      multi ? ('已选 ' + state.selection.length + ' 个 · ' + (state.selected ? shortDesc(state.selected) : '')) : null);
    // 其余已选元素的高亮框
    var extraHtml = '';
    if (multi) {
      state.selection.slice(1).forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.width < 1 && r.height < 1) return;
        extraHtml += '<div class="pg-hl pg-hl-extra" style="display:block;left:' + r.left + 'px;top:' + r.top +
          'px;width:' + Math.max(0, r.width) + 'px;height:' + Math.max(0, r.height) + 'px"></div>';
      });
    }
    if (ui.extraHls && ui.extraHls._html !== extraHtml) {
      ui.extraHls.innerHTML = extraHtml;
      ui.extraHls._html = extraHtml;
    }
    var hoverTarget = state.hover && state.selection.indexOf(state.hover) < 0 ? state.hover : null;
    positionBox(ui.hoverBox, ui.hoverTag, hoverTarget);

    // 标记气泡（显示标记名称）
    var html = '';
    state.annotations.forEach(function (a) {
      if (!a.el || !a.el.isConnected) return;
      var r = a.el.getBoundingClientRect();
      if (r.bottom < -40 || r.top > window.innerHeight + 40 ||
          r.right < -40 || r.left > window.innerWidth + 40) return;
      var x = Math.max(8, Math.min(window.innerWidth - 190, r.left));
      var y = r.top - 28;
      if (y < 8) y = Math.min(window.innerHeight - 30, r.top + 4);
      var pinName = truncate(a.name || ('标注 #' + a.id), 18);
      var tip = (a.name || ('标注 #' + a.id)) + (a.prompt ? '：' + a.prompt : '');
      html += '<div class="pg-pin" data-action="focus-ann" data-id="' + a.id + '" title="' + esc(tip) +
        '" style="left:' + x + 'px;top:' + y + 'px"><span class="pg-pin-text">' + esc(pinName) + '</span></div>';
    });
    if (ui.pins._html !== html) {
      ui.pins.innerHTML = html;
      ui.pins._html = html;
    }
  }

  // ==================== 选择 / 工具 ====================

  function selEls() {
    return state.selection.filter(function (el) { return el && el.isConnected; });
  }

  function setTool(tool, silent) {
    if (tool !== 'select' && tool !== 'box' && tool !== 'text' && tool !== 'annotate' && tool !== 'move') return;
    // 切换到任意编辑工具时，自动关闭左侧的图片抓取 / 静态页浮窗
    closeFlyouts();
    if (state.tool === tool) { updateToolbar(); return; }
    state.tool = tool;
    if (tool !== 'annotate' && state.composing) cancelComposer();
    updateToolbar();
    refreshOverlays();
    if (!silent) {
      if (tool === 'annotate') toast('标记工具：点击页面元素，填写标记名称与给 AI 的提示词');
      else if (tool === 'box') toast('框选工具：在页面上拖拽画框，一次选中框内的多个元素');
      else if (tool === 'text') toast('文字工具：点击任意文字元素直接编辑');
      else if (tool === 'move') toast('移动工具：按住元素拖动，使用 transform 定位，不影响原布局');
    }
  }

  function setSelection(els) {
    // 选择 / 多选元素时切换到编辑状态，关闭左侧浮窗
    closeFlyouts();
    var seen = [];
    (els || []).forEach(function (el) {
      if (el && el.nodeType === 1 && el.isConnected && seen.indexOf(el) < 0) seen.push(el);
    });
    if (seen.length > 100) {
      seen = seen.slice(0, 100);
      toast('框选元素较多，已选取前 100 个元素');
    }
    state.selection = seen;
    state.selected = seen[0] || null;
    renderSelectedSection();
    updateToolbar();
    refreshOverlays();
  }

  function selectEl(el) {
    setSelection(el ? [el] : []);
  }

  function toggleSelected(el) {
    var arr = selEls();
    var i = arr.indexOf(el);
    if (i >= 0) arr.splice(i, 1);
    else arr.push(el);
    setSelection(arr);
  }

  function applyStyleToSelection(prop, value) {
    selEls().forEach(function (el) { applyStyleChange(el, prop, value); });
  }

  // 在多选 / 已选元素内部时，把点击落到它所属的已选元素上（便于按住卡片任意位置一起拖动）
  function contextSelectedEl(el, onlyMulti) {
    var sel = selEls();
    if (onlyMulti && sel.length < 2) return null;
    for (var i = 0; i < sel.length; i++) {
      if (sel[i] === el || (el && sel[i].contains(el))) return sel[i];
    }
    return null;
  }

  // 框选：返回矩形内最合适的元素集合
  function collectMarqueeElements(box) {
    var all = document.body.querySelectorAll('*');
    var skipTags = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, NOSCRIPT: 1, TEMPLATE: 1, BR: 1, HEAD: 1, TITLE: 1 };
    var fully = [];
    var partial = [];
    var boxArea = Math.max(1, (box.right - box.left) * (box.bottom - box.top));
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (skipTags[el.tagName]) continue;
      if (el.hasAttribute && el.hasAttribute('data-pg-ui')) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      var cs;
      try { cs = getComputedStyle(el); } catch (e) { continue; }
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue;
      var interW = Math.min(r.right, box.right) - Math.max(r.left, box.left);
      var interH = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
      if (interW <= 0 || interH <= 0) continue;
      var inside = r.left >= box.left - 2 && r.right <= box.right + 2 &&
        r.top >= box.top - 2 && r.bottom <= box.bottom + 2;
      if (inside) {
        fully.push(el);
      } else {
        var cx = r.left + r.width / 2;
        var cy = r.top + r.height / 2;
        var centerIn = cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom;
        var area = r.width * r.height;
        var ratio = (interW * interH) / area;
        if (centerIn && ratio >= 0.25 && area <= boxArea * 4) partial.push(el);
      }
    }
    function topMost(list) {
      if (!list.length) return [];
      var set = new Set(list);
      return list.filter(function (el) {
        var p = el.parentElement;
        while (p && p !== document.body && p !== document.documentElement) {
          if (set.has(p)) return false;
          p = p.parentElement;
        }
        return true;
      });
    }
    var chosen = topMost(fully);
    if (!chosen.length) chosen = topMost(partial);
    return chosen;
  }

  function startBoxDrag(e, clickedEl) {
    state.boxDrag = {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
      clickedEl: clickedEl
    };
  }

  function updateBoxDrag(e) {
    var d = state.boxDrag;
    if (!d) return;
    var mx = e.clientX - d.startX;
    var my = e.clientY - d.startY;
    if (!d.moved && Math.abs(mx) < 4 && Math.abs(my) < 4) return;
    d.moved = true;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    var left = Math.min(d.startX, e.clientX);
    var top = Math.min(d.startY, e.clientY);
    ui.marquee.style.display = 'block';
    ui.marquee.style.left = left + 'px';
    ui.marquee.style.top = top + 'px';
    ui.marquee.style.width = Math.abs(mx) + 'px';
    ui.marquee.style.height = Math.abs(my) + 'px';
  }

  function endBoxDrag(e) {
    var d = state.boxDrag;
    if (!d) return;
    state.boxDrag = null;
    if (ui.marquee) ui.marquee.style.display = 'none';
    if (!d.moved) return;
    state.boxJustEnded = true;
    var box = {
      left: Math.min(d.startX, e.clientX),
      top: Math.min(d.startY, e.clientY),
      right: Math.max(d.startX, e.clientX),
      bottom: Math.max(d.startY, e.clientY)
    };
    var els = collectMarqueeElements(box);
    if (!els.length) {
      toast('框选区域内没有可选择的元素，请完整框住要选择的元素');
      return;
    }
    setSelection(els);
    toast('已框选 ' + state.selection.length + ' 个元素：可统一改样式 / 拖动 / 删除 / 打标记');
  }

  // ==================== 标注 ====================

  function openComposer(el, clientX, clientY) {
    cancelComposer();
    var ctx = contextSelectedEl(el, true);
    var targets = ctx ? selEls() : [el];
    var focusEl = ctx || el;
    var info = describeElement(focusEl);
    var slotW = 284, slotH = 240;
    var left = Math.min(Math.max(8, clientX + 12), Math.max(8, window.innerWidth - slotW - 8));
    var top = Math.min(Math.max(56, clientY + 12), Math.max(56, window.innerHeight - slotH - 8));
    state.composing = { el: focusEl, info: info, selector: info.selector, targets: targets };
    var headText = targets.length > 1 ? ('标记所选 ' + targets.length + ' 个元素') : ('标记：' + shortDesc(focusEl));
    ui.composerSlot.innerHTML =
      '<div class="pg-composer" style="left:' + left + 'px;top:' + top + 'px">' +
        '<div class="pg-composer-head">' + esc(headText) + '</div>' +
        '<input class="pg-composer-name" type="text" maxlength="40" placeholder="标记名称（可选），如：主按钮 / 导航区 / 待优化卡片">' +
        '<textarea class="pg-composer-input" placeholder="给 AI 的提示词，例如：把这里改成主色按钮，字号加大、圆角 8px、文字改成「立即咨询」…"></textarea>' +
        '<div class="pg-composer-actions">' +
          '<button data-action="compose-cancel">取消</button>' +
          '<button class="pg-ok" data-action="compose-ok">添加标记</button>' +
        '</div>' +
      '</div>';
    var nameInput = ui.composerSlot.querySelector('.pg-composer-name');
    if (nameInput) { try { nameInput.focus(); } catch (e) { /* ignore */ } }
  }

  function cancelComposer() {
    state.composing = null;
    if (ui.composerSlot) ui.composerSlot.innerHTML = '';
  }

  function confirmComposer() {
    var c = state.composing;
    if (!c) return;
    var nameInput = ui.composerSlot.querySelector('.pg-composer-name');
    var ta = ui.composerSlot.querySelector('.pg-composer-input');
    var nameVal = nameInput ? String(nameInput.value || '').trim() : '';
    var prompt = ta ? String(ta.value || '').trim() : '';
    if (!nameVal && !prompt) {
      toast('请填写标记名称或给 AI 的提示词');
      var focusEl = nameInput || ta;
      if (focusEl) focusEl.focus();
      return;
    }
    var targets = (c.targets && c.targets.length ? c.targets : [c.el]).filter(function (t) { return t && t.isConnected; });
    if (!targets.length) { cancelComposer(); toast('目标元素已不存在'); return; }
    var createdIds = [];
    var now = new Date().toISOString();
    targets.forEach(function (target) {
      var id = state.nextAnnId++;
      var info = describeElement(target);
      state.annotations.push({
        id: id,
        name: nameVal || ('标注 #' + id),
        prompt: prompt,
        el: target,
        selector: info.selector,
        info: info,
        createdAt: now
      });
      createdIds.push(id);
    });
    pushHistory(createdIds.length > 1 ? ('添加 ' + createdIds.length + ' 个标记') : ('添加标记 #' + createdIds[0]), function () {
      createdIds.forEach(function (id) { deleteAnnotationSilent(id); });
    });
    var wasMulti = targets.length > 1 || (state.selection.length > 1 && state.selection.indexOf(c.el) >= 0);
    cancelComposer();
    syncAnnotationAttrs();
    if (!wasMulti) selectEl(c.el);
    else { renderSelectedSection(); updateToolbar(); }
    renderAnnotationsSection();
    refreshOverlays();
    toast(createdIds.length > 1 ? ('已为 ' + createdIds.length + ' 个元素添加标记「' + (nameVal || ('标注 #' + createdIds[0])) + '」') : ('已添加标记「' + (nameVal || ('标注 #' + createdIds[0])) + '」'));
  }

  function deleteAnnotationSilent(id) {
    var idx = -1;
    for (var i = 0; i < state.annotations.length; i++) {
      if (state.annotations[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return false;
    state.annotations.splice(idx, 1);
    syncAnnotationAttrs();
    return true;
  }

  function deleteAnnotation(id) {
    var idx = -1;
    for (var i = 0; i < state.annotations.length; i++) {
      if (state.annotations[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return;
    var removed = state.annotations[idx];
    deleteAnnotationSilent(id);
    pushHistory('删除标注 #' + id, function () {
      var exists = state.annotations.some(function (a) { return a.id === removed.id; });
      if (!exists) state.annotations.push(removed);
      syncAnnotationAttrs();
      renderAnnotationsSection();
      updateToolbar();
      refreshOverlays();
    });
    renderAnnotationsSection();
    updateToolbar();
    refreshOverlays();
    toast('已删除标注 #' + id);
  }

  function focusAnnotation(id) {
    var ann = null;
    for (var i = 0; i < state.annotations.length; i++) {
      if (state.annotations[i].id === id) { ann = state.annotations[i]; break; }
    }
    if (!ann) return;
    if (!ann.el || !ann.el.isConnected) { toast('该标注对应的元素已不在页面中'); return; }
    selectEl(ann.el);
    try { ann.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
    setTimeout(refreshOverlays, 300);
  }

  function syncAnnotationAttrs() {
    var map = new Map();
    state.annotations.forEach(function (a) {
      if (!a.el || !a.el.isConnected) return;
      if (!map.has(a.el)) map.set(a.el, []);
      map.get(a.el).push(a.id);
    });
    annotatedEls.forEach(function (el) {
      if (!map.has(el)) {
        try { el.removeAttribute('data-pg-annotation'); } catch (e) { /* ignore */ }
      }
    });
    map.forEach(function (ids, el) {
      try { el.setAttribute('data-pg-annotation', ids.join(',')); } catch (e) { /* ignore */ }
    });
    annotatedEls = new Set(map.keys());
  }

  // ==================== 样式 / 文字 / 删除 / 移动 ====================

  function removeChange(entry) {
    var idx = state.changes.indexOf(entry);
    if (idx >= 0) state.changes.splice(idx, 1);
  }

  function pushHistory(desc, undoFn, owner) {
    var item = { desc: desc, undo: undoFn };
    if (owner) owner.historyItem = item;
    state.history.push(item);
    if (state.history.length > 120) state.history.shift();
  }

  function applyStyleChange(el, prop, value) {
    var prevInline = el.style.getPropertyValue(prop);
    var prevPriority = el.style.getPropertyPriority(prop);
    var computedBefore = (getComputedStyle(el).getPropertyValue(prop) || '').trim();
    if (!computedBefore && prop === 'border') {
      var bb = readBorder(el);
      computedBefore = bb.width > 0 ? (fmtPx(bb.width) + ' ' + bb.style + ' ' + bb.color) : '无';
    }
    if (value === '') {
      if (!prevInline) return;
      el.style.removeProperty(prop);
    } else {
      if (value === prevInline) return;
      el.style.setProperty(prop, value);
    }
    var nowInline = el.style.getPropertyValue(prop);
    var after = nowInline || (getComputedStyle(el).getPropertyValue(prop) || '').trim();
    var before = prevInline || computedBefore;
    if (after === before) {
      // 写入了与当前生效值相同的样式，不记为修改，避免出现未追踪的内联样式
      if (prevInline) el.style.setProperty(prop, prevInline, prevPriority);
      else el.style.removeProperty(prop);
      return;
    }

    var map = changeIndex.get(el);
    if (!map) { map = {}; changeIndex.set(el, map); }
    var old = map[prop];
    if (old) {
      if (after === old.before) {
        // 改回了原始值：撤销这条已记录的修改，避免留下无效修改项
        old.undo();
        if (old.historyItem) {
          var hi = state.history.indexOf(old.historyItem);
          if (hi >= 0) state.history.splice(hi, 1);
        }
        renderAnnotationsSection();
        updateToolbar();
        scheduleOverlay();
        return;
      }
      old.after = after;
    } else {
      var entry = {
        id: ++state.changeSeq,
        type: 'style',
        property: prop,
        before: before,
        after: after,
        el: el,
        selector: cssPath(el),
        info: describeElement(el)
      };
      entry.undo = function () {
        if (prevInline) el.style.setProperty(prop, prevInline, prevPriority);
        else el.style.removeProperty(prop);
        removeChange(entry);
        if (map[prop] === entry) delete map[prop];
      };
      map[prop] = entry;
      state.changes.push(entry);
      pushHistory('修改样式 ' + prop, entry.undo, entry);
    }
    renderAnnotationsSection();
    updateToolbar();
    scheduleOverlay();
  }

  function startTextEdit(el) {
    if (!el || !el.isConnected) return;
    if (el.closest && el.closest('[data-pg-ui]')) return;
    if (state.editingText) commitTextEdit();
    var tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'img' || tag === 'input' || tag === 'video' || tag === 'canvas' || tag === 'svg' || tag === 'iframe') {
      toast('该元素没有可直接编辑的文字');
      return;
    }
    var prevCE = el.getAttribute('contenteditable');
    state.editingText = {
      el: el,
      prevCE: prevCE,
      beforeText: (el.innerText || el.textContent || ''),
      beforeHtml: el.innerHTML
    };
    try {
      el.setAttribute('contenteditable', 'plaintext-only');
      el.focus({ preventScroll: true });
    } catch (e) {
      try { el.setAttribute('contenteditable', 'true'); el.focus(); } catch (e2) { /* ignore */ }
    }
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { /* ignore */ }
    setTool('select', true);
    state.hover = null;
    updateToolbar();
    scheduleOverlay();
    toast('正在编辑文字：直接输入，点击空白或按 Esc 保存');
  }

  function commitTextEdit() {
    var ed = state.editingText;
    if (!ed) return;
    state.editingText = null;
    var el = ed.el;
    try {
      if (ed.prevCE === null) el.removeAttribute('contenteditable');
      else el.setAttribute('contenteditable', ed.prevCE);
    } catch (e) { /* ignore */ }
    var after = (el.innerText || el.textContent || '').replace(/\s+$/, '');
    var before = ed.beforeText.replace(/\s+$/, '');
    if (after === before) return;
    var info = describeElement(el);
    var entry = {
      id: ++state.changeSeq,
      type: 'text',
      before: truncate(before.trim(), 300),
      after: truncate(after.trim(), 300),
      el: el,
      selector: info.selector,
      info: info
    };
    entry.undo = function () {
      try { el.innerHTML = ed.beforeHtml; } catch (e) { /* ignore */ }
      removeChange(entry);
    };
    state.changes.push(entry);
    pushHistory('修改文字', entry.undo);
    renderAnnotationsSection();
    updateToolbar();
    scheduleOverlay();
    toast('已保存文字修改');
  }

  function removeSelected() {
    if (state.editingText) commitTextEdit();
    closeFlyouts();
    var allSel = selEls();
    if (!allSel.length) return;
    var targets = allSel.filter(function (el) {
      return el !== document.documentElement && el !== document.body;
    });
    if (!targets.length) {
      toast('不能删除 html / body');
      return;
    }
    var entries = [];
    targets.forEach(function (el) {
      var info = describeElement(el);
      var parent = el.parentNode;
      var next = el.nextSibling;
      var removedHtml = truncate(el.outerHTML || '', 600);
      var entry = {
        id: ++state.changeSeq,
        type: 'remove',
        before: '（存在）',
        after: '（已删除）',
        removedHtml: removedHtml,
        el: null,
        selector: info.selector,
        info: info
      };
      entry.undo = function () {
        if (parent && parent.isConnected) {
          try { parent.insertBefore(el, next && next.parentNode === parent ? next : null); }
          catch (e) { try { parent.appendChild(el); } catch (e2) { /* ignore */ } }
        }
        removeChange(entry);
      };
      el.remove();
      state.changes.push(entry);
      entries.push(entry);
    });
    pushHistory(targets.length > 1 ? ('删除 ' + targets.length + ' 个元素') : '删除元素', function () {
      entries.slice().reverse().forEach(function (en) {
        try { en.undo(); } catch (e) { /* ignore */ }
      });
    });
    state.selection = [];
    state.selected = null;
    renderPanel();
    refreshOverlays();
    toast(targets.length > 1 ? ('已删除 ' + targets.length + ' 个元素（可撤销）') : '已删除元素（可撤销）');
  }

  function startMoveDrag(el, e) {
    if (el === document.documentElement || el === document.body) {
      toast('html / body 不可拖动');
      return;
    }
    if (state.editingText) commitTextEdit();
    var ctx = contextSelectedEl(el, false);
    var targets;
    if (ctx) {
      targets = selEls().filter(function (t) {
        return t !== document.documentElement && t !== document.body;
      });
    } else {
      targets = [el];
      if (state.selection.length !== 1 || state.selection[0] !== el) setSelection([el]);
    }
    if (!targets.length) return;
    var items = targets.map(function (target) {
      var off = moveOffsets.get(target);
      if (!off) {
        off = {
          dx: 0,
          dy: 0,
          origInline: target.style.getPropertyValue('transform'),
          origPriority: target.style.getPropertyPriority('transform'),
          origComputed: (getComputedStyle(target).transform || '').trim()
        };
        moveOffsets.set(target, off);
      }
      return {
        el: target,
        off: off,
        pre: {
          inline: target.style.getPropertyValue('transform'),
          priority: target.style.getPropertyPriority('transform'),
          dx: off.dx,
          dy: off.dy
        },
        beforeTransform: off.origInline || (off.origComputed && off.origComputed !== 'none' ? off.origComputed : 'none')
      };
    });
    state.moveDrag = {
      items: items,
      primary: ctx || el,
      startX: e.clientX,
      startY: e.clientY,
      moved: false
    };
  }

  function updateMoveDrag(e) {
    var d = state.moveDrag;
    if (!d) return;
    var mx = e.clientX - d.startX;
    var my = e.clientY - d.startY;
    if (!d.moved && Math.abs(mx) < 3 && Math.abs(my) < 3) return;
    d.moved = true;
    d.items.forEach(function (it) {
      var dx = Math.round(it.off.dx + mx);
      var dy = Math.round(it.off.dy + my);
      var t = 'translate(' + dx + 'px, ' + dy + 'px)';
      it.el.style.transform = it.off.origInline ? (t + ' ' + it.off.origInline) : t;
    });
    scheduleOverlay();
  }

  function endMoveDrag(e) {
    var d = state.moveDrag;
    if (!d) return;
    state.moveDrag = null;
    if (!d.moved) {
      if (state.selection.indexOf(d.primary) < 0) selectEl(d.primary);
      return;
    }
    var mx = Math.round(e.clientX - d.startX);
    var my = Math.round(e.clientY - d.startY);
    d.items.forEach(function (it) {
      it.off.dx += mx;
      it.off.dy += my;
      it.after = it.el.style.transform;
      var existing = moveIndex.get(it.el);
      if (existing) {
        it.existing = existing;
        it.preAfter = existing.after;
        existing.after = it.after;
        it.newEntry = null;
      } else {
        var info = describeElement(it.el);
        var entry = {
          id: ++state.changeSeq,
          type: 'move',
          property: 'transform',
          before: it.beforeTransform,
          after: it.after,
          el: it.el,
          selector: info.selector,
          info: info
        };
        moveIndex.set(it.el, entry);
        state.changes.push(entry);
        it.newEntry = entry;
      }
    });
    pushHistory(d.items.length > 1 ? ('移动 ' + d.items.length + ' 个元素') : '移动元素', function () {
      d.items.forEach(function (it) {
        if (it.pre.inline) it.el.style.setProperty('transform', it.pre.inline, it.pre.priority);
        else it.el.style.removeProperty('transform');
        it.off.dx = it.pre.dx;
        it.off.dy = it.pre.dy;
        if (it.newEntry) {
          removeChange(it.newEntry);
          if (moveIndex.get(it.el) === it.newEntry) moveIndex.delete(it.el);
        } else if (it.existing) {
          it.existing.after = it.preAfter;
        }
      });
      renderAnnotationsSection();
      updateToolbar();
      scheduleOverlay();
    });
    state.moveJustEnded = true;
    renderAnnotationsSection();
    updateToolbar();
    if (state.selection.indexOf(d.primary) < 0) selectEl(d.primary);
    else { renderSelectedSection(); refreshOverlays(); }
    toast(d.items.length > 1 ? ('已移动 ' + d.items.length + ' 个元素（可撤销）') : '已移动元素（可撤销）');
  }

  // ==================== 撤销 / 重置 ====================

  function undo() {
    if (state.editingText) commitTextEdit();
    if (state.composing) { cancelComposer(); return; }
    closeFlyouts();
    var item = state.history.pop();
    if (!item) { toast('没有可撤销的操作'); return; }
    try { item.undo(); } catch (e) { /* ignore */ }
    state.selection = state.selection.filter(function (el) { return el && el.isConnected; });
    state.selected = state.selection[0] || null;
    if (state.hover && !state.hover.isConnected) state.hover = null;
    syncAnnotationAttrs();
    renderPanel();
    refreshOverlays();
    toast('已撤销：' + item.desc);
  }

  function resetAll() {
    if (state.editingText) commitTextEdit();
    cancelComposer();
    closeFlyouts();
    while (state.history.length) {
      var item = state.history.pop();
      try { item.undo(); } catch (e) { /* ignore */ }
    }
    state.annotations = [];
    state.changes = [];
    state.selection = [];
    state.selected = null;
    state.hover = null;
    state.nextAnnId = 1;
    state.changeSeq = 0;
    changeIndex = new Map();
    moveIndex = new Map();
    moveOffsets = new WeakMap();
    syncAnnotationAttrs();
    renderPanel();
    refreshOverlays();
    toast('已重置全部修改与标注');
  }

  // ==================== 导出 ====================

  function mdCode(s) {
    return '`' + String(s == null ? '' : s).replace(/`/g, '\\`').replace(/\r?\n/g, ' ⏎ ') + '`';
  }

  function elSummary(info) {
    if (!info) return '';
    var s = info.tag || '';
    if (info.id) s += '#' + info.id;
    if (info.classes) s += '.' + info.classes.trim().split(/\s+/).join('.');
    if (info.rect) s += '（' + info.rect.width + '×' + info.rect.height + ' @ ' + info.rect.x + ',' + info.rect.y + '）';
    return s;
  }

  function serializeAnnotations() {
    return state.annotations.slice().sort(function (a, b) { return a.id - b.id; }).map(function (a) {
      var info = a.el && a.el.isConnected ? describeElement(a.el) : a.info;
      return {
        id: a.id,
        name: a.name || ('标注 #' + a.id),
        prompt: a.prompt || '',
        selector: a.selector,
        element: info,
        createdAt: a.createdAt
      };
    });
  }

  function serializeChanges() {
    return state.changes.map(function (c) {
      var info = c.el && c.el.isConnected ? describeElement(c.el) : c.info;
      var out = {
        id: c.id,
        type: c.type,
        selector: c.selector,
        element: info
      };
      if (c.type === 'style') {
        out.property = c.property;
        out.before = c.before;
        out.after = c.after;
      } else if (c.type === 'text') {
        out.before = c.before;
        out.after = c.after;
      } else if (c.type === 'move') {
        out.property = c.property;
        out.before = c.before;
        out.after = c.after;
      } else if (c.type === 'remove') {
        out.removedHtml = c.removedHtml;
      }
      return out;
    });
  }

  var CHANGE_LABEL = { style: '样式修改', text: '文字修改', move: '移动元素', remove: '删除元素' };

  function buildMarkdown(data) {
    var annotations = data.annotations || [];
    var changes = data.changes || [];
    var page = data.page || {};
    var lines = [];
    lines.push('# 页面标注与修改说明');
    lines.push('');
    lines.push('- 来源页面: ' + (page.url || ''));
    lines.push('- 页面标题: ' + (page.title || ''));
    lines.push('- 导出时间: ' + (page.exportedAt || ''));
    if (page.viewport) lines.push('- 视口: ' + page.viewport.width + '×' + page.viewport.height);
    lines.push('- 标记数量: ' + annotations.length + ' · 修改数量: ' + changes.length);
    lines.push('');
    lines.push('> 由「拾页 PageGlean · 标注模式」导出。`index.html` 是带修改结果的静态页面：标记目标元素带有 `data-pg-annotation` 属性（值为标记编号，对应下方每个标记的 id），样式/文字/移动/删除修改已直接体现在页面里。同目录 `annotations.json` 为等价的机器可读版本；每个标记包含 `name`（标记名称）与 `prompt`（给 AI 的提示词）。');
    lines.push('');
    lines.push('## 一、标记（按编号）');
    if (!annotations.length) {
      lines.push('');
      lines.push('（无标记）');
    }
    annotations.forEach(function (a) {
      lines.push('');
      lines.push('### 标记 #' + a.id + ' · ' + (a.name || ('标注 #' + a.id)));
      lines.push('');
      lines.push('- 标记名称: ' + (a.name || ('标注 #' + a.id)));
      lines.push('- 给 AI 的提示词: ' + (a.prompt || '（未填写）'));
      lines.push('- 选择器: ' + mdCode(a.selector));
      if (a.element) {
        lines.push('- 元素: ' + mdCode(elSummary(a.element)));
        if (a.element.text) lines.push('- 元素文本: ' + mdCode(truncate(a.element.text, 120)));
      }
      var related = changes.filter(function (c) { return c.selector === a.selector; });
      if (related.length) {
        lines.push('- 该元素上的修改:');
        related.forEach(function (c) {
          var text = '';
          if (c.type === 'style' || c.type === 'move') {
            text = '`' + c.property + '`：' + mdCode(c.before) + ' → ' + mdCode(c.after);
          } else if (c.type === 'text') {
            text = '文字：' + mdCode(c.before) + ' → ' + mdCode(c.after);
          } else if (c.type === 'remove') {
            text = '删除元素（原 HTML：' + mdCode(c.removedHtml || '') + '）';
          }
          lines.push('  - ' + text);
        });
      }
    });
    lines.push('');
    lines.push('## 二、修改清单');
    if (!changes.length) {
      lines.push('');
      lines.push('（无修改）');
    }
    changes.forEach(function (c, i) {
      lines.push('');
      lines.push('### 修改 #' + (i + 1) + ' · ' + (CHANGE_LABEL[c.type] || c.type));
      lines.push('');
      lines.push('- 选择器: ' + mdCode(c.selector));
      if (c.element) {
        lines.push('- 元素: ' + mdCode(elSummary(c.element)));
        if (c.element.text) lines.push('- 元素文本: ' + mdCode(truncate(c.element.text, 120)));
      }
      if (c.type === 'style' || c.type === 'move') {
        lines.push('- 属性: ' + mdCode(c.property));
        lines.push('- 修改前: ' + mdCode(c.before));
        lines.push('- 修改后: ' + mdCode(c.after));
      } else if (c.type === 'text') {
        lines.push('- 修改前: ' + mdCode(c.before));
        lines.push('- 修改后: ' + mdCode(c.after));
      } else if (c.type === 'remove') {
        lines.push('- 删除的 HTML: ' + mdCode(c.removedHtml || ''));
      }
    });
    lines.push('');
    return lines.join('\n');
  }

  async function doExport() {
    if (state.exporting) return;
    if (state.editingText) commitTextEdit();
    if (state.composing) {
      toast('请先完成或取消正在输入的标注');
      return;
    }
    if (!window.__PageCapture || typeof window.__PageCapture.snapshot !== 'function') {
      toast('采集器未就绪，请重新点击扩展图标启动编辑器');
      return;
    }
    syncOptionsFromPanel();
    state.exporting = true;
    updateToolbar();
    state.htmlPanel.status = '';
    state.htmlPanel.progress = { active: true, percent: 6, text: '采集页面 DOM…' };
    renderWorkbench();
    var progTimer = setInterval(function () {
      var pr = state.htmlPanel.progress;
      if (!pr || !pr.active) return;
      if (pr.percent < 92) {
        pr.percent = Math.min(92, Math.round(pr.percent + 4 + Math.random() * 5));
        pr.text = pr.percent < 22 ? '内联样式表…' : (pr.percent < 86 ? '下载资源并内联…' : '打包 ZIP…');
        var txtEl = ui.workbench && ui.workbench.querySelector('[data-role="export-progress-text"]');
        var pctEl = ui.workbench && ui.workbench.querySelector('[data-role="export-progress-percent"]');
        var barEl = ui.workbench && ui.workbench.querySelector('.pg-progress-inner');
        if (txtEl) txtEl.textContent = pr.text;
        if (pctEl) pctEl.textContent = pr.percent + '%';
        if (barEl) barEl.style.width = pr.percent + '%';
      }
    }, 380);
    toast('正在生成静态页并下载资源，完成后会下载 ZIP，请稍候…', 6000);
    try {
      var snap = window.__PageCapture.snapshot();
      var annotations = serializeAnnotations();
      var changes = serializeChanges();
      var data = {
        schema: 'pageglean.annotations/v1',
        page: {
          url: snap.url || location.href,
          title: snap.title || document.title,
          exportedAt: new Date().toISOString(),
          viewport: { width: window.innerWidth, height: window.innerHeight }
        },
        annotations: annotations,
        changes: changes
      };
      var payload = {
        html: snap.html,
        resources: snap.resources || [],
        options: state.config.options || { mode: 'inline', removeScripts: true, removeIframes: true, inlineJs: false },
        tabUrl: snap.url || location.href,
        tabTitle: snap.title || document.title,
        extraFiles: [
          { name: 'annotations.json', content: JSON.stringify(data, null, 2) },
          { name: 'ANNOTATIONS.md', content: buildMarkdown(data) }
        ],
        zipSuffix: '-design',
        exportKind: 'design'
      };
      var res = await sendMsg({ target: 'background', type: 'captureStatic', payload: payload });
      if (res && res.ok && res.data && res.data.ok) {
        var mb = (res.data.size / 1024 / 1024).toFixed(2);
        state.htmlPanel.progress = { active: false, percent: 100, text: '完成：' + res.data.fileCount + ' 个文件，' + mb + ' MB' };
        state.htmlPanel.status = '已生成 ' + res.data.fileCount + ' 个文件（' + mb + ' MB），ZIP 已开始下载';
        toast('导出完成：' + res.data.fileCount + ' 个文件，' + mb + ' MB，请查看浏览器下载', 4200);
      } else {
        var err = (res && res.error) || (res && res.data && res.data.error) || '未知错误';
        state.htmlPanel.progress = null;
        state.htmlPanel.status = '导出失败：' + err;
        toast('导出失败：' + err, 4500);
      }
    } catch (e) {
      state.htmlPanel.progress = null;
      state.htmlPanel.status = '导出失败：' + ((e && e.message) || e);
      toast('导出失败：' + ((e && e.message) || e), 4500);
    } finally {
      clearInterval(progTimer);
      state.exporting = false;
      updateToolbar();
      if (state.workbench.open) renderWorkbench();
    }
  }

  // ==================== 事件绑定 ====================

  function onWindowMousedown(e) {
    if (!state.active || isUiEvent(e)) return;
    if (state.editingText && state.editingText.el.contains(e.target)) return;
    if (state.editingText) commitTextEdit();
    if (state.composing) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.button !== 0) return;
    closeFlyouts();
    var el = pickTarget(e.target);
    var wantBox = state.tool === 'box' || (state.tool === 'select' && e.shiftKey);
    if (!wantBox && !el) return;
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    else e.stopPropagation();
    if (wantBox) {
      startBoxDrag(e, el);
      return;
    }
    if (state.tool === 'move') startMoveDrag(el, e);
  }

  function onWindowMousemove(e) {
    if (!state.active) return;
    if (state.toolbarDrag) {
      updateToolbarDrag(e);
      return;
    }
    if (state.boxDrag) {
      updateBoxDrag(e);
      return;
    }
    if (state.moveDrag) {
      updateMoveDrag(e);
      return;
    }
    if (isUiEvent(e)) {
      if (state.hover) { state.hover = null; scheduleOverlay(); }
      return;
    }
    if (state.editingText) return;
    if (state.tool === 'box') {
      if (state.hover) { state.hover = null; scheduleOverlay(); }
      return;
    }
    var el = pickTarget(e.target);
    if (el !== state.hover) {
      state.hover = el;
      scheduleOverlay();
    }
  }

  function onWindowMouseup(e) {
    if (!state.active) return;
    if (state.toolbarDrag) {
      endToolbarDrag();
      return;
    }
    if (state.boxDrag) {
      endBoxDrag(e);
      return;
    }
    if (state.moveDrag) endMoveDrag(e);
  }

  function onWindowClick(e) {
    if (!state.active || isUiEvent(e)) return;
    if (state.moveJustEnded || state.boxJustEnded) {
      state.moveJustEnded = false;
      state.boxJustEnded = false;
      e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      else e.stopPropagation();
      return;
    }
    if (state.moveDrag || state.boxDrag) return;
    if (state.editingText && state.editingText.el.contains(e.target)) return;
    if (state.composing) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    var el = pickTarget(e.target);
    if (!el) return;
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    else e.stopPropagation();
    if (state.tool === 'select' || state.tool === 'box') {
      if (e.shiftKey) toggleSelected(el);
      else selectEl(el);
    } else if (state.tool === 'annotate') openComposer(el, e.clientX, e.clientY);
    else if (state.tool === 'text') startTextEdit(el);
  }

  function onWindowDblclick(e) {
    if (!state.active || isUiEvent(e) || state.tool !== 'select' || state.moveDrag) return;
    if (state.editingText && state.editingText.el.contains(e.target)) return;
    if (state.composing) return;
    var el = pickTarget(e.target);
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    startTextEdit(el);
  }

  function onWindowFocusout(e) {
    if (!state.active || !state.editingText) return;
    if (e.target === state.editingText.el || state.editingText.el.contains(e.target)) {
      commitTextEdit();
    }
  }

  function onWindowKeydown(e) {
    if (!state.active) return;
    if (state.editingText) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        commitTextEdit();
        try {
          if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        } catch (err) { /* ignore */ }
      }
      return;
    }
    if (isUiEvent(e)) return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;

    var k = (e.key || '').toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === 'z') {
      e.preventDefault();
      e.stopPropagation();
      undo();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (k === 'v') {
      e.preventDefault();
      setTool('select');
    } else if (k === 'b') {
      e.preventDefault();
      setTool('box');
    } else if (k === 't') {
      e.preventDefault();
      setTool('text');
    } else if (k === 'a') {
      e.preventDefault();
      setTool('annotate');
    } else if (k === 'm') {
      e.preventDefault();
      setTool('move');
    } else if (k === 'escape') {
      e.preventDefault();
      if (state.composing) cancelComposer();
      else if (state.boxDrag) { state.boxDrag = null; if (ui.marquee) ui.marquee.style.display = 'none'; }
      else if (state.tool !== 'select') setTool('select', true);
      else selectEl(null);
    } else if ((k === 'delete' || k === 'backspace') && state.selection.length) {
      e.preventDefault();
      removeSelected();
    }
  }

  function bindWindowListeners() {
    if (listenersBound) return;
    listenersBound = true;
    window.addEventListener('mousedown', onWindowMousedown, true);
    window.addEventListener('mousemove', onWindowMousemove, true);
    window.addEventListener('mouseup', onWindowMouseup, true);
    window.addEventListener('click', onWindowClick, true);
    window.addEventListener('dblclick', onWindowDblclick, true);
    window.addEventListener('keydown', onWindowKeydown, true);
    window.addEventListener('scroll', scheduleOverlay, true);
    window.addEventListener('resize', scheduleOverlay, true);
    document.addEventListener('focusout', onWindowFocusout, true);
  }

  // ==================== 对外入口 ====================

  function openEditor(config) {
    if (config && config.options) {
      state.config.options = {
        mode: config.options.mode === 'assets' ? 'assets' : 'inline',
        removeScripts: config.options.removeScripts !== false,
        removeIframes: config.options.removeIframes !== false,
        inlineJs: config.options.inlineJs === true
      };
    } else {
      loadSavedOptions();
    }
    buildUi();
    bindWindowListeners();
    state.active = true;
    host.style.display = 'block';
    renderPanel();
    if (state.workbench.open) renderWorkbench();
    refreshOverlays();
    if (!state.editingText) {
      toast('编辑器已开启：点元素选择 / 改样式，双击或 T 改文字，A 标记，M 拖拽移动，左侧图片图标抓图，下载图标生成 HTML', 4200);
    }
  }

  function closeEditor() {
    if (state.editingText) commitTextEdit();
    if (state.composing) cancelComposer();
    endToolbarDrag();
    state.boxDrag = null;
    if (ui.marquee) ui.marquee.style.display = 'none';
    state.moveDrag = null;
    closeWorkbench();
    if (state.tool !== 'select') { state.tool = 'select'; }
    state.active = false;
    state.hover = null;
    if (host) host.style.display = 'none';
    syncAnnotationAttrs();
  }

  window.__PageEditor = {
    open: openEditor,
    close: closeEditor,
    toggle: function (config) {
      if (state.active) closeEditor();
      else openEditor(config);
    },
    isOpen: function () { return state.active; }
  };
})();
