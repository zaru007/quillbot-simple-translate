const toast = document.getElementById("toast");
let toastTimer = null;

function showToast(msg = "Settings Saved!") {
  toast.textContent = msg;
  toast.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.style.display = "none"), 1400);
}

// Sidebar active highlight on click & scroll
const navLinks = Array.from(document.querySelectorAll(".nav-item"));
function setActiveNav(secId) {
  navLinks.forEach((a) => a.classList.toggle("active", a.dataset.sec === secId));
}
navLinks.forEach((a) => a.addEventListener("click", () => setActiveNav(a.dataset.sec)));

const sections = ["apikeys", "guide", "general", "quillbot", "webpage", "offline", "style", "backup"]
  .map((id) => document.getElementById(id)).filter(Boolean);

window.addEventListener("scroll", () => {
  let current = sections[0]?.id || "apikeys";
  for (const sec of sections) {
    if (sec.getBoundingClientRect().top <= 120) current = sec.id;
  }
  setActiveNav(current);
}, { passive: true });

// Show / Hide password toggle for API keys
document.querySelectorAll(".eye-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = document.getElementById(btn.dataset.toggle);
    if (!target) return;
    target.type = target.type === "password" ? "text" : "password";
  });
});

// Populate languages
["targetLang", "secondTargetLang"].forEach((id) => {
  const sel = document.getElementById(id);
  LANGUAGES.forEach(([code, name]) => {
    const opt = document.createElement("option");
    opt.value = code; opt.textContent = name;
    sel.appendChild(opt);
  });
});

const FIELD_IDS = [
  "aiPriority",
  "groqApiKey", "groqModel",
  "geminiApiKey", "geminiModel",
  "openrouterApiKey", "openrouterModel",
  "openaiApiKey", "openaiModel",
  "claudeApiKey", "claudeModel", "customApiBaseUrl", "customApiKey", "customApiModel", "customApiModels",
  "deeplApiKey", "targetLang", "secondTargetLang", "ifShowCandidate",
  "whenSelectText", "ifChangeSecondLangOnPage", "ifOnlyTranslateWhenModifierKeyPressed",
  "modifierKey", "isDisabledInTextFields", "isDisabledInCodeElement", "disableUrlList",
  "grammarEngine", "grammarLang", "voiceEngine", "voiceAllowCloudFallback", "voiceLang", "voiceOutputMode", "voiceSilenceSec", "ignoreProperNouns", "hideBrowserSpellcheck",
  "quillEnabled", "autoGrammarCheck", "autoScanFreeOnly",
  "enableOfflineFallback", "useOllamaOfflineFallback", "ollamaUrl", "ollamaModel",
  "theme", "panelWidth", "panelHeight", "fontSize"
];

function applyThemeClass(theme) {
  document.body.className = theme === "dark" ? "dark-theme" : theme === "light" ? "" : "system-theme";
}

function loadUI() {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
    const radioVal = res.translationApi === "openrouter" ? "ai" : res.translationApi;
    const radio = document.querySelector(`input[name="translationApi"][value="${radioVal}"]`);
    if (radio) radio.checked = true;
    FIELD_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === "checkbox") el.checked = Boolean(res[id]);
      else if (id === "customApiModels") el.value = Array.isArray(res[id]) ? res[id].join("\n") : (res[id] ?? "");
      else el.value = res[id] ?? "";
    });
    applyThemeClass(res.theme);
  });
}

function saveUI() {
  const data = {};
  const checkedRadio = document.querySelector('input[name="translationApi"]:checked');
  if (checkedRadio) data.translationApi = checkedRadio.value;
  FIELD_IDS.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === "checkbox") data[id] = el.checked;
    else if (el.type === "number") data[id] = Number(el.value);
    else if (id === "customApiModels") data[id] = el.value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    else data[id] = el.value.trim ? el.value.trim() : el.value;
  });
  applyThemeClass(data.theme);
  chrome.storage.sync.set(data, () => showToast());
}

document.querySelectorAll('input[name="translationApi"]').forEach((r) => r.addEventListener("change", saveUI));
FIELD_IDS.forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("change", saveUI);
});

// Test All Active API Keys
const apiTestResults = document.getElementById("apiTestResults");
document.getElementById("testAllApisBtn").onclick = () => {
  saveUI();
  apiTestResults.innerHTML = `<span class="status-pill status-warn">Testing configured API keys...</span>`;
  chrome.runtime.sendMessage({ type: "TEST_ALL_APIS" }, (res) => {
    if (!res || !res.ok) {
      apiTestResults.innerHTML = `<span class="status-pill status-err">Test failed: ${res?.error || "Unknown error"}</span>`;
      return;
    }
    apiTestResults.innerHTML = res.results.map((r) => {
      const cls = r.status === "ok" ? "status-ok" : r.status === "error" ? "status-err" : "";
      return `<span class="status-pill ${cls}"><strong>${r.label}:</strong> ${r.msg}</span>`;
    }).join("");
  });
};

// Local Cache & Ollama Test
const cacheCountText = document.getElementById("cacheCountText");
function refreshCacheCount() {
  chrome.storage.local.get({ qstOfflineCache: {} }, (res) => {
    const count = Object.keys(res.qstOfflineCache || {}).length;
    cacheCountText.textContent = `${count} translated phrases saved locally for instant offline access.`;
  });
}

document.getElementById("clearCacheBtn").onclick = () => {
  chrome.storage.local.set({ qstOfflineCache: {} }, () => {
    refreshCacheCount();
    showToast("Offline Cache Cleared!");
  });
};

const ollamaStatus = document.getElementById("ollamaStatus");
const ollamaMsg = document.getElementById("ollamaMsg");
document.getElementById("testOllamaBtn").onclick = () => {
  const url = document.getElementById("ollamaUrl").value.trim() || "http://127.0.0.1:11434";
  const model = document.getElementById("ollamaModel").value.trim() || "qwen2.5:1.5b";
  ollamaStatus.textContent = "Testing...";
  ollamaStatus.className = "status-pill status-warn";
  chrome.runtime.sendMessage({ type: "TEST_OLLAMA", url, model }, (res) => {
    if (!res || !res.ok) {
      ollamaStatus.textContent = "Not Running / Blocked";
      ollamaStatus.className = "status-pill status-warn";
      ollamaMsg.textContent = `Error: ${res?.error || "Cannot reach Ollama"}`;
      return;
    }
    if (res.data.hasModel) {
      ollamaStatus.textContent = `Connected ✓ (${model} ready)`;
      ollamaStatus.className = "status-pill status-ok";
      ollamaMsg.textContent = `Available models: ${res.data.models.join(", ")}`;
    } else {
      ollamaStatus.textContent = "Connected (Model not pulled)";
      ollamaStatus.className = "status-pill status-warn";
      ollamaMsg.textContent = `Ollama running, but "${model}" not pulled yet.`;
    }
  });
};

// Import / Export / Reset
document.getElementById("exportBtn").onclick = () => {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
    const blob = new Blob([JSON.stringify(res, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "quillbot-simple-translate-v3.6-settings.json";
    a.click();
  });
};

document.getElementById("importInput").onchange = (e) => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      chrome.storage.sync.set(parsed, () => { loadUI(); showToast("Settings Imported!"); });
    } catch { alert("Invalid JSON settings file."); }
  };
  reader.readAsText(file);
};

document.getElementById("resetBtn").onclick = () => {
  if (!confirm("Reset all settings to default (clears saved API keys)?")) return;
  chrome.storage.sync.set(DEFAULT_SETTINGS, () => { loadUI(); showToast("Settings Reset!"); });
};

loadUI();
refreshCacheCount();
