/*
 * Offscreen 文档：负责下载资源、内联/本地化、生成 ZIP 并触发下载。
 * 运行在 offscreen document 中，具备 DOM / Blob / CompressionStream 等能力。
 */
(function () {
  'use strict';

  var TOKEN_PREFIX = '__PCCAP_';
  var TOKEN_SUFFIX = '__';
  var URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function absUrl(u, base) {
    try { return new URL(u, base).href; } catch (e) { return null; }
  }
  function isHttp(u) { return /^https?:/i.test(u); }

  var MIME_BY_EXT = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp',
    ico: 'image/x-icon', tif: 'image/tiff', tiff: 'image/tiff',
    css: 'text/css', js: 'application/javascript', mjs: 'application/javascript',
    json: 'application/json', woff: 'font/woff', woff2: 'font/woff2',
    ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac'
  };
  var EXT_BY_MIME = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
    'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/x-icon': 'ico',
    'text/css': 'css', 'application/javascript': 'js', 'text/javascript': 'js',
    'font/woff': 'woff', 'font/woff2': 'woff2', 'font/ttf': 'ttf', 'font/otf': 'otf',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav'
  };

  function guessExt(url) {
    try {
      var m = /\.([a-zA-Z0-9]{1,8})(?:$|[?#])/.exec(new URL(url).pathname);
      return m ? m[1].toLowerCase() : '';
    } catch (e) { return ''; }
  }
  function mimeByExt(ext) { return MIME_BY_EXT[ext] || ''; }
  function extFromMime(mime) { return EXT_BY_MIME[(mime || '').split(';')[0].trim()] || ''; }
  function guessMime(url) { return mimeByExt(guessExt(url)); }

  function sendToPopup(payload) {
    try {
      chrome.runtime.sendMessage(Object.assign({ target: 'popup' }, payload)).catch(function () {});
    } catch (e) { /* popup 可能已关闭 */ }
  }

  async function fetchBytes(url, referrer) {
    var opts = { credentials: 'include' };
    if (referrer) {
      try {
        opts.referrer = referrer;
        opts.referrerPolicy = 'unsafe-url';
      } catch (e) { /* ignore */ }
    }
    var resp = await fetch(url, opts);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    var buf = await resp.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType: resp.headers.get('content-type') || ''
    };
  }

  function bytesToBase64(u8) {
    var CHUNK = 0x8000;
    var out = [];
    for (var i = 0; i < u8.length; i += CHUNK) {
      out.push(String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK)));
    }
    return btoa(out.join(''));
  }

  async function runPool(items, concurrency, worker) {
    var idx = 0;
    var running = 0;
    return new Promise(function (resolve, reject) {
      function next() {
        while (running < concurrency && idx < items.length) {
          var item = items[idx++];
          running++;
          worker(item).then(function () {
            running--;
            next();
          }).catch(function (e) {
            running--;
            next();
          });
        }
        if (idx >= items.length && running === 0) resolve();
      }
      next();
    });
  }

  function sanitizeFileName(name) {
    return String(name || 'page').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80);
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    return new Promise(function (resolve) {
      var done = false;
      try {
        chrome.downloads.download({ url: url, filename: filename, saveAs: false }, function () {
          if (chrome.runtime.lastError) {
            if (!done) { done = true; anchorDownload(url, filename); }
          }
          setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
          resolve();
        });
      } catch (e) {
        anchorDownload(url, filename);
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        resolve();
      }
    });
  }

  function anchorDownload(url, filename) {
    try {
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) { /* ignore */ }
  }

  // ==================== 静态页生成 ====================

  async function captureStatic(payload) {
    var html = payload.html;
    var resources = payload.resources || [];
    var options = payload.options || {};
    var tabUrl = payload.tabUrl || '';
    var tabTitle = payload.tabTitle || '';
    var mode = options.mode === 'assets' ? 'assets' : 'inline';

    sendToPopup({ type: 'progress', phase: 'init', message: '初始化资源表…' });

    var idByUrl = new Map();
    var resMap = new Map(); // id -> {url, kind, ext, mime, bytes, ok, value}
    var nextId = 0;

    function token(id) { return TOKEN_PREFIX + id + TOKEN_SUFFIX; }

    // 预填充 collector 传来的资源（沿用其 id）
    resources.forEach(function (r) {
      idByUrl.set(r.url, r.id);
      resMap.set(r.id, {
        url: r.url, kind: r.kind, ext: r.ext || guessExt(r.url),
        mime: r.mime || guessMime(r.url), bytes: null, ok: false, value: r.url
      });
      if (r.id + 1 > nextId) nextId = r.id + 1;
    });

    function register(url, kind) {
      var a = absUrl(url);
      if (!a || !isHttp(a)) return null;
      if (idByUrl.has(a)) return idByUrl.get(a);
      var id = nextId++;
      var ext = guessExt(a);
      idByUrl.set(a, id);
      resMap.set(id, { url: a, kind: kind, ext: ext, mime: mimeByExt(ext), bytes: null, ok: false, value: a });
      return id;
    }

    // A. 处理外部 CSS：拉取文本并 token 化其内部 url()，然后 <link> -> <style>
    sendToPopup({ type: 'progress', phase: 'css', message: '内联样式表…' });
    var cssTextById = new Map();
    for (var i = 0; i < resources.length; i++) {
      var r = resources[i];
      if (r.kind !== 'css') continue;
      var text = '';
      try {
        var resp = await fetch(r.url, { credentials: 'include' });
        if (resp.ok) text = await resp.text();
      } catch (e) { text = ''; }

      if (text) {
        text = text.replace(URL_RE, function (m, q, u) {
          u = (u || '').trim();
          if (!u || /^data:/i.test(u) || u.charAt(0) === '#') return m;
          var a = absUrl(u, r.url);
          if (!a || !isHttp(a)) return m;
          var ext = guessExt(a);
          var kind = /woff2?|ttf|otf|eot/i.test(ext) ? 'font'
            : /\.(mp4|webm|mov|mp3|wav|ogg|flac)$/i.test(a) ? 'media'
            : 'img';
          var id = register(a, kind);
          if (id == null) return m; // 无法注册时保留原样式，避免写入 __PCCAP_null__
          return 'url("' + token(id) + '")';
        });
        cssTextById.set(r.id, text);
      }
    }
    for (var j = 0; j < resources.length; j++) {
      var rr = resources[j];
      if (rr.kind !== 'css') continue;
      var t = token(rr.id);
      var linkRe = new RegExp('<link\\b[^>]*\\bhref\\s*=\\s*["\']' + escapeRegExp(t) + '["\'][^>]*>', 'i');
      var text2 = cssTextById.get(rr.id);
      if (text2 != null) {
        html = html.replace(linkRe, '<style data-capture="' + escapeAttr(rr.url) + '">' + text2 + '</style>');
      } else {
        html = html.replace(linkRe, '');
      }
    }

    function escapeAttr(s) {
      return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // B. 决定哪些资源需要二进制下载（css 已内联为文本）
    var downloadIds = [];
    var jsLocalize = options.inlineJs === true;
    resMap.forEach(function (res, id) {
      if (res.kind === 'css') return;
      if (res.kind === 'js' && !jsLocalize) return; // 默认保留外链脚本
      downloadIds.push(id);
    });

    sendToPopup({ type: 'progress', phase: 'resources', message: '下载资源 0/' + downloadIds.length, current: 0, total: downloadIds.length });
    var done = 0;
    await runPool(downloadIds, 6, async function (id) {
      var res = resMap.get(id);
      try {
        var r2 = await fetchBytes(res.url, tabUrl);
        res.bytes = r2.bytes;
        res.ok = true;
        var ct = (r2.contentType || '').split(';')[0].trim();
        if (ct) res.mime = ct;
        else if (!res.mime) res.mime = guessMime(res.url);
      } catch (e) {
        res.ok = false;
      }
      done++;
      sendToPopup({ type: 'progress', phase: 'resources', message: '下载资源 ' + done + '/' + downloadIds.length, current: done, total: downloadIds.length });
    });

    // C. 生成替换值（dataURI 或 相对路径）
    var assetFiles = [];
    var usedNames = new Map(); // 目录 -> Set

    function assetName(res) {
      var base = '';
      try {
        base = decodeURIComponent(new URL(res.url).pathname.split('/').pop());
      } catch (e) { base = ''; }
      if (!base) base = 'asset';
      base = base.replace(/[^\w.\-]+/g, '_').replace(/^_+|_+$/g, '') || 'asset';
      var ext = res.ext || extFromMime(res.mime);
      if (ext && base.toLowerCase().indexOf('.' + ext) < 0) base += '.' + ext;
      return base;
    }

    resMap.forEach(function (res, id) {
      if (res.kind === 'css') { res.value = res.url; return; }
      if (!res.ok) { res.value = res.url; return; }

      if (mode === 'inline') {
        if (res.kind === 'js') {
          res.value = 'data:' + (res.mime || 'application/javascript') + ';base64,' + bytesToBase64(res.bytes);
        } else {
          res.value = 'data:' + (res.mime || 'application/octet-stream') + ';base64,' + bytesToBase64(res.bytes);
        }
      } else {
        var dir = res.kind === 'img' ? 'assets/img'
          : res.kind === 'font' ? 'assets/font'
          : res.kind === 'media' ? 'assets/media'
          : res.kind === 'js' ? 'assets/js'
          : 'assets/misc';
        if (!usedNames.has(dir)) usedNames.set(dir, new Set());
        var set = usedNames.get(dir);
        var name = assetName(res);
        var rel = dir + '/' + name;
        var n = 1;
        while (set.has(rel)) {
          var dot = name.lastIndexOf('.');
          var stem = dot > 0 ? name.slice(0, dot) : name;
          var ext2 = dot > 0 ? name.slice(dot) : '';
          rel = dir + '/' + stem + '_' + (n++) + ext2;
        }
        set.add(rel);
        res.value = rel;
        assetFiles.push({ name: rel, data: res.bytes });
      }
    });

    // D. token -> value（css 的 token 已通过 <style> 替换，无需处理）
    resMap.forEach(function (res, id) {
      if (res.kind === 'css') return;
      var t = token(id);
      html = html.split(t).join(res.value);
    });
    // 清理任何残留 token（防御）
    html = html.replace(/__PCCAP_\d+__/g, function (m) {
      var id = parseInt(m.slice(TOKEN_PREFIX.length, -TOKEN_SUFFIX.length), 10);
      var res = resMap.get(id);
      return res ? res.url : '';
    });

    // E. 按选项移除元素
    if (options.removeScripts !== false) {
      html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    }
    if (options.removeIframes !== false) {
      html = html.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
    }
    html = html.replace(/<base\b[^>]*>/gi, '');
    html = html.replace(/<meta[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '');

    // F. 插入来源注释
    var banner = '<!--\n  页面设计参考静态页\n  来源: ' + (tabUrl || '') +
      '\n  标题: ' + (tabTitle || '') +
      '\n  捕获时间: ' + new Date().toISOString();
    if (payload.exportKind === 'design') {
      banner += '\n  说明: 本页包含人工标注与修改，详见同目录 ANNOTATIONS.md / annotations.json';
    }
    banner += '\n-->\n';
    html = html.replace(/(<html[^>]*>)/i, '$1\n' + banner);

    // G. 组装并下载
    sendToPopup({ type: 'progress', phase: 'zip', message: '打包 ZIP…' });
    var files = [{ name: 'index.html', data: new TextEncoder().encode(html) }];
    if (assetFiles.length) files = files.concat(assetFiles);
    if (Array.isArray(payload.extraFiles)) {
      payload.extraFiles.forEach(function (f) {
        if (!f || !f.name) return;
        var name = String(f.name).replace(/^\/+/, '').replace(/\.\.+/g, '');
        if (!name) return;
        files.push({ name: name, data: new TextEncoder().encode(String(f.content == null ? '' : f.content)) });
      });
    }
    var zipBlob = await PageCaptureZip.buildZip(files);
    var zipName = sanitizeFileName(tabTitle || 'page') +
      (payload.zipSuffix ? sanitizeFileName(payload.zipSuffix) : '') + '.zip';
    await downloadBlob(zipBlob, zipName);

    return { ok: true, size: zipBlob.size, fileCount: files.length, htmlSize: html.length };
  }

  // ==================== 图片下载 ====================

  async function downloadImages(payload) {
    var images = payload.images || [];
    var tabTitle = payload.tabTitle || '';
    var files = [];
    var used = new Set();
    var done = 0;

    sendToPopup({ type: 'progress', phase: 'images', message: '下载图片 0/' + images.length, current: 0, total: images.length });

    for (var i = 0; i < images.length; i++) {
      var img = images[i];
      try {
        var r = await fetchBytes(img.url, payload.tabUrl || null);
        var mime = (r.contentType || '').split(';')[0].trim() || img.mime || guessMime(img.url);
        var ext = extFromMime(mime) || img.ext || 'bin';
        var base = (img.alt || '').trim().replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 40);
        if (!base) {
          try { base = decodeURIComponent(new URL(img.url).pathname.split('/').pop()) || 'image'; } catch (e) { base = 'image'; }
          base = base.replace(/[^\w.-]+/g, '_');
        }
        var name = base + '.' + ext;
        var n = 1;
        while (used.has(name)) name = base + '_' + (n++) + '.' + ext;
        used.add(name);
        files.push({ name: name, data: r.bytes });
      } catch (e) { /* 单个失败跳过 */ }
      done++;
      sendToPopup({ type: 'progress', phase: 'images', message: '下载图片 ' + done + '/' + images.length, current: done, total: images.length });
    }

    if (!files.length) return { ok: false, error: '没有可下载的图片' };
    sendToPopup({ type: 'progress', phase: 'zip', message: '打包 ZIP…' });
    var zipBlob = await PageCaptureZip.buildZip(files);
    await downloadBlob(zipBlob, sanitizeFileName(tabTitle || 'page') + '-images.zip');
    return { ok: true, size: zipBlob.size, fileCount: files.length };
  }

  // ==================== 消息处理 ====================

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || msg.target !== 'offscreen') return;
    // 握手：background 用它确认本文档的监听器已就绪，避免刚创建就投递任务导致
    // “Could not establish connection. Receiving end does not exist.”
    if (msg.type === 'ping') {
      sendResponse({ pong: true });
      return;
    }
    (async function () {
      try {
        if (msg.type === 'captureStatic') {
          sendResponse({ ok: true, data: await captureStatic(msg.payload) });
        } else if (msg.type === 'downloadImages') {
          sendResponse({ ok: true, data: await downloadImages(msg.payload) });
        } else {
          sendResponse({ ok: false, error: '未知任务' });
        }
      } catch (e) {
        sendToPopup({ type: 'progress', phase: 'error', message: String((e && e.message) || e) });
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  });
})();
