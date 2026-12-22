const MEDIA_EXT = /\.(mp4|webm|m3u8|mpd|mov|m4a|mp3|ogg|flac)(\?|$)/i;
const AD_PATTERNS = /(doubleclick|googlesyndication|google-analytics|facebook\.com\/tr|pixel|telemetry|metrics)/i;

let storeLock = Promise.resolve();
function withStore(fn) {
  storeLock = storeLock.then(async () => {
    const res = await chrome.storage.session.get(["tabMedia", "paused"]);
    const tabMedia = res.tabMedia || {};
    const paused = !!res.paused;
    await fn(tabMedia, paused);
  }).catch(() => {});
  return storeLock;
}

function deriveFilename(url, extLabel) {
  const fallbackExt = extLabel.includes("M3U8") ? ".m3u8" : extLabel.includes("WebM") ? ".webm" : extLabel.includes("Audio") ? ".mp3" : ".mp4";
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    let last = (parts.pop() || "threadline_media").split("?")[0];
    const dotIdx = last.lastIndexOf(".");
    let base = dotIdx > 0 ? last.slice(0, dotIdx) : last;
    let ext = dotIdx > 0 ? last.slice(dotIdx).toLowerCase() : fallbackExt;
    if (!/^\.[a-z0-9]{2,5}$/.test(ext)) ext = fallbackExt;
    base = base.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "").slice(0, 70) || "threadline_media";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) base = "_" + base;
    return base + ext;
  } catch (_) {
    return "threadline_media" + fallbackExt;
  }
}

function classifyMedia(url, ct) {
  const lowUrl = url.toLowerCase();
  const lowCt = (ct || "").toLowerCase();
  if (/\.m3u8/.test(lowUrl) || /mpegurl/.test(lowCt)) return { type: "HLS (M3U8)", cat: "stream" };
  if (/\.mpd/.test(lowUrl) || /dash\+xml/.test(lowCt)) return { type: "DASH (MPD)", cat: "stream" };
  if (/audio\/|\.(mp3|m4a|ogg|flac)(\?|$)/.test(lowUrl) || /audio\//.test(lowCt)) return { type: "Audio", cat: "audio" };
  if (/\.webm/.test(lowUrl) || /video\/webm/.test(lowCt)) return { type: "WebM", cat: "video" };
  if (/\.mov/.test(lowUrl) || /quicktime/.test(lowCt)) return { type: "MOV", cat: "video" };
  return { type: "MP4", cat: "video" };
}

function isMediaCandidate(url, ct) {
  if (!url || AD_PATTERNS.test(url)) return false;
  if (MEDIA_EXT.test(url)) return true;
  if (ct && /video\/|audio\/|mpegurl|dash\+xml/i.test(ct)) return true;
  return false;
}

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const headers = details.responseHeaders || [];
    const ct = headers.find(h => h.name.toLowerCase() === "content-type")?.value || "";
    if (!isMediaCandidate(details.url, ct)) return;

    const cl = parseInt(headers.find(h => h.name.toLowerCase() === "content-length")?.value || "0", 10);
    const { type, cat } = classifyMedia(details.url, ct);
    if (cat === "video" && cl > 0 && cl < 100 * 1024) return;

    withStore(async (tabMedia, paused) => {
      if (paused) return;
      const list = tabMedia[details.tabId] || [];
      if (list.some(item => item.url === details.url)) return;

      list.unshift({
        url: details.url,
        name: deriveFilename(details.url, type),
        type,
        cat,
        sizeBytes: cl || 0,
        size: cl > 0 ? (cl / (1024 * 1024)).toFixed(2) + " MB" : "Stream",
        time: new Date().toLocaleTimeString(),
        ts: Date.now()
      });

      if (list.length > 50) list.pop();
      tabMedia[details.tabId] = list;
      await chrome.storage.session.set({ tabMedia });

      chrome.action.setBadgeText({ tabId: details.tabId, text: String(list.length) });
      chrome.action.setBadgeBackgroundColor({ tabId: details.tabId, color: "#059669" });
    });
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders"]
);

chrome.tabs.onRemoved.addListener((tabId) => {
  withStore(async (tabMedia) => {
    if (tabMedia[tabId]) {
      delete tabMedia[tabId];
      await chrome.storage.session.set({ tabMedia });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  withStore(async (tabMedia, paused) => {
    if (msg.action === "getState") {
      sendResponse({ items: tabMedia[msg.tabId] || [], paused });
    } else if (msg.action === "togglePause") {
      const next = !paused;
      await chrome.storage.session.set({ paused: next });
      sendResponse({ paused: next });
    } else if (msg.action === "clearMedia") {
      delete tabMedia[msg.tabId];
      await chrome.storage.session.set({ tabMedia });
      chrome.action.setBadgeText({ tabId: msg.tabId, text: "" });
      sendResponse({ ok: true });
    } else if (msg.action === "deleteOne") {
      const list = (tabMedia[msg.tabId] || []).filter(i => i.url !== msg.url);
      tabMedia[msg.tabId] = list;
      await chrome.storage.session.set({ tabMedia });
      chrome.action.setBadgeText({ tabId: msg.tabId, text: list.length ? String(list.length) : "" });
      sendResponse({ items: list });
    }
  });
  return true;
});
