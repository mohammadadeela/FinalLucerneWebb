// Tells the server which shop page was opened and, on arrival, where the shopper came
// from (see server/visitors.ts). The admin's Visitors page is built from these.
//
// Not sent: the admin area, a browser that has been used for the admin area (staff),
// and automated browsers. Fire-and-forget: it never throws and never waits.

import { getSessionId } from "./tracking";

const STAFF_KEY = "_staff";
const CLICK_IDS = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid", "igshid", "sccid", "msclkid"];

let firstHitSent = false;
let lastPath = "";

function isStaffBrowser(): boolean {
  try {
    return localStorage.getItem(STAFF_KEY) === "1";
  } catch {
    return false;
  }
}

export function trackVisit(path: string): void {
  try {
    if (typeof window === "undefined") return;
    if (path.startsWith("/admin")) {
      // The shop owner and employees are not customers: this browser is left out from now on.
      try { localStorage.setItem(STAFF_KEY, "1"); } catch { /* private mode */ }
      return;
    }
    if (isStaffBrowser() || (navigator as any).webdriver) return;
    if (path === lastPath) return;
    lastPath = path;

    const vid = getSessionId();
    if (!vid || vid === "unknown") return;

    const body: Record<string, unknown> = { vid, path };
    if (!firstHitSent) {
      firstHitSent = true;
      const params = new URLSearchParams(window.location.search);
      body.first = true;
      body.ref = document.referrer || "";
      body.utmSource = params.get("utm_source") || "";
      body.utmMedium = params.get("utm_medium") || "";
      body.utmCampaign = params.get("utm_campaign") || "";
      body.clickIds = CLICK_IDS.filter((id) => params.has(id));
    }

    fetch("/api/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* tracking must never break the shop */
  }
}
