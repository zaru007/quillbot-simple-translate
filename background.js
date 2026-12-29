// QuillBot Pro + Simple Translate v3.6 — Multi-API Auto-Switch Background Worker
// ZERO hardcoded API keys — all keys are stored locally by the user in chrome.storage.sync!

const OPENROUTER_FREE_FALLBACKS = [
  "openrouter/free"
];
let cachedOpenRouterFreeModels = null;
let cachedOpenRouterFreeModelsAt = 0;

async function discoverOpenRouterFreeModels(apiKey) {
  const now = Date.now();
  if (cachedOpenRouterFreeModels && now - cachedOpenRouterFreeModelsAt < 300000) {
    return cachedOpenRouterFreeModels;
  }
  try {
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
    const res = await fetchTextWithTimeout("https://openrouter.ai/api/v1/models", { method: "GET", headers }, 5000);
    if (!res.ok) return [];
    const data = JSON.parse(res.text);
    const list = (data.data || [])
      .filter(m => m && typeof m.id === "string" && m.id.endsWith(":free"))
      .map(m => m.id)
      .slice(0, 8);
    cachedOpenRouterFreeModels = list;
    cachedOpenRouterFreeModelsAt = now;
    return list;
  } catch {
    return [];
  }
}

const LANG_NAMES = {
  "ta": "Tamil", "en": "English", "hi": "Hindi", "ml": "Malayalam",
  "te": "Telugu", "kn": "Kannada", "ar": "Arabic", "bn": "Bengali",
  "zh-CN": "Chinese (Simplified)", "zh-TW": "Chinese (Traditional)",
  "fr": "French", "de": "German", "gu": "Gujarati", "id": "Indonesian",
  "it": "Italian", "ja": "Japanese", "ko": "Korean", "ms": "Malay",
  "mr": "Marathi", "ne": "Nepali", "nl": "Dutch", "fa": "Persian",
  "pl": "Polish", "pt": "Portuguese", "pa": "Punjabi", "ru": "Russian",
  "si": "Sinhala", "es": "Spanish", "sv": "Swedish", "th": "Thai",
  "tr": "Turkish", "uk": "Ukrainian", "ur": "Urdu", "vi": "Vietnamese"
};

// Rate-limit cooldown tracker (if an API hits 429, skip it for 60s automatically!)
const providerCooldownUntil = {};
function isOnCooldown(name) {
  return Date.now() < (providerCooldownUntil[name] || 0);
}
function setCooldown(name, ms = 60000) {
  providerCooldownUntil[name] = Date.now() + ms;
}

// In-memory Grammar Cache
const grammarMemCache = new Map();
function getGrammarCache(key) {
  if (!grammarMemCache.has(key)) return null;
  const val = grammarMemCache.get(key);
  grammarMemCache.delete(key);
  grammarMemCache.set(key, val);
  return val;
}
function setGrammarCache(key, val) {
  if (grammarMemCache.size > 80) grammarMemCache.delete(grammarMemCache.keys().next().value);
  grammarMemCache.set(key, val);
}

