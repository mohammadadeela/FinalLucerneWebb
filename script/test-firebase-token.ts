// Who may sign in with a Firebase token (Google, Facebook, a phone's SMS).   npx tsx script/test-firebase-token.ts
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { FirebaseTokenError, tokenRefusal, verifyFirebaseIdToken } from "../server/firebaseToken";

const PROJECT = "lucerne-test";
const google = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const certs = { key1: google.publicKey.export({ type: "spki", format: "pem" }).toString() };
const loadCerts = async () => certs;
const NOW = 1_800_000_000_000;
const seconds = Math.floor(NOW / 1000);

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function token(payload: Record<string, unknown>, options: { header?: Record<string, unknown>; key?: typeof google.privateKey; signature?: string } = {}) {
  const head = b64({ alg: "RS256", kid: "key1", typ: "JWT", ...options.header });
  const body = b64(payload);
  const signature = options.signature ?? createSign("RSA-SHA256").update(`${head}.${body}`).sign(options.key ?? google.privateKey).toString("base64url");
  return `${head}.${body}.${signature}`;
}
const claims = (over: Record<string, unknown> = {}) => ({
  aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: "uid-123", iat: seconds - 5, exp: seconds + 3600, auth_time: seconds - 5,
  email: "Sara@Gmail.com", email_verified: true, name: "Sara A", firebase: { sign_in_provider: "google.com" }, ...over,
});
const phoneClaims = (over: Record<string, unknown> = {}) => claims({ email: undefined, name: undefined, phone_number: "+970599123456", firebase: { sign_in_provider: "phone" }, ...over });
type Kind = "google" | "facebook" | "phone";
const check = (t: unknown, allowed: Kind[] = ["google", "facebook"]) => verifyFirebaseIdToken(t, allowed, { projectId: PROJECT, loadCerts, now: NOW });
async function refused(t: unknown, reason: string, why: string, allowed?: Kind[]) {
  await assert.rejects(check(t, allowed), (err: unknown) => err instanceof FirebaseTokenError && err.reason === reason, why);
}

async function main() {
  assert.deepEqual(await check(token(claims())), { uid: "uid-123", provider: "google", email: "sara@gmail.com", phone: "", name: "Sara A", signedInAt: seconds - 5 });
  assert.equal((await check(token(claims({ firebase: { sign_in_provider: "facebook.com" } })))).provider, "facebook");
  assert.equal((await check(token(phoneClaims()), ["phone"])).phone, "+970599123456");

  // Forged, altered, or not meant for this shop. (The admin's address in an unsigned token used to be enough.)
  await refused(token(claims({ email: "admin@shop.com" }), { key: stranger.privateKey }), "bad_signature", "signed by someone else");
  await refused(token(claims(), { signature: "x" }), "bad_signature", "no real signature");
  await refused(token(claims(), { header: { alg: "none" } }), "bad_header", "alg none");
  await refused(token(claims(), { header: { alg: "HS256" } }), "bad_header", "shared-secret algorithm");
  await refused(token(claims(), { header: { kid: "other" } }), "unknown_key", "a key Google never published");
  const [head, , signature] = token(claims()).split(".");
  await refused(`${head}.${b64(claims({ email: "admin@shop.com" }))}.${signature}`, "bad_signature", "payload swapped after signing");
  await refused(token(claims({ aud: "another-project" })), "wrong_audience", "another project's token");
  await refused(token(claims({ iss: "https://securetoken.google.com/another-project" })), "wrong_issuer", "another issuer");
  await refused(token(claims({ exp: seconds - 1 })), "expired", "expired");
  await refused(token(claims({ iat: seconds + 3600 })), "bad_time", "issued in the future");
  await refused(token(claims({ sub: "" })), "bad_subject", "no subject");
  await refused(token(claims({ email: "" })), "no_email", "no email");
  await refused(token(phoneClaims({ phone_number: "12" })), "no_phone", "no phone", ["phone"]);

  // The project's other sign-ins prove nothing about the address, and a phone is no email.
  for (const provider of ["password", "anonymous", "phone", "custom", ""]) await refused(token(claims({ firebase: { sign_in_provider: provider } })), "wrong_provider", `provider "${provider}"`);
  await refused(token(claims()), "wrong_provider", "a Google token where a phone's is wanted", ["phone"]);
  for (const junk of [undefined, null, 42, "", "a.b", "a.b.c.d", "!!.!!.!!", "x".repeat(9000)]) await refused(junk, "malformed", `junk ${String(junk).slice(0, 12)}`);
  await assert.rejects(verifyFirebaseIdToken(token(claims()), ["google"], { projectId: "", loadCerts, now: NOW }), (err: unknown) => err instanceof FirebaseTokenError && err.reason === "not_configured");

  assert.equal(tokenRefusal(new FirebaseTokenError("bad_signature"))[0], 401);
  assert.equal(tokenRefusal(new FirebaseTokenError("certs_unavailable"))[0], 503);
  console.log("Firebase tokens: all checks passed");
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
