// What one applicant's document email says, and which of it they have not been told yet. Dependency-free: the send function
// builds the real email from this and sample mode previews with it, so a preview and a send cannot list different things.
import { BANKSTATEMENTS_RECEIVED, PHOTO_ID, checklistFor, customSection, itemComplete, requestKey, type DocRequest, type DocUpload } from './factFindDocuments.ts';
import { sameAddress } from './documentRecipients.ts';
import { melbourneParts } from './melbourneTime.ts';

/** Saved on fact_find_applicants.doc_updates by item key. No `sent_at` means it has not been emailed yet. */
export type UpdateEntry = { at: string; sent_at?: string | null; by?: string | null; reupload?: boolean };
export type UpdateEntries = Record<string, UpdateEntry>;
type Row = { fact_find_item?: string | null; status?: string | null; rejection_reason?: string | null; file_name?: string | null; removed_at?: string | null; document_request_files?: { id: string }[] | null };
export type UpdatePerson = { signed_at?: string | null; doc_id_type?: string | null; doc_mode?: string | null; doc_request?: DocRequest | null; doc_waived?: unknown; doc_updates?: unknown; answers?: unknown; document_requests?: Row[] | null };
export type UpdateLine = { /** Checklist item. */ key: string; name: string; /** The bullet in the email. */ label: string; kind: 'outstanding' | 'reupload'; /** Not emailed to them yet. */ pending: boolean; /** The saved entry behind it, if any. */ entry: string | null };
export type DocumentUpdates = { /** Every bullet, in checklist order. */ lines: UpdateLine[]; /** Declined, but nobody has chosen to ask for it again yet. */ held: { key: string; name: string; reason: string }[]; declined: number; added: number; entries: UpdateEntries };

export const PHOTO_ID_LABEL = 'Photo ID — driver licence (front and back) or passport';
/** How a document that was sent back reads in an email. */
export const sentBackLabel = (name: string, reason?: string | null) => `${plainLine(name)} — needs re-upload${plainLine(reason) ? `: ${plainLine(reason)}` : ''}`;
/** The same sent-back line in the kinder words of a “what’s outstanding” email, where a heading already says it needs a better copy. */
export const fixLabel = (label: string) => label.replace(/ — needs re-upload(: )?/, (_all, reason) => reason ? ' — what to fix: ' : ' — please send a clearer, complete copy');
/** One line, and never a placeholder the email would fill in. */
export const plainLine = (text?: string | null) => (text ?? '').replace(/\{\{|\}\}/g, '').replace(/\s+/g, ' ').trim();
/** How an extra document reads in an email: its section, unless that is Additional, and its note. */
export const extraLabel = (doc: { name: string; section: string; note?: string | null }) => `${doc.name}${doc.section === 'Additional' ? '' : ` (${doc.section})`}${doc.note ? ` — ${doc.note}` : ''}`;

/** Waiting to be emailed already, so asking again would only repeat it. */
export const isAsked = (entry?: UpdateEntry | null) => !!entry && !entry.sent_at;
/**
 * Only what this applicant still has to do: never anything received, Checked OK, waived or removed. A declined document is
 * listed with its reason once staff have chosen to ask for it again; until then it is `held` and shown to staff only.
 */
