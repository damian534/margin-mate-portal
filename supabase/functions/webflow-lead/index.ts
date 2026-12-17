import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import {
  ACQUIRE_SOURCE, authorisedKey, enquiryConsent, escapeLike, isSubmissionDuplicate, leadCapiInput, mapWebflowLead, mergeRepeatSubmission,
  phoneVerificationToken, pickAcquireLead, repeatSubmissionNote, submissionRecorded,
} from "./mapping.ts";
import { normaliseAuMobile, phoneVerifyEnforced, tokenSecret, verifyVerificationToken } from "../_shared/phoneVerify.ts";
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

  // SMS code verification of the mobile. Without a token nothing here runs, and a problem never blocks the enquiry unless enforcement is on.
  const token = phoneVerificationToken(parsed.data.payload.data);
  let phoneVerified = false;
  if (token) {
    try {
      phoneVerified = await verifyVerificationToken(token, normaliseAuMobile(parsed.data.payload.data.Phone), await tokenSecret(), Date.now());
    } catch {
      console.error("Webflow lead phone verification check failed");
    }
  }
  if (!phoneVerified && phoneVerifyEnforced()) {
    // 200 so Webflow does not retry: no lead, no Meta event.
    console.log("Webflow submission ignored: phone not verified");
    return json({ ok: true, ignored: "phone_not_verified" });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Intake is not configured" }, 503);
    const db = createClient(url, serviceKey);
    const submissionId = parsed.data.payload.id;
    // Already processed: the lead's original submission, or one merged into a lead as a repeat.
    const [original, merged] = await Promise.all([
      db.from("leads").select("id").eq("webflow_submission_id", submissionId).limit(1),
      db.from("leads").select("id").contains("metadata", { submission_history: [{ submission_id: submissionId }] }).limit(1),
    ]);
    if (original.error || merged.error) return json({ error: "Could not check submission" }, 500);
    if (original.data?.length || merged.data?.length) return json({ ok: true });

    const lead = mapWebflowLead(parsed.data, DEFAULT_BROKER_ID, phoneVerified);
    const reportLead = async () => {
      // Every genuine submission is reported to Meta; a reporting problem never changes the response.
      try {
        await sendMetaCapiEvent(leadCapiInput(lead, submissionId));
      } catch {
        console.error("Meta CAPI Lead event failed");
      }
    };

    // A repeat enquiry from the same email is merged into the existing Acquire lead instead of creating another.
    if (lead.email) {
      const LEAD = "id, email, source, created_at, updated_at, wip_status, webflow_submission_id, phone, loan_purpose, metadata, custom_fields, broker_id";
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: candidates, error: matchError } = await db.from("leads").select(LEAD)
          .eq("source", ACQUIRE_SOURCE).ilike("email", escapeLike(lead.email)).order("created_at", { ascending: false }).limit(200);
        if (matchError) return json({ error: "Could not check existing lead" }, 500);
        const target = pickAcquireLead(candidates ?? [], lead.email);
        if (!target) break;
        if (submissionRecorded(target, submissionId)) return json({ ok: true });
        const update = mergeRepeatSubmission(target, lead);
        // Only writes if nothing else (such as a Calendly booking) changed the lead since it was read; otherwise read again.
        const { data: updated, error: mergeError } = await db.from("leads")
          .update(update).eq("id", target.id).eq("updated_at", target.updated_at).select("id");
        if (mergeError) {
          console.error("Webflow lead merge failed", mergeError.code);
          return json({ error: "Could not update lead" }, 500);
        }
        if (!updated?.length) {
          if (attempt < 2) continue;
          console.error("Webflow lead merge kept colliding");
          return json({ error: "Could not update lead" }, 500);
        }
        const { error: noteError } = await db.from("notes")
          .insert({ lead_id: target.id, content: repeatSubmissionNote(update.metadata), author_id: target.broker_id });
        if (noteError) console.error("Webflow repeat submission note failed", noteError.code);
        console.log("Webflow repeat submission merged", target.id);
        await reportLead();
        return json({ ok: true });
      }
    }

    const { data: created, error } = await db.from("leads").insert(lead).select("id").single();
    if (error) {
      // A concurrent delivery may have inserted this submission after our lookup.
      if (isSubmissionDuplicate(error)) {
        const { data: duplicate, error: duplicateError } = await db.from("leads")
          .select("id").eq("webflow_submission_id", submissionId).limit(1);
        if (!duplicateError && duplicate?.length) return json({ ok: true });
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
    await reportLead();
    return json({ ok: true });
  } catch {
    console.error("Webflow lead intake failed");
    return json({ error: "Could not process submission" }, 500);
  }
});