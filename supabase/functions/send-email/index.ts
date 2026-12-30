import { corsHeaders } from "../_shared/cors.ts";
import { callerIsStaff, staffOnlyResponse } from "../_shared/staffOnly.ts";
import { assistantRefusedResponse, isAssistantEmail } from "../_shared/assistantAccount.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

interface EmailRequest {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  bcc?: string | string[];
  cc?: string | string[];
  reply_to?: string | string[];
  replyTo?: string | string[];
  attachments?: Array<{ filename: string; content: string; content_type?: string }>;
}

const DEFAULT_FROM = "Margin Notifications <notifications@margin.com.au>";
const VERIFIED_FROM_DOMAIN = "margin.com.au";

function extractEmail(value?: string) {
  return value?.match(/<([^>]+)>/)?.[1]?.trim() || value?.trim() || "";
}

function fromUsesVerifiedDomain(value?: string) {
  const email = extractEmail(value).toLowerCase();
  return email.endsWith(`@${VERIFIED_FROM_DOMAIN}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Require an authenticated caller
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await supabaseClient.auth.getUser();
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Staff only: a referral-partner account cannot send email through Connect. A user may read their own roles.
    if (!(await callerIsStaff(supabaseClient, userData.user.id))) return staffOnlyResponse(corsHeaders);
    // The assistant's account never emails a client.
    if (isAssistantEmail(userData.user.email)) return assistantRefusedResponse(corsHeaders);

    const { to, subject, html, from, bcc, cc, reply_to, replyTo, attachments } = (await req.json()) as EmailRequest;

    if (!to || !subject || !html) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: to, subject, html" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const finalFrom = fromUsesVerifiedDomain(from) ? from : DEFAULT_FROM;
    const finalReplyTo = reply_to || replyTo || (fromUsesVerifiedDomain(from) ? extractEmail(from) : undefined);

    const ccArr = cc ? (Array.isArray(cc) ? cc : [cc]).filter(Boolean) : undefined;
    const bccArr = bcc ? (Array.isArray(bcc) ? bcc : [bcc]).filter(Boolean) : undefined;

    console.log("send-email payload:", JSON.stringify({
      to, cc: ccArr, bcc: bccArr, from: finalFrom, reply_to: finalReplyTo, subject,
    }));

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: finalFrom,
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        ...(bccArr && bccArr.length ? { bcc: bccArr } : {}),
        ...(ccArr && ccArr.length ? { cc: ccArr } : {}),
        ...(finalReplyTo ? { reply_to: Array.isArray(finalReplyTo) ? finalReplyTo : [finalReplyTo] } : {}),
        ...(attachments && attachments.length
          ? { attachments: attachments.map((a) => ({ filename: a.filename, content: a.content, content_type: a.content_type })) }
          : {}),
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error("Resend API error:", data);
      return new Response(JSON.stringify({ error: data }), {
        status: res.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Send email error:", error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
