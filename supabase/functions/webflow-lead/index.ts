import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { authorisedKey, enquiryConsent, isSubmissionDuplicate, leadCapiInput, mapWebflowLead } from "./mapping.ts";
import { emailOptedOut } from "../_shared/workflowEmail.ts";
import { sendMetaCapiEvent } from "../_shared/metaCapi.ts";

const DEFAULT_BROKER_ID = "88fa4fe4-2468-4665-8c52-a658582d78cc";
const SubmissionSchema = z.object({
  triggerType: z.literal("form_submission"),
  payload: z.object({
    name: z.string().trim().min(1).max(255),
    id: z.string().trim().min(1).max(255),
    submittedAt: z.string().max(100).refine(value => Number.isFinite(Date.parse(value))),
    data: z.record(z.string().max(255), z.string().max(10000)).superRefine((data, context) => {
      for (const [field, limit] of [["First Name", 100], ["Last Name", 100], ["Email", 255], ["Phone", 30]] as const) {
        if ((data[field]?.trim().length ?? 0) > limit) {
          context.addIssue({ code: z.ZodIssueCode.custom, message: `${field} exceeds the supported length`, path: [field] });
        }
      }
    }),
  }),
}).refine(({ payload }) => ["First Name", "Last Name", "Email", "Phone"].some(name => payload.data[name]?.trim()), {
  message: "Provide a name, email or phone",
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!authorisedKey(new URL(req.url).searchParams.get("key"), Deno.env.get("WEBFLOW_WEBHOOK_KEY"))) {
    return json({ error: "Unauthorized" }, 401);
  }
  const parsed = SubmissionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid Webflow form submission" }, 400);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Intake is not configured" }, 503);
    const db = createClient(url, serviceKey);
    const { data: existing, error: lookupError } = await db.from("leads")
      .select("id").eq("webflow_submission_id", parsed.data.payload.id).maybeSingle();
    if (lookupError) return json({ error: "Could not check submission" }, 500);
    if (existing) return json({ ok: true });

    const lead = mapWebflowLead(parsed.data, DEFAULT_BROKER_ID);
    const { data: created, error } = await db.from("leads").insert(lead).select("id").single();
    if (error) {
      // A concurrent delivery may have inserted this submission after our lookup.
      if (isSubmissionDuplicate(error)) {
        const { data: duplicate, error: duplicateError } = await db.from("leads")
          .select("id").eq("webflow_submission_id", parsed.data.payload.id).maybeSingle();
        if (!duplicateError && duplicate) return json({ ok: true });
      }
      console.error("Webflow lead insert failed", error.code);
      return json({ error: "Could not create lead" }, 500);
    }
    // Record follow-up consent for the enquiry. A problem here never fails the intake.
    try {
      if (created?.id && lead.email) {
        const optedOut = await emailOptedOut(db, DEFAULT_BROKER_ID, lead.email);
        const { error: consentError } = await db.from("lead_consents").insert(enquiryConsent(created.id, parsed.data.payload, optedOut));
        if (consentError) console.error("Webflow lead consent failed", consentError.code);
      }
    } catch {
      console.error("Webflow lead consent failed");
    }
    // Only a newly created lead is reported to Meta; a reporting problem never changes the response.
    try {
      await sendMetaCapiEvent(leadCapiInput(lead, parsed.data.payload.id));
    } catch {
      console.error("Meta CAPI Lead event failed");
    }
    return json({ ok: true });
  } catch {
    console.error("Webflow lead intake failed");
    return json({ error: "Could not process submission" }, 500);
  }
});