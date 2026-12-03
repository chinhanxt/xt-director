"use strict";

const { contextBridge, ipcRenderer, webFrame } = require("electron");

contextBridge.exposeInMainWorld("xtDesktop", {
  isDesktop: true,
  openMediaFolder: () => ipcRenderer.invoke("xt:open-media-folder"),
  openExternal: (url) => ipcRenderer.invoke("xt:open-external", url),
  chooseDownloadFolder: () => ipcRenderer.invoke("xt:choose-download-folder"),
  exportMediaFiles: (payload) => ipcRenderer.invoke("xt:export-media-files", payload),
  setZoomFactor: (factor) => {
    const f = Math.min(1.5, Math.max(0.6, Number(factor) || 1));
    webFrame.setZoomFactor(f);
    return f;
  },
  getZoomFactor: () => webFrame.getZoomFactor(),
});

