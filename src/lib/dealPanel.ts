import { supabase } from '@/integrations/supabase/client';
import type { WbRow } from '@/lib/whiteboard';

/** The open deal lives in the page address, so the tab, period, filters and search underneath are never touched. */
export const DEAL_PARAM = 'deal';
export const ROW_PARAM = 'row';
/** The full deal view. */
export const fullDealPath = (leadId: string, sample = false) => `/admin?lead=${leadId}${sample ? '&preview=true' : ''}`;
/** A deal is opened by its deal id (so it stays open when its date moves); a hand-entered settlement by its own id. */
export const panelTarget = (row: Pick<WbRow, 'id' | 'leadId'>): Record<string, string | null> => row.leadId ? { [DEAL_PARAM]: row.leadId, [ROW_PARAM]: null } : { [DEAL_PARAM]: null, [ROW_PARAM]: row.id };
export const panelRow = (rows: WbRow[], params: URLSearchParams): WbRow | null => {
  const deal = params.get(DEAL_PARAM); const row = params.get(ROW_PARAM);
  return (deal ? rows.find(r => r.leadId === deal) : row ? rows.find(r => r.id === row && !r.leadId) : null) ?? null;
};
/** A plain left click opens the panel; a middle, Ctrl, Cmd or Shift click is left to the browser, which opens the full deal in a new tab. */
export const isPlainClick = (event: { button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }) => !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export interface PanelLead { id: string; first_name: string | null; last_name: string | null; opportunity_name: string | null; email: string | null; phone: string | null; loan_amount: number | null; loan_purpose: string | null; application_reference: string | null; estimated_settlement_date: string | null; settled_date: string | null; lodged_date: string | null; approved_date: string | null; co_applicant_contact_id: string | null; co_applicant_contact_id_2: string | null; co_applicant_contact_id_3: string | null }
export interface PanelSplit { id: string; amount: number | null; lender: string | null; security_address: string | null; application_id: string | null; settled: boolean | null; settled_date: string | null }
export interface PanelNote { id: string; content: string | null; created_at: string; author_id: string | null }
export interface PanelTask { id: string; title: string; due_date: string | null; completed: boolean }
export interface PanelDoc { status: string | null; superseded_at: string | null }
export interface DealPanelData { lead: PanelLead | null; splits: PanelSplit[]; notes: PanelNote[]; tasks: PanelTask[]; docs: PanelDoc[]; authors: Record<string, string>; coApplicants: string[] }
export const NOTES_SHOWN = 8;

/** Requested documents by where they stand; replaced (superseded) requests are not counted. */
export function docSummary(docs: PanelDoc[]) {
  const live = docs.filter(d => !d.superseded_at); const n = (status: string) => live.filter(d => d.status === status).length;
  return { total: live.length, approved: n('approved'), uploaded: n('uploaded'), pending: n('pending'), rejected: n('rejected') };
}
const melbourneDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
/** Open tasks soonest first (undated last), each flagged overdue by its Melbourne date, plus how many are done. */
export function taskSummary(tasks: PanelTask[], today: string) {
  const open = tasks.filter(t => !t.completed).map(t => { const day = t.due_date ? melbourneDay(t.due_date) : null; return { ...t, day, overdue: !!day && day < today }; })
    .sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999'));
  return { open, done: tasks.length - open.length, overdue: open.filter(t => t.overdue).length };
}
/** A timeline entry as plain words: tags removed, runs of blank space closed up. */
export const plainNote = (content: string | null) => (content || '').replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
export const noteWhen = (iso: string) => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

const db = supabase as any;
const must = <T,>(result: { data: T | null; error: unknown }) => { if (result.error) throw result.error; return result.data; };
/** Everything the panel shows beyond the Settlements row itself. Reads only, under the signed-in user's own access. */
export async function loadDealPanel(leadId: string): Promise<DealPanelData> {
  const [lead, splits, notes, tasks, docs] = await Promise.all([
    db.from('leads').select('id, first_name, last_name, opportunity_name, email, phone, loan_amount, loan_purpose, application_reference, estimated_settlement_date, settled_date, lodged_date, approved_date, co_applicant_contact_id, co_applicant_contact_id_2, co_applicant_contact_id_3').eq('id', leadId).maybeSingle(),
    db.from('loan_splits').select('id, amount, lender, security_address, application_id, settled, settled_date').eq('lead_id', leadId).order('display_order').order('id').limit(50),
    db.from('notes').select('id, content, created_at, author_id').eq('lead_id', leadId).order('created_at', { ascending: false }).order('id').limit(NOTES_SHOWN),
    db.from('tasks').select('id, title, due_date, completed').eq('lead_id', leadId).order('id').limit(200),
    db.from('document_requests').select('status, superseded_at').eq('lead_id', leadId).is('removed_at', null).order('id').limit(500),
  ]);
  const deal = must<PanelLead>(lead); const noteRows = must<PanelNote[]>(notes) ?? [];
  const authorIds = [...new Set(noteRows.map(n => n.author_id).filter(Boolean) as string[])];
  const coIds = [deal?.co_applicant_contact_id, deal?.co_applicant_contact_id_2, deal?.co_applicant_contact_id_3].filter(Boolean) as string[];
  const [people, contacts] = await Promise.all([
    authorIds.length ? db.from('profiles').select('user_id, full_name').in('user_id', authorIds) : { data: [], error: null },
    coIds.length ? db.from('contacts').select('id, first_name, last_name').in('id', coIds) : { data: [], error: null },
  ]);
  const names = (must<{ id: string; first_name: string | null; last_name: string | null }[]>(contacts) ?? []);
  return {
    lead: deal, splits: must<PanelSplit[]>(splits) ?? [], notes: noteRows, tasks: must<PanelTask[]>(tasks) ?? [], docs: must<PanelDoc[]>(docs) ?? [],
    authors: Object.fromEntries((must<{ user_id: string; full_name: string | null }[]>(people) ?? []).map(p => [p.user_id, p.full_name || ''])),
    coApplicants: coIds.map(id => { const c = names.find(x => x.id === id); return c ? `${c.first_name || ''} ${c.last_name || ''}`.trim() : ''; }).filter(Boolean),
  };
}

/** The quick updates the panel makes beside the deal: an ordinary note and ordinary tasks on that deal, under the signed-in user's own access. */
export const panelWrites = {
  async addNote(leadId: string, content: string, userId: string) {
    const { error } = await db.from('notes').insert({ lead_id: leadId, content, author_id: userId });
    if (error) throw error;
  },
  async addTask(leadId: string, title: string, due: string | null, userId: string) {
    const { error } = await db.from('tasks').insert({ lead_id: leadId, title, due_date: due ? new Date(`${due}T09:00:00`).toISOString() : null, created_by: userId, assigned_to: userId });
    if (error) throw error;
  },
  async completeTask(taskId: string) {
    const { data, error } = await db.from('tasks').update({ completed: true, completed_at: new Date().toISOString() }).eq('id', taskId).eq('completed', false).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('This task could not be completed');
  },
};
