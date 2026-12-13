import { createClient } from "npm:@supabase/supabase-js@2";
import { authenticateCronRequest } from "../_shared/cron-auth.ts";
import { leadEmailBlock, loadAttachments, sendWorkflowEmail } from "../_shared/workflowEmail.ts";
import {
  afterQuietHours, bookingLinkForWorkflow, brandForWorkflow, callTime, cleanAttachments, conditionPasses, exitReason, formatMelbourne, isCallTimeWait, MEETING_BOOKED, mergeValues,
  renderEmailHtml, renderEmailText, renderText, waitTarget,
} from "../_shared/workflowRules.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
type Row = Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const record = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const iso = (ms: number) => new Date(ms).toISOString();
const LEAD_COLUMNS = "id, broker_id, first_name, last_name, email, loan_purpose, status, wip_status, source, source_contact_id, assigned_to, metadata";
const MAX_STEPS_PER_RUN = 30;
const BUDGET_MS = 45_000;
const INACTIVITY_MINUTE = 13;

Deno.serve(async req => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  // Only the scheduler, which holds the shared secret, may run the worker.
  const denied = authenticateCronRequest(req);
  if (denied) return json({ error: denied.status === 500 ? "Worker is not configured" : "Unauthorized" }, denied.status);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Worker is not configured" }, 503);
  const db: Db = createClient(url, serviceKey);
  const started = Date.now();
  let inactive = 0;
  try {
    // Once an hour: enroll leads that have gone quiet into switched-on inactivity workflows.
    if (new Date().getUTCMinutes() === INACTIVITY_MINUTE) {
      const { data, error } = await db.rpc("enroll_inactive_leads");
      if (error) console.error("Inactivity check failed", error.code);
      else inactive = Number(data) || 0;
    }
    const { data: claimed, error } = await db.rpc("claim_due_workflow_enrollments", { _limit: 50 });
    if (error) { console.error("Could not claim workflow runs", error.code); return json({ error: "Could not process workflows" }, 500); }
    let processed = 0;
    for (const enrollment of claimed ?? []) {
      if (Date.now() - started > BUDGET_MS) { await db.from("workflow_enrollments").update({ locked_until: null }).eq("id", enrollment.id); continue; }
      try {
        await processEnrollment(db, enrollment, url);
        await db.from("workflow_enrollments").update({ locked_until: null }).eq("id", enrollment.id);
        processed++;
      } catch (problem) {
        // The lock is left to expire, which retries this run in a few minutes.
        console.error("Workflow run failed", enrollment.id, problem instanceof Error ? problem.message : "error");
      }
    }
    return json({ ok: true, processed, inactive });
  } catch {
    console.error("Workflow worker failed");
    return json({ error: "Could not process workflows" }, 500);
  }
});

