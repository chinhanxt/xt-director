"use strict";

const { app, BrowserWindow, ipcMain, shell, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const { MuseServer } = require("../src/server");

let mainWindow = null;
let museServer = null;

function resolveDataDir() {
  const localDir = path.resolve(__dirname, "..", "data");
  try {
    if (!app.isPackaged) {
      fs.mkdirSync(localDir, { recursive: true });
      return localDir;
    }
  } catch (_err) {
    // fallback
  }

  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    try {
      const d = path.join(portableDir, "embong-muse-data");
      fs.mkdirSync(d, { recursive: true });
      return d;
    } catch (_err) {
      // fallback
    }
  }

  try {
    const exeDir = path.dirname(process.execPath);
    const parentDataDir = path.resolve(exeDir, "..", "embong-muse-data");
    if (fs.existsSync(parentDataDir) || path.basename(exeDir).toLowerCase().includes("unpacked")) {
      fs.mkdirSync(parentDataDir, { recursive: true });
      return parentDataDir;
    }
  } catch (_err) {
    // fallback
  }

  const userDir = path.join(app.getPath("userData"), "data");
  fs.mkdirSync(userDir, { recursive: true });
  return userDir;
}

async function createMainWindow() {
  const dataDir = resolveDataDir();
  museServer = new MuseServer({
    rootDir: path.resolve(__dirname, ".."),
    dataDir,
    port: Number(process.env.MUSE_PORT || 18638),
    flowfit: true,
  });
  const baseUrl = await museServer.start();

  const isSmokeTest = process.argv.includes("--smoke-test");

  mainWindow = new BrowserWindow({
    width: 1520,
    height: 930,
    minWidth: 1120,
    minHeight: 700,
    show: !isSmokeTest,
    title: "EM BÔNG AI · Muse Studio",
    backgroundColor: "#073c30",
    icon: path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:\/\//i.test(url) && !url.includes("127.0.0.1")) {
      shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  await mainWindow.loadURL(baseUrl);

  if (isSmokeTest) {
    setTimeout(async () => {
      try {
        const title = await mainWindow.webContents.executeJavaScript("document.title");
        const hasTable = await mainWindow.webContents.executeJavaScript(
          "Boolean(document.querySelector('#batchTableBody'))"
        );
        console.log(JSON.stringify({ smoke: "ok", title, hasTable, baseUrl }));
      } catch (err) {
        console.error("Smoke test error:", err);
        process.exit(1);
      }
      await museServer.stop();
      app.quit();
    }, 1500);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

ipcMain.handle("embong:open-media-folder", async () => {
  if (museServer && museServer.store && museServer.store.mediaDir) {
    await shell.openPath(museServer.store.mediaDir);
    return { ok: true, path: museServer.store.mediaDir };
  }
  return { ok: false };
});

ipcMain.handle("embong:open-external", async (_evt, url) => {
  if (url && typeof url === "string") {
    await shell.openExternal(url);
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle("embong:choose-download-folder", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Chọn thư mục lưu Video / Ảnh hàng loạt",
    properties: ["openDirectory", "createDirectory"],
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  return { canceled: false, folderPath: res.filePaths[0] };
});

ipcMain.handle("embong:export-media-files", async (_evt, { filenames = [], targetDir = "" }) => {
  if (!museServer || !targetDir) return { ok: false, error: "Thiếu thư mục đích" };
  let copied = 0;
  for (const name of filenames) {
    const safe = path.basename(name);
    const src = path.join(museServer.store.mediaDir, safe);
    const dest = path.join(targetDir, safe);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dest);
      copied += 1;
    }
  }
  await shell.openPath(targetDir);
  return { ok: true, copied };
});

app.whenReady().then(() => {
  createMainWindow().catch((err) => {
    console.error("Failed to launch EM BÔNG AI Muse Studio:", err);
    app.quit();
  });
});

app.on("window-all-closed", async () => {
  if (museServer) {
    await museServer.stop();
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
