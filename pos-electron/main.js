const { app, BrowserWindow, Menu, nativeImage, shell, dialog, ipcMain, screen, net } = require("electron");
const path = require("path");
const fs = require("fs");
const { sheetsOf, pageLength } = require("./sheets");

// ── Safety nets ─────────────────────────────────────────────────────────────
// Without these, an unexpected error in the main process pops up Electron's
// raw "A JavaScript error occurred in the main process" dialog in front of
// the cashier. Log it instead and keep the POS running.
process.on("uncaughtException", (err) => console.error("[main] uncaughtException:", err));
process.on("unhandledRejection", (reason) => console.error("[main] unhandledRejection:", reason));

// On its way out. What is still open then (a receipt its printer doesn't answer for) holds it for a few seconds at most.
const CLOSING = path.join(app.getPath("userData"), "closing");
let leaving = false;
function leave() {
  if (leaving) return;
  leaving = true;
  try { fs.writeFileSync(CLOSING, String(process.pid)); } catch {}
  setTimeout(() => app.exit(0), 10000);
}
// Its icon pressed again while it is still closing: the new one waits those few moments for its turn. (Speaking to the
// one that closes, as below, would lead nowhere: it is gone before it hears.)
try {
  const before = Number(fs.readFileSync(CLOSING, "utf8"));
  const isThere = () => { try { return process.kill(before, 0); } catch { return false; } };
  const pause = new Int32Array(new SharedArrayBuffer(4));
  if (Date.now() - fs.statSync(CLOSING).mtimeMs < 12000) for (let i = 0; i < 120 && isThere(); i++) Atomics.wait(pause, 0, 0, 100);
  fs.unlinkSync(CLOSING);
} catch { /* it closed long ago, or was never here */ }

// The app opened twice (a second press on its icon while it starts) would fight itself over its own saved files: the
// one that is open comes to the front instead.
const isOnlyOne = app.requestSingleInstanceLock();
if (!isOnlyOne) app.exit(0);
app.on("second-instance", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

// ── Load config ────────────────────────────────────────────────────────────
// The config.json shipped with the app holds the defaults (the store address).
// Inside an installed app that file is read-only, so changes are saved to a copy
// in the app's user-data folder, which is read on top.
const bundledConfigPath = path.join(__dirname, "config.json");
const configPath = path.join(app.getPath("userData"), "config.json");
let config = { url: "", posPath: "/admin/pos", fullscreen: true, kiosk: false, printerName: "", paperWidthMm: 80 };
// An address saved by an old copy of the app, from before the shop had its own domain, gives way to the shipped one.
const OLD_ADDRESS = /replit\.(app|dev)|repl\.co|onrender\.com|YOUR-APP-URL/i;
for (const p of [bundledConfigPath, configPath]) {
  try {
    const saved = JSON.parse(fs.readFileSync(p, "utf8"));
    if (p === configPath && (!saved.url || OLD_ADDRESS.test(String(saved.url)))) delete saved.url;
    config = { ...config, ...saved };
  } catch (e) {
    if (p === bundledConfigPath) console.error("Could not read config.json:", e.message);
  }
}

let POS_URL = (config.url || "").replace(/\/$/, "") + (config.posPath || "/admin/pos");
let CUSTOMER_URL = (config.url || "").replace(/\/$/, "") + "/admin/pos-customer";

let mainWindow = null;
let customerWindow = null;
let customerRetryTimer = null;
let noAnswer = null;
let stuck = false;
const STARTED_AGAIN = "--started-again";

// Accepts what a cashier might realistically type ("lucerne-boutique.com",
// "https://lucerne-boutique.com/") and returns a clean https/http origin, or
// null when it can't possibly be a store address.
function normalizeStoreUrl(input) {
  let raw = String(input || "").trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = "https://" + raw;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname) return null;
    const pathname = u.pathname.replace(/\/+$/, "");
    return u.origin + pathname;
  } catch {
    return null;
  }
}

/** The till was opened here before: its page is saved, for a day with no internet (the site's pos-sw.js). */
const usedBefore = () => fs.existsSync(path.join(app.getPath("userData"), "Service Worker"));
let triedTwice = false;

