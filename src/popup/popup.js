/*
 * Popup 交互逻辑。
 * - 通过 chrome.scripting 向当前页注入采集器
 * - 图片抓取 / 静态页生成 / 下载（经 background -> offscreen）
 */
(function () {
  'use strict';

  var currentTab = null;
  var images = [];
  var selected = new Set();

  // ==================== 基础工具 ====================
  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.from(document.querySelectorAll(sel)); }

  function getActiveTab() {
    return new Promise(function (resolve, reject) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
        resolve(tabs && tabs[0] || null);
      });
    });
  }

  function injectCollector(tabId) {
    return chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ['src/content/collector.js']
    });
  }

  function callCollector(tabId, method) {
    return chrome.scripting.executeScript({
      target: { tabId: tabId },
      func: function (m) { return window.__PageCapture ? window.__PageCapture[m]() : null; },
      args: [method]
    });
  }

  function sendToBackground(msg) {
    return chrome.runtime.sendMessage(Object.assign({ target: 'background' }, msg));
  }

  function showProgress(visible) {
    $('#progress-wrap').classList.toggle('hidden', !visible);
  }
  function setProgress(percent, text) {
    $('#progress-inner').style.width = Math.max(0, Math.min(100, percent)) + '%';
    $('#progress-text').textContent = text || '处理中…';
  }

  // ==================== Tab 切换 ====================
  $$('.tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      $$('.tab').forEach(function (b) { b.classList.toggle('active', b === btn); });
      $('#panel-images').classList.toggle('active', btn.dataset.tab === 'images');
      $('#panel-html').classList.toggle('active', btn.dataset.tab === 'html');
    });
  });

  // ==================== 图片抓取 ====================
  function renderImages() {
    var grid = $('#image-grid');
    var minSize = parseInt($('#min-size').value, 10) || 0;
    var list = images.filter(function (img) {
      if (minSize <= 0) return true;
      if (!img.width || !img.height) return true; // 无尺寸信息保留（如 CSS 背景图）
      return img.width >= minSize && img.height >= minSize;
    });

    grid.classList.toggle('empty', list.length === 0);
    if (!list.length) {
      grid.innerHTML = '<div class="empty-tip">未找到符合条件的图片</div>';
    } else {
      grid.innerHTML = '';
      list.forEach(function (img, idx) {
        var card = document.createElement('div');
        card.className = 'image-card' + (selected.has(img.url) ? ' selected' : '');
        var wrap = document.createElement('div');
        wrap.className = 'thumb-wrap';
        var thumb = document.createElement('img');
        thumb.className = 'thumb';
        thumb.loading = 'lazy';
        thumb.src = img.url;
        thumb.onerror = function () {
          var box = document.createElement('div');
          box.className = 'img-broken'; box.textContent = '无法预览';
          wrap.replaceChild(box, thumb);
        };
        wrap.appendChild(thumb);
        wrap.addEventListener('click', function (e) { e.stopPropagation(); openViewer(list, idx); });
        var check = document.createElement('div');
        check.className = 'check';
        check.textContent = selected.has(img.url) ? '✓' : '';
        var badge = document.createElement('div');
        badge.className = 'badge';
        badge.textContent = (img.sources && img.sources[0]) || 'img';
        var meta = document.createElement('div');
        meta.className = 'meta';
        var sizeText = img.width && img.height ? (img.width + '×' + img.height) : (img.ext || '未知类型');
        meta.innerHTML = '<div class="size">' + sizeText + '</div>';

        card.appendChild(wrap);
        card.appendChild(check);
        card.appendChild(badge);
        card.appendChild(meta);
        card.addEventListener('click', function () { toggleSelect(img.url); });
        grid.appendChild(card);
      });
    }
    updateImageSummary();
  }

  function toggleSelect(url) {
    if (selected.has(url)) selected.delete(url);
    else selected.add(url);
    renderImages();
  }

  function updateImageSummary() {
    var minSize = parseInt($('#min-size').value, 10) || 0;
    var list = images.filter(function (img) {
      if (minSize <= 0) return true;
      if (!img.width || !img.height) return true;
      return img.width >= minSize && img.height >= minSize;
    });
    $('#image-summary').textContent = '共 ' + images.length + ' 张 / 显示 ' + list.length + ' / 已选 ' + selected.size;
    $('#btn-download-images').disabled = selected.size === 0;
    $('#btn-copy-urls').disabled = selected.size === 0;
  }

  $('#btn-scan').addEventListener('click', async function () {
    if (!currentTab) return;
    var btn = $('#btn-scan');
    btn.disabled = true; btn.textContent = '扫描中…';
    try {
      await injectCollector(currentTab.id);
      var res = await callCollector(currentTab.id, 'collectImages');
      images = (res && res[0] && res[0].result && res[0].result.images) || [];
      selected = new Set(images.map(function (i) { return i.url; }));
      renderImages();
    } catch (e) {
      $('#image-summary').textContent = '扫描失败：' + ((e && e.message) || e);
    } finally {
      btn.disabled = false; btn.textContent = '重新扫描';
    }
  });

  $('#btn-select-all').addEventListener('click', function () {
    selected = new Set(images.map(function (i) { return i.url; }));
    renderImages();
  });
  $('#btn-select-none').addEventListener('click', function () {
    selected = new Set();
    renderImages();
  });
  $('#min-size').addEventListener('change', renderImages);

  $('#btn-download-images').addEventListener('click', async function () {
    if (!selected.size) return;
    var chosen = images.filter(function (i) { return selected.has(i.url); });
    showProgress(true); setProgress(0, '准备下载 ' + chosen.length + ' 张图片…');
    try {
      var res = await sendToBackground({
        type: 'downloadImages',
        payload: { images: chosen, tabTitle: (currentTab && currentTab.title) || '', tabUrl: (currentTab && currentTab.url) || '' }
      });
      if (res && res.ok && res.data && res.data.ok) {
        setProgress(100, '已下载 ' + res.data.fileCount + ' 张图片');
      } else {
        setProgress(0, '下载失败：' + ((res && res.error) || ((res && res.data && res.data.error) || '未知错误')));
      }
    } catch (e) {
      setProgress(0, '下载失败：' + ((e && e.message) || e));
    }
    setTimeout(function () { showProgress(false); }, 3000);
  });

  $('#btn-copy-urls').addEventListener('click', async function () {
    var urls = images.filter(function (i) { return selected.has(i.url); }).map(function (i) { return i.url; });
    if (!urls.length) return;
    try {
      await navigator.clipboard.writeText(urls.join('\n'));
      $('#image-summary').textContent = '已复制 ' + urls.length + ' 个 URL';
    } catch (e) {
      $('#image-summary').textContent = '复制失败';
    }
  });

  // ==================== 大图预览 ====================
  var viewerList = [];
  var viewerIndex = 0;

  function openViewer(list, index) {
    viewerList = list;
    viewerIndex = index;
    $('#viewer').classList.remove('hidden');
    renderViewer();
  }

  function renderViewer() {
    var img = viewerList[viewerIndex];
    if (!img) return;
    $('#viewer-img').src = img.url;
    $('#viewer-img').alt = img.alt || '';
    $('#viewer-count').textContent = (viewerIndex + 1) + ' / ' + viewerList.length;
    var parts = [];
    if (img.width && img.height) parts.push(img.width + '×' + img.height);
    parts.push((img.sources && img.sources[0]) || 'img');
    if (img.ext) parts.push(img.ext);
    $('#viewer-info').textContent = parts.join(' · ');
    var single = viewerList.length <= 1;
    $('#viewer-prev').disabled = single;
    $('#viewer-next').disabled = single;
  }

  function closeViewer() {
    $('#viewer').classList.add('hidden');
    $('#viewer-img').src = '';
  }

  function viewerPrev() {
    if (viewerList.length <= 1) return;
    viewerIndex = (viewerIndex - 1 + viewerList.length) % viewerList.length;
    renderViewer();
  }
  function viewerNext() {
    if (viewerList.length <= 1) return;
    viewerIndex = (viewerIndex + 1) % viewerList.length;
    renderViewer();
  }

  $('#viewer-close').addEventListener('click', closeViewer);
  $('#viewer-prev').addEventListener('click', viewerPrev);
  $('#viewer-next').addEventListener('click', viewerNext);
  $('#viewer-open').addEventListener('click', function () {
    var img = viewerList[viewerIndex];
    if (img) window.open(img.url, '_blank');
  });
  $('#viewer').addEventListener('click', function (e) {
    if (e.target === this) closeViewer();
  });
  document.addEventListener('keydown', function (e) {
    if ($('#viewer').classList.contains('hidden')) return;
    if (e.key === 'Escape') closeViewer();
    else if (e.key === 'ArrowLeft') viewerPrev();
    else if (e.key === 'ArrowRight') viewerNext();
  });

  // ==================== 静态页生成 ====================
  $('#btn-capture').addEventListener('click', async function () {
    if (!currentTab) return;
    var btn = $('#btn-capture');
    btn.disabled = true; btn.textContent = '正在采集页面…';
    showProgress(true); setProgress(0, '采集页面 DOM…');
    try {
      await injectCollector(currentTab.id);
      var res = await callCollector(currentTab.id, 'snapshot');
      var snap = res && res[0] && res[0].result;
      if (!snap || !snap.html) throw new Error('页面采集失败');

      var mode = document.querySelector('input[name="mode"]:checked').value;
      var payload = {
        html: snap.html,
        resources: snap.resources || [],
        options: {
          mode: mode,
          removeScripts: $('#opt-remove-scripts').checked,
          removeIframes: $('#opt-remove-iframes').checked,
          inlineJs: $('#opt-inline-js').checked
        },
        tabUrl: snap.url || (currentTab && currentTab.url) || '',
        tabTitle: snap.title || (currentTab && currentTab.title) || ''
      };

      setProgress(5, '开始下载并内联资源…');
      var r = await sendToBackground({ type: 'captureStatic', payload: payload });
      if (r && r.ok && r.data && r.data.ok) {
        var mb = (r.data.size / 1024 / 1024).toFixed(2);
        setProgress(100, '完成：' + r.data.fileCount + ' 个文件，' + mb + ' MB');
      } else {
        setProgress(0, '生成失败：' + ((r && r.error) || ((r && r.data && r.data.error) || '未知错误')));
      }
    } catch (e) {
      setProgress(0, '生成失败：' + ((e && e.message) || e));
    } finally {
      btn.disabled = false; btn.textContent = '生成静态页并下载 ZIP';
      setTimeout(function () { showProgress(false); }, 4000);
    }
  });

  // ==================== 进度监听 ====================
  chrome.runtime.onMessage.addListener(function (msg) {
    if (!msg || msg.target !== 'popup') return;
    if (msg.type === 'progress') {
      showProgress(true);
      if (msg.phase === 'error') {
        setProgress(0, msg.message || '发生错误');
        return;
      }
      var percent = 0;
      if (msg.phase === 'css') percent = 8;
      else if (msg.phase === 'resources') {
        var total = msg.total || 1;
        percent = 8 + Math.round((msg.current / total) * 82);
      } else if (msg.phase === 'images') {
        var t2 = msg.total || 1;
        percent = 5 + Math.round((msg.current / t2) * 90);
      } else if (msg.phase === 'zip') percent = 95;
      setProgress(percent, msg.message || '处理中…');
    }
  });

  // ==================== 初始化 ====================
  (async function init() {
    try {
      currentTab = await getActiveTab();
      if (currentTab) {
        $('#page-title').textContent = currentTab.title || currentTab.url || '当前页面';
      }
      // 恢复保存的选项
      var stored = await chrome.storage.sync.get(['mode', 'removeScripts', 'removeIframes', 'inlineJs']);
      if (stored.mode) {
        var radio = document.querySelector('input[name="mode"][value="' + stored.mode + '"]');
        if (radio) radio.checked = true;
      }
      if (typeof stored.removeScripts === 'boolean') $('#opt-remove-scripts').checked = stored.removeScripts;
      if (typeof stored.removeIframes === 'boolean') $('#opt-remove-iframes').checked = stored.removeIframes;
      if (typeof stored.inlineJs === 'boolean') $('#opt-inline-js').checked = stored.inlineJs;
    } catch (e) { /* ignore */ }
  })();

  // 保存选项
  ['change', 'click'].forEach(function (evt) {
    document.addEventListener(evt, function () {
      var mode = document.querySelector('input[name="mode"]:checked');
      chrome.storage.sync.set({
        mode: mode ? mode.value : 'inline',
        removeScripts: $('#opt-remove-scripts').checked,
        removeIframes: $('#opt-remove-iframes').checked,
        inlineJs: $('#opt-inline-js').checked
      });
    });
  });
})();