// True end-to-end timeout covering BOTH headers AND response body reading
async function fetchTextWithTimeout(url, options = {}, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const bodyText = await res.text();
    return { ok: res.ok, status: res.status, text: bodyText };
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error(`Timed out after ${(timeoutMs / 1000).toFixed(1)}s (server busy)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function escapeRegexStr(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function replacePhraseWordSafe(text, wrong, fix) {
  if (!text || !wrong || wrong === fix) return text;
  const startsWord = /^\w/.test(wrong);
  const endsWord = /\w$/.test(wrong);
  const pattern = (startsWord ? "\\b" : "") + escapeRegexStr(wrong) + (endsWord ? "\\b" : "");
  const rx = new RegExp(pattern);
  if (rx.test(text)) return text.replace(rx, () => fix);
  const rxi = new RegExp(pattern, "i");
  if (rxi.test(text)) return text.replace(rxi, () => fix);
  return text;
}

async function getLocalCache(key) {
  try {
    const res = await chrome.storage.local.get({ qstOfflineCache: {} });
    return res.qstOfflineCache[key] || null;
  } catch { return null; }
}
async function setLocalCache(key, val) {
  try {
    const res = await chrome.storage.local.get({ qstOfflineCache: {} });
    const cache = res.qstOfflineCache || {};
    const keys = Object.keys(cache);
    if (keys.length > 300) delete cache[keys[0]];
    cache[key] = val;
    await chrome.storage.local.set({ qstOfflineCache: cache });
  } catch {}
}

async function getSettings() {
  return await chrome.storage.sync.get({
    translationApi: "google",
    deeplApiKey: "",
    deeplPlan: "free",
    groqApiKey: "",
    groqModel: "llama-3.3-70b-versatile",
    geminiApiKey: "",
    geminiModel: "gemini-flash-latest",
    openrouterApiKey: "",
    openrouterModel: "openrouter/free",
    openaiApiKey: "",
    openaiModel: "gpt-5.4-mini",
    claudeApiKey: "",
    claudeModel: "claude-haiku-5-5",
    customApiBaseUrl: "",
    customApiKey: "",
    customApiModel: "",
    customApiModels: [],
    aiPriority: "groq-first",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen2.5:1.5b",
    useOllamaOfflineFallback: false,
    targetLang: "ta",
    secondTargetLang: "en",
    ifShowCandidate: true,
    ifCheckLang: true,
    ifChangeSecondLangOnPage: true,
    quillEnabled: true,
    autoGrammarCheck: true,
    autoScanFreeOnly: false,
    grammarEngine: "hybrid",
    grammarLang: "en-GB",
    voiceEngine: "ondevice-first",
    voiceAllowCloudFallback: false,
    voiceLang: "ta-IN",
    voiceOutputMode: "ask",
    voiceSilenceSec: 30,
    ignoreProperNouns: true,
    enableOfflineFallback: true,
    ignoredWords: []
  });
}

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "qst-translate", title: "Simple Translate: Translate selection", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "qst-grammar", title: "QuillBot Pro: Check Grammar", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "qst-paraphrase", title: "QuillBot Pro: Paraphrase", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "qst-humanize", title: "QuillBot Pro: Humanize AI Text", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "qst-detect", title: "QuillBot Pro: Detect AI Content", contexts: ["selection"] });
  });
}
// Clear grammar cache whenever grammar or AI settings change so switching models takes effect immediately!
const GRAMMAR_CACHE_INVALIDATING_KEYS = [
  "aiPriority", "groqApiKey", "groqModel", "geminiApiKey", "geminiModel",
  "openrouterApiKey", "openrouterModel", "openaiApiKey", "openaiModel",
  "claudeApiKey", "claudeModel", "customApiBaseUrl", "customApiKey",
  "customApiModel", "customApiModels", "grammarEngine", "grammarLang",
  "autoScanFreeOnly", "ignoreProperNouns", "ignoredWords", "useOllamaOfflineFallback"
];
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && Object.keys(changes).some(k => GRAMMAR_CACHE_INVALIDATING_KEYS.includes(k))) {
    if (changes.groqModel) cachedWorkingGroqModel = null;
    if (changes.geminiModel) cachedWorkingGeminiModel = null;
    grammarMemCache.clear();
  }
});

// One-time safe migration: keep ALL user API keys untouched while snapping defaults to fast Groq + Hybrid Auto-Scan!
async function runV36FastGroqMigration() {
  try {
    const flag = await chrome.storage.local.get({ qstMigratedV36FastGroq: false });
    if (flag.qstMigratedV36FastGroq) return;
    const cur = await chrome.storage.sync.get({
      groqApiKey: "", groqModel: "", aiPriority: "groq-first",
      customApiBaseUrl: "", customApiKey: "", autoScanFreeOnly: false,
      grammarEngine: "hybrid", autoGrammarCheck: true, quillEnabled: true,
      useOllamaOfflineFallback: false
    });
    const updates = {
      autoScanFreeOnly: false,
      autoGrammarCheck: true,
      quillEnabled: true,
      grammarEngine: "hybrid",
      useOllamaOfflineFallback: false
    };
    const isSlowLocalCustom = /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(cur.customApiBaseUrl || "");
    if ((cur.groqApiKey || "").trim() || isSlowLocalCustom || !(cur.customApiKey || "").trim()) {
      updates.aiPriority = "groq-first";
    }
    if (!cur.groqModel || cur.groqModel === "llama-3.1-8b-instant") {
      updates.groqModel = "llama-3.3-70b-versatile";
    }
    await chrome.storage.sync.set(updates);
    await chrome.storage.local.set({ qstMigratedV36FastGroq: true });
    grammarMemCache.clear();
  } catch {}
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  runV36FastGroqMigration();
});
chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
  runV36FastGroqMigration();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id || !info.selectionText) return;
  const actionMap = {
    "qst-translate": "CTX_TRANSLATE",
    "qst-grammar": "CTX_GRAMMAR",
    "qst-paraphrase": "CTX_PARAPHRASE",
    "qst-humanize": "CTX_HUMANIZE",
    "qst-detect": "CTX_DETECT"
  };
  const type = actionMap[info.menuItemId];
  if (type) {
    chrome.tabs.sendMessage(tab.id, { type: "CLOSE_ALL_PANELS" }).catch(() => {});
    const opts = typeof info.frameId === "number" ? { frameId: info.frameId } : {};
    chrome.tabs.sendMessage(tab.id, { type, text: info.selectionText }, opts).catch(() => {});
  }
});

// =========================================================
// INDIVIDUAL AI PROVIDERS (Groq, Gemini, OpenRouter, OpenAI, Claude, Ollama)
// =========================================================
let cachedWorkingGroqModel = null;

const GROQ_SKIP_MODELS = /whisper|tts|guard|safeguard|embed|vision-preview|playai|orpheus|distil-whisper|gpt-oss/i;

async function discoverGroqModel(apiKey) {
  try {
    const res = await fetchTextWithTimeout("https://api.groq.com/openai/v1/models", {
      method: "GET",
      headers: { "Authorization": `Bearer ${apiKey}` }
    }, 4000);
    if (!res.ok) return null;
    const data = JSON.parse(res.text);
    const ids = (data.data || []).map(m => m.id).filter(Boolean);
    const chatIds = ids.filter(id => !GROQ_SKIP_MODELS.test(id));
    const preferred = [
      "llama-3.3-70b-versatile",
      "llama-3.1-8b-instant",
      "meta-llama/llama-4-scout-17b-16e-instruct",
      "qwen/qwen3-32b",
      "gemma2-9b-it"
    ];
    for (const p of preferred) {
      if (chatIds.includes(p)) return p;
    }
    return chatIds[0] || null;
  } catch {
    return null;
  }
}

async function callGroq(systemPrompt, userText, settings, opts = {}) {
  const apiKey = (settings.groqApiKey || "").trim();
  if (!apiKey) throw new Error("Groq API key not set");
  if (cachedWorkingGroqModel && GROQ_SKIP_MODELS.test(cachedWorkingGroqModel)) {
    cachedWorkingGroqModel = null;
  }
  const primary = (settings.groqModel || "llama-3.3-70b-versatile").trim();
  const candidates = [
    primary,
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant"
  ].filter((m, idx, arr) => m && !GROQ_SKIP_MODELS.test(m) && arr.indexOf(m) === idx);
  if (candidates.length === 0) candidates.push("llama-3.3-70b-versatile", "llama-3.1-8b-instant");

  const extractGroqText = (data) => {
    const msg = data?.choices?.[0]?.message;
    if (!msg) return "";
    if (typeof msg.content === "string" && msg.content.trim()) return msg.content.trim();
    if (Array.isArray(msg.content)) {
      const joined = msg.content.map(p => (typeof p === "string" ? p : (p?.text || ""))).join("").trim();
      if (joined) return joined;
    }
    if (typeof data?.choices?.[0]?.text === "string" && data.choices[0].text.trim()) {
      return data.choices[0].text.trim();
    }
    return "";
  };

  const runOne = async (model) => {
    const payload = {
      model,
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userText }],
      temperature: 0.1
    };
    if (opts.fastMode) payload.max_tokens = outputTokenBudget(userText);
    const res = await fetchTextWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }, opts.fastMode ? 8000 : 12000);
    if (res.status === 429) setCooldown("groq", 60000);
    if (!res.ok) {
      const err = new Error(`Groq ${res.status} (${model}): ${res.text.slice(0, 140)}`);
      err.status = res.status;
      err.body = res.text;
      throw err;
    }
    const data = JSON.parse(res.text);
    const content = extractGroqText(data);
    if (!content) {
      const err = new Error(`Empty Groq response (${model})`);
      err.isEmpty = true;
      throw err;
    }
    cachedWorkingGroqModel = model;
    return { content, provider: `Groq (${model})` };
  };

  let lastErr = null;
  for (const m of candidates) {
    try {
      return await runOne(m);
    } catch (e) {
      lastErr = e;
      if (e.status === 401 || e.status === 429) throw e;
    }
  }

  // If 404 or empty response on all candidates, auto-discover a clean chat model from Groq
  if (lastErr && (lastErr.status === 404 || lastErr.isEmpty)) {
    const discovered = await discoverGroqModel(apiKey);
    if (discovered && !candidates.includes(discovered)) {
      return await runOne(discovered);
    }
  }
  throw lastErr || new Error("Groq failed");
}

const GEMINI_SKIP_MODELS = /tts|image|nano-banana|transcribe|lyria|computer-use|robotics/i;
let cachedWorkingGeminiModel = null;
let cachedGeminiModelsList = null;
let cachedGeminiModelsAt = 0;

async function discoverGeminiModels(apiKey) {
  const now = Date.now();
  if (cachedGeminiModelsList && now - cachedGeminiModelsAt < 300000) {
    return cachedGeminiModelsList;
  }
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
    const res = await fetchTextWithTimeout(url, { method: "GET" }, 5000);
    if (!res.ok) return [];
    const data = JSON.parse(res.text);
    const models = (data.models || [])
      .filter(m => {
        const name = String(m?.name || "").replace(/^models\//, "");
        if (!name || GEMINI_SKIP_MODELS.test(name)) return false;
        const methods = m?.supportedGenerationMethods || [];
        return methods.includes("generateContent");
      })
      .map(m => String(m.name).replace(/^models\//, ""));

    const preferred = [
      "gemini-flash-latest",
      "gemini-flash-lite-latest",
      "gemini-3.8-flash",
      "gemini-3.7-flash",
      "gemini-3.6-flash",
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-3-flash-preview"
    ];
    const ordered = [
      ...preferred.filter(p => models.includes(p)),
      ...models.filter(m => !preferred.includes(m))
    ];
    cachedGeminiModelsList = ordered;
    cachedGeminiModelsAt = now;
    return ordered;
  } catch {
    return [];
  }
}

async function callGemini(systemPrompt, userText, settings, opts = {}) {
  const apiKey = (settings.geminiApiKey || "").trim();
  if (!apiKey) throw new Error("Gemini API key not set");

  const primary = (settings.geminiModel || "gemini-flash-latest").trim();
  const candidates = [
    primary,
    cachedWorkingGeminiModel,
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    "gemini-3.8-flash",
    "gemini-3.5-flash",
    "gemini-2.5-flash"
  ].filter((m, i, a) => m && !GEMINI_SKIP_MODELS.test(m) && a.indexOf(m) === i);

  const runOne = async (model) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const payload = {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig: { temperature: 0.15, maxOutputTokens: outputTokenBudget(userText) }
    };
    const res = await fetchTextWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }, opts.fastMode ? 6500 : 12000);
    if (res.status === 429) setCooldown("gemini", 60000);
    if (!res.ok) {
      const err = new Error(`Gemini ${res.status} (${model}): ${res.text.slice(0, 140)}`);
      err.status = res.status;
      throw err;
    }
    const data = JSON.parse(res.text);
    const parts = data.candidates?.[0]?.content?.parts || [];
    const content = parts.filter(p => !p.thought).map(p => p.text || "").join("").trim()
      || parts.map(p => p.text || "").join("").trim();
    if (!content) throw new Error(`Empty Gemini response (${model})`);
    cachedWorkingGeminiModel = model;
    return { content, provider: `Gemini (${model})` };
  };

  let lastErr = null;
  for (const m of candidates) {
    try {
      return await runOne(m);
    } catch (e) {
      lastErr = e;
      if (e.status === 400 || e.status === 401 || e.status === 403 || e.status === 429) throw e;
    }
  }

  // Auto-discover available models from Gemini ListModels on 404 or fallback failure
  const discovered = await discoverGeminiModels(apiKey);
  for (const m of discovered.slice(0, 4)) {
    if (candidates.includes(m)) continue;
    try {
      return await runOne(m);
    } catch (e) {
      lastErr = e;
      if (e.status === 400 || e.status === 401 || e.status === 403 || e.status === 429) throw e;
    }
  }
  throw lastErr || new Error("Gemini failed");
}

async function callOpenRouter(systemPrompt, userText, settings, opts = {}) {
  const apiKey = (settings.openrouterApiKey || "").trim();
  if (!apiKey) throw new Error("OpenRouter API key not set");
  const primary = (settings.openrouterModel || "openrouter/free").trim();
  const discoveredFree = await discoverOpenRouterFreeModels(apiKey);
  const chain = Array.from(new Set([
    primary,
    ...OPENROUTER_FREE_FALLBACKS,
    ...discoveredFree
  ]));
  const maxAttempts = opts.fastMode ? 3 : chain.length;
  let lastErr = null;

  for (const model of chain.slice(0, maxAttempts)) {
    try {
      const payload = {
        model,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userText }],
        temperature: 0.15,
        provider: { sort: "throughput" }
      };
      if (opts.fastMode) {
        payload.max_tokens = outputTokenBudget(userText);
        payload.reasoning = { exclude: true };
      }
      const res = await fetchTextWithTimeout("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://quillbot-simple-translate.local",
          "X-Title": "QuillBot Pro + Simple Translate"
        },
        body: JSON.stringify(payload)
      }, opts.fastMode ? 7000 : 12000);

      if (res.status === 429) {
        setCooldown("openrouter", 60000);
        lastErr = new Error("OpenRouter 429: Free rate limit hit (wait 60s or add Gemini/Groq backup)");
        continue;
      }
      if (res.ok) {
        const data = JSON.parse(res.text);
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) return { content, provider: "OpenRouter" };
      }
      lastErr = new Error(`OpenRouter ${res.status} (${model}): ${res.text.slice(0, 100)}`);
      if (res.status === 401 || res.status === 402) throw lastErr;
    } catch (e) {
      lastErr = e;
      if (String(e.message).includes("401") || String(e.message).includes("402")) throw e;
    }
  }
  throw lastErr || new Error("OpenRouter failed");
}

const OPENAI_FREE_TIER_MODELS = [
  "gpt-5.4-mini",
  "gpt-6-luna",
  "gpt-5.5",
  "gpt-5.5-pro",
  "gpt-6.3-astra",
  "gpt-6.2-sol",
  "gpt-6.1-terra",
  "gpt-4o-mini",
  "gpt-4o"
];

async function callOpenAI(systemPrompt, userText, settings, opts = {}) {
  const apiKey = (settings.openaiApiKey || "").trim();
  if (!apiKey) throw new Error("OpenAI API key not set");
  const primary = (settings.openaiModel || "gpt-5.4-mini").trim();
  const tryModels = Array.from(new Set([
    primary,
    "gpt-5.4-mini",
    "gpt-6-luna",
    "gpt-5.5",
    "gpt-4o-mini"
  ]));
  const maxModels = opts.fastMode ? 3 : tryModels.length;

  const runOne = async (model, cfg) => {
    const payload = {
      model,
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userText }]
    };
    if (cfg.useTemp) payload.temperature = opts.jsonMode ? 0 : 0.15;
    if (opts.fastMode) {
      if (cfg.useMaxCompletionTokens) payload.max_completion_tokens = outputTokenBudget(userText);
      else payload.max_tokens = outputTokenBudget(userText);
    }
    if (opts.jsonMode && cfg.useJsonFormat) payload.response_format = { type: "json_object" };

    const res = await fetchTextWithTimeout("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }, opts.fastMode ? 8000 : 12000);

    if (res.status === 429) {
      const isQuota = /insufficient_quota|exceeded your current quota|billing/i.test(res.text || "");
      setCooldown("openai", isQuota ? 300000 : 60000);
      const err = new Error(isQuota
        ? "OpenAI 429: Quota/credits empty (check billing/credits)"
        : `OpenAI 429 (${model}): ${res.text.slice(0, 120)}`);
      err.status = 429;
      err.isQuota = isQuota;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(`OpenAI ${res.status} (${model}): ${res.text.slice(0, 140)}`);
      err.status = res.status;
      err.body = res.text;
      throw err;
    }
    const data = JSON.parse(res.text);
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error("Empty OpenAI response");
    return { content, provider: `OpenAI (${model})` };
  };

  let lastErr = null;
  for (const m of tryModels.slice(0, maxModels)) {
    const cfg = { useTemp: true, useMaxCompletionTokens: false, useJsonFormat: Boolean(opts.jsonMode) };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await runOne(m, cfg);
      } catch (e) {
        lastErr = e;
        if (e.status === 401 || e.isQuota) throw e;
        if (e.status === 400) {
          let changed = false;
          const b = e.body || "";
          if (!cfg.useMaxCompletionTokens && /max_tokens|max_completion_tokens/i.test(b)) {
            cfg.useMaxCompletionTokens = true;
            changed = true;
          }
          if (cfg.useTemp && /temperature/i.test(b)) {
            cfg.useTemp = false;
            changed = true;
          }
          if (cfg.useJsonFormat && /response_format|json_object/i.test(b)) {
            cfg.useJsonFormat = false;
            changed = true;
          }
          if (changed) continue;
        }
        break;
      }
    }
  }
  throw lastErr || new Error("OpenAI failed");
}

async function callClaude(systemPrompt, userText, settings, opts = {}) {
  const apiKey = (settings.claudeApiKey || "").trim();
  if (!apiKey) throw new Error("Claude API key not set");
  const model = (settings.claudeModel || "claude-haiku-5-5").trim();
  const payload = {
    model,
    max_tokens: outputTokenBudget(userText),
    system: systemPrompt,
    messages: [{ role: "user", content: userText }]
  };
  const res = await fetchTextWithTimeout("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  }, opts.fastMode ? 10000 : 20000);
  if (res.status === 429) setCooldown("claude", 60000);
  if (!res.ok) throw new Error(`Claude ${res.status}: ${res.text.slice(0, 120)}`);
  const data = JSON.parse(res.text);
  const content = data.content?.map(b => b.text || "").join("").trim();
  if (!content) throw new Error("Empty Claude response");
  return { content, provider: "Claude" };
}

async function callOllama(systemPrompt, userText, settings) {
  const baseUrl = (settings.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const model = (settings.ollamaModel || "qwen2.5:1.5b").trim();
  const res = await fetchTextWithTimeout(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model, stream: false, keep_alive: "5m",
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userText }],
      options: { temperature: 0.2 }
    })
  }, 15000);
  if (!res.ok) {
    if (res.status === 403) throw new Error('Ollama CORS blocked (403). Run: setx OLLAMA_ORIGINS "*" and restart Ollama.');
    throw new Error(`Ollama ${res.status}: ${res.text.slice(0, 100)}`);
  }
  const data = JSON.parse(res.text);
  return { content: data.message?.content?.trim() || "", provider: `Ollama (${model})` };
}


// Long input (especially Tamil output) needs more than a fixed 750 tokens
function outputTokenBudget(text) {
  return Math.min(8000, Math.max(1500, String(text || "").length * 2));
}

const CUSTOM_FREE_FALLBACKS = ["free/deepseek-v4.1-flash-1214", "free/qwen4-35b-a3b", "free/kimi-k3", "free/glm-5.3-flash", "free/deepseek-v4.1-flash-1017", "free/muse-spark-1.3", "free/glm-5.3", "free/deepseek-v4-flash", "free/deepseek-v4-pro", "free/glm-5.3-flashx", "free/qwen-3.8-max", "free/minimax-m3.1-flash", "free/gpt-6-luna"];

async function callCustomOpenAI(systemPrompt, userText, settings, opts = {}) {
  const base = (settings.customApiBaseUrl || "").trim().replace(/\/+$/, "");
  const apiKey = (settings.customApiKey || "").trim();
  if (!base || !apiKey) throw new Error("Custom API Base URL or Key not set");
  const endpoint = base.endsWith("/chat/completions")
    ? base
    : (base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`);
  const isOfficialOpenAI = /^https?:\/\/api\.openai\.com\b/i.test(base);

  const userList = Array.isArray(settings.customApiModels)
    ? settings.customApiModels.map(m => String(m || "").trim()).filter(Boolean)
    : String(settings.customApiModels || "").split(/[\n,]+/).map(m => m.trim()).filter(Boolean);

  const primary = (settings.customApiModel || "").trim();
  const baseChain = Array.from(new Set([
    ...(primary ? [primary] : []),
    ...userList
  ]));
  const chain = isOfficialOpenAI
    ? (baseChain.length ? baseChain : ["gpt-5.4-mini", "gpt-6-luna", "gpt-5.5"])
    : Array.from(new Set([...baseChain, ...(/apinex\.bond/i.test(base) || !baseChain.length ? CUSTOM_FREE_FALLBACKS : [])]));

  let lastErr = null;
  const limit = opts.fastMode ? 5 : chain.length;
  for (const model of chain.slice(0, limit)) {
    const cfg = { useTemp: true, useMaxCompletionTokens: false, useJsonFormat: Boolean(opts.jsonMode) };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const payload = {
          model,
          messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userText }]
        };
        if (cfg.useTemp) payload.temperature = opts.jsonMode ? 0 : 0.15;
        if (opts.fastMode) {
          if (cfg.useMaxCompletionTokens) payload.max_completion_tokens = outputTokenBudget(userText);
          else payload.max_tokens = outputTokenBudget(userText);
        }
        if (opts.jsonMode && cfg.useJsonFormat) payload.response_format = { type: "json_object" };

        const res = await fetchTextWithTimeout(endpoint, {
          method: "POST",
          headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }, opts.fastMode ? 15000 : 30000);
        if (res.status === 401) {
          const err = new Error("Custom API 401: Invalid API key");
          err.stop = true;
          throw err;
        }
        if (res.status === 429) {
          // Rate limit is per account: trying other models only burns more requests
          const isQuota = /insufficient_quota|exceeded your current quota|billing/i.test(res.text || "");
          setCooldown("custom", isQuota ? 300000 : 60000);
          let reason = res.text || "";
          try { reason = JSON.parse(res.text).error?.message || reason; } catch {}
          const err = new Error(`429: ${String(reason || (isQuota ? "Quota/credits empty" : "Rate limit reached")).slice(0, 200)}`);
          err.stop = true;
          throw err;
        }
        if (res.ok) {
          const data = JSON.parse(res.text);
          const content = data.choices?.[0]?.message?.content?.trim();
          if (content) return { content, provider: `Custom (${model})` };
        }
        const errText = res.text || "";
        lastErr = new Error(`Custom API ${res.status} (${model}): ${errText.slice(0, 120)}`);
        if (res.status === 400) {
          let changed = false;
          if (!cfg.useMaxCompletionTokens && /max_tokens|max_completion_tokens/i.test(errText)) {
            cfg.useMaxCompletionTokens = true;
            changed = true;
          }
          if (cfg.useTemp && /temperature/i.test(errText)) {
            cfg.useTemp = false;
            changed = true;
          }
          if (cfg.useJsonFormat && /response_format|json_object/i.test(errText)) {
            cfg.useJsonFormat = false;
            changed = true;
          }
          if (changed) continue;
        }
        break;
      } catch (e) {
        lastErr = e;
        if (e.stop) throw e;
        break;
      }
    }
  }
  setCooldown("custom", 30000);
  throw lastErr || new Error("All Custom API models failed.");
}

