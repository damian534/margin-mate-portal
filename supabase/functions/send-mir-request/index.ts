import { corsHeaders } from "../_shared/cors.ts";
import { callerIsStaff, staffOnlyResponse } from "../_shared/staffOnly.ts";
import { assistantRefusedResponse, isAssistantEmail } from "../_shared/assistantAccount.ts";
import { applicantPortalUrl, attemptKey, buildMirEmailHtml, mirSubject, requestTarget } from "../_shared/dealDocumentEmail.ts";
import { personalUpload } from "../_shared/personalLink.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface SendMirRequest {
  lead_id: string;
  app_url: string;
  document_names: string[];
  recipient_email: string;
  recipient_name?: string;
  lender?: string;
  message?: string;
  from_email: string;
  from_name?: string;
  reply_to?: string;
  /** The applicant this copy is for: their saved name and address are used and the link opens only their documents. */
  applicant_id?: string;
  /** Returns this applicant's email exactly as it would go, without sending or creating anything. */
  preview?: boolean;
  /** One per confirmed send, kept for retries, so an applicant who already received it is never emailed twice. */
  attempt_id?: string;
}

const ALLOWED_FROM_DOMAINS = ["margin.com.au"];
const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 255;
const cleanText = (value: unknown, fallback = "") => String(value || fallback).replace(/[<>]/g, "").trim().slice(0, 200);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const supabaseUser = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: claimsData } = await supabaseUser.auth.getClaims(authHeader.replace("Bearer ", ""));
    if (!claimsData?.claims) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Staff only: a referral-partner account cannot email about, or write to, a deal.
    if (!(await callerIsStaff(supabaseAdmin, claimsData.claims.sub as string))) return staffOnlyResponse(corsHeaders);
    // The assistant's account never emails a client.
    if (isAssistantEmail(claimsData.claims.email)) return assistantRefusedResponse(corsHeaders);

    const body = (await req.json()) as SendMirRequest;
    const { lead_id, app_url, document_names, recipient_email, recipient_name, lender, message, from_email, from_name, reply_to, applicant_id, preview, attempt_id } = body;

    if (!lead_id || !app_url || !Array.isArray(document_names) || document_names.length === 0 || !recipient_email || !from_email) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (!isValidEmail(recipient_email)) {
      return new Response(JSON.stringify({ error: "Invalid recipient email" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (!isValidEmail(from_email)) {
      return new Response(JSON.stringify({ error: "Invalid sender email" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const fromDomain = from_email.split("@")[1]?.toLowerCase() || "";
    const fromAllowed = ALLOWED_FROM_DOMAINS.includes(fromDomain);

    const { data: lead } = await supabaseAdmin
      .from("leads")
      .select("id, first_name, last_name, email, broker_id")
      .eq("id", lead_id)
      .maybeSingle();
    if (!lead) {
      return new Response(JSON.stringify({ error: "Lead not found" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const answer = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    // Every copy is for one applicant saved on the deal; a page that does not say which one is refused, because its link
    // would open everybody's documents.
    if (!applicant_id) return answer(409, { error: "Refresh the page and send the request again, so each applicant gets their own link. Nothing was sent." });
    if (preview) {
      const { data: allowed } = await supabaseUser.rpc("can_manage_lead", { _lead_id: lead_id });
      if (!allowed) return answer(403, { error: "You cannot access this client." });
    }
    const { data: deal, error: dealErr } = await supabaseAdmin.from("lead_applicants").select("id, name, email, display_order").eq("lead_id", lead_id);
    if (dealErr) return answer(500, { error: "The applicants could not be read, so nothing was sent. Please try again." });
    // Before the main applicant has a saved row, the page knows them by this fixed name.
    const person = requestTarget(lead, deal || [], applicant_id === "contact-card-primary-applicant" ? null : applicant_id, recipient_email);
    if (person.ok === false) return answer(400, { error: person.error });

    // Anyone on the fact find gets their own personal link, which opens everything asked of them; only someone without one uses the deal's page.
    const sendKey = attemptKey("mir", attempt_id, person.applicantId);
    const personal = preview ? null : await personalUpload(supabaseAdmin, { leadId: lead_id, dealApplicantId: person.applicantId, baseUrl: app_url, attempt: sendKey, secret: SUPABASE_SERVICE_ROLE_KEY });
    // Reuse / create portal token
    const { data: existingToken } = await supabaseAdmin
      .from("client_portal_tokens").select("token").eq("lead_id", lead_id).eq("is_active", true).maybeSingle();
    let portalToken = existingToken?.token as string | undefined;
    if (!portalToken && !preview) {
      const { data: newToken, error: tokenErr } = await supabaseAdmin
        .from("client_portal_tokens").insert({ lead_id, created_by: claimsData.claims.sub, is_active: true })
        .select("token").maybeSingle();
      if (tokenErr || !newToken) {
        return new Response(JSON.stringify({ error: "Failed to create portal token" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      portalToken = (newToken as any).token;
    }

    let brokerName = "";
    if (lead.broker_id) {
      const { data: brokerProfile } = await supabaseAdmin.from("profiles").select("full_name").eq("user_id", lead.broker_id).maybeSingle();
      brokerName = (brokerProfile as any)?.full_name || "";
    }

    const portalUrl = preview ? "#" : personal ? personal.url : applicantPortalUrl(app_url, portalToken!, person.applicantId);
    const clientName = cleanText(person.name || recipient_name, `${lead.first_name} ${lead.last_name || ""}`.trim());
    const cleanedDocs = document_names.map(d => cleanText(d, "Requested document"));
    const cleanLender = lender ? cleanText(lender) : undefined;
    const cleanMessage = message ? String(message).slice(0, 4000) : undefined;
    const cleanFromName = cleanText(from_name, brokerName || "Margin Finance");

    const html = buildMirEmailHtml({
      clientName, portalUrl, brokerName, fromName: cleanFromName,
      lender: cleanLender, message: cleanMessage, documents: cleanedDocs,
    });
    const subject = mirSubject(clientName, cleanLender);
    if (preview) return answer(200, { to: person.email, name: clientName, subject, html });

    // Always send through verified margin.com.au domain. Use the chosen address only if it's allowed; otherwise put it in reply-to.
    const senderAddress = fromAllowed ? from_email : "notifications@margin.com.au";
    const senderDisplay = cleanFromName ? `${cleanFromName} <${senderAddress}>` : `Margin Finance <${senderAddress}>`;
    const replyToFinal = reply_to || (fromAllowed ? from_email : from_email);

    const emailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}`, ...(sendKey ? { "Idempotency-Key": sendKey } : {}) },
      body: JSON.stringify({
        from: senderDisplay,
        to: [person.email],
        reply_to: replyToFinal,
        subject,
        html,
      }),
    });
    const emailData = await emailRes.json();
    if (!emailRes.ok) {
      console.error("Resend error:", emailData);
      if (emailRes.status !== 409) await personal?.drop();
      return new Response(JSON.stringify({ error: "Failed to send email", details: emailData }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ success: true, email_id: emailData.id, portal_url: portalUrl }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("send-mir-request error:", error);
    return new Response(JSON.stringify({ error: error.message || "Server error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});