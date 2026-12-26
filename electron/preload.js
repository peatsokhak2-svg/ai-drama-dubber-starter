const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dubberAPI", {
  openFile: (options) => ipcRenderer.invoke("dialog:openFile", options),
  openFolders: () => ipcRenderer.invoke("dialog:openFolders"),
  loadConfig: () => ipcRenderer.invoke("config:load"),
  saveConfig: (data) => ipcRenderer.invoke("config:save", data),
  runPipeline: (payload) => ipcRenderer.invoke("pipeline:run", payload),
  cancelPipeline: () => ipcRenderer.invoke("pipeline:cancel"),
  launchCompanionEditor: (srtPath) => ipcRenderer.invoke("companion:launch", srtPath),
  onProgress: (cb) => ipcRenderer.on("pipeline:progress", (_ev, data) => cb(data)),
  onLog: (cb) => ipcRenderer.on("pipeline:log", (_ev, data) => cb(data)),
  onDone: (cb) => ipcRenderer.on("pipeline:done", (_ev, data) => cb(data)),
});
