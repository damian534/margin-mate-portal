// Pure rules behind the MIR tab: a lender's requests for more information, one card per request, kept apart from client documents.
import { sectionOf, statusFromRequest } from './brokerDocuments';

/** One saved lender request. `due_date` is a Melbourne calendar date (YYYY-MM-DD), or null when the lender gave none. */
export type MirRequestRow = { id: string; lender: string | null; message: string | null; requested_at: string; due_date?: string | null };
type MirDocument = { id: string; status: string; requested_at: string | null; mir_batch_id?: string | null; mir_requested_at?: string | null };
export type MirStatus = { key: 'rejected' | 'awaiting_check' | 'still_to_upload' | 'approved'; label: string };
export type MirBatch<T> = { id: string; /** False for older documents saved without their request, which cannot be resent as one. */ saved: boolean; lender: string | null; message: string | null; requestedAt: string | null; dueDate: string | null; documents: T[]; supplied: number; approved: number; status: MirStatus };

/** Where the whole request stands: what needs someone first decides the words. */
export function mirStatus(documents: { status: string; requested_at: string | null }[]): MirStatus {
  const sections = documents.map(doc => sectionOf(statusFromRequest(doc))); const count = (key: MirStatus['key']) => sections.filter(section => section === key).length;
  if (count('rejected')) return { key: 'rejected', label: `${count('rejected')} rejected` };
  if (count('awaiting_check')) return { key: 'awaiting_check', label: `${count('awaiting_check')} awaiting check` };
  return count('still_to_upload') ? { key: 'still_to_upload', label: 'Waiting on client' } : { key: 'approved', label: 'All approved' };
}
export type MirSort = 'due' | 'newest';
/** Soonest due first, and those with no date last. Otherwise, and between equals, newest first. */
export function sortMir<T extends { dueDate: string | null; requestedAt: string | null }>(batches: T[], sort: MirSort): T[] {
  const newest = (a: T, b: T) => (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '');
  return [...batches].sort((a, b) => sort === 'newest' || a.dueDate === b.dueDate ? newest(a, b) : !a.dueDate ? 1 : !b.dueDate ? -1 : a.dueDate.localeCompare(b.dueDate));
}
/** The lender requests on a deal, newest first, each with its own documents. */
export function mirBatches<T extends MirDocument>(documents: T[], requests: MirRequestRow[]): MirBatch<T>[] {
  const groups = new Map<string, T[]>();
  for (const doc of documents) { const id = doc.mir_batch_id ?? ''; groups.set(id, [...(groups.get(id) ?? []), doc]); }
  return [...groups].map(([id, docs]) => {
    const request = requests.find(row => row.id === id); const sent = docs.map(doc => doc.mir_requested_at || doc.requested_at || '').sort().at(-1);
    return { id: id || 'no-request', saved: !!id, lender: request?.lender?.trim() || null, message: request?.message?.trim() || null, requestedAt: sent || request?.requested_at || null, dueDate: request?.due_date?.slice(0, 10) ?? null, documents: docs,
      supplied: docs.filter(doc => doc.status === 'uploaded' || doc.status === 'approved').length, approved: docs.filter(doc => doc.status === 'approved').length, status: mirStatus(docs) };
  }).sort((a, b) => (b.requestedAt ?? '').localeCompare(a.requestedAt ?? ''));
}
