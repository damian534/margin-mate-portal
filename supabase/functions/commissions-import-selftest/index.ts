// Temporary: proves the real endpoint with made-up rows, then removes them. Deleted after the check.
import { createClient } from "npm:@supabase/supabase-js@2";
import { authenticateCronRequest } from "../_shared/cron-auth.ts";
import { handle } from "../commissions-import/handler.ts";
Deno.serve(async req => {
  const denied = authenticateCronRequest(req); if (denied) return denied;
  const url = Deno.env.get("SUPABASE_URL")!, real = Deno.env.get("COMMISSIONS_IMPORT_SECRET");
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const secret = real ?? crypto.randomUUID() + crypto.randomUUID();
  const file = `TEST_HTTP_${crypto.randomUUID()}.csv`, out: unknown[] = [real ? "deployed endpoint" : "same handler, one-off secret"];
  const post = async (body: unknown, token: string) => {
    const init = { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const res = real ? await fetch(`${url}/functions/v1/commissions-import`, init)
      : await handle(new Request("http://local/", init), { secret, importRows: async (_rows, _run_id) => await db.rpc("commission_import_sync", { _rows, _run_id }) });
    return { status: res.status, ...await res.json() };
  };
  const totals = async () => { const c = await db.from("commission_rows").select("*", { count: "exact", head: true }); const m = await db.from("commission_loan_months").select("net.sum(), trail_all.sum(), balance.sum()").eq("month", "2026-12"); return { rows: c.count, dec: m.data ?? m.error?.code }; };
  const row = (i: number, book: string, introducer: string) => ({ source: "choice", agreement: "TEST", run_label: "TEST Run", invoiced_date: "2026-12-31", month: "2026-12", book, introducer, reference: `TEST-HTTP-${i}`,
    customer: "TEST ONLY - NOT A CLIENT", lender: "TEST", payment_type: "trail", amt_ex_gst: 0.01, loan_key: `choice|TEST-HTTP-${i}`, filename: file });
  const rows = [row(1, "Choice — Damian Medici", "Damian Medici"), row(2, "Choice — Damian Medici", "Damian Medici")];
  try {
    out.push(await totals(), await post({ rows }, "wrong"), await post({ rows: [rows[0], { ...rows[1], amt_ex_gst: "x" }], run_id: "TEST-http" }, secret),
      await post({ rows, run_id: "TEST-http" }, secret), await totals(), await post({ rows, run_id: "TEST-http" }, secret), await totals());
  } finally {
    const clean = [await db.from("commission_loan_months").delete({ count: "exact" }).like("loan_key", "choice|TEST-HTTP-%"), await db.from("commission_rows").delete({ count: "exact" }).eq("filename", file),
      await db.from("commission_statements").delete({ count: "exact" }).eq("filename", file)];
    out.push({ removed: clean.map(c => c.error?.code ?? c.count) }, await totals());
  }
  for (const o of out) console.log("SELFTEST", JSON.stringify(o));
  return Response.json(out);
});