// =========================================================
// SMART MULTI-API AUTO-SWITCH ROUTER (Limit Over -> Auto Switch!)
// =========================================================
function getProviderOrder(settings) {
  const base = ["custom", "groq", "gemini", "openrouter", "openai", "claude"];
  const pref = (settings.aiPriority || "groq-first").replace("-first", "");
  const ordered = [pref, ...base.filter(p => p !== pref)];

  // Keep only providers that have a key configured
  const hasKey = {
    groq: Boolean((settings.groqApiKey || "").trim()),
    gemini: Boolean((settings.geminiApiKey || "").trim()),
    openrouter: Boolean((settings.openrouterApiKey || "").trim()),
    openai: Boolean((settings.openaiApiKey || "").trim()),
    claude: Boolean((settings.claudeApiKey || "").trim()),
    custom: Boolean((settings.customApiBaseUrl || "").trim() && (settings.customApiKey || "").trim())
  };

  const active = ordered.filter(p => hasKey[p]);
  // Put non-cooldown providers first, cooldown providers at the very end as last resort
  const ready = active.filter(p => !isOnCooldown(p));
  const cooling = active.filter(p => isOnCooldown(p));
  return [...ready, ...cooling];
}

async function callMultiAI(systemPrompt, userText, settings, opts = {}) {
  const runners = { custom: callCustomOpenAI, groq: callGroq, gemini: callGemini, openrouter: callOpenRouter, openai: callOpenAI, claude: callClaude };
  const order = getProviderOrder(settings);

  let lastErr = null;
  for (const prov of order) {
    try {
      return await runners[prov](systemPrompt, userText, settings, opts);
    } catch (e) {
      lastErr = e;
    }
  }

  // Fallback to Local Ollama if enabled
  if (settings.useOllamaOfflineFallback) {
    try {
      return await callOllama(systemPrompt, userText, settings);
    } catch (e) {
      if (!lastErr) lastErr = e;
    }
  }

  if (order.length === 0) {
    throw new Error("No AI API Key set! Open Settings (⚙) → Multi-API Keys or API Setup Guide to add a free Groq, Gemini, or OpenRouter key.");
  }
  throw lastErr || new Error("All configured AI APIs failed.");
}

