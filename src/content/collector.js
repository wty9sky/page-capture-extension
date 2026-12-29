/*
 * 页面采集器（content script，isolated world）。
 * 通过 chrome.scripting.executeScript 注入，定义 window.__PageCapture，
 * 提供两个入口：
 *   - collectImages(): 收集页面所有图片（含 CSS 背景/遮罩/边框等）
 *   - snapshot():     克隆页面 DOM，将资源引用 token 化并序列化为静态 HTML
 */
(function () {
  if (window.__PageCapture) return;

  var TOKEN_PREFIX = '__PCCAP_';
  var TOKEN_SUFFIX = '__';

  var URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;

  function absUrl(url, base) {
    if (url == null) return null;
    var s = String(url).trim();
    if (!s) return null;
    try { return new URL(s, base || document.baseURI).href; } catch (e) { return null; }
  }
  function isHttp(u) { return /^https?:/i.test(u); }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function guessExt(url) {
    try {
      var m = /\.([a-zA-Z0-9]{1,8})(?:$|[?#])/.exec(new URL(url).pathname);
      return m ? m[1].toLowerCase() : '';
    } catch (e) { return ''; }
  }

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
  function mimeByExt(ext) { return MIME_BY_EXT[ext] || ''; }

  // 非图片类资源扩展名：图片抓取一律排除（脚本/样式/字体/音视频/文档等）
  var NON_IMAGE_EXT = {
    js: 1, mjs: 1, cjs: 1, jsx: 1, ts: 1, tsx: 1, css: 1, json: 1, map: 1,
    html: 1, htm: 1, xml: 1, txt: 1, md: 1,
    woff: 1, woff2: 1, ttf: 1, otf: 1, eot: 1,
    mp4: 1, webm: 1, mov: 1, m4v: 1, mp3: 1, wav: 1, ogg: 1, flac: 1, aac: 1
  };
  function isNonImageExt(ext) { return !!NON_IMAGE_EXT[ext]; }

  // 按扩展名判定资源类型；无法判断时使用 fallback
  function classifyKind(url, fallback) {
    var ext = guessExt(url);
    if (!ext) return fallback || 'img';
    if (isNonImageExt(ext)) {
      if (/^(js|mjs|cjs|jsx|ts|tsx)$/.test(ext)) return 'js';
      if (ext === 'css') return 'css';
      if (/^(woff2?|ttf|otf|eot)$/.test(ext)) return 'font';
      if (/^(mp4|webm|mov|m4v|mp3|wav|ogg|flac|aac)$/.test(ext)) return 'media';
      return 'other';
    }
    return 'img';
  }

  function kindPriority(k) {
    return { css: 0, js: 1, media: 2, img: 3, font: 4 }[k] != null
      ? { css: 0, js: 1, media: 2, img: 3, font: 4 }[k]
      : 5;
  }

  function collectCssUrls(cssText, base, target) {
    if (!cssText) return;
    URL_RE.lastIndex = 0;
    var m;
    while ((m = URL_RE.exec(cssText))) {
      var u = m[2] && m[2].trim();
      if (!u) continue;
      if (/^data:/i.test(u) || u.charAt(0) === '#') continue;
      if (/^[\w-]+\(/i.test(u)) continue; // image-set() 等函数
      var a = absUrl(u, base);
      if (a && isHttp(a)) target.add(a);
    }
  }

  function collectRules(rules, base, onUrl) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      try {
        if (r.style) {
          var set = new Set();
          collectCssUrls(r.style.cssText, base, set);
          set.forEach(function (u) { onUrl(u, r); });
        }
        if (r.cssRules) collectRules(r.cssRules, base, onUrl);
      } catch (e) { /* ignore */ }
    }
  }

  // 收集页面所有资源 URL（含图片/样式/脚本/字体/媒体），去重
  function collectAllResourceUrls() {
    var urls = new Map(); // absoluteUrl -> { kinds:Set, sources:Set }

    function add(url, kind, source) {
      if (url == null) return;
      var a = absUrl(url);
      if (!a || !isHttp(a)) return;
      if (!urls.has(a)) urls.set(a, { kinds: new Set(), sources: new Set() });
      var e = urls.get(a);
      e.kinds.add(kind);
      if (source) e.sources.add(source);
    }
    function addSrcset(srcset, kind, source) {
      if (!srcset) return;
      String(srcset).split(',').forEach(function (c) {
        var u = c.trim().split(/\s+/)[0];
        if (u) add(u, kind, source);
      });
    }

    // 1. 显式标签
    document.querySelectorAll('img').forEach(function (el) {
      add(el.currentSrc, 'img', 'IMG');
      add(el.getAttribute('src'), 'img', 'IMG');
      addSrcset(el.getAttribute('srcset'), 'img', 'srcset');
      ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-echo'].forEach(function (a) {
        add(el.getAttribute(a), 'img', '懒加载属性');
      });
    });
    document.querySelectorAll('source').forEach(function (el) {
      addSrcset(el.getAttribute('srcset'), 'img', 'srcset');
      add(el.getAttribute('src'), 'img', 'SOURCE');
    });
    document.querySelectorAll('video').forEach(function (el) {
      add(el.getAttribute('poster'), 'img', 'VIDEO 封面');
      add(el.getAttribute('src'), 'media', 'VIDEO');
    });
    document.querySelectorAll('audio').forEach(function (el) {
      add(el.getAttribute('src'), 'media', 'AUDIO');
    });
    document.querySelectorAll('input[type=image]').forEach(function (el) {
      add(el.getAttribute('src'), 'img', 'INPUT');
    });
    document.querySelectorAll('embed').forEach(function (el) {
      add(el.getAttribute('src'), 'media', 'EMBED');
    });
    document.querySelectorAll('object').forEach(function (el) {
      add(el.getAttribute('data'), 'media', 'OBJECT');
    });
    document.querySelectorAll('link').forEach(function (el) {
      var rel = (el.getAttribute('rel') || '').toLowerCase().trim().split(/\s+/);
      var href = el.getAttribute('href');
      if (!href) return;
      if (rel.indexOf('stylesheet') >= 0) add(href, 'css', 'CSS 文件');
      else if (rel.indexOf('icon') >= 0 || rel.indexOf('apple-touch-icon') >= 0) add(href, 'img', 'ICON');
      else if (rel.indexOf('preload') >= 0) {
        // 仅 as=image（或未声明 as 且扩展名确为图片）才按图片收集；脚本/样式/字体等预加载不计入图片抓取
        var as = (el.getAttribute('as') || '').toLowerCase();
        if (!as || as === 'image') {
          if (classifyKind(href, 'img') === 'img') add(href, 'img', 'PRELOAD');
        } else if (as === 'script') add(href, 'js', 'PRELOAD');
        else if (as === 'style') add(href, 'css', 'PRELOAD');
        else if (as === 'font') add(href, 'font', 'PRELOAD');
      }
    });
    document.querySelectorAll('script').forEach(function (el) {
      add(el.getAttribute('src'), 'js', 'SCRIPT');
    });
    // SVG
    document.querySelectorAll('image').forEach(function (el) {
      add(el.getAttribute('href'), 'img', 'SVG image');
      add(el.getAttributeNS('http://www.w3.org/1999/xlink', 'href'), 'img', 'SVG image');
    });
    document.querySelectorAll('use').forEach(function (el) {
      add(el.getAttribute('href'), 'img', 'SVG use');
    });
    // meta og:image / twitter:image
    document.querySelectorAll(
      'meta[property="og:image"], meta[name="og:image"], meta[property="og:image:url"], meta[name="twitter:image"]'
    ).forEach(function (el) {
      add(el.getAttribute('content'), 'img', 'META');
    });

    // 2. computed style（背景 / 遮罩 / 边框 / 列表项图片），含 ::before/::after
    var props = ['background-image', 'mask-image', 'border-image-source', 'list-style-image'];
    var allEls = document.querySelectorAll('*');
    for (var i = 0; i < allEls.length; i++) {
      var el = allEls[i];
      var cs;
      try { cs = getComputedStyle(el); } catch (e) { continue; }
      for (var p = 0; p < props.length; p++) {
        var s = new Set();
        collectCssUrls(cs[props[p]], document.baseURI, s);
        s.forEach(function (u) { add(u, classifyKind(u, 'img'), 'CSS 背景/遮罩'); });
      }
      ['::before', '::after'].forEach(function (pe) {
        var c;
        try { c = getComputedStyle(el, pe); } catch (e) { return; }
        for (var q = 0; q < props.length; q++) {
          var t = new Set();
          collectCssUrls(c[props[q]], document.baseURI, t);
          t.forEach(function (u) { add(u, classifyKind(u, 'img'), '伪元素背景'); });
        }
      });
    }

    // 3. 可读样式表里的 url()（内联 <style> 与同源 CSS）
    var sheets = document.styleSheets;
    for (var j = 0; j < sheets.length; j++) {
      var sheet = sheets[j];
      try {
        if (sheet.cssRules) {
          collectRules(sheet.cssRules, sheet.href || document.baseURI, function (u, rule) {
            var isFontRule = !!(rule && /font-face/i.test((rule.constructor && rule.constructor.name) || ''));
            add(u, isFontRule ? 'font' : classifyKind(u, 'img'), 'CSS url()');
          });
        }
      } catch (e) {
        if (sheet.href) add(sheet.href, 'css', 'CSS 文件（跨域）');
      }
    }

    return urls;
  }

  function collectImages() {
    var urls = collectAllResourceUrls();
    var images = [];

    // <img> 元信息
    var imgMeta = new Map();
    document.querySelectorAll('img').forEach(function (el) {
      var u = absUrl(el.currentSrc || el.getAttribute('src'));
      if (u && imgMeta.has(u)) return;
      if (u) {
        imgMeta.set(u, {
          alt: el.alt || '',
          width: el.naturalWidth,
          height: el.naturalHeight
        });
      }
    });

    urls.forEach(function (info, url) {
      if (!info.kinds.has('img')) return; // 仅图片类
      var ext = guessExt(url);
      if (isNonImageExt(ext)) return; // 脚本/样式/字体/音视频等一律排除
      var meta = imgMeta.get(url) || {};
      images.push({
        url: url,
        ext: ext,
        mime: mimeByExt(ext),
        alt: meta.alt || '',
        width: meta.width || 0,
        height: meta.height || 0,
        sources: Array.from(info.sources)
      });
    });

    return { images: images };
  }

  // ==================== snapshot（静态化） ====================

  function tokenizeSrcset(srcset, state, kind) {
    return String(srcset).replace(/(^|,)(\s*)([^\s,]+)(\s*)([^,]*)/g, function (m, pre, s1, u, s2, rest) {
      var a = absUrl(u);
      if (a && isHttp(a)) {
        var id = state.register(a, kind);
        return pre + s1 + TOKEN_PREFIX + id + TOKEN_SUFFIX + s2 + rest;
      }
      return m;
    });
  }

  function tokenizeCssText(text, state, base) {
    return text.replace(URL_RE, function (m, q, u) {
      u = (u || '').trim();
      if (!u || /^data:/i.test(u) || u.charAt(0) === '#') return m;
      var a = absUrl(u, base);
      if (!a || !isHttp(a)) return m;
      var ext = guessExt(a);
      var kind = /woff2?|ttf|otf|eot/i.test(ext) ? 'font'
        : /\.(mp4|webm|mov|mp3|wav|ogg|flac)$/i.test(a) ? 'media'
        : 'img';
      var id = state.register(a, kind);
      return 'url("' + TOKEN_PREFIX + id + TOKEN_SUFFIX + '")';
    });
  }

  function tokenizeNode(el, state) {
    if (!el || el.nodeType !== 1) return;
    var tag = el.tagName ? el.tagName.toLowerCase() : '';
    var single = [];

    if (tag === 'img') {
      single = [['src', 'img'], ['data-src', 'img'], ['data-original', 'img'], ['data-lazy-src', 'img'], ['data-lazy', 'img']];
    } else if (tag === 'source') {
      single = [['src', 'img']];
    } else if (tag === 'video') {
      single = [['poster', 'img'], ['src', 'media']];
    } else if (tag === 'audio') {
      single = [['src', 'media']];
    } else if (tag === 'input') {
      if ((el.getAttribute('type') || '').toLowerCase() === 'image') single = [['src', 'img']];
    } else if (tag === 'embed') {
      single = [['src', 'media']];
    } else if (tag === 'object') {
      single = [['data', 'media']];
    } else if (tag === 'script') {
      single = [['src', 'js']];
    } else if (tag === 'link') {
      var rel = (el.getAttribute('rel') || '').toLowerCase();
      if (rel.indexOf('stylesheet') >= 0) single = [['href', 'css']];
      else if (rel.indexOf('icon') >= 0 || rel.indexOf('apple-touch') >= 0 || rel.indexOf('preload') >= 0) single = [['href', 'img']];
    } else if (tag === 'image') {
      single = [['href', 'img'], ['xlink:href', 'img']];
    } else if (tag === 'use') {
      single = [['href', 'img']];
    }

    for (var i = 0; i < single.length; i++) {
      var attr = single[i][0];
      var kind = single[i][1];
      var val = el.getAttribute(attr);
      if (!val) continue;
      var a = absUrl(val);
      if (!a || !isHttp(a)) continue;
      var id = state.register(a, kind);
      el.setAttribute(attr, TOKEN_PREFIX + id + TOKEN_SUFFIX);
    }

    var srcset = el.getAttribute('srcset');
    if (srcset) el.setAttribute('srcset', tokenizeSrcset(srcset, state, 'img'));

    var styleAttr = el.getAttribute('style');
    if (styleAttr && /url\s*\(/i.test(styleAttr)) {
      el.setAttribute('style', tokenizeCssText(styleAttr, state, document.baseURI));
    }

    if (tag === 'style') {
      var txt = el.textContent;
      if (txt && /url\s*\(/i.test(txt)) {
        el.textContent = tokenizeCssText(txt, state, document.baseURI);
      }
    }

    // <template> 内容
    if (el.content && el.content.childNodes) {
      var kids = el.content.childNodes;
      for (var t = 0; t < kids.length; t++) tokenizeNode(kids[t], state);
    }
    for (var c = 0; c < el.children.length; c++) tokenizeNode(el.children[c], state);
  }

  function snapshot() {
    var state = {
      idByUrl: new Map(),
      resources: [],
      nextId: 0
    };
    state.register = function (url, kind) {
      var a;
      try { a = new URL(url, document.baseURI).href; } catch (e) { return null; }
      if (!/^https?:/i.test(a)) return null;
      if (this.idByUrl.has(a)) {
        var existingId = this.idByUrl.get(a);
        for (var i = 0; i < this.resources.length; i++) {
          if (this.resources[i].id === existingId) {
            if (kindPriority(kind) < kindPriority(this.resources[i].kind)) this.resources[i].kind = kind;
            break;
          }
        }
        return existingId;
      }
      var id = this.nextId++;
      var ext = guessExt(a);
      this.idByUrl.set(a, id);
      this.resources.push({ id: id, url: a, kind: kind, ext: ext, mime: mimeByExt(ext) });
      return id;
    };

    var clone = document.documentElement.cloneNode(true);
    // 移除页面编辑器 UI（宿主带 data-pg-ui），避免编辑器浮层进入导出页面
    var pgUiNodes = clone.querySelectorAll('[data-pg-ui]');
    for (var u = 0; u < pgUiNodes.length; u++) pgUiNodes[u].remove();
    tokenizeNode(clone, state);

    var doctype = document.doctype
      ? '<!DOCTYPE ' + document.doctype.name +
        (document.doctype.publicId ? ' PUBLIC "' + document.doctype.publicId + '"' : '') +
        (document.doctype.systemId ? ' "' + document.doctype.systemId + '"' : '') + '>\n'
      : '<!DOCTYPE html>\n';
    var html = doctype + clone.outerHTML;

    return {
      title: document.title,
      url: location.href,
      lang: document.documentElement.lang || '',
      charset: document.characterSet || '',
      html: html,
      resources: state.resources
    };
  }

  window.__PageCapture = {
    collectImages: collectImages,
    snapshot: snapshot
  };
})();
