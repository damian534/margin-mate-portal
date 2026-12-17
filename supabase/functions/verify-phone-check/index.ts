// Checks the SMS code for the Margin Acquire enquiry form and, when it matches, returns a signed token the form submits with the enquiry.
import { z } from "npm:zod@3";
import { createVerificationToken, normaliseAuMobile, tokenSecret, twilioConfigured } from "../_shared/phoneVerify.ts";
import { clientIp, openRequest, recordAttempt, twilioVerify } from "../_shared/phoneVerifyServer.ts";

const Body = z.object({ phone: z.string().max(40), code: z.string().regex(/^\d{6}$/) });
const NO_MATCH = "That code didn't match. Please check the text and try again.";

Deno.serve(async req => {
  const opened = openRequest(req);
  if ("done" in opened) return opened.done;
  const { reply } = opened;
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  if (!twilioConfigured()) return reply({ enabled: false });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: NO_MATCH }, 400);
  const phone = normaliseAuMobile(parsed.data.phone);
  if (!phone) return reply({ error: "Please enter a valid Australian mobile number, like 0412 345 678." }, 400);

  try {
    if (await recordAttempt("check", phone, clientIp(req), 5, 20) === "limited") {
      return reply({ error: "Too many attempts. Please request a new code in a few minutes." }, 429);
    }
  } catch {
    console.error("verify-phone-check: could not record the attempt");
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }

  const { status, body } = await twilioVerify("VerificationCheck", { To: phone, Code: parsed.data.code });
  // Twilio answers 404 once a code has expired or been used up.
  if (status === 404) return reply({ error: "That code has expired. Tap Resend code for a new one." }, 400);
  if (status >= 200 && status < 300 && body.status === "approved") {
    try {
      return reply({ ok: true, token: await createVerificationToken(phone, await tokenSecret(), Date.now()) });
    } catch {
      console.error("verify-phone-check: could not sign the token");
      return reply({ error: "Something went wrong. Please try again." }, 500);
    }
  }
  if (status < 200 || status >= 300) console.error(`verify-phone-check: Twilio refused the check [${status}] code ${body.code ?? "none"}`);
  return reply({ error: NO_MATCH }, 400);
});
