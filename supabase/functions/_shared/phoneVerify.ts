// SMS code verification of the mobile number on the Margin Acquire enquiry form.
// Everything in the first section is pure (no Deno globals) so it can be unit tested.

export const PHONE_VERIFY_ORIGINS = ["https://acquire.margin.com.au", "https://margin-acquire-landing-page.webflow.io"] as const;
export const TOKEN_TTL_MS = 30 * 60 * 1000;

/** An Australian mobile as E.164 ("+614XXXXXXXX"), or null when it is not one or is an obvious placeholder. */
export function normaliseAuMobile(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const match = input.replace(/[\s\-.()[\]]/g, "").match(/^(?:\+61|0061|61|0)?(4\d{8})$/);
  if (!match) return null;
  const rest = match[1].slice(1); // the 8 digits after the "4"
  const steps = [...rest].slice(1).map((digit, i) => Number(digit) - Number(rest[i]));
  const junk = /^(\d)\1{7}$/.test(rest)                      // 0444 444 444
    || steps.every(step => step === 1) || steps.every(step => step === -1) // 0412 345 678, 0498 765 432
    || rest.endsWith("000000");                               // 0412 000 000
  return junk ? null : `+61${match[1]}`;
}

const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64url = (text: string): string => atob(text.replace(/-/g, "+").replace(/_/g, "/"));

export async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/** Signed proof that this number passed the SMS code check: payload "." signature. */
export async function createVerificationToken(phoneE164: string, secret: string, nowMs: number, ttlMs: number = TOKEN_TTL_MS): Promise<string> {
  const payload = base64url(encoder.encode(JSON.stringify({ p: phoneE164, e: nowMs + ttlMs })));
  return `${payload}.${base64url(await hmacSha256(secret, payload))}`;
}

/** True only for an unexpired token, signed with this secret, issued for exactly this number. */
export async function verifyVerificationToken(token: unknown, phoneE164: string | null, secret: string, nowMs: number): Promise<boolean> {
  if (typeof token !== "string" || !phoneE164 || !secret) return false;
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  if (!sameText(parts[1], base64url(await hmacSha256(secret, parts[0])))) return false;
  try {
    const { p, e } = JSON.parse(fromBase64url(parts[0]));
    return typeof e === "number" && e > nowMs && p === phoneE164;
  } catch {
    return false;
  }
}

/** CORS headers for the landing pages; the origin is echoed only when it is one of the two allowed. */
export function phoneVerifyCors(origin: string | null): { allowed: boolean; headers: Record<string, string> } {
  const allowed = !!origin && (PHONE_VERIFY_ORIGINS as readonly string[]).includes(origin);
  return {
    allowed,
    headers: {
      ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}),
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
    },
  };
}

// ---------- Not pure: reads the function's environment ----------
const env = (name: string): string =>
  ((globalThis as { Deno?: { env: { get(name: string): string | undefined } } }).Deno?.env.get(name) ?? "").trim();

/** The feature switch: off until all three Twilio Verify secrets exist. */
export function twilioConfigured(): boolean {
  return ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID"].every(name => env(name) !== "");
}

/** Signing secret for tokens: its own secret when set, otherwise derived from the service key so none is required. */
export async function tokenSecret(): Promise<string> {
  const own = env("PHONE_VERIFY_TOKEN_SECRET");
  if (own) return own;
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) throw new Error("No signing secret available");
  return base64url(await hmacSha256(serviceKey, "phone-verify-token-v1"));
}

export function phoneVerifyEnforced(): boolean {
  return env("PHONE_VERIFY_ENFORCE") === "true" && twilioConfigured();
}
