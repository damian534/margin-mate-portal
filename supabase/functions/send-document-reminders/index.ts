import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { loadChecklistDuplicates } from "../_shared/dealChecklist.ts";
import { declinedDealDocumentChaseable, reminderStopped } from "./rules.ts";
import { CHASE_DAYS, chasePlan, chaseAuditEntry, CHASE_SELECT } from "../_shared/factFindChase.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Smart taper: days since the first outstanding doc was requested.
const REMINDER_DAYS = [2, 4, 7, 11, 16, 22, 30] as const;


// App URL used in email links.
const APP_URL = (Deno.env.get("PUBLIC_APP_URL") || "https://connect.margin.com.au").replace(/\/$/, "");

const cleanText = (value: unknown, fallback = "") =>
  String(value || fallback).replace(/[<>]/g, "").trim().slice(0, 120);
const isValidEmail = (email: string) =>
  typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 255;

const SECTION_ORDER = ['Identity', 'Income', 'Bank Statements', 'Tax Returns', 'Additional', 'Other'];

function buildReminderHtml(opts: {
  clientName: string;
  brokerName: string;
  portalUrl: string;
  unsubscribeUrl: string;
  outstandingGroups: { section: string; names: string[] }[];
  dayOffset: number;
}): string {
  const { clientName, brokerName, portalUrl, unsubscribeUrl, outstandingGroups, dayOffset } = opts;
  const ordered = [...outstandingGroups]
    .filter(g => g.names.length > 0)
    .sort((a, b) => {
      const ai = SECTION_ORDER.indexOf(a.section);
      const bi = SECTION_ORDER.indexOf(b.section);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });
  const groupedHtml = ordered.length
    ? ordered.map(g => `
        <div class="doc-group">
          <h4 class="doc-group-title">${g.section.replace(/</g, '&lt;')}</h4>
          <ul class="doc-list">${g.names.map(n => `<li>${n.replace(/</g, '&lt;')}</li>`).join('')}</ul>
        </div>`).join('')
    : "<p class=\"body-text\">Please open the portal to see what's still outstanding.</p>";

  const intro = dayOffset <= 4
    ? "Just a quick reminder — we're still waiting on a few documents to keep your application moving."
    : dayOffset <= 11
      ? "We're still missing some documents needed to progress your application."
      : "Your application is on hold until we receive the outstanding documents listed below.";

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin:0; padding:0; background:#f5f5f5; font-family:'Poppins',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
  .container { max-width:600px; margin:0 auto; background:#ffffff; }
  .header { padding:32px 40px 24px; text-align:center; border-bottom:3px solid #e63946; }
  .header h1 { margin:0; font-size:24px; font-weight:700; color:#1a1a1a; }
  .body-content { padding:32px 40px; }
  .greeting { font-size:18px; font-weight:600; color:#1a1a1a; margin:0 0 16px; }
  .body-text { font-size:15px; line-height:1.6; color:#4a4a4a; margin:0 0 16px; }
  .cta-container { text-align:center; margin:32px 0; }
  .cta-btn { display:inline-block; background:#e63946; color:#fff !important; padding:14px 40px; border-radius:8px; text-decoration:none; font-size:16px; font-weight:600; }
  .doc-section { background:#fafafa; border-radius:8px; padding:20px 24px; margin:24px 0; border:1px solid #eee; }
  .doc-section h3 { margin:0 0 12px; font-size:15px; font-weight:600; color:#1a1a1a; }
  .doc-group { margin:0 0 16px; }
  .doc-group:last-child { margin-bottom:0; }
  .doc-group-title { margin:0 0 6px; font-size:13px; font-weight:600; color:#e63946; text-transform:uppercase; letter-spacing:0.4px; }
  .doc-list { margin:0; padding:0 0 0 20px; }
  .doc-list li { font-size:14px; line-height:1.8; color:#4a4a4a; }
  .footer { padding:24px 40px; text-align:center; border-top:1px solid #eee; }
  .footer p { font-size:12px; color:#999; margin:4px 0; }
  .footer a { color:#999; }
</style></head>
<body><div class="container">
  <div class="header"><h1><span style="color:#1a1a1a;">Margin Connect</span></h1></div>
  <div class="body-content">
    <p class="greeting">Hi ${clientName},</p>
    <p class="body-text">${intro}</p>
    <div class="cta-container"><a href="${portalUrl}" class="cta-btn">Upload My Documents</a></div>
    <div class="doc-section"><h3>📄 Still outstanding:</h3>${groupedHtml}</div>
    <p class="body-text">If you've already sent these through another channel, just reply to this email and let ${brokerName || "your broker"} know — we'll mark them off.</p>
  </div>
  <div class="footer">
    <p>Margin Finance — Making every connection count</p>
    <p>You're receiving this because documents were requested for your application.</p>
    ${unsubscribeUrl ? `<p><a href="${unsubscribeUrl}">Stop these reminders</a></p>` : ""}
  </div>
</div></body></html>`;
}

const sha256 = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");

/**
 * Chases documents requested through a fact find, whether or not the fact find is finished. One sequence per file,
 * counted from the first request email (rules in _shared/factFindChase.ts): only what is still outstanding is listed,
 * nothing is sent once everything is in, and each day's reminder goes once per recipient.
 */
// deno-lint-ignore no-explicit-any
async function chaseFactFindRequests(admin: any, summary: { sent: number; skipped: number; errors: number }, sentThisRun: Set<string>) {
  const { data: finds, error } = await admin.from("fact_finds").select(CHASE_SELECT).not("email_history", "is", null).limit(1000);
  if (error) throw error;
  const now = new Date();
  // deno-lint-ignore no-explicit-any
  const due = (finds || []).map((find: any) => ({ find, plan: chasePlan(find, now) })).filter((x: any) => x.plan && (CHASE_DAYS as readonly number[]).includes(x.plan.dayOffset) && isValidEmail(x.plan.to));
  if (!due.length) return;
  // deno-lint-ignore no-explicit-any
  const leadIds = due.map((x: any) => x.find.deal_id);
  const { data: leads, error: leadsErr } = await admin.from("leads").select("id, first_name, broker_id, status, wip_status, doc_reminders_paused").in("id", leadIds);
  if (leadsErr) throw leadsErr;
  const { data: past, error: pastErr } = await admin.from("document_reminder_sends").select("lead_id, recipient_email, day_offset").in("lead_id", leadIds);
  if (pastErr) throw pastErr;
  // deno-lint-ignore no-explicit-any
  const sent = new Set((past || []).map((s: any) => `${s.lead_id}::${(s.recipient_email || "").toLowerCase()}::${s.day_offset}`));
  const { data: tokens } = await admin.from("client_portal_tokens").select("lead_id, token").in("lead_id", leadIds).eq("is_active", true);
  // deno-lint-ignore no-explicit-any
  const tokenByLead = new Map((tokens || []).map((t: any) => [t.lead_id, t.token]));
  for (const { find, plan } of due) {
    // deno-lint-ignore no-explicit-any
    const lead = (leads || []).find((l: any) => l.id === find.deal_id);
    const to = plan.to.toLowerCase();
    if (!lead || reminderStopped(lead) || sent.has(`${lead.id}::${to}::${plan.dayOffset}`)) { summary.skipped++; continue; }
    // deno-lint-ignore no-explicit-any
    const primary = plan.people.find((p: any) => p.primary) ?? plan.people[0];
    // The claim comes first: if the same day is ever run twice, the second run finds this row and sends nothing.
    const claim = await admin.from("document_reminder_sends").insert({ lead_id: lead.id, recipient_email: plan.to, recipient_name: cleanText(lead.first_name, "there"), day_offset: plan.dayOffset }).select("id").single();
    if (claim.error || !claim.data) { summary.errors++; continue; }
    const fail = async (reason: string) => { summary.errors++; await admin.from("document_reminder_sends").update({ error: reason.slice(0, 500) }).eq("id", claim.data.id); };
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b => b.toString(16).padStart(2, "0")).join("");
    const link = await admin.from("fact_find_links").insert({ applicant_id: primary.applicantId, token_hash: await sha256(token) }).select("id").single();
    if (link.error || !link.data) { await fail("The client link could not be prepared"); continue; }
    const portalToken = tokenByLead.get(lead.id);
    const { data: broker } = lead.broker_id ? await admin.from("profiles").select("full_name").eq("user_id", lead.broker_id).maybeSingle() : { data: null };
    const subject = "Reminder: documents still outstanding for your Margin Finance application";
    const html = buildReminderHtml({
      clientName: cleanText(lead.first_name, "there") || "there", brokerName: broker?.full_name || "",
      portalUrl: `${APP_URL}/fact-find/${token}#documents`,
      unsubscribeUrl: portalToken ? `${SUPABASE_URL}/functions/v1/unsubscribe-doc-reminders?token=${encodeURIComponent(portalToken)}` : "",
      // deno-lint-ignore no-explicit-any
      outstandingGroups: plan.people.map((p: any) => ({ section: plan.people.length > 1 ? p.name : "Documents", names: p.names.slice(0, 50) })),
      dayOffset: plan.dayOffset,
    });
    const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` }, body: JSON.stringify({ from: "Margin Finance <notifications@margin.com.au>", to: [plan.to], subject, html }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) { await admin.from("fact_find_links").delete().eq("id", link.data.id); await fail(JSON.stringify(data) || "No answer from the email service"); continue; }
    summary.sent++; sentThisRun.add(`${lead.id}::${to}`);
    await admin.from("document_reminder_sends").update({ resend_id: data?.id || null }).eq("id", claim.data.id);
    // Audit: the fact find's own trail and the deal timeline both say what was chased, to whom and when.
    const entry = chaseAuditEntry(plan, subject, now, link.data.id);
    await admin.from("fact_finds").update({ email_history: [...(Array.isArray(find.email_history) ? find.email_history : []), entry] }).eq("id", find.id);
    // deno-lint-ignore no-explicit-any
    await admin.from("notes").insert({ lead_id: lead.id, author_id: null, content: `📧 Automatic document reminder (day ${plan.dayOffset}) emailed to ${plan.to} — still outstanding: ${plan.people.map((p: any) => `${p.name}: ${p.names.join(", ")}`).join(" · ")}`.slice(0, 2000) });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const summary = { scanned: 0, sent: 0, skipped: 0, errors: 0 as number, details: [] as any[] };

  // Fact-find document requests that were emailed to the client are chased first; a failure here never stops the pass below.
  const sentThisRun = new Set<string>();
  try { await chaseFactFindRequests(admin, summary, sentThisRun); } catch (e) { summary.errors++; console.error("fact-find document chase failed", e); }

  try {
    // Pull all pending document requests grouped by lead
    const { data: pendingRows, error: pendingErr } = await admin
      .from("document_requests")
      .select("lead_id, name, status, requested_at, section, applicant_id, file_name, is_mir, fact_find_item")
      .in("status", ["pending", "rejected"])
      .is("removed_at", null)
      .not("requested_at", "is", null);

    if (pendingErr) throw pendingErr;

    // A document that duplicates a fact-find checklist item and holds nothing is asked for through the
    // checklist, so it is not chased here as well.
    const isDuplicate = await loadChecklistDuplicates(admin, Array.from(new Set((pendingRows || []).map((r: any) => r.lead_id).filter(Boolean))));
    const pending = (pendingRows || []).filter((r: any) => declinedDealDocumentChaseable(r) && !isDuplicate(r));

    type PendingDoc = { name: string; section: string | null; applicant_id: string | null };
    const byLead = new Map<string, { earliest: Date; docs: PendingDoc[] }>();
    for (const row of pending || []) {
      if (!row.lead_id || !row.requested_at) continue;
      const reqAt = new Date(row.requested_at);
      const cur = byLead.get(row.lead_id);
      const doc: PendingDoc = { name: row.name, section: (row as any).section ?? null, applicant_id: (row as any).applicant_id ?? null };
      if (!cur) byLead.set(row.lead_id, { earliest: reqAt, docs: [doc] });
      else {
        if (reqAt < cur.earliest) cur.earliest = reqAt;
        cur.docs.push(doc);
      }
    }

    summary.scanned = byLead.size;
    if (byLead.size === 0) {
      return new Response(JSON.stringify({ ok: true, ...summary }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const leadIds = Array.from(byLead.keys());
    const { data: leads, error: leadsErr } = await admin
      .from("leads")
      .select("id, first_name, last_name, email, broker_id, status, wip_status, doc_reminders_paused, co_applicant_contact_id")
      .in("id", leadIds);
    if (leadsErr) throw leadsErr;

    // Co-applicant contacts + lead applicants
    const coContactIds = (leads || []).map(l => l.co_applicant_contact_id).filter(Boolean) as string[];
    const { data: coContacts } = coContactIds.length
      ? await admin.from("contacts").select("id, first_name, last_name, email, email_opt_out").in("id", coContactIds)
      : { data: [] as any[] };
    const coById = new Map((coContacts || []).map(c => [c.id, c]));

    const { data: applicants } = await admin
      .from("lead_applicants")
      .select("id, lead_id, name, email, display_order")
      .in("lead_id", leadIds);
    type LeadApplicant = { id: string; name: string; email: string | null; display_order: number };
    const applicantsByLead = new Map<string, LeadApplicant[]>();
    for (const a of applicants || []) {
      if (!applicantsByLead.has(a.lead_id)) applicantsByLead.set(a.lead_id, []);
      applicantsByLead.get(a.lead_id)!.push({ id: a.id, name: a.name, email: a.email, display_order: a.display_order ?? 0 });
    }

    // Active portal token per lead
    const { data: tokens } = await admin
      .from("client_portal_tokens")
      .select("lead_id, token, is_active")
      .in("lead_id", leadIds)
      .eq("is_active", true);
    const tokenByLead = new Map((tokens || []).map(t => [t.lead_id, t.token]));

    // Existing send log (so we don't double-send for the same day_offset)
    const { data: pastSends } = await admin
      .from("document_reminder_sends")
      .select("lead_id, recipient_email, day_offset")
      .in("lead_id", leadIds);
    const sentKeys = new Set(
      (pastSends || []).map(s => `${s.lead_id}::${(s.recipient_email || "").toLowerCase()}::${s.day_offset}`),
    );

    // Broker names
    const brokerIds = Array.from(new Set((leads || []).map(l => l.broker_id).filter(Boolean))) as string[];
    const { data: brokerProfiles } = brokerIds.length
      ? await admin.from("profiles").select("user_id, full_name").in("user_id", brokerIds)
      : { data: [] as any[] };
    const brokerNameById = new Map((brokerProfiles || []).map(p => [p.user_id, p.full_name || ""]));

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    for (const lead of leads || []) {
      const meta = byLead.get(lead.id);
      if (!meta) continue;

      // Stop rules
      if (reminderStopped(lead)) { summary.skipped++; continue; }

      // Day offset (whole days since first request, UTC date math)
      const earliest = new Date(meta.earliest);
      earliest.setUTCHours(0, 0, 0, 0);
      const dayOffset = Math.floor((today.getTime() - earliest.getTime()) / 86400000);
      if (!REMINDER_DAYS.includes(dayOffset as any)) { summary.skipped++; continue; }

      const portalToken = tokenByLead.get(lead.id);
      if (!portalToken) { summary.skipped++; continue; }

      const basePortalUrl = `${APP_URL}/client-portal/${encodeURIComponent(portalToken)}?view=documents`;
      const unsubscribeUrl = `${SUPABASE_URL}/functions/v1/unsubscribe-doc-reminders?token=${encodeURIComponent(portalToken)}`;
      const brokerName = brokerNameById.get(lead.broker_id || "") || "";

      // Build per-recipient buckets: each applicant gets ONLY their own outstanding docs.
      // Docs without applicant_id go to the primary applicant (display_order 0 / lead).
      const leadApps = (applicantsByLead.get(lead.id) || []).slice().sort((a, b) => a.display_order - b.display_order);
      const primaryApp = leadApps.find(a => a.display_order === 0) || leadApps[0] || null;
      const co = lead.co_applicant_contact_id ? coById.get(lead.co_applicant_contact_id) : null;
      const primaryName = `${lead.first_name || ""} ${lead.last_name || ""}`.trim() || (primaryApp?.name ?? "there");
      const primaryEmail = lead.email || primaryApp?.email || null;

      type Bucket = { name: string; email: string; docs: PendingDoc[]; applicantId: string | null };
      const buckets = new Map<string, Bucket>(); // key = lowercase email
      const ensure = (name: string, email: string | null | undefined, applicantId: string | null): Bucket | null => {
        if (!email || !isValidEmail(email)) return null;
        const key = email.toLowerCase();
        let b = buckets.get(key);
        if (!b) { b = { name: cleanText(name, "there") || "there", email, docs: [], applicantId }; buckets.set(key, b); }
        return b;
      };

      // Match each pending doc to its applicant's bucket
      for (const doc of meta.docs) {
        let target: Bucket | null = null;
        if (doc.applicant_id) {
          const app = leadApps.find(a => a.id === doc.applicant_id);
          if (app) target = ensure(app.name, app.email || (app.display_order === 0 ? primaryEmail : null), app.id);
        }
        if (!target) {
          // Fallback to primary applicant / lead email
          target = ensure(primaryName, primaryEmail, primaryApp?.id ?? null);
        }
        if (target) target.docs.push(doc);
      }

      // Also ensure co-applicant contact gets a bucket if they have no docs explicitly assigned
      // (skipped — co-applicants only receive emails when docs are assigned to them).

      for (const rcpt of buckets.values()) {
        if (rcpt.docs.length === 0) continue;
        const key = `${lead.id}::${rcpt.email.toLowerCase()}::${dayOffset}`;
        if (sentKeys.has(key) || sentThisRun.has(`${lead.id}::${rcpt.email.toLowerCase()}`)) { summary.skipped++; continue; }

        // Group this recipient's docs by section
        const groupsMap = new Map<string, string[]>();
        for (const d of rcpt.docs.slice(0, 50)) {
          const sec = d.section || 'Other';
          if (!groupsMap.has(sec)) groupsMap.set(sec, []);
          groupsMap.get(sec)!.push(d.name);
        }
        const outstandingGroups = Array.from(groupsMap.entries()).map(([section, names]) => ({ section, names }));

        const portalUrl = rcpt.applicantId
          ? `${basePortalUrl}&applicant=${encodeURIComponent(rcpt.applicantId)}`
          : basePortalUrl;
        const html = buildReminderHtml({
          clientName: rcpt.name,
          brokerName,
          portalUrl,
          unsubscribeUrl,
          outstandingGroups,
          dayOffset,
        });
        const subject = `Reminder: documents still outstanding for your Margin Finance application`;

        try {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
            body: JSON.stringify({
              from: "Margin Finance <notifications@margin.com.au>",
              to: [rcpt.email],
              subject,
              html,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            summary.errors++;
            await admin.from("document_reminder_sends").insert({
              lead_id: lead.id,
              recipient_email: rcpt.email,
              recipient_name: rcpt.name,
              day_offset: dayOffset,
              error: JSON.stringify(data).slice(0, 500),
            });
            continue;
          }
          summary.sent++;
          await admin.from("document_reminder_sends").insert({
            lead_id: lead.id,
            recipient_email: rcpt.email,
            recipient_name: rcpt.name,
            day_offset: dayOffset,
            resend_id: data?.id || null,
          });
        } catch (e) {
          summary.errors++;
          console.error("send error", e);
        }
      }
    }

    return new Response(JSON.stringify({ ok: true, ...summary }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("send-document-reminders error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message, ...summary }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});