async function testAllConfiguredAPIs(settings) {
  const runners = [
    ["groq", "Groq", Boolean((settings.groqApiKey || "").trim()), callGroq],
    ["gemini", "Google Gemini", Boolean((settings.geminiApiKey || "").trim()), callGemini],
    ["openrouter", "OpenRouter", Boolean((settings.openrouterApiKey || "").trim()), callOpenRouter],
    ["openai", "OpenAI (ChatGPT)", Boolean((settings.openaiApiKey || "").trim()), callOpenAI],
    ["claude", "Anthropic (Claude)", Boolean((settings.claudeApiKey || "").trim()), callClaude],
    ["custom", "Custom OpenAI-Compatible", Boolean((settings.customApiBaseUrl || "").trim() && (settings.customApiKey || "").trim()), callCustomOpenAI]
  ];
  const results = [];
  for (const [id, label, configured, fn] of runners) {
    if (!configured) {
      results.push({ id, label, status: "empty", msg: "No key entered" });
      continue;
    }
    const t0 = Date.now();
    try {
      await fn("Reply with OK.", "ping", settings, { fastMode: false });
      const ms = Date.now() - t0;
      results.push({ id, label, status: "ok", msg: `Working ✓ (${(ms / 1000).toFixed(2)}s)` });
    } catch (e) {
      results.push({ id, label, status: "error", msg: String(e.message).slice(0, 220) });
    }
  }
  return results;
}

