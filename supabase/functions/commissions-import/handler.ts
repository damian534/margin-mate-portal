// Monthly commission sync: who may call it and what a row must look like. No imports, so the tests run exactly this code.
export const MAX_ROWS = 1000;
export const MAX_BYTES = 3_000_000;
const MIN_SECRET = 32;

const SOURCES = ["choice", "loanmarket", "finsure", "connective"];
const PAYMENT_TYPES = ["trail", "upfront", "arrears", "discharged", "referrer_deduction"];
const REQUIRED_TEXT = ["source", "month", "book", "introducer", "reference", "customer", "payment_type", "loan_key", "filename"];
const OPTIONAL_TEXT = ["source_account", "agreement", "run_label", "referrer", "salesperson", "lender", "payment_type_raw", "message_id", "comments", "row_hash", "statement_id"];
const NUMBERS = ["original_loan_amount", "loan_amount", "loan_balance", "income", "amt_ex_gst", "gst", "amt_inc_gst", "arrears_amount", "fee_split", "net"];
const DATES = ["invoiced_date", "settlement_date", "discharge_date"];
const KNOWN = new Set([...REQUIRED_TEXT, ...OPTIONAL_TEXT, ...NUMBERS, ...DATES]);

export interface RowError { row: number; field: string; message: string }
export interface SyncResult { ok: boolean; [key: string]: unknown }
export interface Deps {
  secret: string | undefined;
  importRows: (rows: Record<string, unknown>[], runId: string | null) => Promise<{ data: SyncResult | null; error: { code?: string } | null }>;
}

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function authorised(header: string | null, secret: string | undefined): Promise<boolean> {
  const sent = /^Bearer (\S+)$/.exec(header ?? "")?.[1];
  if (!sent || !secret) return false;
  const digest = async (v: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
  const [a, b] = await Promise.all([digest(sent), digest(secret)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

const realDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

export function rowErrors(value: unknown, row: number, today: Date): RowError[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [{ row, field: "", message: "must be an object" }];
  const r = value as Record<string, unknown>;
  const errors: RowError[] = [];
  const bad = (field: string, message: string) => errors.push({ row, field, message });
  for (const key of Object.keys(r)) if (!KNOWN.has(key)) bad(key.slice(0, 60), "is not a commission field");
  for (const field of REQUIRED_TEXT) if (typeof r[field] !== "string" || !r[field]) bad(field, "is required");
  for (const field of [...REQUIRED_TEXT, ...OPTIONAL_TEXT]) {
    const v = r[field];
    if (v == null || v === "") { if (v === "" && !REQUIRED_TEXT.includes(field)) bad(field, "must be text or null, not blank"); continue; }
    if (typeof v !== "string") bad(field, "must be text");
    else if (v.length > 2000) bad(field, "is too long");
    else if (v.includes("\u0000")) bad(field, "has an invalid character");
  }
  for (const field of NUMBERS) {
    const v = r[field];
    if (v == null) { if (field === "amt_ex_gst") bad(field, "is required"); continue; }
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) >= 1e9) bad(field, "must be a number");
  }
  for (const field of DATES) {
    if (r[field] == null) { if (field === "invoiced_date") bad(field, "is required"); continue; }
    if (!realDate(r[field])) bad(field, "must be a real date like 2026-12-31");
  }
  if (typeof r.source === "string" && r.source && !SOURCES.includes(r.source)) bad("source", `must be one of ${SOURCES.join(", ")}`);
  if (typeof r.payment_type === "string" && r.payment_type && !PAYMENT_TYPES.includes(r.payment_type)) bad("payment_type", `must be one of ${PAYMENT_TYPES.join(", ")}`);
  if (realDate(r.invoiced_date)) {
    if (r.month !== (r.invoiced_date as string).slice(0, 7)) bad("month", "must be the month of invoiced_date");
    if (Date.parse(r.invoiced_date as string) > today.getTime() + 31 * 86_400_000) bad("invoiced_date", "is too far in the future");
  }
  if (r.source && r.reference && r.loan_key !== `${r.source}|${r.reference}`) bad("loan_key", "must be source|reference");
  return errors;
}

export async function handle(req: Request, deps: Deps, today = new Date()): Promise<Response> {
  if (req.method !== "POST") return json({ ok: false, error: "Use POST" }, 405);
  if (!deps.secret || deps.secret.length < MIN_SECRET) return json({ ok: false, error: "The commissions import is not configured" }, 503);
  if (!await authorised(req.headers.get("authorization"), deps.secret)) return json({ ok: false, error: "Unauthorized" }, 401);

  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return json({ ok: false, error: "The request is too large" }, 413);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ ok: false, error: "The request is too large" }, 413);
  let body: { rows?: unknown; run_id?: unknown } | null = null;
  try { body = JSON.parse(text); } catch { /* answered below */ }
  if (!body || typeof body !== "object" || !Array.isArray(body.rows)) return json({ ok: false, error: "Send JSON with a rows list" }, 400);
  if (!body.rows.length || body.rows.length > MAX_ROWS) return json({ ok: false, error: `Send between 1 and ${MAX_ROWS} rows` }, body.rows.length ? 413 : 400);
  if (body.run_id != null && (typeof body.run_id !== "string" || !/^[\w.:-]{1,100}$/.test(body.run_id))) return json({ ok: false, error: "run_id must be up to 100 letters, numbers, dots, colons or dashes" }, 400);

  const received = body.rows.length;
  const errors = body.rows.flatMap((row, i) => rowErrors(row, i, today));
  if (errors.length) return json({ ok: false, received, imported: 0, duplicates: 0, rejected: received, errors: errors.slice(0, 100) }, 422);

  const { data, error } = await deps.importRows(body.rows as Record<string, unknown>[], (body.run_id as string | undefined) ?? null);
  if (error || !data) {
    // The code only: a database message can quote a customer's row.
    console.error("Commission sync failed", error?.code ?? "no result");
    return json({ ok: false, received, imported: 0, error: "The import did not run and nothing was saved. It is safe to send the same rows again." }, 500);
  }
  return json(data, data.ok ? 200 : 422);
}
