import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { bankStatementsHref } from "../_shared/factFindDocuments.ts";
import { loadChecklistDuplicates } from "../_shared/dealChecklist.ts";
import { documentsOnLink } from "../_shared/documentRecipients.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    if (req.method === "GET") {
      const url = new URL(req.url);
      const token = url.searchParams.get("token");
      const applicantParam = url.searchParams.get("applicant");
      const normalisedApplicantParam = applicantParam?.trim() || null;
      if (!token) {
        return new Response(JSON.stringify({ error: "Missing token" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Validate token
      const { data: tokenData, error: tokenError } = await supabase
        .from("client_portal_tokens")
        .select("lead_id, is_active, expires_at")
        .eq("token", token)
        .single();

      if (tokenError || !tokenData) {
        return new Response(JSON.stringify({ error: "Invalid or expired link" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!tokenData.is_active) {
        return new Response(JSON.stringify({ error: "This link has been deactivated" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (tokenData.expires_at && new Date(tokenData.expires_at) < new Date()) {
        return new Response(JSON.stringify({ error: "This link has expired" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Get lead info
      const { data: lead } = await supabase
        .from("leads")
        .select("first_name, last_name, email, phone, broker_id")
        .eq("id", tokenData.lead_id)
        .single();

      // The brokerage's own BankStatements link, so bank statement requests can send the client straight to it.
      let bankLink: string | null = null;
      if (lead?.broker_id) {
        const { data: broker } = await supabase.from("profiles").select("bankstatements_url").eq("user_id", lead.broker_id).maybeSingle();
        bankLink = bankStatementsHref(broker?.bankstatements_url);
      }

      // Get fact find data
      const { data: factFind } = await supabase
        .from("fact_find_responses")
        .select("section, data, completed")
        .eq("lead_id", tokenData.lead_id);

      // Get document requests
      const docsQuery = supabase
        .from("document_requests")
        .select("id, name, description, status, file_name, rejection_reason, section, applicant_id, is_mir, fact_find_item")
        .eq("lead_id", tokenData.lead_id)
        .not("requested_at", "is", null)
        .is("removed_at", null)
        .neq("status", "waived")
        .order("created_at", { ascending: true });
      const [{ data: allDocuments, error: documentsError }, { data: dealPeople, error: peopleError }] = await Promise.all([
        docsQuery,
        supabase.from("lead_applicants").select("id, display_order").eq("lead_id", tokenData.lead_id).order("display_order"),
      ]);
      // Without both, whose documents these are is unknown, so nothing is shown rather than someone else's.
      if (documentsError || peopleError) throw new Error("Your documents could not be loaded. Please try again.");
      const documents = documentsOnLink(dealPeople ?? [], normalisedApplicantParam, allDocuments ?? []);

      // Fetch all uploaded files for these documents
      const docIds = (documents || []).map((d: { id: string }) => d.id);
      let filesByDoc: Record<string, Array<{ id: string; file_name: string; uploaded_at: string }>> = {};
      if (docIds.length > 0) {
        const { data: files } = await supabase
          .from("document_request_files")
          .select("id, document_request_id, file_name, uploaded_at")
          .in("document_request_id", docIds)
          .order("uploaded_at", { ascending: true });
        for (const f of files || []) {
          (filesByDoc[f.document_request_id] ||= []).push({
            id: f.id, file_name: f.file_name, uploaded_at: f.uploaded_at,
          });
        }
      }
      // A document that duplicates a fact-find checklist item and holds nothing is asked for through the
      // checklist, so it is not listed here as a second ask.
      const isDuplicate = await loadChecklistDuplicates(supabase, [tokenData.lead_id]);
      // deno-lint-ignore no-explicit-any
      const documentsWithFiles = (documents || []).map((d: any) => ({
        ...d,
        files: filesByDoc[d.id] || [],
      })).filter((d: any) => !isDuplicate({ ...d, lead_id: tokenData.lead_id }))
        .map(({ is_mir: _mir, fact_find_item: _item, ...d }: any) => d);

      // Get applicant info to display the recipient's name when scoped
      let applicantName: string | null = null;
      if (normalisedApplicantParam) {
        const { data: app } = await supabase
          .from("lead_applicants")
          .select("name")
          .eq("id", normalisedApplicantParam)
          .eq("lead_id", tokenData.lead_id)
          .maybeSingle();
        applicantName = app?.name || null;
      }

      return new Response(JSON.stringify({
        lead_id: tokenData.lead_id,
        // A link that names someone carries only their own details, never the main applicant's.
        lead_name: normalisedApplicantParam ? (applicantName || "Client") : lead ? `${lead.first_name} ${lead.last_name}` : "Client",
        lead_email: normalisedApplicantParam ? "" : lead?.email || "",
        lead_phone: normalisedApplicantParam ? "" : lead?.phone || "",
        fact_find: normalisedApplicantParam ? [] : factFind || [],
        documents: documentsWithFiles,
        applicant_name: applicantName,
        bank_link: bankLink,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (req.method === "POST") {
      const body = await req.json();
      const { token, action } = body;

      if (!token) {
        return new Response(JSON.stringify({ error: "Missing token" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Validate token
      const { data: tokenData } = await supabase
        .from("client_portal_tokens")
        .select("lead_id, is_active, expires_at")
        .eq("token", token)
        .single();

      if (!tokenData || !tokenData.is_active) {
        return new Response(JSON.stringify({ error: "Invalid or expired link" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (tokenData.expires_at && new Date(tokenData.expires_at) < new Date()) {
        return new Response(JSON.stringify({ error: "This link has expired" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (action === "save_fact_find") {
        const { section, data, completed } = body;
        const { error } = await supabase
          .from("fact_find_responses")
          .upsert({
            lead_id: tokenData.lead_id,
            section,
            data,
            completed,
            updated_by: "client",
          }, { onConflict: "lead_id,section" });

        if (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ error: "Unknown action" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