// (Re)loads the store in the main window. Load failures are reported through
// the "did-fail-load" handler below, so the rejected promise is swallowed here
// instead of surfacing as an unhandled rejection.
function loadStore() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!config.url || config.url.includes("YOUR-APP-URL")) {
    mainWindow.loadFile(path.join(__dirname, "setup.html"));
    return;
  }
  // Neither a page nor a refusal. A till that was used before has its page saved, and shows it within a few seconds
  // whatever the network does: if it doesn't, something in the app is stuck, and it starts again by itself, once.
  // Otherwise it is the network: the page that says so comes in the end, and tries again.
  clearTimeout(noAnswer);
  const again = usedBefore() && !process.argv.includes(STARTED_AGAIN);
  noAnswer = setTimeout(() => {
    if (leaving) return;
    if (again) {
      app.relaunch({ args: [...process.argv.slice(1), STARTED_AGAIN] });
      app.exit(0);
      return;
    }
    stuck = true;
    showLoadError(-118, "ERR_CONNECTION_TIMED_OUT");
  }, again ? 12000 : 20000);
  mainWindow.loadURL(POS_URL).catch(() => {});
}
function showLoadError(code, desc) {
  clearTimeout(noAnswer);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.loadFile(path.join(__dirname, "error.html"), { query: { code: String(code), desc: String(desc || "") } }).catch(() => {});
}

// Lucerne logo icon — used by every window so the taskbar/window icon is always the logo
const APP_ICON = path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png");

// ── Customer-facing display window (2nd monitor) ────────────────────────────
// The web page tries to open /admin/pos-customer itself via window.open() and
// the browser Window Management API, but that API isn't available inside a
// packaged Electron app, so it can never actually detect/move to a second
// monitor on its own. We intercept that window.open() call in the main
// process instead and position the window ourselves using Electron's native
// `screen` module, which reliably enumerates real connected monitors.
function getCustomerDisplay() {
  const displays = screen.getAllDisplays();
  const mainDisplay = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  // Prefer any monitor that isn't the one the POS window is currently on.
  const other = displays.find((d) => d.id !== mainDisplay.id);
  return other || mainDisplay; // Only one monitor connected — fall back to it.
}

function openCustomerWindow(targetUrl) {
  const { x, y, width, height } = getCustomerDisplay().bounds;

  if (customerWindow && !customerWindow.isDestroyed()) {
    customerWindow.setFullScreen(false);
    customerWindow.setBounds({ x, y, width, height });
    customerWindow.setFullScreen(true);
    customerWindow.show();
    customerWindow.focus();
    if (targetUrl && customerWindow.webContents.getURL() !== targetUrl) {
      customerWindow.loadURL(targetUrl).catch(() => {});
    }
    return customerWindow;
  }

  customerWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: "#0f0f0f",
    icon: APP_ICON,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      // Speed: no spell-checking while typing (it also downloads dictionaries on first use), and the
      // page is never slowed down when another window (or the customer screen) has the focus.
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  customerWindow.setMenu(null);

  customerWindow.once("ready-to-show", () => {
    // Re-apply bounds right before showing in case the monitor layout
    // changed between window creation and page load.
    const bounds = getCustomerDisplay().bounds;
    customerWindow.setBounds(bounds);
    customerWindow.setFullScreen(true);
    customerWindow.show();
  });

  customerWindow.loadURL(targetUrl).catch(() => {});

  // The customer-facing screen must never show a technical error to shoppers.
  // If the connection is down it simply stays on its dark background and
  // quietly retries until the store loads again.
  customerWindow.webContents.on("did-fail-load", (_e, code, _desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    if (customerRetryTimer) return;
    customerRetryTimer = setTimeout(() => {
      customerRetryTimer = null;
      if (customerWindow && !customerWindow.isDestroyed()) {
        customerWindow.loadURL(CUSTOMER_URL).catch(() => {});
      }
    }, 5000);
  });
  customerWindow.webContents.on("render-process-gone", (_e, details) => {
    if (details.reason === "clean-exit") return;
    setTimeout(() => {
      if (customerWindow && !customerWindow.isDestroyed()) {
        customerWindow.loadURL(CUSTOMER_URL).catch(() => {});
      }
    }, 2000);
  });

  buildMenu();
  customerWindow.on("closed", () => {
    setImmediate(() => { if (mainWindow && !mainWindow.isDestroyed()) buildMenu(); });
    clearTimeout(customerRetryTimer);
    customerRetryTimer = null;
    customerWindow = null;
  });

  return customerWindow;
}

