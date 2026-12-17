// Sends an SMS code to the mobile on the Margin Acquire enquiry form. Switched off until the Twilio Verify secrets exist.
import { z } from "npm:zod@3";
import { normaliseAuMobile, twilioConfigured } from "../_shared/phoneVerify.ts";
import { clientIp, openRequest, recordAttempt, twilioVerify } from "../_shared/phoneVerifyServer.ts";

const Body = z.object({ phone: z.string().max(40) });
const INVALID = "Please enter a valid Australian mobile number, like 0412 345 678.";

Deno.serve(async req => {
  const opened = openRequest(req);
  if ("done" in opened) return opened.done;
  const { reply } = opened;
  // The landing page reads this as its feature flag.
  if (req.method === "GET") return reply({ enabled: twilioConfigured() });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  if (!twilioConfigured()) return reply({ enabled: false });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  const phone = parsed.success ? normaliseAuMobile(parsed.data.phone) : null;
  if (!phone) return reply({ error: INVALID }, 400);

  try {
    if (await recordAttempt("send", phone, clientIp(req), 3, 10) === "limited") {
      return reply({ error: "Too many codes requested. Please wait a few minutes and try again." }, 429);
    }
  } catch {
    console.error("verify-phone-start: could not record the attempt");
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }

  const { status, body } = await twilioVerify("Verifications", { To: phone, Channel: "sms", Locale: "en" });
  if (status < 200 || status >= 300) {
    console.error(`verify-phone-start: Twilio refused the send [${status}] code ${body.code ?? "none"}`);
    return reply({ error: "We couldn't send a code to that number. Please check it and try again." }, 502);
  }
  return reply({ ok: true });
});
