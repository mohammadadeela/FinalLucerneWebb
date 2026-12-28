import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { useLanguage } from "./i18n";
import { protectMedia } from "./lib/protectMedia";
import { pageLoadFailed } from "./lib/pageLoad";
import { hearFrom } from "./lib/freshPages";

const lang = useLanguage.getState().language;
const dir = lang === "ar" ? "rtl" : "ltr";
document.documentElement.dir = dir;
document.documentElement.lang = lang;

// When a new deployment is made, Vite renames JS chunk files (content hashes
// change). If a user still has the old index.html in cache and tries to lazy-
// load a chunk that no longer exists on the server, Vite fires this event.
// Reloading fetches the latest index.html and the correct new chunks.
window.addEventListener("vite:preloadError", () => {
  pageLoadFailed();
});

// Every request to the server passes through here, to tell it which side is asking:
//  - The shop in English asks for English product names. The admin area never does, so
//    staff always see and edit the original names.
//  - The admin area asks for the real photo and video files. The shop never does: it
//    only ever receives watermarked files under protected addresses
//    (see server/mediaProtect.ts). The server honours this for logged-in staff only.
// And every answer: one to a change says what else it changed, for the pages to bring it again (lib/freshPages.ts).
const nativeFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  try {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    const { area, storeLanguage } = useLanguage.getState() as any;
    const isApi = url.startsWith("/api/") || url.startsWith(window.location.origin + "/api/");
    const inAdminArea = window.location.pathname.startsWith("/admin");
    const wantsEnglish = area !== "admin" && storeLanguage === "en" && !inAdminArea;
    if (isApi && (inAdminArea || wantsEnglish)) {
      const headers = new Headers(init?.headers || (typeof input === "object" && !(input instanceof URL) ? input.headers : undefined));
      if (wantsEnglish) headers.set("X-Store-Lang", "en");
      if (inAdminArea) headers.set("X-Lucerne-Area", "admin");
      return nativeFetch(input, { ...init, headers }).then(hearFrom);
    }
  } catch {
    /* fall through to a plain request */
  }
  return nativeFetch(input, init).then(hearFrom);
};

protectMedia();

createRoot(document.getElementById("root")!).render(<App />);
