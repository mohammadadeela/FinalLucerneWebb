const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronPOS", {
  getConfig: () => ipcRenderer.invoke("get-config"),
  saveConfig: (cfg) => ipcRenderer.invoke("save-config", cfg),
  // Silently prints a receipt (no dialog, no click) to the configured/default printer.
  printReceipt: (html) => ipcRenderer.invoke("print-receipt", html),
  // It makes the page for the sheet the printer has (sheets.js): the site need not.
  knowsSheets: true,
  // Lists installed printers so Settings can offer a picker.
  getPrinters: () => ipcRenderer.invoke("get-printers"),
  // Used by the connection-error screen.
  retryLoad: () => ipcRenderer.invoke("retry-load"),
  openSettings: () => ipcRenderer.invoke("open-settings"),
  checkConnection: () => ipcRenderer.invoke("check-connection"),
});
