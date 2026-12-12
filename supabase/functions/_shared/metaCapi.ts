// Meta Conversions API (server-side). Pure helpers run under both Deno and vitest (node);
// only the sender touches the network, and it never throws or logs personal data or the token.

export const DEFAULT_PIXEL_ID = "929378363593514";
export const DEFAULT_EVENT_SOURCE_URL = "https://acquire.margin.com.au/";
const GRAPH_VERSION = "v21.0";

export type MetaEventName = "Lead" | "Schedule" | "CompleteRegistration" | "SubmitApplication" | "Purchase";
/** "website" events carry the page they happened on; "system_generated" ones (CRM stage moves) have no page. */
export type MetaActionSource = "website" | "system_generated";
export type MetaCustomData = Record<string, string | number>;

export interface MetaCapiConfig {
  pixelId?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface MetaUserInput {
  email?: string | null;
  phone?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  fbp?: string | null;
  fbc?: string | null;
}

export interface MetaEventInput extends MetaUserInput {
  eventName: MetaEventName;
  eventId: string;
  eventSourceUrl?: string;
  actionSource?: MetaActionSource;
  customData?: MetaCustomData;
}

export interface MetaCapiResult { sent: boolean; reason?: string; status?: number }

export async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function normaliseEmail(value?: string | null): string | undefined {
  return value?.trim().toLowerCase() || undefined;
}

export function normaliseName(value?: string | null): string | undefined {
  return value?.trim().toLowerCase() || undefined;
}

/** Australian numbers in Meta's format: digits only, country code 61, no leading zero. */
export function normalisePhone(value?: string | null): string | undefined {
  let digits = (value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits) return undefined;
  if (digits.startsWith("61")) return digits;
  if (digits.startsWith("0")) return `61${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("4")) return `61${digits}`;
  return digits;
}

export async function buildUserData(input: MetaUserInput): Promise<Record<string, string | string[]>> {
  const userData: Record<string, string | string[]> = {};
  const hashed: [string, string | undefined][] = [
    ["em", normaliseEmail(input.email)], ["ph", normalisePhone(input.phone)],
    ["fn", normaliseName(input.first_name)], ["ln", normaliseName(input.last_name)],
  ];
  for (const [key, value] of hashed) if (value) userData[key] = [await sha256Hex(value)];
  userData.country = [await sha256Hex("au")];
  const fbp = input.fbp?.trim();
  const fbc = input.fbc?.trim();
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;
  return userData;
}

export async function buildCapiPayload(input: {
  eventName: MetaEventName;
  eventId: string;
  eventTime?: number;
  eventSourceUrl?: string;
  actionSource?: MetaActionSource;
  customData?: MetaCustomData;
  userData: Record<string, string | string[]>;
}) {
  const actionSource: MetaActionSource = input.actionSource ?? "website";
  return {
    data: [{
      event_name: input.eventName,
      event_time: Math.floor(input.eventTime ?? Date.now() / 1000),
      event_id: input.eventId,
      action_source: actionSource,
      ...(actionSource === "website" ? { event_source_url: input.eventSourceUrl || DEFAULT_EVENT_SOURCE_URL } : {}),
      user_data: input.userData,
      ...(input.customData ? { custom_data: input.customData } : {}),
    }],
  };
}

function env(name: string): string | undefined {
  try {
    // deno-lint-ignore no-explicit-any
    return (globalThis as any).Deno?.env?.get(name)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function sendMetaCapiEvent(input: MetaEventInput, config: MetaCapiConfig = {}): Promise<MetaCapiResult> {
  try {
    const accessToken = (config.accessToken ?? env("META_CAPI_ACCESS_TOKEN") ?? "").trim();
    if (!accessToken) {
      console.info("Meta CAPI not configured; skipping", input.eventName);
      return { sent: false, reason: "not_configured" };
    }
    if (!normaliseEmail(input.email) && !normalisePhone(input.phone)) return { sent: false, reason: "no_user_data" };

    const pixelId = (config.pixelId ?? env("META_PIXEL_ID") ?? "").trim() || DEFAULT_PIXEL_ID;
    const body = await buildCapiPayload({
      eventName: input.eventName,
      eventId: input.eventId,
      eventTime: config.now ? config.now() / 1000 : undefined,
      eventSourceUrl: input.eventSourceUrl,
      actionSource: input.actionSource,
      customData: input.customData,
      userData: await buildUserData(input),
    });
    const response = await (config.fetchImpl ?? fetch)(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) },
    );
    const result = await response.json().catch(() => null) as
      { fbtrace_id?: unknown; error?: { code?: unknown; fbtrace_id?: unknown } } | null;
    const trace = result?.error?.fbtrace_id ?? result?.fbtrace_id;
    const fbtraceId = typeof trace === "string" ? trace : undefined;
    if (!response.ok) {
      const code = result?.error?.code;
      console.error("Meta CAPI rejected", input.eventName, input.eventId, response.status, fbtraceId,
        typeof code === "number" || typeof code === "string" ? code : undefined);
      return { sent: false, reason: "http_error", status: response.status };
    }
    console.info("Meta CAPI sent", input.eventName, input.eventId, response.status, fbtraceId);
    return { sent: true, status: response.status };
  } catch (error) {
    try { console.error("Meta CAPI failed", error instanceof Error ? error.name : "unknown"); } catch { /* never throw */ }
    return { sent: false, reason: "error" };
  }
}
