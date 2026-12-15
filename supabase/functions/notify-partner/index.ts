import { corsHeaders } from "../_shared/cors.ts";

// Retired with the partner portal (Dec 2026). Connect no longer emails referral partners about notes or status
// changes, including Lost. The address still answers so an older open screen that calls it gets a quiet "skipped"
// instead of an error, but it reads nothing and sends nothing.
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  return new Response(JSON.stringify({ skipped: true, reason: "partner emails are switched off" }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
