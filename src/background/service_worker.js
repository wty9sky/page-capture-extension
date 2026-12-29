/*
 * Service Worker：
 * 1. 点击扩展图标时直接把编辑器注入当前页面并打开（不使用 popup 弹窗）。
 * 2. 作为 editor 与 offscreen 文档之间的中转：
 *    负责确保 offscreen 文档存在并就绪，并将下载 / 打包任务转发给它。
 *
 * 注意：chrome.offscreen.createDocument() 返回时，文档内的脚本（监听器）不一定已经执行完，
 * 此时立刻 sendMessage 会得到 “Could not establish connection. Receiving end does not exist.”。
 * 因此这里用 ping 握手 + 抖动重试来等待接收端就绪。
 */
const OFFSCREEN_DOC = 'src/offscreen/offscreen.html';

let creating = null;

// ==================== 点击图标直接启动编辑器 ====================

chrome.action.onClicked.addListener(function (tab) {
  if (!tab || !tab.id) return;
  (async function () {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['src/content/collector.js', 'src/content/editor.js']
      });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: function () {
          if (window.__PageEditor) window.__PageEditor.open();
        }
      });
      setBadge(tab.id, '', '拾页 PageGlean');
    } catch (e) {
      console.warn('[拾页 PageGlean] 启动编辑器失败：', e);
      setBadge(tab.id, '!', '当前页面无法启动编辑器（请在普通 http/https 页面点击）', '#F53F3F');
      setTimeout(function () {
        setBadge(tab.id, '', '拾页 PageGlean');
      }, 3000);
    }
  })();
});

function setBadge(tabId, text, title, color) {
  try {
    if (color) {
      chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: color }, function () {
        void chrome.runtime.lastError;
      });
    }
    chrome.action.setBadgeText({ tabId: tabId, text: text }, function () {
      void chrome.runtime.lastError;
    });
    chrome.action.setTitle({ tabId: tabId, title: title }, function () {
      void chrome.runtime.lastError;
    });
  } catch (e) { /* ignore */ }
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function isOffscreenAlive() {
  if (!chrome.runtime.getContexts) return false;
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_DOC)]
    });
    return !!(contexts && contexts.length > 0);
  } catch (e) {
    return false;
  }
}

async function ensureOffscreen() {
  if (await isOffscreenAlive()) return;
  if (!creating) {
    creating = (async function () {
      try {
        await chrome.offscreen.createDocument({
          url: OFFSCREEN_DOC,
          reasons: ['BLOBS'],
          justification: '下载页面资源并生成静态化 ZIP 包'
        });
      } catch (e) {
        const m = String((e && e.message) || e);
        // 并发创建 / 文档已存在时忽略
        if (!/single offscreen document|already exists/i.test(m)) throw e;
      }
    })();
    creating.then(function () { creating = null; }, function () { creating = null; });
  }
  await creating;
}

/** 探测 offscreen 文档的监听器是否已就绪 */
async function pingOffscreen() {
  try {
    const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'ping' });
    return !!(res && res.pong);
  } catch (e) {
    return false;
  }
}

/** 等待 offscreen 文档的监听器就绪 */
async function waitOffscreenReady(timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 3000);
  let delay = 30;
  while (Date.now() < deadline) {
    if (await pingOffscreen()) return true;
    await sleep(delay);
    delay = Math.min(delay * 2, 200);
  }
  return false;
}

function isNoReceiverError(e) {
  const m = String((e && e.message) || e);
  return /Receiving end does not exist|Could not establish connection|message channel closed|message port closed/i.test(m);
}

/** 确保 offscreen 就绪后再投递任务，遇到“接收端不存在”自动重试 */
async function sendToOffscreen(msg, attempts) {
  const maxAttempts = attempts || 3;
  await ensureOffscreen();
  const ready = await waitOffscreenReady(3000);

  let lastErr = null;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      lastErr = e;
      if (!isNoReceiverError(e)) throw e;
      if (i < maxAttempts - 1) {
        await sleep(100 * (i + 1));
        await waitOffscreenReady(1000);
      }
    }
  }
  if (!ready) {
    throw new Error('后台任务文档（offscreen）未能就绪，请在扩展管理页重新加载扩展后重试');
  }
  throw lastErr || new Error('offscreen 文档无响应');
}

chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg || msg.target !== 'background') return;

  (async function () {
    try {
      switch (msg.type) {
        case 'captureStatic':
        case 'downloadImages': {
          const res = await sendToOffscreen({
            target: 'offscreen',
            type: msg.type,
            payload: msg.payload
          });
          sendResponse({ ok: true, data: res });
          break;
        }
        default:
          sendResponse({ ok: false, error: '未知的请求类型' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  })();

  return true; // 异步响应
});