async function processEnrollment(db: Db, enrollment: Row, baseUrl: string) {
  const id = enrollment.id as string;
  const [{ data: workflow }, { data: steps, error: stepsError }] = await Promise.all([
    db.from("workflows").select("id, name, broker_id, active, entry_filter, exit_conditions").eq("id", enrollment.workflow_id).maybeSingle(),
    db.from("workflow_steps").select("id, position, type, config").eq("workflow_id", enrollment.workflow_id).order("position"),
  ]);
  if (stepsError) throw new Error("steps");
  let position = Number(enrollment.current_position) || 0;
  const context = { ...record(enrollment.context) };
  const recheckOnly = Date.parse(String(enrollment.next_run_at)) > Date.now();

  const save = async (patch: Row = {}) => {
    const { error } = await db.from("workflow_enrollments").update({ current_position: position, context, recheck: false, ...patch }).eq("id", id);
    if (error) throw new Error("save");
  };
  const log = async (step: Row | null, status: string, detail: string, extra: Row = {}) => {
    const { data, error } = await db.from("workflow_logs").insert({
      enrollment_id: id, workflow_id: enrollment.workflow_id, lead_id: enrollment.lead_id, broker_id: enrollment.broker_id,
      step_id: step?.id ?? null, step_position: step ? position : null, step_type: step?.type ?? "workflow", status, detail: detail.slice(0, 500), ...extra,
    }).select("id").single();
    return { id: data?.id as string | undefined, error };
  };
  const finish = async (status: string, reason: string | null) => save({ status, exit_reason: reason, finished_at: iso(Date.now()) });

  if (!workflow) { await finish("failed", "workflow_missing"); return; }
  if (!workflow.active) { await save({ recheck: Boolean(enrollment.recheck) }); return; }
  let broker: { full_name?: string | null; email?: string | null } | null = null;

  for (let guard = 0; guard < MAX_STEPS_PER_RUN; guard++) {
    // The lead, the exit conditions and the opt-outs are all read again before every step.
    const { data: lead, error: leadError } = await db.from("leads").select(LEAD_COLUMNS).eq("id", enrollment.lead_id).maybeSingle();
    if (leadError) throw new Error("lead");
    if (!lead) { await finish("failed", "lead_missing"); return; }
    const step: Row | null = steps?.[position] ?? null;
    const block = await leadEmailBlock(db, lead);
    const reason = exitReason(workflow.exit_conditions, lead, { enrolled_at: String(enrollment.enrolled_at), context }, !!block);
    if (reason) {
      await log(step, "exited", block ?? `Left the workflow: ${reason}`);
      await finish("exited", reason);
      return;
    }
    if (recheckOnly) { await save(); return; }
    if (!step) { await finish("completed", null); return; }
    const config = record(step.config);
    const now = Date.now();

    if (step.type === "wait") {
      const waiting = record(context.waiting);
      const first = waiting.step_id !== step.id;
      const relative = isCallTimeWait(config);
      // A call-time wait always follows the current call time; a fixed wait keeps the end time set when it began.
      const target = relative ? waitTarget(config, now, callTime(lead)) : first ? waitTarget(config, now, null) : Number(waiting.until);
      if (target !== null && target > now) {
        context.waiting = { step_id: step.id, until: target };
        if (first) await log(step, "success", `Waiting until ${formatMelbourne(iso(target))}`);
        await save({ next_run_at: iso(target) });
        return;
      }
      delete context.waiting;
      if (relative && (target === null || first) && config.skip_next_if_past) {
        await log(step, "skipped", target === null ? "No call time on this lead" : "That time had already passed");
        position++;
        if (steps?.[position]) { await log(steps[position], "skipped", "Skipped because its send time had already passed"); position++; }
      } else position++;
      await save();
      continue;
    }

    if (step.type === "email") {
      const previous = position > 0 ? steps?.[position - 1] : null;
      const reminder = previous?.type === "wait" && isCallTimeWait(previous.config);
      if (!reminder) {
        const allowed = afterQuietHours(now);
        if (allowed > now) {
          if (context.deferred_step !== step.id) await log(step, "skipped", `Held overnight until ${formatMelbourne(iso(allowed))}`);
          context.deferred_step = step.id;
          await save({ next_run_at: iso(allowed) });
          return;
        }
      }
      delete context.deferred_step;
      const to = String(lead.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
        await log(step, "skipped", "This lead has no valid email address");
        position++; await save(); continue;
      }
      // Winning this row is what allows the send; a second attempt for the same step loses and moves on.
      const claim = await log(step, "sending", "Sending");
      if (claim.error) {
        if (claim.error.code !== "23505") throw new Error("send-claim");
        position++; await save(); continue;
      }
      if (!broker) {
        const { data: profile } = await db.from("profiles").select("full_name, email").eq("user_id", lead.broker_id).maybeSingle();
        broker = profile ?? {};
        if (!broker!.email) {
          const { data: account } = await db.auth.admin.getUserById(lead.broker_id);
          broker!.email = account?.user?.email ?? null;
        }
      }
      if (!context.unsubscribe_token) {
        const { data: unsubscribe, error } = await db.from("client_workflow_unsubscribe")
          .insert({ broker_id: lead.broker_id, lead_id: lead.id, channel: "email", recipient: to }).select("token").single();
        if (error) { await db.from("workflow_logs").delete().eq("id", claim.id); throw new Error("unsubscribe-link"); }
        context.unsubscribe_token = unsubscribe.token;
      }
      const unsubscribeUrl = `${baseUrl}/functions/v1/workflow-unsubscribe?t=${context.unsubscribe_token}`;
      const values = mergeValues(lead, broker!.full_name, bookingLinkForWorkflow(workflow.entry_filter));
      const subject = renderText(String(config.subject ?? ""), values).slice(0, 250);
      const body = String(config.body ?? "");
      const brand = brandForWorkflow(workflow.name);
      // An email with attachments is never sent without them: a file that cannot be read fails the step, to be tried again.
      const attached = Array.isArray(config.attachments) && config.attachments.length
        ? await loadAttachments(db, config.attachments) : { ok: true as const, files: [] };
      if (!attached.ok) {
        const attempts = (Number(context.send_attempts) || 0) + 1;
        if (attempts < 3) {
          await db.from("workflow_logs").update({ status: "failed", detail: `Not sent, trying again shortly: ${attached.detail}`.slice(0, 500) }).eq("id", claim.id);
          context.send_attempts = attempts;
          await save({ next_run_at: iso(now + 10 * 60_000) });
          return;
        }
        await db.from("workflow_logs").update({ status: "failed", detail: `Not sent: ${attached.detail}`.slice(0, 500) }).eq("id", claim.id);
        await finish("failed", "attachment_failed");
        return;
      }
      const result = await sendWorkflowEmail({
        to, subject, html: renderEmailHtml(body, values, unsubscribeUrl, brand.brand_name), text: renderEmailText(body, values, unsubscribeUrl),
        replyTo: broker!.email, idempotencyKey: `workflow-${id}-${step.id}`, unsubscribeUrl, from: brand.from, attachments: attached.files,
      });
      if (result.ok) {
        const fileNames = cleanAttachments(config.attachments).map(a => a.name).join(", ");
        await db.from("workflow_logs").update({ status: "success", detail: `Sent "${subject}"${fileNames ? ` with ${fileNames}` : ""}`.slice(0, 500), provider_id: result.id }).eq("id", claim.id);
        const { error } = await db.from("lead_communications").insert({
          lead_id: lead.id, channel: "email", direction: "outbound", subject, body: renderText(body, values),
          participant_name: [lead.first_name, lead.last_name].filter(Boolean).join(" ") || null, participant_contact: to, resend_id: result.id,
        });
        if (error) console.error("Workflow email log failed", error.code);
        delete context.send_attempts;
        position++; await save(); continue;
      }
      const attempts = (Number(context.send_attempts) || 0) + 1;
      if (result.retry && attempts < 3) {
        await db.from("workflow_logs").update({ status: "failed", detail: `Send failed, trying again shortly: ${result.detail}`.slice(0, 500) }).eq("id", claim.id);
        context.send_attempts = attempts;
        await save({ next_run_at: iso(now + 10 * 60_000) });
        return;
      }
      await db.from("workflow_logs").update({ status: "failed", detail: `Send failed: ${result.detail}`.slice(0, 500) }).eq("id", claim.id);
      await finish("failed", "email_failed");
      return;
    }

    if (step.type === "condition") {
      if (conditionPasses(config, lead)) { await log(step, "success", `Check "${String(config.check)}" passed`); position++; }
      else if (config.on_false === "continue") {
        await log(step, "skipped", `Check "${String(config.check)}" failed: next step skipped`);
        position++;
        if (steps?.[position]) { await log(steps[position], "skipped", "Skipped by the check before it"); position++; }
      } else {
        await log(step, "exited", `Check "${String(config.check)}" failed`);
        await finish("exited", `condition:${String(config.check)}`);
        return;
      }
      await save();
      continue;
    }

    if (step.type === "set_stage") {
      const field = config.field === "wip_status" ? "wip_status" : "status";
      const update: Row = { [field]: String(config.value) };
      if (config.clear_meeting_booked && field !== "wip_status" && lead.wip_status === MEETING_BOOKED) update.wip_status = null;
      const { data: moved, error } = await db.from("leads").update(update).eq("id", lead.id).select("status, wip_status").single();
      if (error) throw new Error("set-stage");
      // Record the workflow's own move, so "stage moved forward" only reacts to someone else's.
      context.status = moved.status; context.wip_status = moved.wip_status;
      await log(step, "success", `Moved to ${String(config.value)}`);
      position++; await save(); continue;
    }

    if (step.type === "create_task") {
      const title = renderText(String(config.title ?? ""), mergeValues(lead, null, bookingLinkForWorkflow(workflow.entry_filter))).slice(0, 200) || "Follow up lead";
      const { error } = await db.from("tasks").insert({
        lead_id: lead.id, title, description: String(config.description ?? "") || null,
        due_date: iso(now + (Number(config.due_in_hours) || 0) * 3_600_000),
        created_by: lead.broker_id, assigned_to: lead.assigned_to ?? lead.broker_id,
      });
      if (error) throw new Error("create-task");
      await log(step, "success", `Task created: ${title}`);
      position++; await save(); continue;
    }

    await log(step, "skipped", "Unsupported step");
    position++; await save();
  }
  // A long run of instant steps carries on at the next tick.
  await save({ next_run_at: iso(Date.now()) });
}
