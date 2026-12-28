/* Runs by itself before "npm run build:win".

   On a computer that never had the till, the builder's installer asks Windows for the folder of the programs, and then
   reads 8,192 letters from the place where its fifty are written. When the memory ends before that, the installer closes
   at its start without a word. What it reads there is never used, so the line goes. The builder's later versions have it
   right (26.18): then there is nothing to find here. */
const fs = require("fs");
const path = require("path");

const builder = path.dirname(require.resolve("electron-builder/package.json"));
const file = path.join(path.dirname(require.resolve("app-builder-lib/package.json", { paths: [builder] })), "templates", "nsis", "multiUser.nsh");
const steps = fs.readFileSync(file, "utf8");
const right = steps.replace(/^[ \t]*System::Call '\*\$2\(&w\$\{NSIS_MAX_STRLEN\} \.s\)'\r?\n/m, "");
if (right !== steps) fs.writeFileSync(file, right);
