/**
 * Electron Main Process (Desktop Shell — Layer 1)
 * Orchestrates the 4 Modular Python Engines and spawns the PySide6 Companion Editor UI.
 */

const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(PROJECT_ROOT, "config.json");
const GLOSSARY_PATH = path.join(PROJECT_ROOT, "series_glossary.json");

let mainWindow = null;
let activeWorker = null;

function resolvePythonBin() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  return process.platform === "win32" ? "python" : "python3";
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 880,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: "#0d0e11",
    title: "CapCut × AI Drama Studio Pro — M4U Dubbing Architecture",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(PROJECT_ROOT, "capcut_studio", "index.html"));
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (activeWorker) {
    activeWorker.kill();
    activeWorker = null;
  }
  if (process.platform !== "darwin") app.quit();
});

// IPC: Pick video or SRT file
ipcMain.handle("dialog:openFile", async (_event, options = {}) => {
  const filters = options.filters || [
    { name: "Video Files", extensions: ["mp4", "mkv", "mov", "avi", "webm"] },
    { name: "Subtitle Files", extensions: ["srt"] },
    { name: "All Files", extensions: ["*"] },
  ];
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters,
  });
  return res.canceled ? null : res.filePaths[0];
});

// IPC: Pick 1 or multiple drama folders for Batch Auto-Dub Queue
ipcMain.handle("dialog:openFolders", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory", "multiSelections"],
  });
  return res.canceled ? [] : res.filePaths;
});

// IPC: Read & Save config.json and series_glossary.json
ipcMain.handle("config:load", () => {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
  const glossary = JSON.parse(fs.readFileSync(GLOSSARY_PATH, "utf-8"));
  return { config, glossary };
});

ipcMain.handle("config:save", (_event, { config, glossary }) => {
  if (config) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");
  }
  if (glossary) {
    fs.writeFileSync(GLOSSARY_PATH, JSON.stringify(glossary, null, 2), "utf-8");
  }
  return { ok: true };
});

// IPC: Spawn Python modular engine with streaming JSON progress events
ipcMain.handle("pipeline:run", (_event, payload) => {
  if (activeWorker) {
    return { ok: false, error: "A pipeline job is already running." };
  }

  const py = resolvePythonBin();
  const {
    stage,
    inputPath,
    folders,
    voWavPath,
    srtPath,
    asrMode,
    voice,
    ttsProvider,
    burnSubtitles,
    subtitlePreset,
    recursive,
    force,
  } = payload;

  let args = [];
  if (stage === "batch") {
    args = ["-m", "pipeline.batch_runner", ...(folders || [])];
    if (asrMode) args.push("--asr-mode", asrMode);
    if (voice) args.push("--voice", voice);
    if (ttsProvider) args.push("--tts-provider", ttsProvider);
    if (burnSubtitles) {
      args.push("--burn-subtitles");
      if (subtitlePreset) args.push("--subtitle-preset", subtitlePreset);
    }
    if (recursive) args.push("--recursive");
    if (force) args.push("--force");
  } else if (stage === "full") {
    args = ["-m", "pipeline.orchestrator", inputPath];
    if (asrMode) args.push("--asr-mode", asrMode);
    if (voice) args.push("--voice", voice);
    if (ttsProvider) args.push("--tts-provider", ttsProvider);
    if (burnSubtitles) {
      args.push("--burn-subtitles");
      if (subtitlePreset) args.push("--subtitle-preset", subtitlePreset);
    }
  } else if (stage === "asr") {
    args = ["-m", "pipeline.01_transcribe", inputPath];
    if (asrMode) args.push("--mode", asrMode);
  } else if (stage === "translate") {
    args = ["-m", "pipeline.02_translate", inputPath];
  } else if (stage === "tts") {
    args = ["-m", "pipeline.03_tts", inputPath];
    if (voice) args.push("--voice", voice);
    if (ttsProvider) args.push("--provider", ttsProvider);
  } else if (stage === "render") {
    args = ["-m", "pipeline.04_render", inputPath, voWavPath];
    if (burnSubtitles && srtPath) {
      args.push("--srt", srtPath, "--burn-subtitles");
      if (subtitlePreset) args.push("--subtitle-preset", subtitlePreset);
    }
  } else if (stage === "models") {
    args = ["scripts/download_models.py"];
  } else if (stage === "demo") {
    args = ["run_demo.py"];
  } else {
    return { ok: false, error: `Unknown stage: ${stage}` };
  }

  activeWorker = spawn(py, args, {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DUBBER_JSON_EVENTS: "1", PYTHONIOENCODING: "utf-8" },
  });

  let stdoutBuffer = "";
  activeWorker.stdout.on("data", (chunk) => {
    stdoutBuffer += chunk.toString("utf-8");
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed.event === "progress") {
          mainWindow?.webContents.send("pipeline:progress", parsed);
          continue;
        }
      } catch {
        // Plain log line
      }
      mainWindow?.webContents.send("pipeline:log", { stream: "stdout", text: trimmed });
    }
  });

  activeWorker.stderr.on("data", (chunk) => {
    const text = chunk.toString("utf-8").trim();
    if (text) mainWindow?.webContents.send("pipeline:log", { stream: "stderr", text });
  });

  activeWorker.on("close", (code) => {
    activeWorker = null;
    mainWindow?.webContents.send("pipeline:done", { code, stage });
  });

  return { ok: true };
});

ipcMain.handle("pipeline:cancel", () => {
  if (activeWorker) {
    activeWorker.kill();
    activeWorker = null;
    return { ok: true };
  }
  return { ok: false };
});

// IPC: Launch PySide6 Companion Editor UI (Desktop Shell — Layer 2)
ipcMain.handle("companion:launch", (_event, srtPath) => {
  const py = resolvePythonBin();
  const args = [path.join(PROJECT_ROOT, "ui", "companion_editor.py")];
  if (srtPath) args.push(srtPath);

  const child = spawn(py, args, {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return { ok: true, pid: child.pid };
});
