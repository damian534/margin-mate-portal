import { corsHeaders } from "../_shared/cors.ts";

// Retired with the partner portal (Dec 2026). This used to show a referral partner their company's leaderboard.
// The address still answers so an old open screen gets an empty result, but it reads nothing.
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  return new Response(JSON.stringify({ leaderboard: [], myStats: null, companyName: null, retired: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
