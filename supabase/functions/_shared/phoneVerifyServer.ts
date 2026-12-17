// Request plumbing shared by verify-phone-start and verify-phone-check: CORS replies, attempt limits and the Twilio Verify call.
// Phone numbers and IP addresses are never logged or stored; only salted hashes reach the attempts table.
import { createClient } from "npm:@supabase/supabase-js@2";
import { phoneVerifyCors } from "./phoneVerify.ts";

const HASH_SALT = "margin-acquire-phone-verify-v1:";
const MINUTE = 60 * 1000;

export type Reply = (body: unknown, status?: number) => Response;

/** Handles the preflight and the origin rule. Returns a finished response, or the JSON reply helper to carry on with. */
export function openRequest(req: Request): { done: Response } | { reply: Reply } {
  const { allowed, headers } = phoneVerifyCors(req.headers.get("origin"));
  const reply: Reply = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return { done: new Response(null, { status: allowed ? 204 : 403, headers }) };
  if (req.method === "POST" && !allowed) return { done: reply({ error: "Forbidden" }, 403) };
  return { reply };
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("cf-connecting-ip")?.trim() || "unknown";
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(HASH_SALT + value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Counts recent attempts for this phone (last 10 minutes) and this IP (last hour), then records this one.
 * Returns "limited" when either limit is already reached, "ok" otherwise. Throws if the table cannot be reached.
 */
export async function recordAttempt(kind: "send" | "check", phone: string, ip: string, maxPerPhone: number, maxPerIp: number): Promise<"ok" | "limited"> {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const [phone_hash, ip_hash] = await Promise.all([sha256Hex(phone), sha256Hex(ip)]);
  const recent = (column: "phone_hash" | "ip_hash", hash: string, windowMs: number) =>
    db.from("phone_verification_attempts").select("id", { count: "exact", head: true })
      .eq(column, hash).eq("kind", kind).gte("created_at", new Date(Date.now() - windowMs).toISOString());
  const [byPhone, byIp] = await Promise.all([recent("phone_hash", phone_hash, 10 * MINUTE), recent("ip_hash", ip_hash, 60 * MINUTE)]);
  if (byPhone.error || byIp.error) throw new Error("attempt lookup failed");
  if ((byPhone.count ?? 0) >= maxPerPhone || (byIp.count ?? 0) >= maxPerIp) return "limited";
  const { error } = await db.from("phone_verification_attempts").insert({ kind, phone_hash, ip_hash });
  if (error) throw new Error("attempt record failed");
  return "ok";
}

/** POSTs a form to the Twilio Verify service. Never throws: a network failure reads as status 0. */
export async function twilioVerify(path: "Verifications" | "VerificationCheck", form: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  const auth = btoa(`${Deno.env.get("TWILIO_ACCOUNT_SID")!.trim()}:${Deno.env.get("TWILIO_AUTH_TOKEN")!.trim()}`);
  try {
    const response = await fetch(`https://verify.twilio.com/v2/Services/${Deno.env.get("TWILIO_VERIFY_SERVICE_SID")!.trim()}/${path}`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  } catch {
    return { status: 0, body: {} };
  }
}
