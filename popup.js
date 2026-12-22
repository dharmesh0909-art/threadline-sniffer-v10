const LOCAL_API = "http://127.0.0.1:8787/download";
let currentTabId = null;
let allItems = [];
let activeCat = "all";

const listEl = document.getElementById("list");
const statusEl = document.getElementById("status");
const stateBadge = document.getElementById("stateBadge");
const pauseBtn = document.getElementById("pauseBtn");
const searchInput = document.getElementById("searchInput");
const sortSel = document.getElementById("sortSel");
const cookieSel = document.getElementById("cookieSel");

function setStatus(msg) { statusEl.textContent = msg; }

function updatePauseUI(paused) {
  stateBadge.textContent = paused ? "PAUSED" : "v10.1 LIVE";
  stateBadge.className = paused ? "badge paused" : "badge";
  pauseBtn.textContent = paused ? "Resume" : "Pause";
}

function getFiltered() {
  const q = searchInput.value.trim().toLowerCase();
  let items = allItems.filter(i => {
    if (activeCat !== "all" && i.cat !== activeCat) return false;
    if (q && !i.name.toLowerCase().includes(q) && !i.url.toLowerCase().includes(q)) return false;
    return true;
  });
  return sortSel.value === "size"
    ? [...items].sort((a, b) => b.sizeBytes - a.sizeBytes)
    : [...items].sort((a, b) => b.ts - a.ts);
}

function safeDownload(url, filename) {
  chrome.downloads.download({ url, filename }, () => {
    if (chrome.runtime.lastError) setStatus("Download failed: " + chrome.runtime.lastError.message);
    else setStatus("Downloading: " + filename);
  });
}

function render() {
  const items = getFiltered();
  listEl.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Koi matching media nahi mila. Video play karein ya filter change karein.";
    listEl.appendChild(empty);
    return;
  }
  items.forEach(item => {
    const div = document.createElement("div");
    div.className = "item";
    const meta = document.createElement("div");
    meta.className = "meta";
    const tSpan = document.createElement("span");
    tSpan.textContent = item.type;
    const sSpan = document.createElement("span");
    sSpan.textContent = `${item.size} • ${item.time}`;
    meta.append(tSpan, sSpan);
    const fname = document.createElement("div");
    fname.className = "fname";
    fname.title = item.name;
    fname.textContent = item.name;
    const urlDiv = document.createElement("div");
    urlDiv.className = "url";
    urlDiv.textContent = item.url;
    const btns = document.createElement("div");
    btns.className = "btns";
    const dlBtn = document.createElement("button");
    dlBtn.textContent = item.cat === "stream" ? "Save via yt-dlp" : "Download";
    const bridgeBtn = document.createElement("button");
    bridgeBtn.className = "pro";
    bridgeBtn.textContent = "Local Pro";
    const copyBtn = document.createElement("button");
    copyBtn.className = "sec";
    copyBtn.textContent = "Copy";
    const delBtn = document.createElement("button");
    delBtn.className = "danger";
    delBtn.textContent = "✕";

    const sendToBridge = async () => {
      setStatus("Sending to Threadline Downloader Pro (127.0.0.1:8787)...");
      try {
        const res = await fetch(LOCAL_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: item.url, mode: item.cat === "audio" ? "mp3" : "best", cookies: cookieSel ? cookieSel.value : "none" })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Bridge error");
        setStatus("Saved via Local Pro to Downloads\\ThreadlineDownloads!");
      } catch (e) {
        setStatus("Error: " + e.message + " (start-downloader.bat chalu hai?)");
      }
    };

    dlBtn.addEventListener("click", () => { if (item.cat === "stream") sendToBridge(); else safeDownload(item.url, item.name); });
    bridgeBtn.addEventListener("click", sendToBridge);
    copyBtn.addEventListener("click", () => {
      navigator.clipboard.writeText(item.url);
      copyBtn.textContent = "Copied!";
      setTimeout(() => copyBtn.textContent = "Copy", 1000);
    });
    delBtn.addEventListener("click", async () => {
      const res = await chrome.runtime.sendMessage({ action: "deleteOne", tabId: currentTabId, url: item.url });
      allItems = res.items || [];
      render();
    });
    btns.append(dlBtn, bridgeBtn, copyBtn, delBtn);
    div.append(meta, fname, urlDiv, btns);
    listEl.appendChild(div);
  });
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  currentTabId = tab.id;
  const res = await chrome.runtime.sendMessage({ action: "getState", tabId: currentTabId });
  allItems = res.items || [];
  updatePauseUI(res.paused);
  render();
}

document.querySelectorAll(".tab").forEach(t => {
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.remove("active"));
    t.classList.add("active");
    activeCat = t.dataset.cat;
    render();
  });
});

searchInput.addEventListener("input", render);
sortSel.addEventListener("change", render);

pauseBtn.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ action: "togglePause" });
  updatePauseUI(res.paused);
  setStatus(res.paused ? "Sniffing paused." : "Sniffing resumed.");
});

document.getElementById("clearBtn").addEventListener("click", async () => {
  if (currentTabId === null) return;
  await chrome.runtime.sendMessage({ action: "clearMedia", tabId: currentTabId });
  allItems = [];
  render();
  setStatus("Tab list cleared.");
});

document.getElementById("dlAllBtn").addEventListener("click", () => {
  const direct = getFiltered().filter(i => i.cat !== "stream");
  if (!direct.length) { setStatus("No direct MP4/WebM/Audio files to batch download."); return; }
  direct.forEach(i => safeDownload(i.url, i.name));
  setStatus(`Started ${direct.length} downloads.`);
});

document.getElementById("copyAllBtn").addEventListener("click", () => {
  const urls = getFiltered().map(i => i.url).join("\n");
  if (!urls) return;
  navigator.clipboard.writeText(urls);
  setStatus("Copied all visible URLs.");
});

init();