async function testOllamaConnection(url, model) {
  const baseUrl = (url || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const res = await fetchTextWithTimeout(`${baseUrl}/api/tags`, {}, 3000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = JSON.parse(res.text);
  const models = (data.models || []).map(m => m.name);
  const target = (model || "qwen2.5:1.5b").trim();
  const hasModel = models.some(m => m === target || m.startsWith(target + ":"));
  return { ok: true, models, hasModel };
}

// =========================================================
// TRANSLATE ENGINES
// =========================================================
async function tryGoogleGtx(text, targetLang) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&dt=bd&q=${encodeURIComponent(text)}`;
  const res = await fetchTextWithTimeout(url, {}, 3500);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = JSON.parse(res.text);
  const translated = (data[0] || []).map(chunk => chunk[0] || "").join("");
  const detectedLang = data[2] || "auto";
  const candidates = [];
  if (Array.isArray(data[1])) {
    for (const group of data[1]) {
      if (Array.isArray(group[1])) candidates.push(...group[1].slice(0, 4));
    }
  }
  return { translated, detectedLang, candidates: candidates.slice(0, 6), engine: "Google Translate" };
}

async function tryGoogleDictChrome(text, targetLang) {
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(targetLang)}&q=${encodeURIComponent(text)}`;
  const res = await fetchTextWithTimeout(url, {}, 3500);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = JSON.parse(res.text);
  let translated = "", detectedLang = "auto";
  if (Array.isArray(data)) {
    if (Array.isArray(data[0])) { translated = data[0][0] || ""; detectedLang = data[0][1] || "auto"; }
    else if (typeof data[0] === "string") translated = data.join(" ");
  }
  if (!translated) throw new Error("Empty response");
  return { translated, detectedLang, candidates: [], engine: "Google Translate" };
}

async function tryMyMemoryFree(text, targetLang) {
  const shortText = text.slice(0, 480);
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(shortText)}&langpair=${encodeURIComponent(`autodetect|${targetLang}`)}`;
  const res = await fetchTextWithTimeout(url, {}, 3500);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = JSON.parse(res.text);
  const translated = data?.responseData?.translatedText;
  if (!translated || data.responseStatus === 403) throw new Error("MyMemory unavailable");
  return { translated, detectedLang: "auto", candidates: [], engine: "Free Fallback (MyMemory)" };
}

async function translateMultiAI(text, targetLang, settings) {
  const langName = LANG_NAMES[targetLang] || targetLang;
  const sys = `Translate the user's text naturally into ${langName}. Return ONLY the translated text.`;
  const r = await callMultiAI(sys, text, settings, { fastMode: true });
  return { translated: r.content, detectedLang: "auto", candidates: [], engine: `AI (${r.provider})` };
}

async function translateOllama(text, targetLang, settings) {
  const langName = LANG_NAMES[targetLang] || targetLang;
  const sys = `Translate naturally into ${langName}. Return ONLY the translated text.`;
  const r = await callOllama(sys, text, settings);
  return { translated: r.content, detectedLang: "auto", candidates: [], engine: r.provider };
}

