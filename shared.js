const LANGUAGES = [
  ["ta", "Tamil"], ["en", "English"], ["hi", "Hindi"], ["ml", "Malayalam"],
  ["te", "Telugu"], ["kn", "Kannada"], ["ar", "Arabic"], ["bn", "Bengali"],
  ["zh-CN", "Chinese (Simplified)"], ["zh-TW", "Chinese (Traditional)"],
  ["fr", "French"], ["de", "German"], ["gu", "Gujarati"], ["id", "Indonesian"],
  ["it", "Italian"], ["ja", "Japanese"], ["ko", "Korean"], ["ms", "Malay"],
  ["mr", "Marathi"], ["ne", "Nepali"], ["nl", "Dutch"], ["fa", "Persian"],
  ["pl", "Polish"], ["pt", "Portuguese"], ["pa", "Punjabi"], ["ru", "Russian"],
  ["si", "Sinhala"], ["es", "Spanish"], ["sv", "Swedish"], ["th", "Thai"],
  ["tr", "Turkish"], ["uk", "Ukrainian"], ["ur", "Urdu"], ["vi", "Vietnamese"]
];

const DEFAULT_SETTINGS = {
  // Simple Translate Settings
  translationApi: "google", // "google" | "deepl" | "ai" | "ollama"
  deeplApiKey: "",
  deeplPlan: "free",

  // Multi-API Keys (ALL BLANK by default — safe to share!)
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
  customApiModel: "free/deepseek-v4.1-flash-1017",
  customApiModels: ["free/deepseek-v4.1-flash-1214", "free/qwen4-35b-a3b", "free/kimi-k3", "free/glm-5.3-flash", "free/deepseek-v4.1-flash-1017", "free/muse-spark-1.3", "free/glm-5.3", "free/deepseek-v4-flash", "free/deepseek-v4-pro", "free/glm-5.3-flashx", "free/qwen-3.8-max", "free/minimax-m3.1-flash", "free/gpt-6-luna"],

  // Auto-Switch Priority (when one hits 429 limit/error, switches to next automatically!)
  aiPriority: "groq-first", // "groq-first" | "gemini-first" | "openrouter-first" | "openai-first" | "claude-first"

  // Local Ollama Offline AI Settings
  ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "qwen2.5:1.5b",
  useOllamaOfflineFallback: false,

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

  // QuillBot Pro Settings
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
  hideBrowserSpellcheck: true,
  enableOfflineFallback: true,
  ignoredWords: []
};
