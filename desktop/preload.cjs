const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("fieldscale", {
  workbook: (payload) => ipcRenderer.invoke("workbook", payload),
  open: () => ipcRenderer.invoke("open"),
  initial: () => ipcRenderer.invoke("initial"),
  save: (file, data) => ipcRenderer.invoke("save", file, data),
  onProject: (callback) => ipcRenderer.on("project", () => callback()),
});
