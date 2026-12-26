const inputPathEl = document.getElementById("inputMediaPath");
const asrModeEl = document.getElementById("asrMode");
const ttsVoiceEl = document.getElementById("ttsVoice");
const subtitleBurnEl = document.getElementById("subtitleBurnMode");
const btnBrowse = document.getElementById("btnBrowse");
const btnRunFull = document.getElementById("btnRunFull");
const btnCancel = document.getElementById("btnCancel");
const btnLaunchEditor = document.getElementById("btnLaunchEditor");
const btnRunDemo = document.getElementById("btnRunDemo");
const btnDownloadModels = document.getElementById("btnDownloadModels");
const consoleLog = document.getElementById("consoleLog");

function appendLog(line) {
  consoleLog.textContent += `\n${line}`;
  consoleLog.scrollTop = consoleLog.scrollHeight;
}

function setBusy(busy) {
  btnRunFull.disabled = busy;
  btnRunDemo.disabled = busy;
  btnDownloadModels.disabled = busy;
  btnCancel.disabled = !busy;
}

function resetBars() {
  for (const stage of ["asr", "translate", "tts", "render"]) {
    const el = document.getElementById(`prog-${stage}`);
    if (el) el.style.width = "0%";
  }
}

btnBrowse.addEventListener("click", async () => {
  const file = await window.dubberAPI.openFile();
  if (file) inputPathEl.value = file;
});

btnDownloadModels.addEventListener("click", async () => {
  setBusy(true);
  appendLog("⬇ Downloading SenseVoice-Small ONNX & Silero VAD models into ./models/...");
  const res = await window.dubberAPI.runPipeline({ stage: "models" });
  if (!res.ok) {
    appendLog(`Error: ${res.error}`);
    setBusy(false);
  }
});

btnLaunchEditor.addEventListener("click", async () => {
  const pathVal = inputPathEl.value.trim();
  const srtArg = pathVal.endsWith(".srt") ? pathVal : "";
  await window.dubberAPI.launchCompanionEditor(srtArg);
  appendLog("🎨 Launched PySide6 Companion Editor UI.");
});

btnRunDemo.addEventListener("click", async () => {
  resetBars();
  setBusy(true);
  appendLog("$ python run_demo.py");
  const res = await window.dubberAPI.runPipeline({ stage: "demo" });
  if (!res.ok) {
    appendLog(`Error: ${res.error}`);
    setBusy(false);
  }
});

async function triggerStage(stage) {
  const inputPath = inputPathEl.value.trim();
  if (!inputPath) {
    appendLog("⚠ សូមជ្រើសរើសឯកសារវីដេអូ (.mp4) ឬ .srt ជាមុនសិន!");
    return;
  }
  const [ttsProvider, voice] = ttsVoiceEl.value.split(":");
  const subPresetVal = subtitleBurnEl.value;
  const burnSubtitles = subPresetVal !== "off";
  const subtitlePreset = burnSubtitles ? subPresetVal : "";

  let voWavPath = "";
  let srtPath = "";
  if (stage === "render") {
    voWavPath = await window.dubberAPI.openFile({
      filters: [{ name: "Khmer VO WAV", extensions: ["wav"] }],
    });
    if (!voWavPath) return;
    if (burnSubtitles) {
      srtPath = await window.dubberAPI.openFile({
        filters: [{ name: "Khmer Subtitle (.srt/.ass)", extensions: ["srt", "ass"] }],
      });
    }
  }

  if (stage === "full") resetBars();
  setBusy(true);
  appendLog(`▶ Starting stage: ${stage} (${inputPath})`);
  const res = await window.dubberAPI.runPipeline({
    stage,
    inputPath,
    voWavPath,
    srtPath,
    asrMode: asrModeEl.value,
    ttsProvider,
    voice,
    burnSubtitles,
    subtitlePreset,
  });
  if (!res.ok) {
    appendLog(`Error: ${res.error}`);
    setBusy(false);
  }
}

btnRunFull.addEventListener("click", () => triggerStage("full"));

document.querySelectorAll("[data-run-stage]").forEach((btn) => {
  btn.addEventListener("click", () => triggerStage(btn.dataset.runStage));
});

btnCancel.addEventListener("click", async () => {
  await window.dubberAPI.cancelPipeline();
  appendLog("✖ Pipeline cancelled by user.");
  setBusy(false);
});

window.dubberAPI.onProgress((data) => {
  const fill = document.getElementById(`prog-${data.stage}`);
  if (fill) fill.style.width = `${data.percent}%`;
  appendLog(`[${data.stage.toUpperCase()} ${data.percent.toFixed(0)}%] ${data.message}`);
});

window.dubberAPI.onLog((entry) => {
  appendLog(entry.text);
});

window.dubberAPI.onDone(({ code, stage }) => {
  setBusy(false);
  appendLog(code === 0 ? `✓ Stage '${stage}' completed successfully.` : `✗ Stage '${stage}' exited with code ${code}.`);
});
