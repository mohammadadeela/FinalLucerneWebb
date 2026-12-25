/**
 * What Firebase vouches for: a Google or Facebook sign-in, or a phone number confirmed by SMS.
 *
 * The browser signs the customer in with Firebase and sends the shop the ID token it was given.
 * The token is a JWT signed by Google; this file checks that signature and what the token says
 * before anyone is signed in. An unsigned or altered token, one for another project, an expired
 * one, or one that came from another kind of sign-in is refused.
 */
import { createVerify } from "crypto";

const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const CLOCK_SKEW_SECONDS = 300;

export class FirebaseTokenError extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

export type FirebaseIdentity = {
  uid: string;
  provider: "google" | "facebook" | "phone";
  /** Lower case; "" for a phone. */
  email: string;
  /** "+970599123456"; "" for Google and Facebook. */
  phone: string;
  name: string | null;
  /** When she signed in with the provider (seconds). */
  signedInAt: number;
};

const PROVIDERS: Record<string, FirebaseIdentity["provider"]> = { "google.com": "google", "facebook.com": "facebook", phone: "phone" };

export function firebaseProjectId(): string {
  return (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || "").trim();
}

type Certs = Record<string, string>;
let cached: { certs: Certs; expiresAt: number } | null = null;
let pending: Promise<Certs> | null = null;

/** Google's public certificates for Firebase ID tokens, kept for as long as Google says. */
async function googleCerts(refresh = false): Promise<Certs> {
  if (!refresh && cached && cached.expiresAt > Date.now()) return cached.certs;
  if (pending) return pending;
  pending = (async () => {
    try {
      const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const certs = (await res.json()) as Certs;
      const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") || "")?.[1]) || 3600;
      cached = { certs, expiresAt: Date.now() + Math.min(maxAge, 24 * 3600) * 1000 };
      return certs;
    } catch (err: any) {
      console.error("[firebase] Google's certificates could not be read:", err?.message || err);
      throw new FirebaseTokenError("certs_unavailable");
    }
  })().finally(() => {
    pending = null;
  });
  return pending;
}

function decodePart(part: string): any {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    throw new FirebaseTokenError("malformed");
  }
}

/**
 * Checks a Firebase ID token and returns who it is for. `allowed` is the kind of sign-in this
 * route is for. `loadCerts` is there for the tests; the server always uses Google's certificates.
 */
export async function verifyFirebaseIdToken(
  idToken: unknown,
  allowed: FirebaseIdentity["provider"][],
  options: { projectId?: string; loadCerts?: (refresh: boolean) => Promise<Certs>; now?: number } = {},
): Promise<FirebaseIdentity> {
  const projectId = options.projectId ?? firebaseProjectId();
  if (!projectId) throw new FirebaseTokenError("not_configured");
  if (typeof idToken !== "string" || idToken.length > 8192) throw new FirebaseTokenError("malformed");
  const parts = idToken.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) throw new FirebaseTokenError("malformed");

  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  // Only Google's RS256 signature is accepted ("none" and shared-secret algorithms never are).
  if (header?.alg !== "RS256" || typeof header?.kid !== "string" || !header.kid) throw new FirebaseTokenError("bad_header");

  const loadCerts = options.loadCerts ?? googleCerts;
  let cert = (await loadCerts(false))[header.kid];
  if (!cert) cert = (await loadCerts(true))[header.kid]; // Google rotates its keys
  if (!cert) throw new FirebaseTokenError("unknown_key");

  let signed = false;
  try {
    signed = createVerify("RSA-SHA256").update(`${parts[0]}.${parts[1]}`).verify(cert, Buffer.from(parts[2], "base64url"));
  } catch {
    signed = false;
  }
  if (!signed) throw new FirebaseTokenError("bad_signature");

  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (payload?.aud !== projectId) throw new FirebaseTokenError("wrong_audience");
  if (payload?.iss !== `https://securetoken.google.com/${projectId}`) throw new FirebaseTokenError("wrong_issuer");
  if (!Number.isFinite(payload?.exp) || payload.exp <= now) throw new FirebaseTokenError("expired");
  if (!Number.isFinite(payload?.iat) || payload.iat > now + CLOCK_SKEW_SECONDS) throw new FirebaseTokenError("bad_time");
  if (Number.isFinite(payload?.auth_time) && payload.auth_time > now + CLOCK_SKEW_SECONDS) throw new FirebaseTokenError("bad_time");
  if (typeof payload?.sub !== "string" || !payload.sub || payload.sub.length > 128) throw new FirebaseTokenError("bad_subject");

  // The same project could also hand out tokens for a typed email or an anonymous visitor: those
  // prove nothing about who owns the address.
  const provider = PROVIDERS[String(payload?.firebase?.sign_in_provider || "")];
  if (!provider || !allowed.includes(provider)) throw new FirebaseTokenError("wrong_provider");

  const email = provider === "phone" ? "" : String(payload?.email || "").trim().toLowerCase();
  if (provider !== "phone" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FirebaseTokenError("no_email");
  const digits = provider === "phone" ? String(payload?.phone_number || "").replace(/\D/g, "") : "";
  if (provider === "phone" && digits.length < 8) throw new FirebaseTokenError("no_phone");

  return {
    uid: payload.sub,
    provider,
    email,
    phone: digits ? `+${digits}` : "",
    name: typeof payload?.name === "string" && payload.name.trim() ? payload.name.trim().slice(0, 120) : null,
    signedInAt: Number(payload?.auth_time) || 0,
  };
}

/** What to answer when a token is refused: [status, message]. */
export function tokenRefusal(err: FirebaseTokenError): [number, string] {
  if (err.reason === "not_configured") return [503, "service_unavailable"];
  if (err.reason === "certs_unavailable") return [503, "try_again"];
  if (err.reason === "no_email") return [400, "no_email"];
  if (err.reason === "expired") return [401, "session_expired"];
  return [401, "invalid_token"];
}
