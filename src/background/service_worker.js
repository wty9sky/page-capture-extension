/*
 * Service Worker：作为 popup 与 offscreen 文档之间的中转。
 * 负责确保 offscreen 文档存在，并将任务转发给它。
 */
const OFFSCREEN_DOC = 'src/offscreen/offscreen.html';

async function ensureOffscreen() {
  const url = chrome.runtime.getURL(OFFSCREEN_DOC);
  if (chrome.runtime.getContexts) {
    try {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [url]
      });
      if (contexts && contexts.length > 0) return;
    } catch (e) { /* fallback */ }
  }
  await chrome.offscreen.createDocument({
    url,
    reasons: ['BLOBS'],
    justification: '下载页面资源并生成静态化 ZIP 包'
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'background') return;

  (async () => {
    try {
      switch (msg.type) {
        case 'captureStatic': {
          await ensureOffscreen();
          const res = await chrome.runtime.sendMessage({
            target: 'offscreen',
            type: 'captureStatic',
            payload: msg.payload
          });
          sendResponse({ ok: true, data: res });
          break;
        }
        case 'downloadImages': {
          await ensureOffscreen();
          const res = await chrome.runtime.sendMessage({
            target: 'offscreen',
            type: 'downloadImages',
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
