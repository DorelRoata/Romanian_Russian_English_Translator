const elements = {
  microphoneSelect: document.getElementById("microphone-select"),
  startBtn: document.getElementById("start-btn"),
  stopBtn: document.getElementById("stop-btn"),
  clearBtn: document.getElementById("clear-btn"),
  statusIndicator: document.getElementById("status-indicator"),
  statusText: document.getElementById("status-text"),
  settingsBtn: document.getElementById("settings-btn"),
  closeSettingsBtn: document.getElementById("close-settings"),
  settingsOverlay: document.getElementById("settings-overlay"),
  layoutInputs: Array.from(document.querySelectorAll('input[name="layout-mode"]')),
  layoutLabel: document.getElementById("translation-mode-label"),
  splitLayout: document.getElementById("split-layout"),
  singleLayout: document.getElementById("single-layout"),
  englishColumn: document.querySelector('.translation-column[data-lang="en"]'),
  russianColumn: document.querySelector('.translation-column[data-lang="ru"]'),
  romanianLog: document.getElementById("romanian-log"),
  englishLog: document.getElementById("english-log"),
  russianLog: document.getElementById("russian-log"),
  combinedLog: document.getElementById("combined-log"),
  speechToggle: document.getElementById("speech-toggle"),
  speakButtons: Array.from(document.querySelectorAll(".speak-btn")),
  downloadBtn: document.getElementById("download-btn"),
  fontSizeRange: document.getElementById("font-size-range"),
  fontSizeValue: document.getElementById("font-size-value"),
};

const state = {
  audioStream: null,
  audioContext: null,
  sourceNode: null,
  processorNode: null,
  isRecording: false,
  rawAudioData: new Float32Array(0),
  chunkDurationMs: 4000,
  samplesPerChunk: 0,
  targetSampleRate: 16000,
  chunksQueue: [],
  processingQueue: false,
  romanianEntries: [],
  englishEntries: [],
  russianEntries: [],
  combinedEntries: [],
  voices: [],
  voiceCache: new Map(),
  layoutMode: "split",
  fontScale: 1,
};

const STATUS_VARIANTS = {
  idle: { text: "Idle", className: "idle" },
  listening: { text: "Listening…", className: "listening" },
  processing: { text: "Processing…", className: "processing" },
  error: { text: "Error", className: "idle" },
};

async function init() {
  bindEvents();
  await populateMicrophones();
  await refreshVoices();
  applyLayout(state.layoutMode);
  applyFontScale(state.fontScale);
  setStatus("idle");
}

function bindEvents() {
  elements.startBtn.addEventListener("click", () => void startRecording());
  elements.stopBtn.addEventListener("click", () => void stopRecording());
  elements.clearBtn.addEventListener("click", clearSession);
  elements.microphoneSelect.addEventListener("change", handleMicrophoneChange);
  elements.settingsBtn.addEventListener("click", () => toggleOverlay(true));
  elements.closeSettingsBtn.addEventListener("click", () => toggleOverlay(false));
  elements.settingsOverlay.addEventListener("click", (event) => {
    if (event.target === elements.settingsOverlay || event.target === elements.settingsOverlay.querySelector(".overlay-backdrop")) {
      toggleOverlay(false);
    }
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !elements.settingsOverlay.classList.contains("hidden")) {
      toggleOverlay(false);
    }
  });

  elements.layoutInputs.forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) {
        applyLayout(input.value);
      }
    });
  });

  elements.speakButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const language = button.dataset.language;
      speakLatest(language);
    });
  });

  elements.downloadBtn.addEventListener("click", downloadSession);
  if (elements.fontSizeRange) {
    elements.fontSizeRange.addEventListener("input", (event) => {
      const value = Number(event.target.value);
      applyFontScale(value);
    });
  }

  window.addEventListener("beforeunload", () => {
    if (state.isRecording) {
      void stopRecording();
    }
  });

  if (typeof speechSynthesis !== "undefined") {
    speechSynthesis.addEventListener("voiceschanged", refreshVoices);
  }
}

function toggleOverlay(visible) {
  elements.settingsOverlay.classList.toggle("hidden", !visible);
  elements.settingsOverlay.setAttribute("aria-hidden", visible ? "false" : "true");
}

async function refreshVoices() {
  if (typeof speechSynthesis === "undefined") {
    return;
  }
  const voices = speechSynthesis.getVoices();
  if (voices.length) {
    state.voices = voices;
    preloadPreferredVoices();
  }
}

function preloadPreferredVoices() {
  const targets = [
    { key: "en", matcher: (voice) => voice.lang.toLowerCase().startsWith("en") },
    { key: "ru", matcher: (voice) => voice.lang.toLowerCase().startsWith("ru") },
  ];
  targets.forEach(({ key, matcher }) => {
    const voice = state.voices.find(matcher) || state.voices.find((v) => v.default);
    if (voice) {
      state.voiceCache.set(key, voice);
    }
  });
}