export function documentUpdates(person: UpdatePerson, purpose?: string | null, askDeclined = false): DocumentUpdates {
  const entries = { ...(person.doc_updates && typeof person.doc_updates === 'object' ? person.doc_updates : {}) } as UpdateEntries;
  // Previewing a selection: reads as it will once every rejected document has been asked for again. Saves nothing.
  if (askDeclined) for (const row of person.document_requests ?? []) if (row.fact_find_item && row.status === 'rejected' && !row.removed_at && !isAsked(entries[row.fact_find_item])) entries[row.fact_find_item] = { at: new Date().toISOString(), reupload: true };
  const uploads = (person.document_requests ?? []).filter(row => !row.removed_at).map(row => ({ item: row.fact_find_item ?? null, status: row.status, rejection_reason: row.rejection_reason, external: row.file_name === BANKSTATEMENTS_RECEIVED, files: row.document_request_files ?? [] })) as DocUpload[];
  const waived = (person.doc_waived ?? {}) as Record<string, unknown>;
  const items = (checklistFor({ purpose, idType: person.doc_id_type, answers: person.answers as never, mode: person.signed_at ? person.doc_mode : 'manual', request: person.doc_request, uploads }) ?? [])
    .filter(item => !item.optional && !(item.key in waived) && !itemComplete(item.key, uploads));
  const lines: UpdateLine[] = []; const held: DocumentUpdates['held'] = [];
  const sentBack = (key: string) => uploads.find(upload => upload.item === key && upload.status === 'rejected');
  const photos = items.filter(item => requestKey(item) === PHOTO_ID); const allPhotos = photos.length !== 1 || photos[0].key !== 'licence_back' && photos[0].key !== 'licence_front';
  for (const item of items) {
    const back = sentBack(item.key);
    if (back) {
      const reason = plainLine(back.rejection_reason); const name = plainLine(item.name); const entry = entries[item.key];
      if (entry) lines.push({ key: item.key, name, label: sentBackLabel(name, reason), kind: 'reupload', pending: !entry.sent_at, entry: item.key });
      else held.push({ key: item.key, name, reason });
      continue;
    }
    const key = requestKey(item); const entry = entries[key]; const custom = (person.doc_request?.custom ?? []).find(doc => doc.key === item.key);
    // The photo ID is asked for once, as in a first request, unless part of it is already in or was sent back.
    const whole = key === PHOTO_ID && allPhotos && !photos.some(photo => sentBack(photo.key));
    if (whole && lines.some(line => line.entry === PHOTO_ID || line.name === PHOTO_ID_LABEL)) continue;
    const name = whole ? PHOTO_ID_LABEL : plainLine(item.name);
    lines.push({ key: item.key, name, label: custom ? plainLine(extraLabel({ name, section: customSection(custom), note: custom.note })) : name, kind: 'outstanding', pending: !!entry && !entry.sent_at, entry: entry ? key : null });
  }
  const pending = lines.filter(line => line.pending);
  return { lines, held, entries, declined: pending.filter(line => line.kind === 'reupload').length, added: new Set(pending.filter(line => line.kind === 'outstanding').map(line => line.entry)).size };
}
/** Only the documents staff ticked. Null when one of them is no longer something this applicant has to send. */
export function selectUpdates(updates: DocumentUpdates, keys: string[]): DocumentUpdates | null {
  const lines = updates.lines.filter(line => keys.includes(line.key)); return lines.length === new Set(keys).size ? { ...updates, lines } : null;
}
export const hasUpdates = (updates: Pick<DocumentUpdates, 'declined' | 'added'>) => updates.declined + updates.added > 0;
/** "2 rejected, 1 new document — not sent yet". Empty when there is nothing to tell them. */
export function updatesSummary({ declined, added }: Pick<DocumentUpdates, 'declined' | 'added'>) {
  const parts = [declined ? `${declined} rejected` : '', added ? `${added} new document${added === 1 ? '' : 's'}` : ''].filter(Boolean);
  return parts.length ? `${parts.join(', ')} — not sent yet` : '';
}
/** The saved entries an email carried: those whose document is named in it. Anything added meanwhile stays pending. */
export function carriedEntries(updates: DocumentUpdates, body: string): Record<string, string> {
  return Object.fromEntries(updates.lines.filter(line => line.pending && line.entry && body.includes(line.name)).map(line => [line.entry!, updates.entries[line.entry!].at]));
}

// ── One email a day ──────────────────────────────────────────────────────────────────────────────────────────────
type Sent = { at?: string; kind?: string; to?: string; link_id?: string | null };
type Linked = { id: string; fact_find_links?: { id: string }[] | null };
const day = (date: Date) => { const p = melbourneParts(date); return `${p.y}-${p.m}-${p.d}`; };
/** True when staff emailed this applicant their documents today (Melbourne), so that day's automatic reminder is left out. */
export function emailedToday(find: { email_history?: Sent[] | null; fact_find_applicants?: Linked[] | null }, person: { applicantId: string; to: string | null }, now: Date) {
  const owner = (link?: string | null) => link ? (find.fact_find_applicants ?? []).find(row => (row.fact_find_links ?? []).some(one => one.id === link))?.id : undefined;
  return (find.email_history ?? []).some(entry => {
    if (entry?.kind !== 'document_request' || !entry.at || day(new Date(entry.at)) !== day(now)) return false;
    // The link says whose email it was, even when a couple shares one address.
    const whose = owner(entry.link_id); return whose ? whose === person.applicantId : sameAddress(entry.to, person.to);
  });
}
