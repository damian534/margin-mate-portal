import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { sendMetaCapiEvent } from "../_shared/metaCapi.ts";
import { alreadySent, isEligible, isStageEventName, markSent, stageCapiInput } from "./rules.ts";

const schema = z.object({ job_id: z.string().uuid(), dispatch_token: z.string().uuid() });
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Reporting is not configured" }, 503);
  const db = createClient(url, serviceKey);

  // One-use, service-only capability: the trigger is the only holder of the token, and a job is claimed once.
  let job: { id: string; lead_id: string; stage: string; meta_event: string; event_id: string } | null = null;
  try {
    const { data, error } = await db.from("meta_capi_stage_jobs").update({ status: "sending" })
      .eq("id", parsed.data.job_id).eq("dispatch_token", parsed.data.dispatch_token).eq("status", "pending")
      .select("id,lead_id,stage,meta_event,event_id").maybeSingle();
    if (error) throw error;
    job = data;
  } catch {
    console.error("Meta stage job could not be claimed");
    return json({ error: "Unauthorized" }, 401);
  }
  if (!job) return json({ error: "Unauthorized" }, 401);

  const finish = async (status: "accepted" | "failed" | "skipped", error_details: string | null = null) => {
    try {
      const { error } = await db.from("meta_capi_stage_jobs")
        .update({ status, error_details, processed_at: new Date().toISOString() }).eq("id", job.id);
      if (error) console.error("Meta stage job not updated", job.id, status);
    } catch {
      console.error("Meta stage job not updated", job.id, status);
    }
  };

  try {
    const select = "id,source,email,phone,first_name,last_name,loan_amount,mandate_fee,metadata";
    const { data: lead, error } = await db.from("leads").select(select).eq("id", job.lead_id).maybeSingle();
    if (error || !lead) {
      await finish("failed", "lead_unavailable");
      return json({ ok: true, sent: false, reason: "lead_unavailable" });
    }
    if (!isStageEventName(job.meta_event) || !isEligible(lead)) {
      await finish("skipped", "not_eligible");
      return json({ ok: true, sent: false, reason: "not_eligible" });
    }
    if (alreadySent(lead.metadata, job.meta_event)) {
      await finish("skipped", "already_sent");
      return json({ ok: true, sent: false, reason: "already_sent" });
    }

    const result = await sendMetaCapiEvent(stageCapiInput(lead, { meta_event: job.meta_event, event_id: job.event_id }));
    if (!result.sent) {
      const reason = result.reason ?? "error";
      // Not configured or nothing to match on: leave the guard unwritten so it can be sent later.
      if (reason === "not_configured" || reason === "no_user_data") await finish("skipped", reason);
      else await finish("failed", result.status ? `${reason}_${result.status}` : reason);
      return json({ ok: true, sent: false, reason });
    }

    // Re-read so a change saved while Meta was answering (a booking, another event) is kept.
    const { data: fresh } = await db.from("leads").select("metadata").eq("id", lead.id).maybeSingle();
    const metadata = markSent(fresh?.metadata ?? lead.metadata, job.meta_event,
      { event_id: job.event_id, stage: job.stage, sent_at: new Date().toISOString() });
    const { error: saveError } = await db.from("leads").update({ metadata }).eq("id", lead.id);
    if (saveError) console.error("Meta stage event sent but not recorded on the lead", job.id);
    await finish("accepted", saveError ? "sent_not_recorded" : null);
    return json({ ok: true, sent: true });
  } catch (error) {
    console.error("Meta stage event failed", job.id, error instanceof Error ? error.name : "unknown");
    await finish("failed", "error");
    return json({ ok: true, sent: false, reason: "error" });
  }
});