function setStatus(type, customText) {
  const variant = STATUS_VARIANTS[type] ?? STATUS_VARIANTS.idle;
  elements.statusIndicator.className = `status-indicator ${variant.className}`;
  elements.statusText.textContent = customText ?? variant.text;
}

async function populateMicrophones() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((device) => device.kind === "audioinput");
    if (!audioInputs.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No microphones detected";
      elements.microphoneSelect.replaceChildren(option);
      elements.startBtn.disabled = true;
      return;
    }
    elements.microphoneSelect.replaceChildren(
      ...audioInputs.map((device, idx) => {
        const option = document.createElement("option");
        option.value = device.deviceId;
        option.textContent = device.label || `Microphone ${idx + 1}`;
        return option;
      })
    );
  } catch (error) {
    console.error("Failed to enumerate devices", error);
    setStatus("error", "Microphone permissions required");
  }
}

async function handleMicrophoneChange() {
  if (!state.isRecording) {
    return;
  }
  await restartRecording();
}

async function startRecording() {
  if (state.isRecording) {
    return;
  }
  const constraints = {
    audio: {
      deviceId: elements.microphoneSelect.value ? { exact: elements.microphoneSelect.value } : undefined,
      channelCount: 1,
      sampleRate: 48000,
    },
    video: false,
  };
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    state.audioStream = stream;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    state.audioContext = new AudioContextClass({ sampleRate: state.targetSampleRate });
    await state.audioContext.resume();
    state.samplesPerChunk = Math.round(state.audioContext.sampleRate * (state.chunkDurationMs / 1000));
    state.rawAudioData = new Float32Array(0);

    state.sourceNode = state.audioContext.createMediaStreamSource(stream);
    state.processorNode = state.audioContext.createScriptProcessor(4096, 1, 1);
    const gainNode = state.audioContext.createGain();
    gainNode.gain.value = 0;

    state.processorNode.onaudioprocess = handleAudioProcess;
    state.sourceNode.connect(state.processorNode);
    state.processorNode.connect(gainNode);
    gainNode.connect(state.audioContext.destination);

    state.isRecording = true;
    elements.startBtn.disabled = true;
    elements.stopBtn.disabled = false;
    setStatus("listening");
  } catch (error) {
    console.error("Failed to access microphone", error);
    await teardownAudioGraph();
    setStatus("error", "Microphone access denied");
  }
}

async function restartRecording() {
  await stopRecording();
  await new Promise((resolve) => setTimeout(resolve, 250));
  await startRecording();
}

async function stopRecording() {
  if (!state.isRecording && !state.audioStream) {
    elements.startBtn.disabled = false;
    elements.stopBtn.disabled = true;
    setStatus("idle");
    return;
  }
  const sampleRate = state.audioContext?.sampleRate || state.targetSampleRate;
  if (state.rawAudioData.length) {
    const wavBuffer = encodeWav(state.rawAudioData, sampleRate, state.targetSampleRate);
    const blob = new Blob([wavBuffer], { type: "audio/wav" });
    state.rawAudioData = new Float32Array(0);
    enqueueChunk(blob);
  }
  state.isRecording = false;
  await teardownAudioGraph();
  if (state.audioStream) {
    state.audioStream.getTracks().forEach((track) => track.stop());
  }
  state.audioStream = null;
  elements.startBtn.disabled = false;
  elements.stopBtn.disabled = true;
  setStatus("idle");
}

async function teardownAudioGraph() {
  if (state.processorNode) {
    state.processorNode.disconnect();
    state.processorNode.onaudioprocess = null;
  }
  if (state.sourceNode) {
    state.sourceNode.disconnect();
  }
  if (state.audioContext) {
    try {
      await state.audioContext.close();
    } catch (error) {
      console.warn("Failed to close audio context", error);
    }
  }
  state.audioContext = null;
  state.sourceNode = null;
  state.processorNode = null;
  state.samplesPerChunk = 0;
  state.rawAudioData = new Float32Array(0);
}

function handleAudioProcess(event) {
  if (!state.isRecording) {
    return;
  }
  const input = event.inputBuffer.getChannelData(0);
  if (!input?.length) {
    return;
  }
  appendSamples(input);
}

