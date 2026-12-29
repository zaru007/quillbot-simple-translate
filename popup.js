const tabT = document.getElementById("tabTranslate");
const tabQ = document.getElementById("tabQuill");
const paneT = document.getElementById("paneTranslate");
const paneQ = document.getElementById("paneQuill");
const tLang = document.getElementById("tLang");
const tEngine = document.getElementById("tEngine");
const tInput = document.getElementById("tInput");
const tOut = document.getElementById("tOut");
const qAction = document.getElementById("qAction");
const qMode = document.getElementById("qMode");
const qInput = document.getElementById("qInput");
const qOut = document.getElementById("qOut");

document.getElementById("openOptions").onclick = () => {
  if (chrome.runtime && chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    window.open(chrome.runtime.getURL("options.html"));
  }
};

LANGUAGES.forEach(([code, name]) => {
  const opt = document.createElement("option");
  opt.value = code;
  opt.textContent = name;
  tLang.appendChild(opt);
});

chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
  tLang.value = res.targetLang || "ta";
  const eng = res.translationApi === "openrouter" ? "ai" : (res.translationApi || "google");
  tEngine.value = eng;
});

tabT.onclick = () => {
  tabT.className = "split-tab active-t";
  tabQ.className = "split-tab";
  paneT.classList.add("active");
  paneQ.classList.remove("active");
};

tabQ.onclick = () => {
  tabQ.className = "split-tab active-q";
  tabT.className = "split-tab";
  paneQ.classList.add("active");
  paneT.classList.remove("active");
};

qAction.onchange = () => {
  qMode.style.display = qAction.value === "PARAPHRASE" ? "block" : "none";
};

document.getElementById("tRunBtn").onclick = () => {
  const text = tInput.value.trim();
  if (!text) return;
  tOut.style.display = "block";
  tOut.textContent = "Translating...";
  chrome.runtime.sendMessage(
    { type: "TRANSLATE", text, targetLang: tLang.value, engine: tEngine.value },
    (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        tOut.textContent = "Error: " + (res?.error || chrome.runtime.lastError?.message || "Failed");
      } else {
        tOut.textContent = res.data.translated;
      }
    }
  );
};

document.getElementById("qRunBtn").onclick = () => {
  const text = qInput.value.trim();
  if (!text) return;
  qOut.style.display = "block";
  qOut.textContent = "Processing...";
  chrome.runtime.sendMessage(
    { type: "QUILL_ACTION", action: qAction.value, text, mode: qMode.value },
    (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        qOut.textContent = "Error: " + (res?.error || chrome.runtime.lastError?.message || "Failed");
        return;
      }
      const d = res.data;
      if (qAction.value === "GRAMMAR") {
        qOut.textContent = `${d.summary}\n\n${d.corrected}`;
      } else if (qAction.value === "DETECT") {
        qOut.textContent = `${d.verdict} (${d.aiScore}% AI)\n\n• ${(d.reasons || []).join("\n• ")}`;
      } else if (qAction.value === "CREATE_IMAGE") {
        const label = document.createElement("div");
        label.textContent = `Prompt: ${d.prompt}`;
        const img = document.createElement("img");
        img.src = d.imageUrl;
        qOut.replaceChildren(label, img);
      } else {
        qOut.textContent = d.output;
      }
    }
  );
};
