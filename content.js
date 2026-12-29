(() => {
  if (window.__QST_EXT_V36__) return;
  window.__QST_EXT_V36__ = true;
  const FRAME_TOKEN = Math.random().toString(36).slice(2);

  function isContextValid() {
    try {
      return Boolean(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function safeSendMessage(payload, callback) {
    if (!isContextValid()) return;
    try {
      if (typeof callback === "function") {
        chrome.runtime.sendMessage(payload, (res) => {
          if (!isContextValid() || chrome.runtime.lastError) {
            callback(null);
            return;
          }
          callback(res);
        });
      } else {
        const p = chrome.runtime.sendMessage(payload);
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    } catch {
      // Extension was reloaded/updated on an open tab — ignore gracefully!
    }
  }

  let settings = {
    translationApi: "google",
    targetLang: "ta",
    secondTargetLang: "en",
    ifShowCandidate: true,
    whenSelectText: "showButton",
    ifCheckLang: true,
    ifOnlyTranslateWhenModifierKeyPressed: false,
    modifierKey: "shift",
    ifChangeSecondLangOnPage: true,
    isDisabledInTextFields: false,
    isDisabledInCodeElement: false,
    disableUrlList: "",
    theme: "system",
    buttonSize: 26,
    panelWidth: 380,
    panelHeight: 260,
    fontSize: 13,
    quillEnabled: true,
    autoGrammarCheck: true,
    autoScanFreeOnly: false,
    grammarEngine: "hybrid",
    grammarLang: "en-GB",
    voiceLang: "ta-IN",
    voiceOutputMode: "ask",
    ignoreProperNouns: true,
    hideBrowserSpellcheck: true,
    enableOfflineFallback: true
  };

  let settingsReadyResolve = null;
  const settingsReady = new Promise((resolve) => { settingsReadyResolve = resolve; });

  function loadSettings() {
    if (!isContextValid()) { settingsReadyResolve?.(); return; }
    try {
      chrome.storage.sync.get(settings, (res) => {
        if (isContextValid() && !chrome.runtime.lastError && res) {
          settings = { ...settings, ...res };
          applyThemeAndSizing();
        }
        settingsReadyResolve?.();
      });
    } catch {
      settingsReadyResolve?.();
    }
  }
  loadSettings();

  const RESCAN_KEYS = new Set([
    "grammarEngine", "autoScanFreeOnly", "autoGrammarCheck", "quillEnabled",
    "grammarLang", "ignoreProperNouns", "ignoredWords", "aiPriority",
    "groqApiKey", "groqModel", "geminiApiKey", "geminiModel",
    "openrouterApiKey", "openrouterModel", "openaiApiKey", "openaiModel",
    "claudeApiKey", "claudeModel", "customApiBaseUrl", "customApiKey", "customApiModel", "customApiModels"
  ]);

  try {
    if (isContextValid() && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (!isContextValid()) return;
        if (area && area !== "sync") return;
        let shouldRescan = false;
        for (const k of Object.keys(changes)) {
          settings[k] = changes[k].newValue;
          if (RESCAN_KEYS.has(k)) shouldRescan = true;
        }
        applyThemeAndSizing();
        if (shouldRescan) {
          cachedGrammar = null;
          lastAutoScannedText = "";
          if (activeEditable && document.contains(activeEditable) && settings.quillEnabled && settings.autoGrammarCheck) {
            scheduleAutoGrammar(activeEditable, true);
          }
        }
      });
    }
  } catch {}

  function isUrlDisabled() {
    const list = (settings.disableUrlList || "").split("\n").map(s => s.trim()).filter(Boolean);
    const href = window.location.href;
    for (const pattern of list) {
      const rx = new RegExp("^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
      if (rx.test(href)) return true;
    }
    return false;
  }

  // Lightweight Local Offline Translator (1. Persistent Local Cache -> 2. Chrome Built-in AI Translator)
  async function tryChromeOfflineTranslate(text, targetLang) {
    if (!settings.enableOfflineFallback) throw new Error("Offline mode disabled in Settings.");

    // Step 1: Check persistent local cache first (works offline on Brave, Chrome, Edge!)
    const cached = await new Promise((resolve) => {
      safeSendMessage({ type: "GET_OFFLINE_CACHE_TRANSLATE", text, targetLang }, (r) => resolve(r?.ok ? r.data : null));
    });
    if (cached) return { ...cached, engine: "Local Offline Cache" };

    // Step 2: Try Chrome Built-in AI Translator (if downloaded in Settings -> Local / Offline AI)
    if (typeof self.Translator !== "undefined") {
      const tgt = targetLang.split("-")[0];
      const src = tgt === "en" ? "ta" : "en";
      const translator = await self.Translator.create({ sourceLanguage: src, targetLanguage: tgt });
      const translated = await translator.translate(text);
      return { translated, targetLang, candidates: [], engine: "Chrome Offline AI" };
    }
    throw new Error("Offline — Enable Chrome Built-in Translator in Settings (⚙ -> Local / Offline AI) for offline translation.");
  }

  // Local Offline QuillBot AI (uses Chrome Built-in Gemini Nano LanguageModel if downloaded)
  async function tryChromeOfflineQuill(action, text, mode) {
    if (!settings.enableOfflineFallback) return null;
    if (typeof self.LanguageModel === "undefined") return null;
    try {
      const avail = await self.LanguageModel.availability();
      if (avail === "unavailable") return null;
      const session = await self.LanguageModel.create();
      let prompt = "";
      if (action === "PARAPHRASE") prompt = `Paraphrase this text in ${mode || "Standard"} style. Return only the rewritten text:

${text}`;
      else if (action === "HUMANIZE") prompt = `Rewrite this text so it sounds natural and human. Return only the rewritten text:

${text}`;
      else if (action === "SUMMARIZE") prompt = `Summarize this text into short bullet points:

${text}`;
      else return null;
      const output = (await session.prompt(prompt)).trim();
      session.destroy?.();
      return { output, engine: "Local Chrome AI (Offline)" };
    } catch {
      return null;
    }
  }

  // SHADOW DOM HOST
  const host = document.createElement("div");
  host.id = "qst-pro-v36-host";
  host.style.cssText = "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;";
  (document.documentElement || document.body).appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });

  const styleEl = document.createElement("style");
  styleEl.textContent = `
    :host {
      --bg: #ffffff; --bg-sub: #f8fafc; --text: #0f172a; --text-sub: #64748b;
      --border: #cbd5e1; --blue: #2563eb; --green: #10b981; --green-hover: #059669;
      --red: #ef4444; --shadow: 0 10px 28px rgba(15, 23, 42, 0.24); --font-size: 13px;
    }
    .dark {
      --bg: #1e293b; --bg-sub: #0f172a; --text: #f1f5f9; --text-sub: #94a3b8;
      --border: #334155; --shadow: 0 12px 30px rgba(0, 0, 0, 0.6);
    }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }

    #underline-layer {
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      pointer-events: none; z-index: 2147483640;
    }
    .qst-red-mark {
      position: fixed; pointer-events: auto; cursor: pointer;
      background-color: rgba(239, 68, 68, 0.22);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='4' viewBox='0 0 8 4'%3E%3Cpath d='M0 3 Q 2 0, 4 3 T 8 3' fill='none' stroke='%23dc2626' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E");
      background-repeat: repeat-x;
      background-position: bottom left;
      border-radius: 3px;
      box-sizing: content-box;
      padding-bottom: 2px;
      transition: background-color 0.12s;
    }
    .qst-red-mark:hover {
      background-color: rgba(239, 68, 68, 0.38);
    }
    .qst-red-mark.qst-grammar-mark {
      background-color: rgba(245, 158, 11, 0.24);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='4' viewBox='0 0 8 4'%3E%3Cpath d='M0 3 Q 2 0, 4 3 T 8 3' fill='none' stroke='%23d97706' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E");
    }
    .qst-red-mark.qst-grammar-mark:hover {
      background-color: rgba(245, 158, 11, 0.42);
    }

    #quick-fix-tip {
      position: fixed; display: none; pointer-events: auto;
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; box-shadow: var(--shadow); padding: 6px 8px;
      z-index: 2147483647; font-size: 12px; max-width: 280px; align-items: center; gap: 6px;
    }
    .qf-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .qf-btn {
      background: var(--green); color: #fff; border: none; border-radius: 5px;
      padding: 2px 8px; font-weight: 700; font-size: 12px; cursor: pointer;
    }
    .qf-btn:hover { background: var(--green-hover); }
    .qf-ignore {
      background: transparent; color: var(--text-sub); border: 1px solid var(--border);
      border-radius: 5px; padding: 2px 6px; font-size: 11px; cursor: pointer;
    }
    .qf-ignore:hover { background: var(--border); color: var(--text); }
    .qf-reason { color: var(--text-sub); font-size: 11px; margin-top: 2px; }

    #dual-dock {
      position: fixed; display: none; align-items: center; pointer-events: auto;
      border-radius: 999px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
      overflow: hidden; border: 2px solid #ffffff; z-index: 2147483647; transition: left 0.14s ease, top 0.14s ease;
      background: #1e293b;
    }
    #dock-drag-grip {
      display: flex; align-items: center; justify-content: center;
      width: 18px; height: 28px; cursor: grab; user-select: none;
      background: #334155; color: #e2e8f0; font-size: 11px; font-weight: 800;
      letter-spacing: -1px; border-right: 1px solid rgba(255,255,255,0.3);
    }
    #dock-drag-grip:active { cursor: grabbing; background: #475569; }
    .dock-btn {
      display: flex; align-items: center; justify-content: center;
      width: 30px; height: 28px; border: none; cursor: pointer;
      color: #fff; font-weight: 800; font-size: 13px; padding: 0; position: relative;
    }
    .dock-btn:hover { filter: brightness(1.12); }
    .dock-btn.dock-active { box-shadow: inset 0 0 0 2px #fde047; filter: brightness(1.1); }
    #btn-voice-mic {
      background: linear-gradient(135deg, #6366f1, #ec4899);
      border-right: 1px solid rgba(255,255,255,0.45);
      font-size: 13px;
    }
    #btn-left-translate { background: linear-gradient(135deg, #2563eb, #1d4ed8); border-right: 1px solid rgba(255,255,255,0.45); }
    #btn-right-quill { background: linear-gradient(135deg, #10b981, #059669); }

    /* Siri-Style Expanded Listening Mode */
    #dual-dock.siri-listening {
      background: linear-gradient(90deg, #0f172a, #1e1b4b, #312e81, #0f172a);
      border-color: rgba(167, 139, 250, 0.9);
      box-shadow: 0 0 16px rgba(99, 102, 241, 0.65), 0 0 30px rgba(236, 72, 153, 0.4), 0 4px 16px rgba(0, 0, 0, 0.35);
      animation: siriGlowPulse 1.6s ease-in-out infinite;
    }
    #dual-dock.siri-listening #dock-drag-grip,
    #dual-dock.siri-listening .dock-btn { display: none !important; }
    #dual-dock.siri-listening #siri-wave-bar { display: flex !important; }
    @keyframes siriGlowPulse {
      0%, 100% { box-shadow: 0 0 14px rgba(56, 189, 248, 0.6), 0 0 26px rgba(168, 85, 247, 0.35); }
      50%      { box-shadow: 0 0 20px rgba(236, 72, 153, 0.7), 0 0 34px rgba(16, 185, 129, 0.45); }
    }
    #siri-wave-bar {
      display: none; align-items: center; gap: 10px;
      padding: 0 14px; height: 32px; min-width: 220px; max-width: 340px;
      color: #f8fafc; cursor: pointer; user-select: none;
    }
    .siri-waves { display: flex; align-items: center; gap: 3px; height: 22px; flex-shrink: 0; }
    .siri-waves span {
      width: 3px; border-radius: 99px;
      background: linear-gradient(to top, #38bdf8, #818cf8, #ec4899, #34d399);
      animation: siriBarBounce 0.72s ease-in-out infinite;
    }
    .siri-waves span:nth-child(1)  { height: 6px;  animation-delay: 0.00s; }
    .siri-waves span:nth-child(2)  { height: 13px; animation-delay: 0.08s; }
    .siri-waves span:nth-child(3)  { height: 20px; animation-delay: 0.16s; }
    .siri-waves span:nth-child(4)  { height: 15px; animation-delay: 0.24s; }
    .siri-waves span:nth-child(5)  { height: 22px; animation-delay: 0.32s; }
    .siri-waves span:nth-child(6)  { height: 12px; animation-delay: 0.40s; }
    .siri-waves span:nth-child(7)  { height: 18px; animation-delay: 0.12s; }
    .siri-waves span:nth-child(8)  { height: 10px; animation-delay: 0.28s; }
    .siri-waves span:nth-child(9)  { height: 21px; animation-delay: 0.20s; }
    .siri-waves span:nth-child(10) { height: 14px; animation-delay: 0.36s; }
    .siri-waves span:nth-child(11) { height: 8px;  animation-delay: 0.44s; }
    @keyframes siriBarBounce {
      0%, 100% { transform: scaleY(0.35); opacity: 0.75; }
      50%      { transform: scaleY(1.2); opacity: 1; }
    }
    #siri-live-text {
      flex: 1; font-size: 12px; font-weight: 600; white-space: nowrap;
      overflow: hidden; text-overflow: ellipsis; color: #e0e7ff;
    }
    .siri-stop-tag {
      font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 99px;
      background: rgba(239, 68, 68, 0.85); color: #fff; flex-shrink: 0;
    }

    /* Voice Tone Picker Popup */
    #voice-tone-popup {
      position: fixed; display: none; flex-direction: column; gap: 7px;
      pointer-events: auto; z-index: 2147483647; width: 320px; max-width: calc(100vw - 20px);
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 12px; padding: 10px 12px; box-shadow: var(--shadow);
      font-size: 12px;
    }
    .vt-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .vt-title { font-weight: 700; font-size: 12px; color: var(--text); display: flex; align-items: center; gap: 5px; }
    .vt-lang-btn {
      border: 1px solid var(--border); background: var(--bg-sub); color: var(--text);
      border-radius: 99px; padding: 2px 8px; font-size: 10px; font-weight: 700; cursor: pointer;
    }
    .vt-lang-btn:hover { border-color: #6366f1; }
    .vt-preview {
      background: var(--bg-sub); border: 1px solid var(--border); border-radius: 8px;
      padding: 7px 9px; max-height: 92px; overflow-y: auto; line-height: 1.45;
      white-space: pre-wrap; word-break: break-word; font-size: 12.5px;
    }
    .vt-actions { display: flex; flex-wrap: wrap; gap: 5px; }
    .vt-chip {
      border: none; border-radius: 7px; padding: 5px 9px; font-size: 11px;
      font-weight: 700; cursor: pointer; color: #fff; transition: filter 0.12s;
    }
    .vt-chip:hover { filter: brightness(1.1); }
    .vt-chip.direct { background: #10b981; }
    .vt-chip.casual { background: #2563eb; }
    .vt-chip.prof   { background: #7c3aed; }
    .vt-chip.short  { background: #d97706; }
    .vt-chip.tamil  { background: #0d9488; }
    .vt-chip.close  { background: #64748b; margin-left: auto; }
    #quill-error-dot {
      position: absolute; top: 1px; right: 2px; min-width: 13px; height: 13px;
      border-radius: 999px; background: #ef4444; color: #fff; font-size: 9px;
      font-weight: 800; display: none; align-items: center; justify-content: center;
      padding: 0 3px; border: 1px solid #fff;
    }

    .panel {
      position: fixed; display: none; flex-direction: column; pointer-events: auto;
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 10px; box-shadow: var(--shadow); font-size: var(--font-size);
      min-width: 260px; min-height: 110px;
      max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
      z-index: 2147483646;
    }
    .panel-inner { display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden; border-radius: 9px; }
    .rz { position: absolute; z-index: 10; }
    .rz-n  { top: -4px; left: 8px; right: 8px; height: 8px; cursor: ns-resize; }
    .rz-s  { bottom: -4px; left: 8px; right: 8px; height: 8px; cursor: ns-resize; }
    .rz-e  { right: -4px; top: 8px; bottom: 8px; width: 8px; cursor: ew-resize; }
    .rz-w  { left: -4px; top: 8px; bottom: 8px; width: 8px; cursor: ew-resize; }
    .rz-ne { top: -5px; right: -5px; width: 12px; height: 12px; cursor: nesw-resize; }
    .rz-nw { top: -5px; left: -5px; width: 12px; height: 12px; cursor: nwse-resize; }
    .rz-se { bottom: -5px; right: -5px; width: 12px; height: 12px; cursor: nwse-resize; }
    .rz-sw { bottom: -5px; left: -5px; width: 12px; height: 12px; cursor: nesw-resize; }

    .panel-header {
      flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
      padding: 5px 9px; background: var(--bg-sub); border-bottom: 1px solid var(--border);
      cursor: move; user-select: none; gap: 6px;
    }
    .panel-title { font-weight: 700; font-size: 12px; display: flex; align-items: center; gap: 6px; }
    .drag-hint { font-size: 10px; color: var(--text-sub); font-weight: 500; }
    .badge-pill { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; color: #fff; }
    .badge-blue { background: var(--blue); }
    .badge-green { background: var(--green); }
    .icon-btn { background: transparent; border: none; color: var(--text-sub); cursor: pointer; font-size: 13px; padding: 2px 5px; border-radius: 5px; }
    .icon-btn:hover { background: var(--border); color: var(--text); }

    .q-tabs { flex-shrink: 0; display: flex; flex-wrap: wrap; gap: 4px; padding: 5px 8px; background: var(--bg-sub); border-bottom: 1px solid var(--border); }
    .q-tab { border: 1px solid var(--border); background: var(--bg); color: var(--text); border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 600; cursor: pointer; }
    .q-tab.active { background: var(--green); color: #fff; border-color: var(--green); }

    .t-controls { flex-shrink: 0; display: flex; gap: 5px; padding: 5px 8px; background: var(--bg-sub); border-bottom: 1px solid var(--border); align-items: center; flex-wrap: wrap; }
    .t-select { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 5px; padding: 2px 5px; font-size: 11px; }

    .panel-body { flex: 1 1 auto; padding: 7px 9px; overflow-y: auto; line-height: 1.4; word-break: break-word; }
    .pre-text { white-space: pre-wrap; }

    .q-top-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; padding-bottom: 5px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
    .q-top-actions { display: flex; gap: 5px; align-items: center; flex-shrink: 0; }
    .q-top-actions > button { flex-shrink: 0; white-space: nowrap; }

    .q-issue { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 7px; border-left: 3px solid var(--red); background: var(--bg-sub); border-radius: 4px; margin-bottom: 4px; font-size: 12px; }
    .q-issue.q-issue-grammar { border-left-color: #f59e0b; }
    .q-ai-warn { background: rgba(245, 158, 11, 0.14); border: 1px solid #f59e0b; color: var(--text); border-radius: 6px; padding: 5px 8px; margin-bottom: 6px; font-size: 11px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .q-ai-warn > span { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; line-height: 1.35; }
    .q-ai-warn > button { flex: 0 0 auto; white-space: nowrap; }
    .q-wrong { color: var(--red); text-decoration: line-through; font-weight: 600; }
    .q-issue-btns { display: flex; gap: 4px; align-items: center; }
    .q-fix-chip { background: var(--green); color: #fff; border: none; border-radius: 4px; padding: 2px 7px; font-weight: 700; font-size: 11px; cursor: pointer; white-space: nowrap; }
    .q-fix-chip:hover { background: var(--green-hover); }

    .q-modes { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 6px; }
    .q-mode-chip { border: 1px solid var(--border); background: var(--bg-sub); color: var(--text); border-radius: 5px; padding: 2px 7px; font-size: 11px; cursor: pointer; }
    .q-mode-chip.active { background: #d1fae5; color: #065f46; border-color: #10b981; font-weight: 700; }

    .q-box { background: var(--bg-sub); border: 1px solid var(--border); border-radius: 6px; padding: 7px 8px; margin: 4px 0; font-size: 12.5px; white-space: pre-wrap; }
    .q-actions { display: flex; gap: 6px; margin-top: 6px; }
    .btn-primary { background: var(--green); color: #fff; border: none; border-radius: 5px; padding: 4px 10px; font-weight: 700; font-size: 11.5px; cursor: pointer; }
    .btn-primary:hover { background: var(--green-hover); }
    .btn-secondary { background: var(--bg-sub); color: var(--text); border: 1px solid var(--border); border-radius: 5px; padding: 4px 8px; font-weight: 600; font-size: 11px; cursor: pointer; }
    .btn-secondary:hover { background: var(--border); }

    .t-candidates { margin-top: 5px; padding-top: 5px; border-top: 1px dashed var(--border); color: var(--text-sub); font-size: 11.5px; }
    .t-cand-chip { display: inline-block; background: var(--bg-sub); border: 1px solid var(--border); border-radius: 4px; padding: 1px 6px; margin: 2px 3px 2px 0; }
    .ai-meter { height: 8px; background: var(--border); border-radius: 999px; overflow: hidden; margin: 5px 0; }
    .ai-meter-fill { height: 100%; background: linear-gradient(90deg, #10b981, #f59e0b, #ef4444); }
    .gen-img { width: 100%; border-radius: 6px; border: 1px solid var(--border); margin-top: 5px; display: block; }
  `;
  shadow.appendChild(styleEl);

  const root = document.createElement("div");
  root.id = "qst-root";
  shadow.appendChild(root);

  const underlineLayer = document.createElement("div");
  underlineLayer.id = "underline-layer";
  root.appendChild(underlineLayer);

  const quickFixTip = document.createElement("div");
  quickFixTip.id = "quick-fix-tip";
  root.appendChild(quickFixTip);

  const dock = document.createElement("div");
  dock.id = "dual-dock";
  dock.innerHTML = `<div id="dock-drag-grip" title="Drag to move">⋮⋮</div><button id="btn-voice-mic" class="dock-btn" title="Voice Input (Tamil / Tanglish / English)">🎤</button><button id="btn-left-translate" class="dock-btn" title="Simple Translate">T</button><button id="btn-right-quill" class="dock-btn" title="QuillBot Pro">Q<span id="quill-error-dot"></span></button><div id="siri-wave-bar" title="Click to Stop & Insert"><div class="siri-waves"><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div><span id="siri-live-text">Listening…</span><span class="siri-stop-tag">■ Stop</span></div>`;
  root.appendChild(dock);

  const dockDragGrip = dock.querySelector("#dock-drag-grip");
  const btnVoiceMic = dock.querySelector("#btn-voice-mic");
  const btnLeftTranslate = dock.querySelector("#btn-left-translate");
  const btnRightQuill = dock.querySelector("#btn-right-quill");
  const siriWaveBar = dock.querySelector("#siri-wave-bar");
  const siriLiveText = dock.querySelector("#siri-live-text");
  const errorDot = dock.querySelector("#quill-error-dot");

  const voiceTonePopup = document.createElement("div");
  voiceTonePopup.id = "voice-tone-popup";
  root.appendChild(voiceTonePopup);
  let dockUserMoved = false;

  // Allow dragging the T|Q floating dock anywhere on screen
  (() => {
    let dragging = false, sx = 0, sy = 0, ol = 0, ot = 0;
    dockDragGrip.addEventListener("mousedown", (e) => {
      e.preventDefault(); e.stopPropagation();
      dragging = true;
      const r = dock.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ol = r.left; ot = r.top;
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      dockUserMoved = true;
      const nl = Math.max(6, Math.min(window.innerWidth - (dock.offsetWidth || 116) - 6, ol + (e.clientX - sx)));
      const nt = Math.max(6, Math.min(window.innerHeight - 36, ot + (e.clientY - sy)));
      dock.style.left = `${nl}px`;
      dock.style.top = `${nt}px`;
      lastAnchor = { x: nl, y: nt };
    });
    window.addEventListener("mouseup", () => { dragging = false; });
  })();

  function createResizablePanel() {
    const p = document.createElement("div");
    p.className = "panel";
    const inner = document.createElement("div");
    inner.className = "panel-inner";
    p.appendChild(inner);

    ["n", "s", "e", "w", "ne", "nw", "se", "sw"].forEach((dir) => {
      const h = document.createElement("div");
      h.className = `rz rz-${dir}`;
      h.addEventListener("mousedown", (e) => {
        e.preventDefault(); e.stopPropagation();
        const startX = e.clientX, startY = e.clientY;
        const rect = p.getBoundingClientRect();
        const minW = 260, minH = 110;
        const onMove = (ev) => {
          const dx = ev.clientX - startX, dy = ev.clientY - startY;
          let newW = rect.width, newH = rect.height, newL = rect.left, newT = rect.top;
          if (dir.includes("e")) newW = Math.max(minW, Math.min(window.innerWidth - rect.left - 8, rect.width + dx));
          if (dir.includes("s")) newH = Math.max(minH, Math.min(window.innerHeight - rect.top - 8, rect.height + dy));
          if (dir.includes("w")) { const pw = rect.width - dx; if (pw >= minW && rect.left + dx >= 4) { newW = pw; newL = rect.left + dx; } }
          if (dir.includes("n")) { const ph = rect.height - dy; if (ph >= minH && rect.top + dy >= 4) { newH = ph; newT = rect.top + dy; } }
          p.style.width = `${newW}px`; p.style.height = `${newH}px`; p.style.left = `${newL}px`; p.style.top = `${newT}px`;
        };
        const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
      p.appendChild(h);
    });

    root.appendChild(p);
    return { panel: p, inner };
  }

  const { panel: tPanel, inner: tInner } = createResizablePanel();
  const { panel: qPanel, inner: qInner } = createResizablePanel();

  function applyThemeAndSizing() {
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = settings.theme === "dark" || (settings.theme === "system" && prefersDark);
    root.className = isDark ? "dark" : "";
    if (!tPanel.style.width) tPanel.style.width = `${Math.min(Number(settings.panelWidth) || 380, window.innerWidth - 20)}px`;
    if (!qPanel.style.width) qPanel.style.width = `${Math.min(410, window.innerWidth - 20)}px`;
    root.style.setProperty("--font-size", `${Number(settings.fontSize) || 13}px`);
  }

  function makeDraggable(panelEl, handleEl) {
    let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
    handleEl.addEventListener("mousedown", (e) => {
      if (e.target.closest("button, select, input")) return;
      dragging = true;
      const rect = panelEl.getBoundingClientRect();
      startX = e.clientX; startY = e.clientY; origLeft = rect.left; origTop = rect.top;
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      panelEl.style.left = `${Math.max(4, Math.min(window.innerWidth - 60, origLeft + (e.clientX - startX)))}px`;
      panelEl.style.top = `${Math.max(4, Math.min(window.innerHeight - 40, origTop + (e.clientY - startY)))}px`;
      snapDockBesidePanel(panelEl);
    });
    window.addEventListener("mouseup", () => { dragging = false; });
  }

  function closeLocalPanels() {
    tPanel.style.display = "none";
    qPanel.style.display = "none";
    quickFixTip.style.display = "none";
    voiceTonePopup.style.display = "none";
    setDockActive(null);
  }

  function closeOtherFrames() {
    safeSendMessage({ type: "CLOSE_OTHER_FRAMES", frameToken: FRAME_TOKEN });
  }

  let activeEditable = null;
  let currentText = "";
  let lastAnchor = { x: 80, y: 80 };
  let grammarDebounce = null;
  let cachedGrammar = null;
  let activeQuillTab = "GRAMMAR";
  let activeParaphraseMode = "Standard";
  let tipHideTimer = null;

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === "TEXTAREA") return !el.readOnly && !el.disabled;
    if (el.tagName === "INPUT") return ["text", "search", "email", "url"].includes((el.type || "text").toLowerCase()) && !el.readOnly && !el.disabled;
    return el.isContentEditable;
  }

  function syncBrowserSpellcheck(el) {
    if (!el) return;
    // When offline, re-enable browser native spellcheck as free offline fallback!
    if (!navigator.onLine && settings.enableOfflineFallback) {
      el.setAttribute("spellcheck", "true");
    } else if (settings.hideBrowserSpellcheck && settings.quillEnabled) {
      el.setAttribute("spellcheck", "false");
    }
  }

  function getEditableText(el) {
    if (!el) return "";
    return el.isContentEditable ? (el.innerText || "") : (el.value || "");
  }

  function setEditableText(el, newText) {
    if (!el) return;
    if (el.isContentEditable) el.innerText = newText;
    else {
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, newText); else el.value = newText;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function makeWordSafeRegex(phrase, flags = "") {
    const startsWord = /^\w/.test(phrase);
    const endsWord = /\w$/.test(phrase);
    return new RegExp((startsWord ? "\\b" : "") + escapeRegExp(phrase) + (endsWord ? "\\b" : ""), flags);
  }

  function findIssueSpanInText(text, phrase) {
    const c = String(phrase || "").trim();
    if (!text || !c) return null;
    let m = makeWordSafeRegex(c).exec(text) || makeWordSafeRegex(c, "i").exec(text);
    if (m) return { start: m.index, end: m.index + m[0].length };
    const idx = text.indexOf(c);
    if (idx !== -1) return { start: idx, end: idx + c.length };
    return null;
  }

  function mergeIssueLists(primary, secondary, baseText = "") {
    const merged = [...(primary || [])];
    for (const item of (secondary || [])) {
      if (!item || !item.wrong || !item.fix) continue;
      const overlaps = merged.some(m => {
        if (baseText) {
          const sa = findIssueSpanInText(baseText, m.wrong);
          const sb = findIssueSpanInText(baseText, item.wrong);
          if (sa && sb) return sa.start < sb.end && sb.start < sa.end;
        }
        return String(m.wrong || "").toLowerCase() === String(item.wrong || "").toLowerCase();
      });
      if (!overlaps) merged.push(item);
    }
    return merged;
  }

  function rebuildCorrectedText(baseText, issues) {
    let out = baseText || "";
    for (const item of (issues || [])) {
      if (!item || !item.wrong || !item.fix || item.wrong === item.fix) continue;
      const rx = makeWordSafeRegex(item.wrong);
      if (rx.test(out)) out = out.replace(rx, () => item.fix);
      else {
        const rxi = makeWordSafeRegex(item.wrong, "i");
        if (rxi.test(out)) out = out.replace(rxi, () => item.fix);
      }
    }
    return out;
  }

  function replaceSinglePhrase(el, wrong, fix) {
    if (!el || !wrong || wrong === fix) return false;
    const rxList = [makeWordSafeRegex(wrong), makeWordSafeRegex(wrong, "i")];
    if (el.isContentEditable) {
      for (const rx of rxList) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const m = rx.exec(node.nodeValue);
          if (m) {
            const idx = m.index;
            node.nodeValue = node.nodeValue.slice(0, idx) + fix + node.nodeValue.slice(idx + m[0].length);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
          }
        }
      }
    }
    const full = getEditableText(el);
    for (const rx of rxList) {
      if (rx.test(full)) {
        setEditableText(el, full.replace(rx, () => fix));
        return true;
      }
    }
    return false;
  }

  function ignoreWordPermanently(word, issueObj) {
    safeSendMessage({ type: "ADD_IGNORED_WORD", word }, () => {
      if (cachedGrammar?.data?.issues) {
        cachedGrammar.data.issues = cachedGrammar.data.issues.filter(x => x !== issueObj && x.wrong.toLowerCase() !== word.toLowerCase());
        if (activeEditable) renderInlineUnderlines(activeEditable, cachedGrammar.data.issues);
        const rem = cachedGrammar.data.issues.length;
        errorDot.style.display = rem > 0 ? "flex" : "none";
        errorDot.textContent = rem > 9 ? "9+" : String(rem);
      }
    });
  }

  function getSelectedTextAnywhere() {
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT")) {
      const s = active.selectionStart, e = active.selectionEnd;
      if (typeof s === "number" && typeof e === "number" && e > s) return active.value.slice(s, e).trim();
    }
    return (window.getSelection()?.toString() || "").trim();
  }

  function snapDockBesidePanel(panelEl) {
    if (!panelEl || panelEl.style.display === "none") return;
    const pr = panelEl.getBoundingClientRect();
    const dockW = dock.offsetWidth || 116;
    dock.style.display = "flex";
    // Prefer right side of the open panel; if not enough room, snap to left side!
    let dl = pr.right + 8;
    if (dl + dockW > window.innerWidth - 6) {
      dl = Math.max(6, pr.left - dockW - 8);
    }
    const dt = Math.max(8, Math.min(window.innerHeight - 38, pr.top + 4));
    dock.style.left = `${dl}px`;
    dock.style.top = `${dt}px`;
  }

  function setDockActive(which) {
    btnLeftTranslate.classList.toggle("dock-active", which === "T");
    btnRightQuill.classList.toggle("dock-active", which === "Q");
  }

  function positionPanelSmart(el, x, y) {
    el.style.display = "flex";
    const rect = el.getBoundingClientRect();
    const dockReserve = 126; // Reserve space on right so 🎤|T|Q dock sits cleanly beside panel
    let left = Math.min(Math.max(10, x - Math.floor(rect.width * 0.35)), window.innerWidth - rect.width - dockReserve);
    if (left < 10) left = 10;
    let top = y + 24;
    if (top + rect.height > window.innerHeight - 10) top = Math.max(10, y - rect.height - 16);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    snapDockBesidePanel(el);
  }

  function positionDockForEditable(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    dock.style.display = "flex";
    if (dockUserMoved) return; // Keep user's custom dragged position!

    const dockW = dock.offsetWidth || 116;
    const dockH = dock.offsetHeight || 32;

    // 1. Default: Outer Right-Center beside the text box (zero overlap inside text box)
    let x = rect.right + 10;
    let y = rect.top + (rect.height / 2) - (dockH / 2);

    // 2. Fallback: If not enough space on the right, place at Top-Center above the text box
    if (x + dockW > window.innerWidth - 10) {
      x = Math.max(10, Math.min(window.innerWidth - dockW - 10, rect.left + (rect.width / 2) - (dockW / 2)));
      y = rect.top - dockH - 8;
      if (y < 8) {
        y = Math.min(window.innerHeight - dockH - 8, rect.bottom + 8);
      }
    } else {
      y = Math.max(8, Math.min(window.innerHeight - dockH - 8, y));
    }

    dock.style.left = `${Math.round(x)}px`;
    dock.style.top = `${Math.round(y)}px`;
    lastAnchor = { x: Math.round(x), y: Math.round(y) };
  }

  // INLINE RED WAVY UNDERLINES + HOVER QUICK-FIX + IGNORE
  function clearUnderlines() {
    underlineLayer.innerHTML = "";
    quickFixTip.style.display = "none";
  }

  function renderInlineUnderlines(el, issues) {
    clearUnderlines();
    if (!el || !issues || issues.length === 0 || !el.isContentEditable) return;

    const elRect = el.getBoundingClientRect();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let n;
    while ((n = walker.nextNode())) textNodes.push(n);

    issues.forEach((issue) => {
      if (!issue.wrong || issue.wrong.length < 2) return;
      const rx = makeWordSafeRegex(issue.wrong);
      const rxi = makeWordSafeRegex(issue.wrong, "i");
      for (const node of textNodes) {
        const match = rx.exec(node.nodeValue) || rxi.exec(node.nodeValue);
        if (!match) continue;
        const idx = match.index;
        try {
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + match[0].length);
          const rects = range.getClientRects();
          for (const r of rects) {
            if (r.width < 2 || r.height < 2) continue;
            if (r.bottom < elRect.top || r.top > elRect.bottom) continue;
            const mark = document.createElement("div");
            mark.className = issue.kind === "grammar" ? "qst-red-mark qst-grammar-mark" : "qst-red-mark";
            mark.style.left = `${r.left}px`;
            mark.style.top = `${r.top}px`;
            mark.style.width = `${r.width}px`;
            mark.style.height = `${r.height}px`;

            const showTip = () => {
              clearTimeout(tipHideTimer);
              quickFixTip.innerHTML = `<div><div class="qf-row"><span class="q-wrong">${escapeHtml(issue.wrong)}</span> → <button class="qf-btn" id="qf-apply">${escapeHtml(issue.fix)}</button><button class="qf-ignore" id="qf-ignore" title="Add to Dictionary">Ignore</button></div><div class="qf-reason">${escapeHtml(issue.reason || "Click to fix")}</div></div>`;
              quickFixTip.style.display = "flex";
              quickFixTip.style.left = `${Math.min(window.innerWidth - 260, Math.max(8, r.left))}px`;
              quickFixTip.style.top = `${Math.max(8, r.bottom + 4)}px`;

              quickFixTip.querySelector("#qf-apply").onmousedown = (ev) => {
                ev.preventDefault(); ev.stopPropagation();
                if (ev.currentTarget.dataset.done) return;
                ev.currentTarget.dataset.done = "1";
                replaceSinglePhrase(el, issue.wrong, issue.fix);
                quickFixTip.style.display = "none";
                if (cachedGrammar?.data?.issues) {
                  const newTxt = getEditableText(el).trim();
                  cachedGrammar.data.issues = cachedGrammar.data.issues.filter(x => x !== issue);
                  cachedGrammar.data.corrected = rebuildCorrectedText(newTxt, cachedGrammar.data.issues);
                  cachedGrammar.text = newTxt;
                  lastAutoScannedText = newTxt;
                  renderInlineUnderlines(el, cachedGrammar.data.issues);
                  const rem = cachedGrammar.data.issues.length;
                  errorDot.style.display = rem > 0 ? "flex" : "none";
                  errorDot.textContent = rem > 9 ? "9+" : String(rem);
                }
              };

              quickFixTip.querySelector("#qf-ignore").onmousedown = (ev) => {
                ev.preventDefault(); ev.stopPropagation();
                quickFixTip.style.display = "none";
                ignoreWordPermanently(issue.wrong, issue);
              };
            };

            mark.addEventListener("mouseenter", showTip);
            mark.addEventListener("mousedown", (ev) => { ev.preventDefault(); showTip(); });
            mark.addEventListener("mouseleave", () => {
              tipHideTimer = setTimeout(() => { quickFixTip.style.display = "none"; }, 350);
            });
            underlineLayer.appendChild(mark);
          }
          break;
        } catch {}
      }
    });
  }

  quickFixTip.addEventListener("mouseenter", () => clearTimeout(tipHideTimer));
  quickFixTip.addEventListener("mouseleave", () => {
    tipHideTimer = setTimeout(() => { quickFixTip.style.display = "none"; }, 250);
  });

  // SIMPLE TRANSLATE PANEL (with Offline Chrome AI Fallback)
  const LANG_OPTIONS_HTML = [
    ["ta", "Tamil"], ["en", "English"], ["hi", "Hindi"], ["ml", "Malayalam"],
    ["te", "Telugu"], ["kn", "Kannada"], ["ar", "Arabic"], ["fr", "French"],
    ["de", "German"], ["es", "Spanish"], ["ja", "Japanese"], ["ko", "Korean"],
    ["zh-CN", "Chinese"], ["ru", "Russian"], ["ur", "Urdu"]
  ].map(([code, name]) => `<option value="${code}">${name}</option>`).join("");

  function openTranslatePanel(text, x, y) {
    if (!text) return;
    closeLocalPanels();
    closeOtherFrames();
    const lang = settings.targetLang || "ta";
    const eng = settings.translationApi || "google";

    tInner.innerHTML = `<div class="panel-header" id="t-drag-handle"><div class="panel-title"><span class="badge-pill badge-blue">Simple Translate</span><span class="drag-hint">⋮⋮ Drag</span></div><div><button class="icon-btn" id="t-open-quill" title="QuillBot Pro">Q</button><button class="icon-btn" id="t-open-opts" title="Settings">⚙</button><button class="icon-btn" id="t-close" title="Close">✕</button></div></div><div class="t-controls"><select class="t-select" id="t-engine-sel"><option value="google" ${eng === "google" ? "selected" : ""}>Google Translate</option><option value="deepl" ${eng === "deepl" ? "selected" : ""}>DeepL API</option><option value="ai" ${(eng === "ai" || eng === "openrouter") ? "selected" : ""}>Multi-AI Auto-Switch</option><option value="ollama" ${eng === "ollama" ? "selected" : ""}>Local Ollama (Offline)</option></select><select class="t-select" id="t-lang-sel">${LANG_OPTIONS_HTML}</select><button class="btn-secondary" id="t-copy" style="margin-left:auto;">Copy</button></div><div class="panel-body" id="t-result-body">Translating...</div>`;

    makeDraggable(tPanel, tInner.querySelector("#t-drag-handle"));
    const langSel = tInner.querySelector("#t-lang-sel");
    langSel.value = lang;
    const engSel = tInner.querySelector("#t-engine-sel");
    const bodyEl = tInner.querySelector("#t-result-body");

    tInner.querySelector("#t-close").onclick = () => (tPanel.style.display = "none");
    tInner.querySelector("#t-open-opts").onclick = () => safeSendMessage({ type: "OPEN_OPTIONS" });
    tInner.querySelector("#t-open-quill").onclick = () => openQuillPanel(text, x, y, "GRAMMAR");

    const renderTrans = (d) => {
      if (d.targetLang && langSel.value !== d.targetLang) langSel.value = d.targetLang;
      let html = `<div class="pre-text">${escapeHtml(d.translated)}</div>`;
      if (settings.ifShowCandidate && d.candidates && d.candidates.length > 0) {
        html += `<div class="t-candidates">` + d.candidates.map(c => `<span class="t-cand-chip">${escapeHtml(c)}</span>`).join("") + `</div>`;
      }
      if (d.engine === "Chrome Offline AI") {
        html += `<div style="margin-top:4px;font-size:10px;color:var(--text-sub);">Offline Mode (Chrome Built-in AI)</div>`;
      }
      bodyEl.innerHTML = html;
      tInner.querySelector("#t-copy").onclick = () => {
        navigator.clipboard.writeText(d.translated);
        tInner.querySelector("#t-copy").textContent = "Copied!";
        setTimeout(() => (tInner.querySelector("#t-copy").textContent = "Copy"), 1000);
      };
    };

    const run = async (autoSwap = false) => {
      bodyEl.textContent = "Translating...";
      if (!navigator.onLine) {
        try {
          const off = await tryChromeOfflineTranslate(text, langSel.value);
          renderTrans(off);
          return;
        } catch (err) {
          bodyEl.innerHTML = `<span style="color:#ef4444;">${escapeHtml(err.message)}</span>`;
          return;
        }
      }
      safeSendMessage({ type: "TRANSLATE", text, targetLang: autoSwap ? "" : langSel.value, engine: engSel.value }, async (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          try {
            const off = await tryChromeOfflineTranslate(text, langSel.value);
            renderTrans(off);
          } catch {
            bodyEl.innerHTML = `<span style="color:#ef4444;">${escapeHtml(res?.error || "Translation failed")}</span>`;
          }
          return;
        }
        renderTrans(res.data);
      });
    };

    langSel.onchange = () => run();
    engSel.onchange = () => run();
    setDockActive("T");
    positionPanelSmart(tPanel, x, y);
    run(true);
  }

  // QUILLBOT PRO PANEL
  const QUILL_TABS = [
    ["GRAMMAR", "Grammar"], ["PARAPHRASE", "Paraphrase"], ["HUMANIZE", "Humanize AI"],
    ["DETECT", "AI Detector"], ["SUMMARIZE", "Summarize"], ["CREATE_IMAGE", "Create Image"]
  ];
  const PARAPHRASE_MODES = ["Standard", "Fluency", "Formal", "Academic", "Simple", "Creative", "Expand", "Shorten"];

  function openQuillPanel(text, x, y, initialTab = "GRAMMAR") {
    if (!text) return;
    closeLocalPanels();
    closeOtherFrames();
    activeQuillTab = initialTab;

    qInner.innerHTML = `<div class="panel-header" id="q-drag-handle"><div class="panel-title"><span class="badge-pill badge-green">QuillBot Pro</span><span class="drag-hint">⋮⋮ Drag</span></div><div><button class="icon-btn" id="q-open-trans" title="Simple Translate">T</button><button class="icon-btn" id="q-open-opts" title="Settings">⚙</button><button class="icon-btn" id="q-close" title="Close">✕</button></div></div><div class="q-tabs" id="q-tabs-bar">${QUILL_TABS.map(([id, label]) => `<button class="q-tab ${id === activeQuillTab ? "active" : ""}" data-tab="${id}">${label}</button>`).join("")}</div><div class="panel-body" id="q-body"></div>`;

    makeDraggable(qPanel, qInner.querySelector("#q-drag-handle"));
    qInner.querySelector("#q-close").onclick = () => (qPanel.style.display = "none");
    qInner.querySelector("#q-open-opts").onclick = () => safeSendMessage({ type: "OPEN_OPTIONS" });
    qInner.querySelector("#q-open-trans").onclick = () => openTranslatePanel(text, x, y);

    const tabsBar = qInner.querySelector("#q-tabs-bar");
    tabsBar.querySelectorAll(".q-tab").forEach((btn) => {
      btn.onclick = () => {
        tabsBar.querySelectorAll(".q-tab").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        activeQuillTab = btn.dataset.tab;
        runQuillTab(text, activeQuillTab);
      };
    });

    setDockActive("Q");
    positionPanelSmart(qPanel, x, y);
    runQuillTab(text, activeQuillTab);
  }

  // Replace only the part that was actually processed
  function replaceProcessedText(el, source, newText) {
    const full = getEditableText(el);
    const src = String(source || "").trim();
    if (!src) return false;
    if (full.trim() === src) { setEditableText(el, newText); return true; }
    if (el.isContentEditable) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const i = node.nodeValue.indexOf(src);
        if (i === -1) continue;
        node.nodeValue = node.nodeValue.slice(0, i) + newText + node.nodeValue.slice(i + src.length);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }
      return false;
    }
    const i = full.indexOf(src);
    if (i === -1) return false;
    setEditableText(el, full.slice(0, i) + newText + full.slice(i + src.length));
    return true;
  }

  function applyResultToTarget(newText, source) {
    if (activeEditable && document.contains(activeEditable) && replaceProcessedText(activeEditable, source, newText)) {
      qPanel.style.display = "none";
      errorDot.style.display = "none";
      clearUnderlines();
    } else {
      navigator.clipboard.writeText(newText);
    }
  }

  function runQuillTab(text, tab) {
    const body = qInner.querySelector("#q-body");
    if (tab === "GRAMMAR") {
      if (cachedGrammar && cachedGrammar.text === text && cachedGrammar.deepDone && !cachedGrammar.data?.aiError) {
        renderGrammarResult(body, cachedGrammar.data, false);
        return;
      }
      if (cachedGrammar && cachedGrammar.text === text && !cachedGrammar.data?.aiError) {
        renderGrammarResult(body, cachedGrammar.data, settings.grammarEngine !== "languagetool");
      } else {
        body.textContent = "Checking spelling & grammar...";
      }
      runProgressiveGrammarForText(text, activeEditable, true, Boolean(cachedGrammar?.data?.aiError));
      return;
    }

    if (tab === "PARAPHRASE") {
      body.innerHTML = `<div class="q-modes">${PARAPHRASE_MODES.map(m => `<button class="q-mode-chip ${m === activeParaphraseMode ? "active" : ""}" data-mode="${m}">${m}</button>`).join("")}</div><div id="q-para-out">Rewriting (${escapeHtml(activeParaphraseMode)})...</div>`;
      body.querySelectorAll(".q-mode-chip").forEach((chip) => {
        chip.onclick = () => { activeParaphraseMode = chip.dataset.mode; runQuillTab(text, "PARAPHRASE"); };
      });
      safeSendMessage({ type: "QUILL_ACTION", action: "PARAPHRASE", text, mode: activeParaphraseMode }, (res) => {
        const out = body.querySelector("#q-para-out");
        if (!out) return;
        if (!res || !res.ok) {
          tryChromeOfflineQuill("PARAPHRASE", text, activeParaphraseMode).then((off) => {
            if (off) renderTextOutput(out, off.output, text);
            else out.innerHTML = `<span style="color:#ef4444;">${escapeHtml(res?.error || "Failed")}</span>`;
          });
        }
        else renderTextOutput(out, res.data.output, text);
      });
      return;
    }

    body.textContent = `Checking ${tab.replace("_", " ")}...`;
    safeSendMessage({ type: "QUILL_ACTION", action: tab, text }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        tryChromeOfflineQuill(tab, text).then((off) => {
          if (off) renderTextOutput(body, off.output, text);
          else body.innerHTML = `<span style="color:#ef4444;">${escapeHtml(res?.error || "Failed")}</span>`;
        });
        return;
      }
      const d = res.data;
      if (tab === "GRAMMAR") {
        cachedGrammar = { text, data: d };
        if (activeEditable) renderInlineUnderlines(activeEditable, d.issues || []);
        renderGrammarResult(body, d);
      } else if (tab === "DETECT") {
        const score = Math.min(100, Math.max(0, Number(d.aiScore) || 0));
        body.innerHTML = `<div style="font-weight:700;">${escapeHtml(d.verdict)} (${score}% AI)</div><div class="ai-meter"><div class="ai-meter-fill" style="width:${score}%;"></div></div><div class="q-box">${(d.reasons || []).map(r => `• ${escapeHtml(r)}`).join("<br/>")}</div>`;
      } else if (tab === "CREATE_IMAGE") {
        body.innerHTML = `<div style="font-size:11px;color:var(--text-sub);">${escapeHtml(d.prompt)}</div><img class="gen-img" src="${escapeHtml(d.imageUrl)}" /><div class="q-actions"><a class="btn-primary" style="text-align:center;text-decoration:none;flex:1;" href="${escapeHtml(d.imageUrl)}" target="_blank">Download Image</a></div>`;
      } else {
        renderTextOutput(body, d.output, text);
      }
    });
  }

  function renderGrammarResult(container, d, isDeepScanning = false) {
    const issues = d.issues || [];
    const hasAiErr = Boolean(d.aiError);
    const deepBadge = isDeepScanning ? ` <span style="font-size:10px;color:var(--text-sub);font-weight:500;">(AI checking…)</span>` : "";
    const statusColor = issues.length > 0 ? "#ef4444" : (hasAiErr ? "#f59e0b" : "#10b981");
    const statusLabel = issues.length > 0
      ? `${issues.length} issue(s) found`
      : (isDeepScanning ? "Checking spelling & grammar..." : (hasAiErr ? "AI check failed" : "No mistakes found!"));

    let html = `<div class="q-top-bar">
      <span style="font-weight:700;font-size:12px;color:${statusColor};">
        ${statusLabel}${deepBadge}
        ${d.engine ? `<span style="font-size:10px;color:var(--text-sub);font-weight:500;margin-left:4px;">• ${escapeHtml(d.engine)}</span>` : ""}
      </span>
      <div class="q-top-actions">
        ${issues.length > 0 && activeEditable ? `<button class="btn-primary" id="q-apply-all">Fix All</button>` : ""}
        <button class="btn-secondary" id="q-recheck-btn" title="Re-check fresh (bypass cache)">↻</button>
        ${d.corrected ? `<button class="btn-secondary" id="q-copy-btn">Copy</button>` : ""}
      </div>
    </div>`;

    if (hasAiErr) {
      html += `<div class="q-ai-warn"><span>⚠ ${escapeHtml(d.aiError)}</span><button class="btn-secondary" id="q-retry-ai">Retry</button></div>`;
    }

    issues.forEach((i, idx) => {
      const cls = i.kind === "grammar" ? "q-issue q-issue-grammar" : "q-issue";
      html += `<div class="${cls}" data-idx="${idx}"><div><span class="q-wrong">${escapeHtml(i.wrong)}</span> <span style="color:var(--text-sub);font-size:11px;">(${escapeHtml(i.reason || "")})</span></div><div class="q-issue-btns"><button class="q-fix-chip" data-fix-idx="${idx}">${escapeHtml(i.fix)}</button><button class="qf-ignore" data-ign-idx="${idx}" title="Ignore word">✕</button></div></div>`;
    });

    container.innerHTML = html;

    const triggerRecheck = () => {
      const txt = getSelectedTextAnywhere() || (activeEditable ? getEditableText(activeEditable).trim() : "") || currentText;
      if (!txt) return;
      cachedGrammar = null;
      lastAutoScannedText = "";
      container.textContent = "Re-checking...";
      runProgressiveGrammarForText(txt, activeEditable, true, true);
    };
    const recheckBtn = container.querySelector("#q-recheck-btn");
    if (recheckBtn) recheckBtn.onclick = triggerRecheck;
    const retryBtn = container.querySelector("#q-retry-ai");
    if (retryBtn) retryBtn.onclick = triggerRecheck;

    container.querySelectorAll(".q-fix-chip").forEach((btn) => {
      btn.onclick = () => {
        if (btn.dataset.done) return;
        btn.dataset.done = "1";
        const idx = Number(btn.dataset.fixIdx);
        const item = issues[idx];
        if (activeEditable && item) {
          replaceSinglePhrase(activeEditable, item.wrong, item.fix);
          btn.closest(".q-issue").remove();
          const newTxt = getEditableText(activeEditable).trim();
          if (cachedGrammar?.data) {
            cachedGrammar.data.issues = (cachedGrammar.data.issues || []).filter(x => x !== item);
            cachedGrammar.data.corrected = rebuildCorrectedText(newTxt, cachedGrammar.data.issues);
            cachedGrammar.text = newTxt;
            lastAutoScannedText = newTxt;
            renderInlineUnderlines(activeEditable, cachedGrammar.data.issues);
            const rem = cachedGrammar.data.issues.length;
            errorDot.style.display = rem > 0 ? "flex" : "none";
            errorDot.textContent = rem > 9 ? "9+" : String(rem);
          }
        }
      };
    });

    container.querySelectorAll(".qf-ignore").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.ignIdx);
        const item = issues[idx];
        if (item) {
          btn.closest(".q-issue").remove();
          ignoreWordPermanently(item.wrong, item);
        }
      };
    });

    const applyAll = container.querySelector("#q-apply-all");
    if (applyAll) applyAll.onclick = () => applyResultToTarget(d.corrected, cachedGrammar?.text);
    const copyBtn = container.querySelector("#q-copy-btn");
    if (copyBtn) copyBtn.onclick = () => { navigator.clipboard.writeText(d.corrected); copyBtn.textContent = "Copied!"; };
  }

  function renderTextOutput(container, outputText, source) {
    container.innerHTML = `<div class="q-box">${escapeHtml(outputText)}</div><div class="q-actions">${activeEditable ? `<button class="btn-primary" style="flex:1;" id="q-apply-btn">Replace Text</button>` : ""}<button class="btn-secondary" id="q-copy-btn">Copy</button></div>`;
    const applyBtn = container.querySelector("#q-apply-btn");
    if (applyBtn) applyBtn.onclick = () => applyResultToTarget(outputText, source);
    const copyBtn = container.querySelector("#q-copy-btn");
    if (copyBtn) copyBtn.onclick = () => { navigator.clipboard.writeText(outputText); copyBtn.textContent = "Copied!"; };
  }

  let activeScanId = 0;
  let lastAutoScannedText = "";

  function updateGrammarUI(el, txt, data, isFinal, deepDone = false) {
    cachedGrammar = { text: txt, data, isFinal, deepDone };
    const issues = data.issues || [];
    if (el && document.contains(el)) {
      renderInlineUnderlines(el, issues);
    }
    if (issues.length > 0) {
      errorDot.textContent = issues.length > 9 ? "9+" : String(issues.length);
      errorDot.style.display = "flex";
    } else if (data.aiError) {
      errorDot.textContent = "!";
      errorDot.style.display = "flex";
    } else {
      errorDot.style.display = "none";
    }
    if (qPanel.style.display === "flex" && activeQuillTab === "GRAMMAR") {
      const body = qInner.querySelector("#q-body");
      if (body) renderGrammarResult(body, data, !isFinal);
    }
  }

  function runProgressiveGrammarForText(txt, el, forceDeepAI = false, bypassCache = false) {
    if (!txt || txt.length < 4 || txt.length > 3500) {
      errorDot.style.display = "none";
      clearUnderlines();
      const body = forceDeepAI && qInner.querySelector("#q-body");
      if (body && txt) body.textContent = "Grammar check works for 4 to 3500 characters. Select a shorter part.";
      return;
    }
    const eng = settings.grammarEngine || "hybrid";
    const autoScanOnly = !forceDeepAI && (settings.autoScanFreeOnly === true);

    if (!forceDeepAI && !bypassCache && txt === lastAutoScannedText && cachedGrammar?.text === txt) return;
    if (forceDeepAI && !bypassCache && cachedGrammar?.text === txt && cachedGrammar?.deepDone && !cachedGrammar?.data?.aiError) {
      const body = qInner.querySelector("#q-body");
      if (body) renderGrammarResult(body, cachedGrammar.data, false);
      return;
    }

    lastAutoScannedText = txt;
    const scanId = ++activeScanId;

    // MODE 1: Free LanguageTool Only (or user explicitly checked Auto-Scan Free Only)
    if (eng === "languagetool" || autoScanOnly) {
      safeSendMessage({ type: "GRAMMAR_FAST", text: txt, autoScanOnly: true }, (fastRes) => {
        if (scanId !== activeScanId) return;
        const fastData = (fastRes && fastRes.ok && fastRes.data)
          ? fastRes.data
          : { errorCount: 0, corrected: txt, issues: [], summary: "No mistakes found!", engine: "Free LanguageTool", isFinal: true };
        updateGrammarUI(el, txt, fastData, true, false);
      });
      return;
    }

    // MODE 2: AI Only (no LanguageTool)
    if (eng === "ai" || eng === "openrouter" || eng === "ollama") {
      safeSendMessage({ type: "GRAMMAR_DEEP", text: txt, baseIssues: [], bypassCache }, (deepRes) => {
        if (scanId !== activeScanId) return;
        if (deepRes && deepRes.ok && deepRes.data) {
          updateGrammarUI(el, txt, deepRes.data, true, true);
        } else {
          const errMsg = deepRes?.error || "AI check failed or timed out. Check API key / rate limit.";
          updateGrammarUI(el, txt, {
            errorCount: 0, corrected: txt, issues: [],
            summary: "AI check failed", engine: eng, aiError: errMsg, isFinal: true
          }, true, false);
        }
      });
      return;
    }

    // MODE 3 (DEFAULT): HYBRID PARALLEL — LanguageTool (~0.3s) AND Deep AI (Groq Llama 3.3 70B ~0.8s) run simultaneously!
    let ltData = (cachedGrammar?.text === txt && cachedGrammar?.data && !cachedGrammar?.data?.aiError) ? cachedGrammar.data : null;
    let deepData = null;
    let deepFinished = false;

    const existingBase = ltData?.issues || [];

    // Launch Deep AI immediately
    safeSendMessage({ type: "GRAMMAR_DEEP", text: txt, baseIssues: existingBase, bypassCache }, (deepRes) => {
      if (scanId !== activeScanId) return;
      deepFinished = true;
      if (deepRes && deepRes.ok && deepRes.data) {
        const mergedIssues = mergeIssueLists(deepRes.data.issues || [], ltData?.issues || [], txt);
        deepData = {
          ...deepRes.data,
          issues: mergedIssues,
          errorCount: mergedIssues.length,
          corrected: rebuildCorrectedText(txt, mergedIssues),
          summary: mergedIssues.length > 0 ? `${mergedIssues.length} issue(s) found` : "No mistakes found!",
          isFinal: true
        };
        updateGrammarUI(el, txt, deepData, true, true);
      } else {
        const errMsg = deepRes?.error || "AI grammar check failed or timed out.";
        const fallbackIssues = ltData?.issues || [];
        updateGrammarUI(el, txt, {
          errorCount: fallbackIssues.length,
          corrected: rebuildCorrectedText(txt, fallbackIssues),
          issues: fallbackIssues,
          summary: fallbackIssues.length > 0 ? `${fallbackIssues.length} issue(s) found` : "AI check failed",
          engine: ltData?.engine || "Free LanguageTool",
          aiError: errMsg,
          isFinal: true
        }, true, false);
      }
    });

    // Launch Fast LanguageTool in parallel so spelling underlines appear instantly while Groq finishes!
    if (!ltData) {
      safeSendMessage({ type: "GRAMMAR_FAST", text: txt, autoScanOnly: false }, (fastRes) => {
        if (scanId !== activeScanId) return;
        if (fastRes && fastRes.ok && fastRes.data) {
          ltData = fastRes.data;
          if (!deepFinished) {
            updateGrammarUI(el, txt, { ...ltData, isFinal: false }, false, false);
          } else if (deepData) {
            const mergedIssues = mergeIssueLists(deepData.issues || [], ltData.issues || [], txt);
            if (mergedIssues.length !== (deepData.issues || []).length) {
              deepData = {
                ...deepData,
                issues: mergedIssues,
                errorCount: mergedIssues.length,
                corrected: rebuildCorrectedText(txt, mergedIssues),
                summary: `${mergedIssues.length} issue(s) found`
              };
              updateGrammarUI(el, txt, deepData, true, true);
            }
          }
        }
      });
    } else if (!deepFinished) {
      updateGrammarUI(el, txt, { ...ltData, isFinal: false }, false, false);
    }
  }

  function scheduleAutoGrammar(el, immediate = false) {
    if (!settings.quillEnabled || !settings.autoGrammarCheck) return;
    syncBrowserSpellcheck(el);
    if (!navigator.onLine) return;
    clearTimeout(grammarDebounce);
    const delay = immediate ? 50 : 300;
    grammarDebounce = setTimeout(() => {
      const txt = getEditableText(el).trim();
      runProgressiveGrammarForText(txt, el, false);
    }, delay);
  }

  // GLOBAL EVENT LISTENERS
  document.addEventListener("focusin", (e) => {
    if (isUrlDisabled()) return;
    if (isEditable(e.target)) {
      activeEditable = e.target;
      syncBrowserSpellcheck(activeEditable);
      currentText = getEditableText(activeEditable).trim();
      positionDockForEditable(activeEditable);
      if (currentText.length >= 4) scheduleAutoGrammar(activeEditable);
    }
  }, true);

  document.addEventListener("input", (e) => {
    if (isUrlDisabled()) return;
    if (isEditable(e.target)) {
      activeEditable = e.target;
      const nextText = getEditableText(activeEditable).trim();
      const changed = nextText !== currentText;
      currentText = nextText;
      positionDockForEditable(activeEditable);
      if (changed) clearUnderlines();
      scheduleAutoGrammar(activeEditable);
    }
  }, true);

  window.addEventListener("scroll", () => {
    if (activeEditable && cachedGrammar?.data?.issues?.length) {
      renderInlineUnderlines(activeEditable, cachedGrammar.data.issues);
    }
  }, true);

  document.addEventListener("mouseup", (e) => {
    if (isUrlDisabled()) return;
    if (e.composedPath && e.composedPath().includes(host)) return;

    setTimeout(() => {
      const sel = getSelectedTextAnywhere();
      if (!sel || sel.length > 4000) return;
      if (settings.isDisabledInTextFields && isEditable(document.activeElement)) return;
      if (settings.isDisabledInCodeElement && e.target?.closest && e.target.closest("code, pre")) return;
      if (settings.whenSelectText === "dontShowButton") return;
      if (settings.ifOnlyTranslateWhenModifierKeyPressed) {
        const key = { shift: "shiftKey", ctrl: "ctrlKey", alt: "altKey", cmd: "metaKey" }[settings.modifierKey] || "shiftKey";
        if (!e[key]) return;
      }

      currentText = sel;
      lastAnchor = { x: e.clientX, y: e.clientY };
      if (!dockUserMoved) {
        const dw = dock.offsetWidth || 116;
        dock.style.left = `${Math.max(10, Math.min(window.innerWidth - dw - 10, e.clientX + 12))}px`;
        dock.style.top = `${Math.max(10, Math.min(window.innerHeight - 40, e.clientY + 22))}px`;
      }
      dock.style.display = "flex";

      if (settings.whenSelectText === "showPanel") {
        openTranslatePanel(sel, e.clientX, e.clientY);
      }
    }, 30);
  }, true);

  // =========================================================
  // SIRI-STYLE FREE VOICE INPUT (🎤 | T | Q) — 0 AI TOKENS FOR STT
  // =========================================================
  let voiceRecognition = null;
  let isVoiceListening = false;
  let voiceFinalText = "";
  let voiceInterimText = "";
  let voiceSilenceTimer = null;
  let voiceNoSpeechTimer = null;
  let voiceTargetEl = null;

  function clampDockInViewport() {
    requestAnimationFrame(() => {
      const r = dock.getBoundingClientRect();
      if (r.right > window.innerWidth - 8) {
        dock.style.left = `${Math.max(8, window.innerWidth - r.width - 8)}px`;
      }
      if (r.bottom > window.innerHeight - 8) {
        dock.style.top = `${Math.max(8, window.innerHeight - r.height - 8)}px`;
      }
    });
  }

  function setSiriListeningUI(active) {
    isVoiceListening = active;
    dock.classList.toggle("siri-listening", active);
    if (active) {
      dock.style.display = "flex";
      const code = (settings.voiceLang || "ta-IN").startsWith("ta") ? "TA" : "EN";
      siriLiveText.textContent = `Listening (${code})…`;
      clampDockInViewport();
    } else if (activeEditable && document.contains(activeEditable) && !dockUserMoved) {
      positionDockForEditable(activeEditable);
    }
  }

  function insertVoiceTextIntoEditable(el, text) {
    const clean = String(text || "").trim();
    if (!clean) return false;
    const target = (el && document.contains(el)) ? el : (activeEditable && document.contains(activeEditable) ? activeEditable : findVisibleEditable());
    if (!target) {
      try { navigator.clipboard.writeText(clean); } catch {}
      return false;
    }

    const existing = getEditableText(target);
    const trimmedExisting = existing.trim();
    const sep = trimmedExisting && !existing.endsWith(" ") && !existing.endsWith("\n") ? " " : "";
    const toInsert = sep + clean;

    try { target.focus(); } catch {}

    if (target.isContentEditable) {
      // Move caret to end and use execCommand("insertText") so React/ChatGPT/Gemini/WhatsApp editors sync state!
      let inserted = false;
      try {
        const range = document.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const beforeLen = getEditableText(target).length;
        inserted = document.execCommand("insertText", false, toInsert);
        if (inserted && getEditableText(target).length === beforeLen) inserted = false;
      } catch {
        inserted = false;
      }
      if (!inserted) {
        setEditableText(target, trimmedExisting ? (existing + toInsert) : clean);
      }
    } else {
      const start = typeof target.selectionStart === "number" ? target.selectionStart : existing.length;
      const end = typeof target.selectionEnd === "number" ? target.selectionEnd : existing.length;
      const before = existing.slice(0, start);
      const after = existing.slice(end);
      const needSpace = before && !before.endsWith(" ") && !before.endsWith("\n") ? " " : "";
      const nextVal = before + needSpace + clean + (after && !after.startsWith(" ") ? " " + after : after);
      setEditableText(target, nextVal);
      const caret = (before + needSpace + clean).length;
      try { target.setSelectionRange(caret, caret); } catch {}
    }

    if (settings.quillEnabled && settings.autoGrammarCheck) {
      scheduleAutoGrammar(target, false);
    }
    return true;
  }

  function runVoiceRewriteAndInsert(rawText, mode, targetEl, previewEl) {
    if (mode === "DIRECT") {
      insertVoiceTextIntoEditable(targetEl, rawText);
      voiceTonePopup.style.display = "none";
      return;
    }
    if (previewEl) previewEl.textContent = `Converting (${mode})…`;
    safeSendMessage(
      { type: "QUILL_ACTION", action: "VOICE_REWRITE", text: rawText, mode },
      (res) => {
        const out = (res && res.ok && res.data?.output) ? res.data.output.trim() : "";
        if (out) {
          insertVoiceTextIntoEditable(targetEl, out);
          voiceTonePopup.style.display = "none";
        } else {
          if (previewEl) {
            previewEl.innerHTML = `<span style="color:#ef4444;">${escapeHtml(res?.error || "AI conversion failed — click Direct Insert.")}</span>`;
          } else {
            insertVoiceTextIntoEditable(targetEl, rawText);
          }
        }
      }
    );
  }

  function showVoiceTonePopup(rawText, targetEl) {
    const langCode = (settings.voiceLang || "ta-IN");
    const langLabel = langCode === "ta-IN" ? "தமிழ் (TA)" : (langCode === "en-IN" ? "EN/Tanglish" : "EN-US");

    voiceTonePopup.innerHTML = `
      <div class="vt-head">
        <div class="vt-title">🎤 Voice Captured</div>
        <button class="vt-lang-btn" id="vt-switch-lang" title="Switch mic language (Tamil / Tanglish)">${escapeHtml(langLabel)} ⇄</button>
      </div>
      <div class="vt-preview" id="vt-preview">${escapeHtml(rawText)}</div>
      <div class="vt-actions">
        <button class="vt-chip direct" data-mode="DIRECT">Direct Insert</button>
        <button class="vt-chip casual" data-mode="CASUAL">Casual EN</button>
        <button class="vt-chip prof" data-mode="PROFESSIONAL">Professional EN</button>
        <button class="vt-chip short" data-mode="SHORT">Short &amp; Direct</button>
        <button class="vt-chip tamil" data-mode="TAMIL">Pure Tamil</button>
        <button class="vt-chip close" data-mode="CLOSE" title="Close">✕</button>
      </div>
    `;

    voiceTonePopup.style.display = "flex";
    const dr = dock.getBoundingClientRect();
    const pr = voiceTonePopup.getBoundingClientRect();
    let left = Math.max(10, Math.min(window.innerWidth - pr.width - 10, dr.left - Math.floor((pr.width - dr.width) / 2)));
    let top = dr.top - pr.height - 10;
    if (top < 10) top = Math.min(window.innerHeight - pr.height - 10, dr.bottom + 10);
    voiceTonePopup.style.left = `${Math.round(left)}px`;
    voiceTonePopup.style.top = `${Math.round(top)}px`;

    const switchBtn = voiceTonePopup.querySelector("#vt-switch-lang");
    if (switchBtn) {
      switchBtn.onmousedown = (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const nextLang = settings.voiceLang === "ta-IN" ? "en-IN" : "ta-IN";
        settings.voiceLang = nextLang;
        switchBtn.textContent = (nextLang === "ta-IN" ? "தமிழ் (TA)" : "EN/Tanglish") + " ⇄";
        if (isContextValid()) {
          try { chrome.storage.sync.set({ voiceLang: nextLang }); } catch {}
        }
      };
    }

    const previewEl = voiceTonePopup.querySelector("#vt-preview");
    voiceTonePopup.querySelectorAll(".vt-chip").forEach((btn) => {
      btn.onmousedown = (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const mode = btn.dataset.mode;
        if (mode === "CLOSE") {
          voiceTonePopup.style.display = "none";
          return;
        }
        runVoiceRewriteAndInsert(rawText, mode, targetEl, previewEl);
      };
    });
  }

  function stopVoiceCapture() {
    clearTimeout(voiceSilenceTimer);
    clearTimeout(voiceNoSpeechTimer);
    if (voiceRecognition) {
      try { voiceRecognition.stop(); } catch {}
    }
  }

  function startVoiceCapture() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showVoiceTonePopup("Browser Web Speech API not supported on this page.", activeEditable);
      return;
    }

    closeLocalPanels();
    voiceTargetEl = (activeEditable && document.contains(activeEditable)) ? activeEditable : findVisibleEditable();
    voiceFinalText = "";
    voiceInterimText = "";

    const rec = new SR();
    voiceRecognition = rec;
    rec.lang = settings.voiceLang || "ta-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    setSiriListeningUI(true);

    // Safety timeout if user stays silent for 8s after clicking Mic
    clearTimeout(voiceNoSpeechTimer);
    voiceNoSpeechTimer = setTimeout(() => {
      if (isVoiceListening && !voiceFinalText && !voiceInterimText) stopVoiceCapture();
    }, 8000);

    rec.onresult = (event) => {
      clearTimeout(voiceSilenceTimer);
      clearTimeout(voiceNoSpeechTimer);

      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          voiceFinalText += piece + " ";
        } else {
          interim += piece;
        }
      }
      voiceInterimText = interim;

      const combined = (voiceFinalText + voiceInterimText).trim();
      if (combined) {
        siriLiveText.textContent = combined.length > 26 ? "…" + combined.slice(-26) : combined;
      }

      // Fast 1.25s auto-silence stop so user gets fraction-of-a-second turnaround
      voiceSilenceTimer = setTimeout(() => stopVoiceCapture(), 1250);
    };

    rec.onerror = (ev) => {
      clearTimeout(voiceSilenceTimer);
      clearTimeout(voiceNoSpeechTimer);
      setSiriListeningUI(false);
      if (ev && ev.error === "not-allowed") {
        showVoiceTonePopup("Microphone permission blocked for this site. Please allow Mic in browser address bar.", voiceTargetEl);
      }
    };

    rec.onend = () => {
      clearTimeout(voiceSilenceTimer);
      clearTimeout(voiceNoSpeechTimer);
      setSiriListeningUI(false);
      voiceRecognition = null;

      // Combine final + any unfinalized interim speech so instant-stop never drops last words!
      const captured = (voiceFinalText + " " + voiceInterimText).replace(/\s+/g, " ").trim();
      voiceFinalText = "";
      voiceInterimText = "";

      if (!captured) return;

      const outMode = settings.voiceOutputMode || "ask";
      if (outMode === "direct") {
        insertVoiceTextIntoEditable(voiceTargetEl, captured);
      } else if (outMode === "casual") {
        runVoiceRewriteAndInsert(captured, "CASUAL", voiceTargetEl, null);
      } else if (outMode === "professional") {
        runVoiceRewriteAndInsert(captured, "PROFESSIONAL", voiceTargetEl, null);
      } else if (outMode === "short") {
        runVoiceRewriteAndInsert(captured, "SHORT", voiceTargetEl, null);
      } else if (outMode === "tamil") {
        runVoiceRewriteAndInsert(captured, "TAMIL", voiceTargetEl, null);
      } else {
        showVoiceTonePopup(captured, voiceTargetEl);
      }
    };

    try {
      rec.start();
    } catch {
      setSiriListeningUI(false);
    }
  }

  btnVoiceMic.addEventListener("mousedown", (e) => {
    e.preventDefault(); e.stopPropagation();
    if (isVoiceListening) stopVoiceCapture();
    else startVoiceCapture();
  });

  siriWaveBar.addEventListener("mousedown", (e) => {
    e.preventDefault(); e.stopPropagation();
    stopVoiceCapture();
  });

  btnLeftTranslate.addEventListener("mousedown", (e) => {
    e.preventDefault(); e.stopPropagation();
    const txt = getSelectedTextAnywhere() || (activeEditable ? getEditableText(activeEditable).trim() : "") || currentText;
    if (!txt) return;
    if (tPanel.style.display === "flex") { closeLocalPanels(); return; }
    openTranslatePanel(txt, lastAnchor.x, lastAnchor.y);
  });

  btnRightQuill.addEventListener("mousedown", (e) => {
    e.preventDefault(); e.stopPropagation();
    const txt = getSelectedTextAnywhere() || (activeEditable ? getEditableText(activeEditable).trim() : "") || currentText;
    if (!txt) return;
    if (qPanel.style.display === "flex") { closeLocalPanels(); return; }
    openQuillPanel(txt, lastAnchor.x, lastAnchor.y, "GRAMMAR");
  });

  document.addEventListener("mousedown", (e) => {
    if (e.composedPath && e.composedPath().includes(host)) return;
    closeLocalPanels();
    closeOtherFrames();
    if (!isEditable(e.target) && !isVoiceListening) dock.style.display = "none";
  }, true);

  if (isContextValid()) try { chrome.runtime.onMessage.addListener((msg) => { if (!isContextValid()) return;
    if (msg.type === "CLOSE_ALL_PANELS") {
      if (msg.exceptFrameToken && msg.exceptFrameToken === FRAME_TOKEN) return;
      closeLocalPanels();
      return;
    }
    if (!msg.text) return;
    const x = lastAnchor.x || Math.floor(window.innerWidth / 2 - 190);
    const y = lastAnchor.y || 100;
    if (msg.type === "CTX_TRANSLATE") openTranslatePanel(msg.text, x, y);
    if (msg.type === "CTX_GRAMMAR") openQuillPanel(msg.text, x, y, "GRAMMAR");
    if (msg.type === "CTX_PARAPHRASE") openQuillPanel(msg.text, x, y, "PARAPHRASE");
    if (msg.type === "CTX_HUMANIZE") openQuillPanel(msg.text, x, y, "HUMANIZE");
    if (msg.type === "CTX_DETECT") openQuillPanel(msg.text, x, y, "DETECT");
  }); } catch {}

  document.addEventListener("paste", (e) => {
    if (isUrlDisabled()) return;
    setTimeout(() => {
      const target = document.activeElement;
      if (isEditable(target)) {
        activeEditable = target;
        syncBrowserSpellcheck(activeEditable);
        positionDockForEditable(activeEditable);
        scheduleAutoGrammar(activeEditable);
      }
    }, 80);
  }, true);

  // Instant Auto-Scan on Page Load & Dynamic Editor Hydration (works on notepad.org, Gmail, etc.!)
  function findVisibleEditable() {
    if (document.body && (document.body.isContentEditable || document.designMode === "on")) {
      return document.body;
    }
    const els = document.querySelectorAll('[contenteditable="true"], [contenteditable=""], textarea');
    for (const el of els) {
      if (isEditable(el)) {
        const r = el.getBoundingClientRect();
        if (r.width > 40 && r.height > 20) return el;
      }
    }
    return null;
  }

  function tryAutoScanPage(immediate = false) {
    if (isUrlDisabled() || !settings.quillEnabled || !settings.autoGrammarCheck) return false;
    const candidate = activeEditable && document.contains(activeEditable) ? activeEditable : findVisibleEditable();
    if (!candidate) return false;
    const txt = getEditableText(candidate).trim();
    if (txt.length >= 4) {
      activeEditable = candidate;
      syncBrowserSpellcheck(activeEditable);
      positionDockForEditable(activeEditable);
      scheduleAutoGrammar(activeEditable, immediate);
      return true;
    }
    return false;
  }

  // Wait for saved settings from chrome.storage.sync before auto-scanning so stale defaults never win!
  settingsReady.then(() => {
    setTimeout(() => tryAutoScanPage(true), 150);
    setTimeout(() => tryAutoScanPage(true), 1000);
  });

  // Watch briefly (first 6s) for dynamically hydrated editors like Online Notepad
  let hydrateTimer = null;
  const initObserver = new MutationObserver(() => {
    clearTimeout(hydrateTimer);
    hydrateTimer = setTimeout(() => {
      settingsReady.then(() => {
        if (tryAutoScanPage(true)) initObserver.disconnect();
      });
    }, 200);
  });
  if (document.body) {
    initObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    setTimeout(() => initObserver.disconnect(), 6000);
  }

  // Auto-scan when returning to tab
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tryAutoScanPage(false);
  });
})();