function appendSamples(samples) {
  state.rawAudioData = concatFloat32(state.rawAudioData, samples);
  const threshold = state.samplesPerChunk;
  if (!threshold) {
    return;
  }
  while (state.rawAudioData.length >= threshold) {
    const chunk = state.rawAudioData.slice(0, threshold);
    const remainderLength = state.rawAudioData.length - threshold;
    state.rawAudioData = remainderLength > 0 ? state.rawAudioData.slice(threshold) : new Float32Array(0);
    const wavBuffer = encodeWav(chunk, state.audioContext.sampleRate, state.targetSampleRate);
    const blob = new Blob([wavBuffer], { type: "audio/wav" });
    enqueueChunk(blob);
  }
}

function concatFloat32(existing, incoming) {
  if (!existing?.length) {
    return new Float32Array(incoming);
  }
  if (!incoming?.length) {
    return existing;
  }
  const combined = new Float32Array(existing.length + incoming.length);
  combined.set(existing, 0);
  combined.set(incoming, existing.length);
  return combined;
}

function enqueueChunk(blob) {
  if (!blob || blob.size === 0) {
    return;
  }
  state.chunksQueue.push(blob);
  if (!state.processingQueue) {
    void processQueue();
  }
}

async function processQueue() {
  if (state.processingQueue) {
    return;
  }
  state.processingQueue = true;
  try {
    while (state.chunksQueue.length) {
      const chunk = state.chunksQueue.shift();
      await sendChunk(chunk);
    }
  } finally {
    state.processingQueue = false;
    if (!state.isRecording && !state.chunksQueue.length) {
      setStatus("idle");
    } else if (state.isRecording) {
      setStatus("listening");
    }
  }
}

