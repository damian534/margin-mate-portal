import { supabase } from '@/integrations/supabase/client';
import { NO_ACCESS, type CommissionAccess, type CommissionDashboard, type DrillKind, type Movement } from '@/lib/commissions';

// Every call is answered by the database for the signed-in person only: a book outside their access is never returned,
// whatever is passed here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = async <T,>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw new Error(error.code === '42501' ? 'You do not have access to this.' : error.message);
  return data as T;
};
const books = (book: string | null) => (book ? [book] : null);

export interface LoanRow {
  loan_key: string; book: string; customer: string | null; lender: string | null; reference: string | null; settlement_date: string | null;
  balance: number | null; active: boolean; insurance: boolean; manual: boolean; discharged: boolean;
  trail: number; upfront: number; clawback: number; referrer: number; net: number;
}
export interface LoanLine {
  invoiced_date: string; payment_type: string; payment_type_raw: string | null; amt_ex_gst: number; gst: number | null; loan_balance: number | null;
  discharge_date: string | null; comments: string | null; run_label: string | null; filename: string; statement_id: string; row_hash: string; imported_at: string;
}
export interface BookRow { book: string; source: string; fum: number; loans: number; trail: number; upfront: number; clawbacks: number; clawback_count: number; referrer: number; net: number }
export interface AdminOverview {
  books: { book: string; source: string; rows: number }[];
  staff: { user_id: string; name: string | null; email: string | null; roles: string[]; is_admin: boolean; books: string[] }[];
  audit: { id: number; at: string; action: string; book: string | null; detail: Record<string, unknown>; actor_name: string | null; target_name: string | null }[];
  statements: number; rows: number; last_import: string | null;
  periods: { month: string; partial: boolean; note: string | null }[];
}

export const loadAccess = async (): Promise<CommissionAccess> => {
  try { return (await rpc<CommissionAccess>('commission_my_access')) ?? NO_ACCESS; } catch { return NO_ACCESS; }
};
export const loadDashboard = (book: string | null) => rpc<CommissionDashboard>('commission_dashboard', { _books: books(book) });
export const loadBookBreakdown = (month: string) => rpc<BookRow[]>('commission_book_breakdown', { _month: month });
export const loadLoans = (month: string, book: string | null, search: string, page: number, size = 50) =>
  rpc<{ total: number; rows: LoanRow[]; books: string[] }>('commission_loans', { _month: month, _books: books(book), _search: search || null, _limit: size, _offset: page * size });
export const loadLoanLines = (month: string, loanKey: string) => rpc<LoanLine[]>('commission_loan_rows', { _month: month, _loan_key: loanKey });
export const exportLoans = (month: string, book: string | null) => rpc<{ rows: Record<string, unknown>[]; books: string[] }>('commission_export', { _month: month, _books: books(book) });
export const loadAdminOverview = () => rpc<AdminOverview>('commission_admin_overview');
export const setGrant = (userId: string, book: string, on: boolean) => rpc<{ ok: boolean; changed: boolean }>('commission_set_grant', { _user_id: userId, _book: book, _on: on });

export interface DrillRow {
  loan_key: string; book: string; customer: string | null; lender: string | null; reference: string | null; balance: number | null; month: string;
  trail?: number; upfront?: number; clawback?: number; clawback_count?: number; net?: number; status?: string | null;
  last_month?: string; now_status?: string | null; back_month?: string | null; first_month?: string | null; settlement_date?: string | null;
}
export interface Drilldown {
  kind: DrillKind; month: string; prev_month: string; fy: number | null; books: string[]; rows: DrillRow[]; movement: Movement | null; limit: number; offset: number;
  totals: { count: number; fum?: number; trail?: number; upfront?: number; clawbacks?: number; clawback_count?: number; net?: number };
}
/** The loans behind one card. The database answers for the caller's own books only; a financial year applies to clawbacks alone. */
export const loadDrilldown = (kind: DrillKind, month: string, book: string | null, fy: number | null, page: number, size: number) =>
  rpc<Drilldown>('commission_drilldown', { _kind: kind, _month: month, _books: books(book), _fy: fy, _limit: size, _offset: page * size });
