import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import {
  bookingNote, bookingRecorded, buildMetadataPatch, type CalendlyPayload, cancellationNote, cancellationPatch, MEETING_BOOKED, escapeLike, eventTypeMatches, normaliseEmail,
  pickLead, scheduleCapiInput, stageChange, verifySignature,
} from "./rules.ts";
import { sendMetaCapiEvent } from "../_shared/metaCapi.ts";

const MAX_BODY_CHARS = 1_000_000;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

const isText = (value: unknown, max = 2000): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  // Fail closed: nothing is read or trusted until the signing key exists and the signature passes.
  const secret = Deno.env.get("CALENDLY_WEBHOOK_SIGNING_KEY");
  if (!secret) return json({ error: "Webhook is not configured" }, 500);
  const rawBody = await req.text().catch(() => null);
  if (rawBody === null) return json({ error: "Invalid Calendly payload" }, 400);
  if (rawBody.length > MAX_BODY_CHARS) return json({ error: "Payload too large" }, 413);
  const signature = await verifySignature(secret, req.headers.get("Calendly-Webhook-Signature"), rawBody).catch(() => "mismatch");
  if (signature !== "ok") {
    console.warn("Calendly webhook rejected", signature);
    return json({ error: "Unauthorized" }, 401);
  }

  let body: { event?: unknown; payload?: CalendlyPayload } | null = null;
  try { body = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid Calendly payload" }, 400);
  if (body.event !== "invitee.created" && body.event !== "invitee.canceled") return json({ ok: true, ignored: true });
  const canceled = body.event === "invitee.canceled";

  const payload = body.payload;
  const event = payload?.scheduled_event;
  if (!payload || typeof payload !== "object" || !isText(payload.uri) || !isText(payload.email, 320)
    || !event || typeof event !== "object" || Array.isArray(event)) {
    return json({ error: "Invalid Calendly payload" }, 400);
  }
  if (!eventTypeMatches(payload, {
    eventTypeUri: Deno.env.get("CALENDLY_ACQUIRE_EVENT_TYPE_URI"),
    eventName: Deno.env.get("CALENDLY_ACQUIRE_EVENT_NAME"),
  })) return json({ ok: true, ignored: true, reason: "event_type_mismatch" });

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Intake is not configured" }, 503);
    const db = createClient(url, serviceKey);
    const inviteeUri = payload.uri.trim();
    const failed = (step: string, code?: string) => {
      console.error("Calendly webhook failed", step, code);
      return json({ error: "Could not process booking" }, 500);
    };

    const LEAD = "id, email, phone, first_name, last_name, source, created_at, status, wip_status, metadata, broker_id";
    const { data: recorded, error: recordedError } = await db.from("leads")
      .select(LEAD).eq("metadata->>calendly_invitee_uri", inviteeUri).limit(1);
    if (recordedError) return failed("duplicate-check", recordedError.code);
    const email = normaliseEmail(payload.email);

    if (canceled) {
      // The lead holding this booking first, then the lead with the booker's email.
      let target = recorded?.[0] ?? null;
      if (!target) {
        const { data: byEmail, error } = await db.from("leads").select(LEAD)
          .ilike("email", escapeLike(email)).order("created_at", { ascending: false }).limit(200);
        if (error) return failed("lead-lookup", error.code);
        target = pickLead(byEmail ?? [], email);
      }
      if (!target) return json({ ok: true, matched: false });
      const patch = cancellationPatch(target.metadata, payload);
      if (patch.kind === "duplicate") return json({ ok: true, duplicate: true });
      if (patch.kind === "superseded") {
        const { error } = await db.from("leads").update({ metadata: patch.metadata }).eq("id", target.id);
        if (error) return failed("lead-update", error.code);
        return json({ ok: true, matched: true, lead_id: target.id, superseded: true });
      }
      // A cancelled meeting goes back to the Leads board; a deal already further along keeps its stage.
      const stageChanged = target.wip_status === MEETING_BOOKED;
      const { data: updated, error: updateError } = await db.from("leads")
        .update({ metadata: patch.metadata, ...(stageChanged ? { wip_status: null } : {}) }).eq("id", target.id)
        .or(`metadata->>calendly_canceled_invitee_uri.is.null,metadata->>calendly_canceled_invitee_uri.neq.${JSON.stringify(inviteeUri)}`)
        .select("id");
      if (updateError) return failed("lead-update", updateError.code);
      if (!updated?.length) return json({ ok: true, duplicate: true });
      const { error: noteError } = await db.from("notes")
        .insert({ lead_id: target.id, content: cancellationNote(patch.metadata), author_id: target.broker_id });
      if (noteError) console.error("Calendly cancellation note failed", noteError.code);
      console.log("Calendly cancellation recorded", target.id, stageChanged);
      return json({ ok: true, matched: true, lead_id: target.id, stage_changed: stageChanged });
    }

    if (recorded?.length) return json({ ok: true, duplicate: true });
    const { data: candidates, error: lookupError } = await db.from("leads")
      .select(LEAD)
      .ilike("email", escapeLike(email)).order("created_at", { ascending: false }).limit(200);
    if (lookupError) return failed("lead-lookup", lookupError.code);
    const lead = pickLead(candidates ?? [], email);
    if (!lead) return json({ ok: true, matched: false });
    // A late retry of an older booking must not replace the newer one already saved.
    if (bookingRecorded(lead.metadata, inviteeUri)) return json({ ok: true, duplicate: true });

    const [{ data: wipStatuses, error: wipError }, { data: leadStatuses, error: statusError }] = await Promise.all([
      db.from("wip_statuses").select("name, dashboard"),
      db.from("lead_statuses").select("name, dashboard"),
    ]);
    if (wipError || statusError) return failed("stage-lookup", (wipError || statusError)?.code);

    const stage = stageChange(lead, wipStatuses ?? [], leadStatuses ?? []);
    const metadata = buildMetadataPatch(lead.metadata, payload);
    // The condition makes a concurrent retry of the same booking a no-op.
    const { data: updated, error: updateError } = await db.from("leads")
      .update({ metadata, ...stage.update }).eq("id", lead.id)
      .or(`metadata->>calendly_invitee_uri.is.null,metadata->>calendly_invitee_uri.neq.${JSON.stringify(inviteeUri)}`)
      .select("id");
    if (updateError) return failed("lead-update", updateError.code);
    if (!updated?.length) return json({ ok: true, duplicate: true });

    const { error: noteError } = await db.from("notes")
      .insert({ lead_id: lead.id, content: bookingNote(metadata), author_id: lead.broker_id });
    // The booking is saved; a retry would be treated as a duplicate, so the note failure is only logged.
    if (noteError) console.error("Calendly booking note failed", noteError.code);

    // A booking is a Schedule event whether or not the stage moved; reporting never changes the response.
    try {
      await sendMetaCapiEvent(scheduleCapiInput(lead, inviteeUri));
    } catch {
      console.error("Meta CAPI Schedule event failed");
    }

    console.log("Calendly booking recorded", lead.id, stage.change);
    return json({ ok: true, matched: true, lead_id: lead.id, stage_changed: stage.change });
  } catch {
    console.error("Calendly webhook failed");
    return json({ error: "Could not process booking" }, 500);
  }
});