async function sendChunk(blob) {
  const formData = new FormData();
  const extension = mimeTypeToExtension(blob.type);
  formData.append("audio", blob, `chunk.${extension}`);
  try {
    setStatus("processing");
    const response = await fetch("/api/transcribe", {
      method: "POST",
      body: formData,
    });
    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`);
    }
    const payload = await response.json();
    if (payload.transcript) {
      appendRomanianText(payload.transcript);
    }
    if (payload.translations) {
      appendTranslations(payload.translations);
      if (elements.speechToggle.checked) {
        cancelSpeech();
        if (payload.translations.english) {
          speak(payload.translations.english, "en");
        }
        if (payload.translations.russian) {
          speak(payload.translations.russian, "ru");
        }
      }
    }
  } catch (error) {
    console.error("Failed to process audio chunk", error);
    setStatus("error", "Translation failed");
  }
}

function appendRomanianText(text) {
  const clean = text.trim();
  if (!clean) {
    return;
  }
  state.romanianEntries.push(clean);
  const entry = document.createElement("p");
  entry.className = "log-entry";
  entry.textContent = clean;
  elements.romanianLog.append(entry);
  elements.romanianLog.scrollTop = elements.romanianLog.scrollHeight;
}

function appendTranslations(translations) {
  if (translations.english) {
    state.englishEntries.push(translations.english.trim());
    appendToLog(elements.englishLog, translations.english.trim());
  }
  if (translations.russian) {
    state.russianEntries.push(translations.russian.trim());
    appendToLog(elements.russianLog, translations.russian.trim());
  }
  const combined = [];
  if (translations.english) {
    combined.push(`EN: ${translations.english.trim()}`);
  }
  if (translations.russian) {
    combined.push(`RU: ${translations.russian.trim()}`);
  }
  if (combined.length) {
    const combinedText = combined.join("\n");
    state.combinedEntries.push(combinedText);
    appendToLog(elements.combinedLog, combinedText);
  }
}

function appendToLog(container, text) {
  const entry = document.createElement("p");
  entry.className = "log-entry";
  entry.textContent = text;
  container.append(entry);
  container.scrollTop = container.scrollHeight;
}

function applyLayout(mode) {
  state.layoutMode = mode;
  let label = "";
  const singleColumn = mode === "english" || mode === "russian";
  switch (mode) {
    case "english":
      label = "English only";
      elements.splitLayout.hidden = false;
      elements.singleLayout.hidden = true;
      elements.englishColumn.hidden = false;
      elements.russianColumn.hidden = true;
      break;
    case "russian":
      label = "Russian only";
      elements.splitLayout.hidden = false;
      elements.singleLayout.hidden = true;
      elements.englishColumn.hidden = true;
      elements.russianColumn.hidden = false;
      break;
    case "combined":
      label = "Combined feed";
      elements.splitLayout.hidden = true;
      elements.singleLayout.hidden = false;
      elements.englishColumn.hidden = false;
      elements.russianColumn.hidden = false;
      break;
    default:
      label = "Split: English & Russian";
      elements.splitLayout.hidden = false;
      elements.singleLayout.hidden = true;
      elements.englishColumn.hidden = false;
      elements.russianColumn.hidden = false;
      break;
  }
  elements.layoutLabel.textContent = label;

  elements.layoutInputs.forEach((input) => {
    input.checked = input.value === mode;
  });
  elements.splitLayout.classList.toggle("single-column", singleColumn);
  setSimpleMode(singleColumn);
}

function applyFontScale(scale) {
  const sanitized = Number.isFinite(scale) ? Math.min(1.8, Math.max(0.8, scale)) : 1;
  state.fontScale = sanitized;
  document.documentElement.style.setProperty("--log-font-scale", sanitized.toFixed(2));
  if (elements.fontSizeValue) {
    elements.fontSizeValue.textContent = `${Math.round(sanitized * 100)}%`;
  }
  if (elements.fontSizeRange && Number(elements.fontSizeRange.value) !== sanitized) {
    elements.fontSizeRange.value = sanitized.toString();
  }
}

function setSimpleMode(isSimple) {
  document.body.classList.toggle("simple-mode", isSimple);
}

function speakLatest(langKey) {
  const history = langKey === "ru" ? state.russianEntries : state.englishEntries;
  const latest = history[history.length - 1];
  if (latest) {
    speak(latest, langKey);
  }
}

function speak(text, langKey) {
  if (!text || typeof speechSynthesis === "undefined") {
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  const preferredVoice = state.voiceCache.get(langKey);
  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }
  utterance.lang = langKey === "ru" ? "ru-RU" : "en-US";
  speechSynthesis.speak(utterance);
}

function cancelSpeech() {
  if (typeof speechSynthesis === "undefined") {
    return;
  }
  speechSynthesis.cancel();
}

function mimeTypeToExtension(mimeType) {
  if (mimeType && mimeType.includes("/")) {
    const [, ext] = mimeType.split("/");
    const normalized = ext.toLowerCase().replace("\u002b", "");
    if (normalized.includes("wav")) {
      return "wav";
    }
    if (normalized.includes("webm")) {
      return "webm";
    }
    if (normalized.includes("ogg")) {
      return "ogg";
    }
    return normalized;
  }
  return "wav";
}

function encodeWav(samples, inputSampleRate, targetSampleRate) {
  const rate = targetSampleRate && targetSampleRate !== inputSampleRate ? targetSampleRate : inputSampleRate;
  const pcmData =
    targetSampleRate && targetSampleRate !== inputSampleRate
      ? downsampleBuffer(samples, inputSampleRate, targetSampleRate)
      : samples;
  const buffer = new ArrayBuffer(44 + pcmData.length * 2);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + pcmData.length * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, pcmData.length * 2, true);

  floatTo16BitPCM(view, 44, pcmData);
  return buffer;
}

function downsampleBuffer(buffer, sampleRate, outRate) {
  if (!buffer?.length || outRate >= sampleRate) {
    return buffer;
  }
  const ratio = sampleRate / outRate;
  const newLength = Math.floor(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accumulator = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i += 1) {
      accumulator += buffer[i];
      count += 1;
    }
    result[offsetResult] = accumulator / (count || 1);
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function floatTo16BitPCM(dataView, offset, input) {
  for (let i = 0; i < input.length; i += 1, offset += 2) {
    const s = Math.max(-1, Math.min(1, input[i]));
    dataView.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i += 1) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

function clearSession() {
  state.romanianEntries = [];
  state.englishEntries = [];
  state.russianEntries = [];
  state.combinedEntries = [];
  elements.romanianLog.innerHTML = "";
  elements.englishLog.innerHTML = "";
  elements.russianLog.innerHTML = "";
  elements.combinedLog.innerHTML = "";
  cancelSpeech();
}

function downloadSession() {
  const lines = [];
  lines.push("Romanian Transcript:");
  if (state.romanianEntries.length) {
    state.romanianEntries.forEach((entry, idx) => {
      lines.push(`${idx + 1}. ${entry}`);
    });
  } else {
    lines.push("No transcript captured.");
  }
  lines.push("", "English Translations:");
  if (state.englishEntries.length) {
    state.englishEntries.forEach((entry, idx) => {
      lines.push(`${idx + 1}. ${entry}`);
    });
  } else {
    lines.push("No English translations captured.");
  }
  lines.push("", "Russian Translations:");
  if (state.russianEntries.length) {
    state.russianEntries.forEach((entry, idx) => {
      lines.push(`${idx + 1}. ${entry}`);
    });
  } else {
    lines.push("No Russian translations captured.");
  }
  lines.push("", "Combined Feed:");
  if (state.combinedEntries.length) {
    state.combinedEntries.forEach((entry, idx) => {
      lines.push(`${idx + 1}. ${entry.replace(/\n/g, " | ")}`);
    });
  } else {
    lines.push("No combined entries captured.");
  }

  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  anchor.href = url;
  anchor.download = `romanian-translation-session-${timestamp}.txt`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

void init();
