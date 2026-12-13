import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { leadEmailBlock, sendWorkflowEmail } from "../_shared/workflowEmail.ts";
import {
  cleanExitConditions, cleanStepConfig, cleanTriggerConfig, dryRun, MAX_STEPS, remapPosition, renderEmailHtml, renderEmailText,
  renderText, SAMPLE_VALUES, STEP_TYPES, stepProblems, TRIGGER_TYPES, type WorkflowStep,
} from "../_shared/workflowRules.ts";

const uuid = z.string().uuid();
const settings = z.record(z.string().max(60), z.unknown());
const Schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"), id: uuid.optional(), broker_id: uuid, name: z.string().trim().min(1).max(120),
    description: z.string().max(500).default(""), trigger_type: z.enum(TRIGGER_TYPES), trigger_config: settings.default({}),
    entry_filter: z.record(z.enum(["source", "status", "wip_status"]), z.string().trim().min(1).max(200)).default({}),
    exit_conditions: z.array(settings).max(10).default([]), allow_reentry: z.boolean().default(false),
    steps: z.array(z.object({ id: uuid.optional(), type: z.enum(STEP_TYPES), config: settings })).max(MAX_STEPS),
  }),
  z.object({ action: z.literal("set_active"), workflow_id: uuid, active: z.boolean() }),
  z.object({ action: z.literal("delete"), workflow_id: uuid }),
  z.object({ action: z.literal("test_email"), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(5000) }),
  z.object({ action: z.literal("dry_run"), workflow_id: uuid, lead_id: uuid }),
  z.object({ action: z.literal("remove_enrollment"), enrollment_id: uuid }),
]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Workflows are not configured" }, 503);
  const db = createClient(url, serviceKey);
  try {
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Sign in to manage workflows" }, 401);
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth.user) return json({ error: "Sign in to manage workflows" }, 401);
    const user = auth.user;
    const parsed = Schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Check the workflow details", details: parsed.error.flatten().fieldErrors }, 400);
    const input = parsed.data;

    // Only the brokerage's own broker, or a super admin, may change workflows. Staff are read-only.
    const { data: roles } = await db.from("user_roles").select("role").eq("user_id", user.id);
    const superAdmin = !!roles?.some(r => r.role === "super_admin");
    const broker = !!roles?.some(r => r.role === "broker");
    const canManage = (brokerId: string) => superAdmin || (broker && brokerId === user.id);
    if (!superAdmin && !broker) return json({ error: "Broker or administrator access required" }, 403);

    if (input.action === "test_email") {
      // A test goes to the signed-in person only, with sample details. No lead is ever involved.
      if (!user.email) return json({ error: "Your account has no email address" }, 400);
      const result = await sendWorkflowEmail({
        to: user.email, subject: `[TEST] ${renderText(input.subject, SAMPLE_VALUES)}`.slice(0, 250),
        html: renderEmailHtml(input.body, SAMPLE_VALUES), text: renderEmailText(input.body, SAMPLE_VALUES), replyTo: user.email,
      });
      if (!result.ok) { console.error("Workflow test email failed", result.status); return json({ error: `The test email could not be sent ${result.detail}` }, 502); }
      return json({ ok: true, sent_to: user.email });
    }

    if (input.action === "save") {
      if (!canManage(input.broker_id)) return json({ error: "Broker or administrator access required" }, 403);
      const steps = input.steps.map(step => ({ id: step.id, type: step.type, config: cleanStepConfig(step.type, step.config) }));
      const problems = stepProblems(steps);
      if (problems.length) return json({ error: problems[0], problems }, 400);
      const row = {
        name: input.name, description: input.description, trigger_type: input.trigger_type,
        trigger_config: cleanTriggerConfig(input.trigger_type, input.trigger_config), entry_filter: input.entry_filter,
        exit_conditions: cleanExitConditions(input.exit_conditions), allow_reentry: input.allow_reentry,
      };
      let workflowId = input.id;
      let oldIds: string[] = [];
      if (workflowId) {
        const { data: existing } = await db.from("workflows").select("id, broker_id").eq("id", workflowId).maybeSingle();
        if (!existing || existing.broker_id !== input.broker_id) return json({ error: "Workflow not available" }, 404);
        const { data: old } = await db.from("workflow_steps").select("id").eq("workflow_id", workflowId).order("position");
        oldIds = (old ?? []).map(step => step.id);
        const { error } = await db.from("workflows").update(row).eq("id", workflowId);
        if (error) throw error;
      } else {
        // A new workflow always starts paused; switching on is a separate, confirmed action.
        const { data, error } = await db.from("workflows").insert({ ...row, broker_id: input.broker_id, active: false }).select("id").single();
        if (error) throw error;
        workflowId = data.id;
      }
      const rows = steps.map((step, position) => ({
        id: step.id && oldIds.includes(step.id) ? step.id : crypto.randomUUID(), workflow_id: workflowId, position, type: step.type, config: step.config,
      }));
      const keep = rows.map(step => step.id);
      const remove = oldIds.filter(id => !keep.includes(id));
      if (remove.length) { const { error } = await db.from("workflow_steps").delete().in("id", remove); if (error) throw error; }
      if (rows.length) { const { error } = await db.from("workflow_steps").upsert(rows); if (error) throw error; }
      // Leads part-way through stay on the step they were on.
      if (oldIds.length) {
        const { data: running } = await db.from("workflow_enrollments").select("id, current_position").eq("workflow_id", workflowId).eq("status", "active");
        for (const enrollment of running ?? []) {
          const position = remapPosition(oldIds, keep, enrollment.current_position);
          if (position !== enrollment.current_position) await db.from("workflow_enrollments").update({ current_position: position }).eq("id", enrollment.id);
        }
      }
      return json({ ok: true, id: workflowId });
    }

    if (input.action === "remove_enrollment") {
      const { data: enrollment } = await db.from("workflow_enrollments").select("id, workflow_id, lead_id, broker_id, status").eq("id", input.enrollment_id).maybeSingle();
      if (!enrollment || !canManage(enrollment.broker_id)) return json({ error: "Enrollment not available" }, 404);
      const { data: removed, error } = await db.from("workflow_enrollments")
        .update({ status: "exited", exit_reason: "removed_by_broker", finished_at: new Date().toISOString(), recheck: false })
        .eq("id", enrollment.id).eq("status", "active").select("id");
      if (error) throw error;
      if (removed?.length) {
        await db.from("workflow_logs").insert({
          enrollment_id: enrollment.id, workflow_id: enrollment.workflow_id, lead_id: enrollment.lead_id, broker_id: enrollment.broker_id,
          step_type: "workflow", status: "exited", detail: "Removed from the workflow by a broker",
        });
      }
      return json({ ok: true, removed: !!removed?.length });
    }

    const { data: workflow } = await db.from("workflows").select("id, broker_id, active, entry_filter, exit_conditions").eq("id", input.workflow_id).maybeSingle();
    if (!workflow || !canManage(workflow.broker_id)) return json({ error: "Workflow not available" }, 404);

    if (input.action === "set_active") {
      const { error } = await db.from("workflows").update({ active: input.active }).eq("id", workflow.id);
      if (error) throw error;
      return json({ ok: true, active: input.active });
    }
    if (input.action === "delete") {
      if (workflow.active) return json({ error: "Pause this workflow before deleting it." }, 409);
      const { data: history } = await db.from("workflow_enrollments").select("id").eq("workflow_id", workflow.id).limit(1);
      if (history?.length) return json({ error: "This workflow has history. Leave it paused instead of deleting it." }, 409);
      const { error } = await db.from("workflows").delete().eq("id", workflow.id);
      if (error) throw error;
      return json({ ok: true });
    }

    // dry_run: reads only. Nothing is sent, enrolled or changed.
    const [{ data: lead }, { data: steps }, { data: profile }] = await Promise.all([
      db.from("leads").select("id, broker_id, first_name, last_name, email, loan_purpose, status, wip_status, source, source_contact_id, metadata")
        .eq("id", input.lead_id).eq("broker_id", workflow.broker_id).maybeSingle(),
      db.from("workflow_steps").select("id, position, type, config").eq("workflow_id", workflow.id).order("position"),
      db.from("profiles").select("full_name").eq("user_id", workflow.broker_id).maybeSingle(),
    ]);
    if (!lead) return json({ error: "Lead not available" }, 404);
    const block = await leadEmailBlock(db, lead);
    return json({
      ok: true, dry_run: true, blocked: block,
      rows: dryRun({ workflow, steps: (steps ?? []) as WorkflowStep[], lead, optedOut: !!block, brokerName: profile?.full_name }),
    });
  } catch (error) {
    console.error("Workflow builder failed", error instanceof Error ? error.message : "error");
    return json({ error: "Could not complete that workflow action" }, 500);
  }
});