async function translateDeepL(text, targetLang, apiKey, plan) {
  if (!apiKey) throw new Error("DeepL API Key not set in Settings.");
  const host = plan === "pro" ? "https://api.deepl.com" : "https://api-free.deepl.com";
  const dlLang = targetLang.toUpperCase().replace("EN", "EN-US");
  const res = await fetchTextWithTimeout(`${host}/v2/translate`, {
    method: "POST",
    headers: { "Authorization": `DeepL-Auth-Key ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: [text], target_lang: dlLang })
  }, 5000);
  if (!res.ok) throw new Error(`DeepL ${res.status}: ${res.text.slice(0, 100)}`);
  const data = JSON.parse(res.text);
  const t = data.translations?.[0];
  return { translated: t?.text || "", detectedLang: (t?.detected_source_language || "auto").toLowerCase(), candidates: [], engine: "DeepL API" };
}

async function translateGoogleResilient(text, targetLang, settings) {
  const attempts = [
    () => tryGoogleGtx(text, targetLang),
    () => tryGoogleDictChrome(text, targetLang),
    () => tryMyMemoryFree(text, targetLang),
    () => translateMultiAI(text, targetLang, settings)
  ];
  let lastErr = null;
  for (const fn of attempts) {
    try { return await fn(); } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Translation failed");
}

async function handleTranslate(text, overrideTargetLang, overrideEngine) {
  const settings = await getSettings();
  let target = overrideTargetLang || settings.targetLang || "ta";
  const engine = overrideEngine || settings.translationApi || "google";

  const cacheKey = `${engine}|${target}|${overrideTargetLang ? "fixed" : "auto"}|${text.trim()}`;
  const cached = await getLocalCache(cacheKey);
  if (cached) return cached;

  const runEngine = async (lang) => {
    if (engine === "ollama") return await translateOllama(text, lang, settings);
    if (engine === "deepl") return await translateDeepL(text, lang, settings.deeplApiKey, settings.deeplPlan);
    if (engine === "ai" || engine === "openrouter") return await translateMultiAI(text, lang, settings);
    return await translateGoogleResilient(text, lang, settings);
  };

  let result = await runEngine(target);
  if (!overrideTargetLang && result.detectedLang && result.detectedLang.toLowerCase().startsWith(target.toLowerCase().split("-")[0])) {
    if (settings.ifChangeSecondLangOnPage && settings.secondTargetLang && settings.secondTargetLang !== target) {
      target = settings.secondTargetLang;
      result = await runEngine(target);
      result.targetLang = target;
      await setLocalCache(cacheKey, result);
      return result;
    }
  }
  result.targetLang = target;
  await setLocalCache(cacheKey, result);
  return result;
}

// =========================================================
// GRAMMAR & QUILLBOT PRO ACTIONS
// =========================================================
function isLikelyProperNoun(text, offset, word) {
  if (!/^[A-Z][a-zA-Z'-]{1,}$/.test(word)) return false;
  const before = text.slice(0, offset).trimEnd();
  if (before.length === 0) return false;
  if (/[.!?\n]/.test(before[before.length - 1])) return false;
  return true;
}

async function checkGrammarFreeLanguageTool(text, settings) {
  const params = new URLSearchParams({ text, language: settings.grammarLang || "en-GB", level: "picky" });
  const res = await fetchTextWithTimeout("https://api.languagetool.org/v2/check", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString()
  }, 2800);
  if (!res.ok) throw new Error(`LanguageTool HTTP ${res.status}`);
  const data = JSON.parse(res.text);
  const matches = data.matches || [];

  const ignoredSet = new Set((settings.ignoredWords || []).map(w => w.toLowerCase()));
  const filteredMatches = [];

  for (const m of matches) {
    if (!m.replacements || m.replacements.length === 0) continue;
    const wrong = text.slice(m.offset, m.offset + m.length);
    const fix = m.replacements[0].value;
    if (!wrong || wrong === fix) continue;
    if (ignoredSet.has(wrong.toLowerCase())) continue;

    const isSpelling = m.rule?.issueType === "misspelling" || (m.rule?.id || "").includes("MORFOLOGIK") || (m.rule?.id || "").includes("HUNSPELL");
    if (settings.ignoreProperNouns && isSpelling && isLikelyProperNoun(text, m.offset, wrong)) continue;
    filteredMatches.push({ m, wrong, fix, kind: isSpelling ? "spelling" : "grammar" });
  }

  let corrected = text;
  const sortedDesc = [...filteredMatches].sort((a, b) => b.m.offset - a.m.offset);
  for (const item of sortedDesc) {
    corrected = corrected.slice(0, item.m.offset) + item.fix + corrected.slice(item.m.offset + item.m.length);
  }

  const issues = filteredMatches.map(({ m, wrong, fix, kind }) => ({
    wrong, fix, kind,
    reason: m.shortMessage || (kind === "spelling" ? "Spelling mistake" : "Grammar mistake")
  }));

  return {
    errorCount: issues.length,
    corrected,
    issues,
    summary: issues.length > 0 ? `${issues.length} issue(s) found` : "No mistakes found!",
    engine: "Free LanguageTool"
  };
}

function makeFullGrammarKey(settings, text) {
  const ignoredKey = (settings.ignoredWords || []).slice().sort().join(",");
  return `full|${settings.grammarLang}|${settings.grammarEngine}|${settings.aiPriority}|${settings.groqModel}|${settings.geminiModel}|${settings.openrouterModel}|${settings.openaiModel}|${settings.customApiModel}|${settings.ignoreProperNouns ? 1 : 0}|${ignoredKey}|${text}`;
}

function findWordSafeSpan(text, candidate) {
  const c = String(candidate || "").trim();
  if (!c) return null;
  const startsWord = /^\w/.test(c);
  const endsWord = /\w$/.test(c);
  const pattern = (startsWord ? "\\b" : "") + escapeRegexStr(c) + (endsWord ? "\\b" : "");
  let m = new RegExp(pattern).exec(text);
  if (m) return { match: m[0], start: m.index, end: m.index + m[0].length };
  m = new RegExp(pattern, "i").exec(text);
  if (m) return { match: m[0], start: m.index, end: m.index + m[0].length };
  const rawIdx = text.indexOf(c);
  if (rawIdx !== -1) return { match: c, start: rawIdx, end: rawIdx + c.length };
  return null;
}

function findExactMatchInText(text, candidate) {
  const span = findWordSafeSpan(text, candidate);
  return span ? span.match : null;
}

function stripOuterQuotes(s) {
  let out = String(s || "").trim();
  if ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith("'") && out.endsWith("'")) || (out.startsWith("`") && out.endsWith("`"))) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

function parseGrammarIssuesJson(rawContent) {
  const cleaned = String(rawContent || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const tryParse = (s) => {
    try { return { ok: true, val: JSON.parse(s) }; } catch { return { ok: false }; }
  };

  let res = tryParse(cleaned);
  if (!res.ok) {
    const objStart = cleaned.indexOf("{"), objEnd = cleaned.lastIndexOf("}");
    if (objStart !== -1 && objEnd > objStart) {
      res = tryParse(cleaned.slice(objStart, objEnd + 1));
    }
  }
  if (!res.ok) {
    const arrStart = cleaned.indexOf("["), arrEnd = cleaned.lastIndexOf("]");
    if (arrStart !== -1 && arrEnd > arrStart) {
      res = tryParse(cleaned.slice(arrStart, arrEnd + 1));
    }
  }
  if (!res.ok) return null;

  const v = res.val;
  if (Array.isArray(v)) return v;
  if (v && Array.isArray(v.issues)) return v.issues;
  if (v && Array.isArray(v.errors)) return v.errors;
  if (v && Array.isArray(v.corrections)) return v.corrections;
  if (v && Array.isArray(v.mistakes)) return v.mistakes;
  if (v && typeof v === "object") return [];
  return null;
}

function parseGrammarIssuesResponse(rawContent) {
  const cleaned = String(rawContent || "")
    .replace(/^```(?:[a-zA-Z0-9_-]+)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  if (!cleaned) throw new Error("AI returned an empty grammar response");

  // Clean explicit "no mistakes" answer
  if (/^(none|no\s+(?:errors?|mistakes?|issues?)(?:\s+found)?\.?|all\s+good\.?|0\s+issues?\.?)$/i.test(cleaned)) {
    return [];
  }

  // Primary: parse plain-text lines `WRONG => FIX | kind | reason` (also accepts `->` and `→`)
  const lineItems = [];
  const lines = cleaned.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const rawLine of lines) {
    if (/^(none|no\s+(?:errors?|mistakes?|issues?))\.?$/i.test(rawLine)) continue;
    const line = rawLine.replace(/^(?:[-*•]+\s+|\d+[.)]\s+)/, "").trim();
    const arrowMatch = line.match(/^(.+?)\s*(?:=>|->|→)\s*(.+)$/);
    if (!arrowMatch) continue;
    const wrong = stripOuterQuotes(arrowMatch[1]);
    const rhsParts = arrowMatch[2].split("|").map(p => p.trim());
    const fix = stripOuterQuotes(rhsParts[0] || "");
    if (!wrong || !fix) continue;
    const kindRaw = (rhsParts[1] || "grammar").toLowerCase();
    const kind = kindRaw.includes("spell") ? "spelling" : "grammar";
    const reason = (rhsParts[2] || (kind === "spelling" ? "Spelling mistake" : "Grammar mistake")).slice(0, 48);
    lineItems.push({ wrong, fix, kind, reason });
  }
  if (lineItems.length > 0) return lineItems;

  // Secondary fallback: if model still replied with JSON, parse it cleanly
  const jsonItems = parseGrammarIssuesJson(cleaned);
  if (jsonItems !== null) return jsonItems;

  // If the text explicitly says there are no mistakes in a short sentence, return []
  if (cleaned.length < 100 && /no\s+(?:grammar|spelling|real)?\s*(?:errors?|mistakes?|issues?)/i.test(cleaned)) {
    return [];
  }

  throw new Error("AI returned unexpected grammar format — tap Retry");
}

function issuesOverlapInText(text, a, b) {
  const spanA = findWordSafeSpan(text, a?.wrong);
  const spanB = findWordSafeSpan(text, b?.wrong);
  if (spanA && spanB) {
    return spanA.start < spanB.end && spanB.start < spanA.end;
  }
  return String(a?.wrong || "").toLowerCase() === String(b?.wrong || "").toLowerCase();
}

async function handleGrammarFast(text, autoScanOnly = false) {
  const settings = await getSettings();
  const eng = settings.grammarEngine || "hybrid";
  const fullKey = makeFullGrammarKey(settings, text);
  const fullCached = getGrammarCache(fullKey);
  if (fullCached && !fullCached.aiError) return { ...fullCached, fromCache: true, isFinal: true };

  if (!autoScanOnly && (eng === "ai" || eng === "openrouter" || eng === "ollama")) {
    return { errorCount: 0, corrected: text, issues: [], summary: "Checking grammar...", engine: eng, isFinal: false };
  }

  const ltKey = `lt|${settings.grammarLang}|${settings.ignoreProperNouns ? 1 : 0}|${(settings.ignoredWords || []).slice().sort().join(",")}|${text}`;
  const ltCached = getGrammarCache(ltKey);
  const shouldStop = (autoScanOnly && settings.autoScanFreeOnly === true) || eng === "languagetool";
  if (ltCached) {
    return { ...ltCached, fromCache: true, isFinal: shouldStop };
  }

  const ltData = await checkGrammarFreeLanguageTool(text, settings);
  setGrammarCache(ltKey, ltData);
  const out = { ...ltData, isFinal: shouldStop };
  if (eng === "languagetool") setGrammarCache(fullKey, out);
  return out;
}

async function handleGrammarDeep(text, baseIssues = [], bypassCache = false) {
  const settings = await getSettings();
  const eng = settings.grammarEngine || "hybrid";
  if (eng === "languagetool") return null;

  const cacheKey = makeFullGrammarKey(settings, text);
  if (!bypassCache) {
    const fullCached = getGrammarCache(cacheKey);
    if (fullCached && !fullCached.aiError) return { ...fullCached, fromCache: true, isFinal: true };
  }

  const ignoredSet = new Set((settings.ignoredWords || []).map(w => w.toLowerCase()));
  const dialect = (settings.grammarLang || "en-GB") === "en-GB" ? "British/Indian English (en-GB: keep Defence, colour, etc.)" : "American English (en-US)";
  const properRule = settings.ignoreProperNouns
    ? "Do NOT flag capitalized proper nouns, person names, or place names."
    : "Check all words including names.";

  const sys = `You are a fast, strict English proofreader (${dialect}).
Find EVERY real error in the text:
1. Subject-verb agreement (e.g., "The agency say" => "The agency says")
2. Singular/plural noun errors, missing articles, or wrong prepositions (e.g., "its unit have" => "its units have", "for rival attack that" => "for rival attacks that")
3. Verb tense consistency and word form errors
4. Spelling mistakes and typos (e.g., "recieved" => "received", "atack" => "attack")
${properRule}
Output format: ONE issue per line, no intro, no bullets, no markdown:
WRONG => FIX | kind | reason
Where:
- WRONG is 1-3 exact words copied verbatim from the user text (include neighbor word when needed for uniqueness).
- FIX is the corrected replacement for WRONG.
- kind is grammar or spelling.
- reason is 2-4 words.
If there are zero errors, output only: NONE`;

  const aiRes = eng === "ollama"
    ? await callOllama(sys, text, settings)
    : await callMultiAI(sys, text, settings, { fastMode: true, jsonMode: false });

  const rawList = parseGrammarIssuesResponse(aiRes.content);
  const aiIssues = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rawWrong = item.wrong ?? item.original ?? item.incorrect ?? item.text ?? "";
    const rawFix = item.fix ?? item.correction ?? item.suggestion ?? item.replacement ?? "";
    const matchedWrong = findExactMatchInText(text, rawWrong);
    const fix = String(rawFix).trim();
    if (!matchedWrong || !fix || matchedWrong === fix) continue;
    if (ignoredSet.has(matchedWrong.toLowerCase())) continue;
    const kind = String(item.kind || item.type || "grammar").toLowerCase().includes("spell") ? "spelling" : "grammar";
    const reason = String(item.reason || item.message || (kind === "spelling" ? "Spelling mistake" : "Grammar mistake")).slice(0, 48);
    const candidate = { wrong: matchedWrong, fix, kind, reason };
    const dup = aiIssues.some(x => issuesOverlapInText(text, x, candidate));
    if (!dup) aiIssues.push(candidate);
  }

  const merged = [...aiIssues];
  for (const ltItem of (baseIssues || [])) {
    if (!ltItem || !ltItem.wrong || !ltItem.fix) continue;
    const overlaps = merged.some(m => issuesOverlapInText(text, m, ltItem));
    if (!overlaps) merged.push(ltItem);
  }

  let finalCorrected = text;
  for (const item of merged) {
    finalCorrected = replacePhraseWordSafe(finalCorrected, item.wrong, item.fix);
  }

  const result = {
    errorCount: merged.length,
    corrected: finalCorrected,
    issues: merged,
    summary: merged.length > 0 ? `${merged.length} issue(s) found` : "No mistakes found!",
    engine: eng === "hybrid" ? `Hybrid • ${aiRes.provider}` : aiRes.provider,
    isFinal: true
  };
  setGrammarCache(cacheKey, result);
  return result;
}

