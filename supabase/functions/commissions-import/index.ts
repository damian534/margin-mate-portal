import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, type SyncResult } from "./handler.ts";

// Called by the monthly statement sync only. A signed-in person's token is refused here, the super admin's included.
Deno.serve(req => handle(req, {
  secret: Deno.env.get("COMMISSIONS_IMPORT_SECRET"),
  importRows: async (rows, runId) => {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data, error } = await db.rpc("commission_import_sync", { _rows: rows, _run_id: runId });
    return { data: data as SyncResult | null, error };
  },
}));
