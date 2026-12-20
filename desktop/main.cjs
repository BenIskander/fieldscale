const { app, protocol, BrowserWindow, ipcMain, dialog, session, net } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { readInput, save } = require("./files.cjs");
const base = "fieldscale://app/";
app.setName("Fieldscale");
app.commandLine.appendSwitch("disable-background-networking");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "fieldscale",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);
const fromArgs = (args) => args.find((f) => path.isAbsolute(f) && /\.fieldscale$/i.test(f));
let pending = fromArgs(process.argv.slice(1));
let win;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_, args) => {
    const file = fromArgs(args);
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (file) {
        pending = file;
        win.webContents.send("project");
      }
    }
  });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(async () => {
    const root = path.join(app.getAppPath(), "dist");
    protocol.handle("fieldscale", (req) => {
      const url = new URL(req.url);
      if (url.host !== "app" || req.method !== "GET") return new Response(null, { status: 403 });
      const name = url.pathname === "/" ? "/index.html" : url.pathname;
      if (!/^\/[a-zA-Z0-9_./-]+$/.test(name) || name.includes(".."))
        return new Response(null, { status: 403 });
      return net.fetch(pathToFileURL(path.join(root, name)).href);
    });
    const profile = session.defaultSession;
    profile.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    profile.setPermissionCheckHandler(() => false);
    profile.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^(https?|wss?|ftp):/i.test(d.url) }));
    profile.on("will-download", (event) => event.preventDefault());
    win = new BrowserWindow({
      width: 1500,
      height: 980,
      minWidth: 900,
      minHeight: 630,
      autoHideMenuBar: true,
      backgroundColor: "#edf2f0",
      title: "Fieldscale",
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        preload: path.join(__dirname, "preload.cjs"),
        webviewTag: false,
      },
    });
    win.setMenu(null);
    win.webContents.on("before-input-event", (event, input) => {
      if ((input.control && input.key.toLowerCase() === "r") || input.key === "F5") event.preventDefault();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.on("will-prevent-unload", (e) => {
      if (
        dialog.showMessageBoxSync(win, {
          type: "warning",
          buttons: ["Stay", "Discard unsaved changes"],
          defaultId: 0,
          cancelId: 0,
          message: "This session still has unsaved changes.",
        }) === 1
      )
        e.preventDefault();
    });
    function handle(name, fn) {
      ipcMain.handle(name, async (e, ...args) => {
        if (
          e.sender !== win.webContents ||
          e.senderFrame !== win.webContents.mainFrame ||
          !e.senderFrame.url.startsWith(base)
        )
          throw Error("Unrecognized window.");
        return fn(...args);
      });
    }
    handle("initial", async () => {
      const f = pending;
      pending = undefined;
      return f ? readInput(f) : null;
    });
    handle("open", async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog(win, {
        properties: ["openFile"],
        filters: [{ name: "Drawings and projects", extensions: ["pdf", "fieldscale"] }],
      });
      return canceled ? null : readInput(filePaths[0]);
    });
    handle("workbook", (payload) =>
      require("./workbook.cjs").generate(payload, path.join(process.resourcesPath, "python")),
    );
    handle("save", async (file, data) => {
      if (
        typeof file !== "string" ||
        file !== path.basename(file) ||
        !/^.+\.(xlsx|csv|fieldscale)$/i.test(file) ||
        file.includes(":")
      )
        throw Error("Invalid export.");
      const ext = path.extname(file).slice(1).toLowerCase();
      const { filePath, canceled } = await dialog.showSaveDialog(win, {
        defaultPath: file,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (canceled) return null;
      if (path.extname(filePath).toLowerCase() !== "." + ext)
        throw Error("Retain the original file extension.");
      return save(filePath, data);
    });
    await win.loadURL(base + "index.html");
  });
}