async function handleQuillAction(action, text, mode) {
  const settings = await getSettings();

  if (action === "GRAMMAR") {
    if ((settings.grammarEngine || "hybrid") === "languagetool") {
      return await checkGrammarFreeLanguageTool(text, settings);
    }
    return await handleGrammarDeep(text, []);
  }
  if (action === "PARAPHRASE") {
    const style = mode || "Standard";
    const sys = `You are QuillBot Pro Paraphraser in "${style}" mode. Rewrite clearly in "${style}" style. Return ONLY the rewritten text.`;
    const r = await callMultiAI(sys, text, settings);
    return { output: r.content, mode: style, provider: r.provider };
  }
  if (action === "HUMANIZE") {
    const sys = `You are QuillBot Pro AI Humanizer. Rewrite so it sounds natural, warm, and human-written. Return ONLY the rewritten text.`;
    const r = await callMultiAI(sys, text, settings);
    return { output: r.content, provider: r.provider };
  }
  if (action === "DETECT") {
    const sys = `You are QuillBot Pro AI Detector. Return ONLY valid JSON (no markdown):
{"aiScore":number,"verdict":"Likely Human"|"Mixed / Edited"|"Likely AI-Generated","reasons":["point 1","point 2"]}`;
    const r = await callMultiAI(sys, text, settings);
    const cleaned = r.content.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
    const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
    return JSON.parse(start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned);
  }
  if (action === "SUMMARIZE") {
    const sys = `Summarize concisely in short bullet points. Return ONLY the summary.`;
    const r = await callMultiAI(sys, text, settings);
    return { output: r.content, provider: r.provider };
  }
  if (action === "VOICE_REWRITE") {
    const style = String(mode || "CASUAL").toUpperCase();
    const prompts = {
      CASUAL: "The user dictated this via voice in Tamil, Tanglish, or English. Convert it into natural, grammatically correct casual English. Fix all grammar/wording mistakes and remove filler words or repetitions. Return ONLY the final text with no quotes or explanations.",
      PROFESSIONAL: "The user dictated this via voice in Tamil, Tanglish, or English. Convert it into polished, grammatically correct professional English suitable for work or email. Fix all mistakes and remove filler words. Return ONLY the final text with no quotes or explanations.",
      SHORT: "The user dictated this via voice in Tamil, Tanglish, or English (possibly long or rambling). Extract ONLY the core message/intent and write it as a short, crisp, direct, grammatically correct English sentence or prompt with zero fluff. Return ONLY the final text with no quotes or explanations.",
      TAMIL: "The user dictated this via voice in Tamil or Tanglish. Clean it up into clear, natural, grammatically proper Pure Tamil without filler words or rambling. Return ONLY the final Tamil text with no quotes or explanations."
    };
    const sys = prompts[style] || prompts.CASUAL;
    const r = await callMultiAI(sys, text, settings, { fastMode: true });
    return { output: r.content, provider: r.provider };
  }
  if (action === "CREATE_IMAGE") {
    const sys = `Convert the user's text into a vivid English image prompt (max 30 words). Return ONLY the prompt.`;
    const r = await callMultiAI(sys, text, settings, { fastMode: true });
    const seed = Math.floor(Math.random() * 999999);
    return { prompt: r.content, imageUrl: `https://image.pollinations.ai/prompt/${encodeURIComponent(r.content)}?width=768&height=512&nologo=true&seed=${seed}` };
  }
  throw new Error("Unknown action");
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function cleanWhisperArtifacts(text) {
  const t = String(text || "").trim();
  if (!t) return "";
  const hallucinations = [
    /^thank you\.?$/i,
    /^thanks for watching\.?$/i,
    /^subscribe\.?$/i,
    /^you$/i,
    /^\.+$/,
    /^subtitles by/i,
    /^amara\.org/i
  ];
  if (hallucinations.some(rx => rx.test(t))) return "";
  return t;
}

async function transcribeViaGeminiAudio(audioBase64, cleanMime, isoLang, settings) {
  const geminiKey = (settings.geminiApiKey || "").trim();
  if (!geminiKey) throw new Error("Gemini API key not set");

  const primary = (settings.geminiModel || "gemini-flash-latest").trim();
  const candidates = [
    primary,
    cachedWorkingGeminiModel,
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite"
  ].filter((m, i, a) => m && !GEMINI_SKIP_MODELS.test(m) && a.indexOf(m) === i);

  const langHint = isoLang === "ta"
    ? "Transcribe the spoken Tamil speech accurately into clean, natural Tamil Unicode script (preserve any clearly spoken English technical terms or names). Match spoken Tamil words accurately — do not guess unrelated words. If there is only silence or background noise, return an empty string. Return ONLY the transcription with no quotes or notes."
    : "Transcribe the spoken audio accurately with proper punctuation. If there is only silence or background noise, return an empty string. Return ONLY the transcription with no quotes or notes.";

  const runModel = async (model) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const payload = {
      contents: [{
        role: "user",
        parts: [
          { text: langHint },
          { inline_data: { mime_type: cleanMime, data: audioBase64 } }
        ]
      }],
      generationConfig: { temperature: 0, maxOutputTokens: 1024 }
    };
    const res = await fetchTextWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }, 15000);
    if (res.status === 429) setCooldown("gemini", 60000);
    if (!res.ok) {
      const err = new Error(`Gemini Audio ${res.status} (${model}): ${res.text.slice(0, 120)}`);
      err.status = res.status;
      throw err;
    }
    const data = JSON.parse(res.text);
    const parts = data.candidates?.[0]?.content?.parts || [];
    const txt = parts.filter(p => !p.thought && p.text).map(p => p.text).join("").trim();
    cachedWorkingGeminiModel = model;
    return { text: cleanWhisperArtifacts(txt), engine: `Gemini Audio (${model})` };
  };

  let lastErr = null;
  for (const m of candidates) {
    try {
      return await runModel(m);
    } catch (e) {
      lastErr = e;
      if (e.status === 401 || e.status === 403 || e.status === 429) throw e;
    }
  }
  const discovered = await discoverGeminiModels(geminiKey);
  for (const m of discovered.slice(0, 3)) {
    if (candidates.includes(m)) continue;
    try {
      return await runModel(m);
    } catch (e) {
      lastErr = e;
      if (e.status === 401 || e.status === 403 || e.status === 429) throw e;
    }
  }
  throw lastErr || new Error("Gemini Audio failed");
}

