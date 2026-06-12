// Stamp — background service worker
// Thin layer: starts capture, grabs the visible tab pixels, writes the file.

async function startCapture(tab) {
  if (!tab || !tab.id) return;
  // Can't run on browser-internal pages.
  if (/^(chrome|brave|edge|about|chrome-extension|view-source):/i.test(tab.url || "")) {
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    // content.js is idempotent; this (re)starts the flow.
    await chrome.tabs.sendMessage(tab.id, { type: "STAMP_START" });
  } catch (e) {
    console.warn("Stamp: could not start on this page —", e);
  }
}

chrome.action.onClicked.addListener(startCapture);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "STAMP_CAPTURE") {
    const winId = sender.tab ? sender.tab.windowId : chrome.windows.WINDOW_ID_CURRENT;
    chrome.tabs.captureVisibleTab(winId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ ok: true, dataUrl });
      }
    });
    return true; // async
  }

  if (msg.type === "STAMP_SAVE") {
    chrome.downloads.download(
      {
        url: msg.dataUrl,
        filename: msg.filename,        // e.g. "stamps/stamp-github-com-20260613-143200.png"
        saveAs: false,
        conflictAction: "uniquify"
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ ok: true, downloadId });
        }
      }
    );
    return true; // async
  }
});