// Re-position the customer window automatically if monitors are
// connected/disconnected while the app is running (e.g. cashier plugs in
// the customer-facing monitor after launching the app). Registered from
// app.whenReady() below — the `screen` module can't be touched before that.
function repositionCustomerWindow() {
  if (customerWindow && !customerWindow.isDestroyed()) {
    const { x, y, width, height } = getCustomerDisplay().bounds;
    customerWindow.setFullScreen(false);
    customerWindow.setBounds({ x, y, width, height });
    customerWindow.setFullScreen(true);
  }
}

// Auto-trigger the exact same "تكبير الشاشة / Fullscreen" button the
// cashier would otherwise have to click by hand — hides the admin
// sidebar/topbar, engages the page's own fullscreen mode, and moves the
// customer display over, all through the page's real button click so it
// behaves identically either way. Retries briefly since the POS page is a
// client-rendered SPA and may not have the button mounted the instant
// "did-finish-load" fires.
function enlargePosView(attempt = 0) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents
    .executeJavaScript(
      `(function() {
        var btn = document.querySelector('[data-testid="button-pos-fullscreen-toggle"]');
        if (!btn) return "no-button";
        var alreadyBig = btn.title && btn.title.indexOf('تصغير') !== -1;
        if (!alreadyBig) btn.click();
        return alreadyBig ? "already-big" : "clicked";
      })();`,
      true,
    )
    .then((result) => {
      if (result === "no-button" && attempt < 10) {
        setTimeout(() => enlargePosView(attempt + 1), 300);
      }
    })
    .catch(() => {
      if (attempt < 10) setTimeout(() => enlargePosView(attempt + 1), 300);
    });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: "Lucerne POS — نقطة البيع",
    fullscreen: config.fullscreen === true,
    kiosk: config.kiosk === true,
    backgroundColor: "#0f0f0f",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      // Speed: no spell-checking while typing (it also downloads dictionaries on first use), and the
      // page is never slowed down when another window (or the customer screen) has the focus.
      spellcheck: false,
      backgroundThrottling: false,
      session: require("electron").session.defaultSession,
    },
    icon: APP_ICON,
    show: false,
  });

  // It shows once the page is painted, and after a few seconds all the same: never an icon that opens nothing.
  const show = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    mainWindow.show();
    if (config.fullscreen) mainWindow.setFullScreen(true);
  };
  mainWindow.once("ready-to-show", show);
  setTimeout(show, 4000);

  // If URL not configured, show setup screen
  if (!config.url || config.url.includes("YOUR-APP-URL")) {
    mainWindow.loadFile(path.join(__dirname, "setup.html"));
  } else {
    loadStore();
  }
  // Open the customer display and auto-enlarge the POS view every time
  // the page (re)loads — first launch, F5 reload, or after a settings
  // change — not just the very first load. (The app's own screens are not the till.)
  mainWindow.webContents.on("did-finish-load", () => {
    if (!mainWindow || mainWindow.webContents.getURL().startsWith("file:")) return;
    openCustomerWindow(CUSTOMER_URL);
    enlargePosView();
  });

  // Show the friendly error page only when the MAIN page itself fails to load.
  // This event also fires for failed sub-resources/frames and for harmless
  // aborted navigations (code -3, e.g. a redirect or a reload mid-load);
  // replacing the POS with an error screen for those would be wrong.
  mainWindow.webContents.on("did-fail-load", (_e, code, desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    if (validatedURL && validatedURL.startsWith("file:")) return; // never loop on our own pages
    console.error("Load failed:", code, desc, validatedURL);
    clearTimeout(noAnswer);
    // Its saved page may not have been ready yet (the app opened again right after it closed): once more, then the reason.
    if (usedBefore() && !triedTwice && String(validatedURL).startsWith(POS_URL)) {
      triedTwice = true;
      setTimeout(loadStore, 1500);
      return;
    }
    showLoadError(code, desc);
  });
  // The page has come (from the store, or its saved copy).
  mainWindow.webContents.on("did-navigate", (_e, url) => {
    clearTimeout(noAnswer);
    if (!url.startsWith("file:")) triedTwice = false;
  });

  // If the page's process crashes or freezes, recover instead of leaving the
  // cashier with a blank/frozen window.
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    if (details.reason === "clean-exit") return;
    console.error("Renderer gone:", details.reason);
    setTimeout(loadStore, 1000);
  });
  mainWindow.on("unresponsive", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    dialog
      .showMessageBox(mainWindow, {
        type: "warning",
        title: "Lucerne POS",
        message: "الصفحة لا تستجيب\nThe page is not responding",
        detail: "يمكنك الانتظار قليلاً أو إعادة تحميل الصفحة.\nYou can wait a moment or reload the page.",
        buttons: ["انتظار / Wait", "إعادة تحميل / Reload"],
        defaultId: 0,
        cancelId: 0,
      })
      .then(({ response }) => {
        if (response === 1) mainWindow?.webContents.reload();
      })
      .catch(() => {});
  });

  // The POS web page opens the customer-facing screen itself via
  // window.open("/admin/pos-customer", ...). Catch that here so we can
  // create/position a real second BrowserWindow on the secondary monitor
  // instead of letting Electron open a default, unpositioned popup.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.includes("/admin/pos-customer") || url.includes("pos-customer")) {
      openCustomerWindow(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  // The menu's labels follow the window (full screen or not, a page to go back to).
  mainWindow.on("enter-full-screen", () => buildMenu());
  mainWindow.on("leave-full-screen", () => buildMenu());
  mainWindow.webContents.on("did-navigate", () => buildMenu());
  mainWindow.webContents.on("did-navigate-in-page", () => buildMenu());

  mainWindow.on("closed", () => {
    leave();
    mainWindow = null;
    if (customerWindow && !customerWindow.isDestroyed()) customerWindow.close();
  });

  buildMenu();
}