async function transcribeViaGroqWhisper(audioBase64, cleanMime, ext, isoLang, settings) {
  const groqKey = (settings.groqApiKey || "").trim();
  if (!groqKey) throw new Error("Groq API key not set");
  const bytes = base64ToUint8Array(audioBase64);
  const blob = new Blob([bytes], { type: cleanMime });
  const form = new FormData();
  form.append("file", blob, `speech.${ext}`);
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "json");
  form.append("temperature", "0");
  if (isoLang === "ta" || isoLang === "en") form.append("language", isoLang);

  const res = await fetchTextWithTimeout("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${groqKey}` },
    body: form
  }, 12000);
  if (res.status === 429) setCooldown("groq", 60000);
  if (!res.ok) throw new Error(`Groq Whisper ${res.status}: ${res.text.slice(0, 120)}`);
  const data = JSON.parse(res.text);
  return { text: cleanWhisperArtifacts(data.text), engine: "Groq Whisper" };
}

async function handleVoiceTranscribe(audioBase64, mimeType, voiceLang, preferredProvider) {
  const settings = await getSettings();
  const cleanMime = (mimeType || "audio/webm").split(";")[0].trim();
  const ext = cleanMime.includes("mp4") ? "m4a" : (cleanMime.includes("ogg") ? "ogg" : "webm");
  const isoLang = (voiceLang || settings.voiceLang || "ta-IN").split("-")[0].toLowerCase();

  const geminiKey = (settings.geminiApiKey || "").trim();
  const groqKey = (settings.groqApiKey || "").trim();

  // Respect switchable order: default is Gemini Audio -> Groq Whisper!
  const wantGroqFirst = preferredProvider === "groq" || (!preferredProvider && settings.voiceEngine === "groq-first");
  const order = wantGroqFirst ? ["groq", "gemini"] : ["gemini", "groq"];

  let lastErr = null;
  for (const prov of order) {
    if (prov === "gemini" && geminiKey) {
      try {
        return await transcribeViaGeminiAudio(audioBase64, cleanMime, isoLang, settings);
      } catch (e) {
        lastErr = e;
      }
    }
    if (prov === "groq" && groqKey) {
      try {
        return await transcribeViaGroqWhisper(audioBase64, cleanMime, ext, isoLang, settings);
      } catch (e) {
        lastErr = e;
      }
    }
  }

  if (!geminiKey && !groqKey) {
    throw new Error("No Cloud Voice API key set. Add a free Gemini or Groq API key in Settings (⚙) to use Cloud Voice Fallback.");
  }
  throw lastErr || new Error("Voice transcription failed.");
}

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (req.type === "GRAMMAR_FAST") {
    handleGrammarFast(req.text, Boolean(req.autoScanOnly))
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "GRAMMAR_DEEP") {
    handleGrammarDeep(req.text, req.baseIssues || [], Boolean(req.bypassCache))
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "CLEAR_GRAMMAR_CACHE") {
    grammarMemCache.clear();
    sendResponse({ ok: true });
    return false;
  }
  if (req.type === "TEST_ALL_APIS") {
    getSettings().then(s => testAllConfiguredAPIs(s))
      .then(results => sendResponse({ ok: true, results }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "TEST_OLLAMA") {
    testOllamaConnection(req.url, req.model)
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "CLOSE_OTHER_FRAMES" && sender.tab?.id) {
    chrome.tabs.sendMessage(sender.tab.id, { type: "CLOSE_ALL_PANELS", exceptFrameToken: req.frameToken }).catch(() => {});
    sendResponse({ ok: true });
    return false;
  }
  if (req.type === "ADD_IGNORED_WORD") {
    chrome.storage.sync.get({ ignoredWords: [] }, (res) => {
      const list = new Set(res.ignoredWords || []);
      if (req.word) list.add(req.word.trim());
      chrome.storage.sync.set({ ignoredWords: Array.from(list) }, () => sendResponse({ ok: true }));
    });
    return true;
  }
  if (req.type === "GET_OFFLINE_CACHE_TRANSLATE") {
    (async () => {
      let val = null;
      for (const engine of ["ai", "google", "deepl", "ollama"]) {
        for (const kind of ["auto", "fixed"]) {
          val = val || await getLocalCache(`${engine}|${req.targetLang}|${kind}|${(req.text || "").trim()}`);
        }
      }
      sendResponse({ ok: Boolean(val), data: val });
    })();
    return true;
  }
  if (req.type === "TRANSLATE") {
    handleTranslate(req.text, req.targetLang, req.engine)
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "VOICE_TRANSCRIBE") {
    handleVoiceTranscribe(req.audioBase64, req.mimeType, req.voiceLang, req.preferredProvider)
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "QUILL_ACTION") {
    handleQuillAction(req.action, req.text, req.mode)
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (req.type === "OPEN_OPTIONS") {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }
});