// The menu always says what a click will do now: "Exit full screen" while the till is full
// screen, "Full screen" when it isn't; "Back" only when there is a page to go back to.
// It is rebuilt whenever one of those changes.
// Menu icons (drawn for every screen scale: name.png, name@1.25x.png … name@3x.png).
function menuIcon(name) {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, "assets", "menu", `${name}.png`));
    return img.isEmpty() ? undefined : img;
  } catch {
    return undefined;
  }
}

function buildMenu() {
  const full = !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen();
  const canBack = !!mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.canGoBack();
  const customerOpen = !!customerWindow && !customerWindow.isDestroyed();
  const template = [
    {
      // "▾" shows the two words in the bar open a menu.
      label: "POS ▾",
      submenu: [
        {
          label: "Reload  ·  تحديث الصفحة",
          icon: menuIcon("reload"),
          accelerator: "F5",
          click: () => mainWindow?.webContents.reload(),
        },
        {
          label: "Back  ·  رجوع",
          accelerator: "Alt+Left",
          enabled: canBack,
          click: () => mainWindow?.webContents.canGoBack() && mainWindow.webContents.goBack(),
        },
        { type: "separator" },
        {
          label: full ? "Exit full screen  ·  تصغير الشاشة" : "Full screen  ·  تكبير الشاشة",
          icon: menuIcon(full ? "exit-full-screen" : "full-screen"),
          accelerator: "F11",
          click: () => {
            if (!mainWindow) return;
            mainWindow.setFullScreen(!mainWindow.isFullScreen());
            buildMenu();
          },
        },
        {
          label: customerOpen ? "Close customer screen  ·  إغلاق شاشة الزبون" : "Open customer screen  ·  فتح شاشة الزبون",
          accelerator: "F6",
          click: () => {
            if (customerWindow && !customerWindow.isDestroyed()) customerWindow.close();
            else openCustomerWindow(CUSTOMER_URL);
            buildMenu();
          },
        },
        { type: "separator" },
        {
          label: "Quit  ·  إغلاق البرنامج",
          accelerator: process.platform === "darwin" ? "Cmd+Q" : "Alt+F4",
          click: () => app.quit(),
        },
      ],
    },
    {
      label: "Help ▾",
      submenu: [
        {
          label: "Open in browser  ·  فتح بالمتصفح",
          click: () => shell.openExternal(POS_URL),
        },
        {
          label: "About Lucerne POS  ·  حول البرنامج",
          click: () => dialog.showMessageBox(mainWindow, {
            type: "info",
            title: "About Lucerne POS",
            message: "Lucerne Boutique POS\nنقطة البيع",
            detail: `Version ${app.getVersion()}\nConnected to: ${config.url || "not configured"}`,
          }),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openSettings() {
  const win = new BrowserWindow({
    width: 500,
    // Tall enough to show every setting; a small screen gets a shorter window that scrolls.
    height: Math.min(560, screen.getPrimaryDisplay().workAreaSize.height - 40),
    useContentSize: true,
    title: "Settings — Lucerne POS",
    modal: true,
    parent: mainWindow,
    resizable: false,
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      // Speed: no spell-checking while typing (it also downloads dictionaries on first use), and the
      // page is never slowed down when another window (or the customer screen) has the focus.
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, "settings.html"));
  win.setMenu(null);
}

// ── IPC handlers ────────────────────────────────────────────────────────────
ipcMain.handle("get-config", () => config);

ipcMain.handle("save-config", (_e, newConfig) => {
  try {
    const incoming = { ...(newConfig || {}) };

    // Validate what the cashier typed BEFORE touching anything, so a typo can
    // never leave the app pointing at an address that can't load.
    if (incoming.url !== undefined) {
      const cleaned = normalizeStoreUrl(incoming.url);
      if (!cleaned) return { ok: false, error: "invalid-url" };
      incoming.url = cleaned;
    }
    if (incoming.posPath !== undefined) {
      const p = String(incoming.posPath || "").trim();
      incoming.posPath = p ? (p.startsWith("/") ? p : "/" + p) : "/admin/pos";
    }
    if (incoming.paperWidthMm !== undefined) {
      const w = Number(incoming.paperWidthMm);
      if (!Number.isFinite(w) || w < 30 || w > 120) return { ok: false, error: "invalid-width" };
      incoming.paperWidthMm = w;
    }

    // Write first; only apply and reload if the file was really saved, so the
    // screen never claims success for a setting that is lost on restart.
    const next = { ...config, ...incoming };
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(next, null, 2));
    } catch (err) {
      console.error("Could not write config.json:", err.message);
      return { ok: false, error: "write-failed" };
    }
    config = next;
    POS_URL = (config.url || "").replace(/\/$/, "") + (config.posPath || "/admin/pos");
    CUSTOMER_URL = (config.url || "").replace(/\/$/, "") + "/admin/pos-customer";
    loadStore();
    if (customerWindow && !customerWindow.isDestroyed()) {
      customerWindow.loadURL(CUSTOMER_URL).catch(() => {});
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── Connection-error screen helpers ─────────────────────────────────────────
// The error page uses these to actually retry (its old "Retry" button only
// reloaded the error page itself) and to open Settings.
ipcMain.handle("retry-load", async () => {
  // The store answers, and yet its page never came: the page's own worker (pos-sw.js), which brings it, may be the one
  // that is stuck. The page makes another by itself; what is saved for selling with no internet stays.
  if (stuck) {
    stuck = false;
    const clean = mainWindow?.webContents.session.clearStorageData({ storages: ["serviceworkers"] });
    await Promise.race([clean, new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
  }
  loadStore();
  return { ok: true };
});

ipcMain.handle("open-settings", () => {
  openSettings();
  return { ok: true };
});

// Real reachability check against the store's own health endpoint — more
// trustworthy than "is a network adapter up?", which says nothing about
// whether the store can actually be reached.
ipcMain.handle("check-connection", async () => {
  const base = (config.url || "").replace(/\/$/, "");
  if (!base) return { ok: false };
  try {
    const doFetch = typeof net.fetch === "function" ? net.fetch.bind(net) : fetch;
    const res = await doFetch(base + "/api/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
});

// ── Silent receipt printing ─────────────────────────────────────────────────
// Called from the POS web page (via preload) the instant a sale completes.
// Renders the receipt HTML in an invisible window and prints it straight to
// the configured (or system default) printer with NO print dialog and NO
// click required — this is the piece a normal browser can never do, since
// window.print() in a browser always shows the native dialog.
// Tells the cashier something useful BEFORE trying to print, instead of a
// cryptic driver error afterwards: { error } — or { name }, the printer it goes to.
async function tillPrinter() {
  if (!mainWindow || mainWindow.isDestroyed()) return {};
  let printers;
  try {
    printers = await mainWindow.webContents.getPrintersAsync();
  } catch {
    return {}; // can't list printers — just attempt the print
  }
  if (!printers || printers.length === 0) return { error: "no-printer" };
  if (config.printerName && !printers.some((p) => p.name === config.printerName)) {
    return { error: "printer-not-found" };
  }
  return { name: config.printerName || (printers.find((p) => p.isDefault) ?? printers[0]).name };
}

// The page is laid out at the width the printer really marks. paperWidthMm (Settings screen) should be
// the exact measured printable width, not the nominal paper size: most thermal printers can't mark all
// the way to the edge of the roll. 1 mm less covers only rounding.
const pageWidthMm = () => Math.max(30, (config.paperWidthMm || 77) - 1);

const PRINT_HANG_TIMEOUT_MS = 60000;

ipcMain.handle("print-receipt", async (_e, html) => {
  if (typeof html !== "string" || !html.trim()) return { ok: false, error: "empty-receipt" };
  const printer = await tillPrinter();
  if (printer.error) return { ok: false, error: printer.error };
  return new Promise((resolveRaw) => {
    // Settle exactly once, and never hang forever: if the printer/spooler
    // stops answering, the cashier gets a clear failure instead of silence.
    let finished = false;
    let hangTimer = null;
    const resolve = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(hangTimer);
      resolveRaw(result);
    };
    // The window must render at the SAME width the paper actually is —
    // otherwise text wraps differently between what gets measured and what
    // gets printed (a wider on-screen window wraps to fewer, taller lines
    // than the narrow 80mm paper does), so the calculated page height ends
    // up too short and the bottom of the receipt — footer, policy text —
    // gets cut off. 1mm = 96/25.4 CSS px.
    const paperWidthMm = pageWidthMm();
    const paperWidthPx = Math.round((paperWidthMm / 25.4) * 96);
    const printWin = new BrowserWindow({
      width: paperWidthPx,
      height: 1600,
      useContentSize: true, // width/height above apply to content, not window chrome
      x: -4000,
      y: -4000,
      // A fully hidden (show:false) window can have its layout/paint pass
      // skipped or cut short by Chromium, which was the real cause of
      // receipts printing only partway through. Actually rendering the
      // window — just positioned far off-screen — fixes that; the cashier
      // never sees it appear.
      show: true,
      frame: false,
      skipTaskbar: true,
      resizable: false,
      webPreferences: { sandbox: true },
    });
    let settled = false;
    const cleanup = () => {
      if (!printWin.isDestroyed()) printWin.close();
    };
    hangTimer = setTimeout(() => {
      cleanup();
      resolve({ ok: false, error: "print-timeout" });
    }, PRINT_HANG_TIMEOUT_MS);
    const doPrint = () => {
      if (settled) return;
      settled = true;
      // Wait until the receipt has really finished laying out and painting (fonts, the inline SVG
      // logo and QR code, then two frames) before measuring/printing it — doing this immediately on
      // did-finish-load was racing ahead of the layout. Never waits more than a second and a half.
      setTimeout(async () => {
        if (printWin.isDestroyed()) return;
        try {
          await printWin.webContents.executeJavaScript(
            `Promise.race([
              (async () => {
                try { await document.fonts.ready; } catch (e) {}
                await Promise.all(Array.from(document.images).map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              })(),
              new Promise((r) => setTimeout(r, 1500)),
            ]).then(() => true)`,
          );
        } catch {}
        if (printWin.isDestroyed()) return;
        // Measure where the receipt really ends, at the real print width set above: the bottom of the
        // lowest thing on it (plus the page's bottom margin). The page's scroll height can't be used:
        // it is never less than this window's 1600 px, so every receipt used to go out as a ~51 cm page.
        let contentHeightPx = 1200;
        try {
          const measured = await printWin.webContents.executeJavaScript(
            `(() => {
              const body = document.body;
              let bottom = body.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(body).marginBottom) || 0);
              for (const el of body.querySelectorAll("*")) {
                const r = el.getBoundingClientRect();
                if (r.height > 0 && r.bottom > bottom) bottom = r.bottom;
              }
              return Math.ceil(bottom + window.scrollY);
            })()`,
          );
          if (Number.isFinite(measured) && measured > 50) contentHeightPx = measured;
        } catch {}
        // The sheet this printer will really give it (sheets.js). On one that takes any length the page is
        // what is on it and some more: what stays empty at its end is not fed out of a roll.
        const contentMm = (contentHeightPx * 25.4) / 96;
        const sheets = printer.name
          ? await Promise.race([sheetsOf(printer.name, paperWidthMm), new Promise((r) => setTimeout(r, 5000, null))])
          : null;
        if (printWin.isDestroyed()) return;
        // (On paper the letters are bolder than on the screen, so some lines take more room.)
        const heightMm = pageLength(sheets, contentMm * 1.1 + 5, contentMm * 1.15 + 25);
        printWin.webContents.print(
          {
            silent: true,
            printBackground: true,
            deviceName: config.printerName || undefined,
            pageSize: { width: Math.round(paperWidthMm * 1000), height: Math.ceil(heightMm * 1000) },
            // Explicit zeroed custom margins instead of the "none" keyword
            // — more consistently honored across Electron/driver versions.
            margins: { marginType: "custom", top: 0, bottom: 0, left: 0, right: 0 },
          },
          (success, failureReason) => {
            cleanup();
            resolve({ ok: success, error: success ? null : failureReason });
          },
        );
      }, 120);
    };
    printWin.webContents.on("did-finish-load", doPrint);
    printWin.webContents.on("did-fail-load", (_ev, _code, desc) => {
      cleanup();
      resolve({ ok: false, error: desc || "load-failed" });
    });
    printWin.loadURL("data:text/html;charset=UTF-8," + encodeURIComponent(html));
  });
});

// Lets the Settings screen list installed printers so the cashier can pick
// which one receipts should silently go to (defaults to the system default
// printer when left blank).
ipcMain.handle("get-printers", async () => {
  try {
    return (await mainWindow?.webContents.getPrintersAsync()) || [];
  } catch {
    return [];
  }
});

// ── App lifecycle ────────────────────────────────────────────────────────────
// Windows groups the taskbar button by this id and shows the app's own icon
// (the Lucerne logo) instead of the default Electron icon.
app.setAppUserModelId("com.lucerneboutique.pos");

// Keep the till page at full speed even when its window is behind another one.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");

app.whenReady().then(() => {
  if (!isOnlyOne) return;
  // No spell-checking anywhere in the till (and no dictionary downloads for it).
  try { require("electron").session.defaultSession.setSpellCheckerEnabled(false); } catch {}
  createWindow();
  // Safe to touch the `screen` module only from here on.
  screen.on("display-added", repositionCustomerWindow);
  screen.on("display-removed", repositionCustomerWindow);
  // What sheets the till's printer has is asked now, so the first paper doesn't wait for it.
  setTimeout(() => void tillPrinter().then(({ name }) => name && sheetsOf(name, pageWidthMm())), 4000);
});

app.on("before-quit", leave);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
