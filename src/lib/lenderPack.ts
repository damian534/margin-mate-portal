// Pure rules behind the lender pack: which files go in, what each is called, what is still missing, and the checklist's words.
// Only approved documents are ever in it. The window, the ZIP and the checklist inside it all read the one result below.
import { awaitingRequest, groupedChecklist } from '../../supabase/functions/_shared/factFindDocuments';
import { portalSection } from '../../supabase/functions/_shared/personDocuments';
import { PORTAL_SECTIONS, statusFromRequest, statusFromState, type BrokerStatus, type Waiver } from './brokerDocuments';
import { documentOwner, type DocumentPerson } from './documentPeople';
import { applicantDocuments, type FactFindRow } from './factFindBroker';

export type PackFile = { id: string; name: string; path?: string | null; size?: number | null; uploadedAt?: string | null };
export type PackMir = { lender: string | null; requestedAt: string | null; due: string | null };
/** One document on someone's list, whatever state it is in. */
export type PackDocument = { id: string; /** Its saved row, read again just before the download. */ requestId?: string; owner: string; name: string; group: string; status: BrokerStatus; files: PackFile[]; /** Files up to here were rejected, then replaced. */ replacedBefore?: string | null; reason?: string | null; waiver?: Waiver | null; mir?: PackMir | null };
/** A document on the deal's own list or a lender's request, as the documents panel holds it. */
export type PackRow = { id: string; name: string; description?: string | null; section?: string | null; status: string; requested_at: string | null; applicant_id: string | null; rejection_reason?: string | null; waiver?: Waiver | null; rejected_copies_before?: string | null; files: { id: string; file_name: string; file_path?: string | null; file_size?: number | null; uploaded_at?: string | null }[]; mir?: PackMir | null };

const files = (rows: PackRow['files']): PackFile[] => rows.map(file => ({ id: file.id, name: file.file_name, path: file.file_path, size: file.file_size, uploadedAt: file.uploaded_at }));
/** Everything asked for on the deal, from the fact find, the deal's own list and the lender, each under its person. */
export function packDocuments({ find, people, rows, needed }: { find: FactFindRow | null; people: DocumentPerson[]; rows: PackRow[]; /** Deal documents the client still owes; any other with nothing in it is asked for elsewhere. */ needed: string[] }): PackDocument[] {
  const asked = people.flatMap(person => {
    const { applicant } = person; const lines = applicant ? applicantDocuments(applicant, find?.doc_purpose)?.lines ?? [] : []; if (!applicant) return [];
    const nothingAsked = awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request });
    return groupedChecklist(lines.map(line => line.item)).flatMap(group => group.items.flatMap((item): PackDocument[] => {
      const line = lines.find(one => one.item.key === item.key)!; const status = statusFromState(line.state); const row = applicant.document_requests?.find(one => one.fact_find_item === item.key && !one.removed_at && !one.superseded_at);
      // Nobody is waiting for one that is only asked for if it applies, or for anything before a request is made.
      if (status === 'not_uploaded' && (item.optional || nothingAsked)) return [];
      return [{ id: `${applicant.id}:${item.key}`, requestId: row?.id, owner: person.key, name: item.name, group: group.title, status, files: files(line.files), replacedBefore: row?.rejected_copies_before, reason: line.reason, waiver: applicant.doc_waived?.[item.key] as Waiver | undefined }];
    }));
  });
  return [...asked, ...rows.flatMap((row): PackDocument[] => { const status = statusFromRequest(row); if (!row.mir && (status === 'not_uploaded' || status === 'not_sent') && !needed.includes(row.id)) return [];
    return [{ id: row.id, requestId: row.id, owner: documentOwner(people, row.applicant_id), name: row.name, group: portalSection(row), status, files: files(row.files), replacedBefore: row.rejected_copies_before, reason: row.rejection_reason, waiver: row.waiver, mir: row.mir }]; })];
}

export const MIR_GROUP = 'Lender requests (MIR)';
const ORDER = [...PORTAL_SECTIONS.slice(0, 4), 'Property', ...PORTAL_SECTIONS.slice(4)];
const rank = (group: string) => { const at = ORDER.findIndex(title => title.toLowerCase() === group.toLowerCase()); return at < 0 ? ORDER.indexOf('Additional') : at; };
const time = (iso?: string | null) => (iso ? Date.parse(iso) || 0 : 0);
/** The files the approval covers: once a rejected copy has been replaced, only what came after the rejection. */
export function approvedFiles(doc: Pick<PackDocument, 'files' | 'replacedBefore'>) {
  const all = [...doc.files].sort((a, b) => time(a.uploadedAt) - time(b.uploadedAt)); const kept = doc.replacedBefore ? all.filter(file => time(file.uploadedAt) > time(doc.replacedBefore)) : all;
  return kept.length ? { kept, older: all.filter(file => !kept.includes(file)) } : { kept: all, older: [] };
}
/** Sent more than a few minutes apart with no rejection on record: worth a look, as an older rejection was not recorded per file. */
const spread = (list: PackFile[]) => list.length > 1 && time(list.at(-1)!.uploadedAt) - time(list[0].uploadedAt) > 600_000;

/** Plain letters, numbers and underscores, so the name works on any computer and any lender's site. */
export const safePart = (text: string, max = 60) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max).replace(/_+$/, '');
const extension = (file: PackFile) => [file.name, file.path ?? ''].map(text => /\.[A-Za-z0-9]{1,8}$/.exec(text)?.[0]).find(Boolean) ?? '';
/** First names, or whole names when two people share one. */
function shortNames(people: DocumentPerson[]) {
  const first = (name: string) => safePart(name.trim().split(/\s+/)[0] ?? ''); const all = people.map(person => first(person.name).toLowerCase());
  return new Map(people.map((person, i) => [person.key, (all.filter(name => name === all[i]).length > 1 ? safePart(person.name, 40) : first(person.name)) || `Applicant_${i + 1}`]));
}
const mirWords = (mir: PackMir) => `MIR — ${mir.lender ?? 'lender not recorded'}${mir.requestedAt ? `, asked ${packDay(mir.requestedAt)}` : ''}`;
export const packDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00+10:00` : iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Melbourne' });
/** The same file sent for a document and for the lender goes in once. File contents decide when they are known. */
function sameFile(a: PackFile, b: PackFile, prints?: Map<string, string>) {
  if (a.path && a.path === b.path) return true;
  const one = prints?.get(a.id); const two = prints?.get(b.id); if (one && two) return one === two;
  return !prints && !!a.size && a.size === b.size && a.name === b.name;
}

export type PackEntry = { fileName: string; person: string; owner: string; group: string; document: string; documentId: string; requestId?: string; file: PackFile; part: number; parts: number; /** The lender request it answers. */ mir: string | null; /** Lender requests the same file was also sent for. */ alsoFor: string[]; /** Its files came at different times; staff can leave one out. */ check: boolean };
export type PackMissing = { person: string; document: string; status: 'rejected' | 'still_to_upload' | 'awaiting_check'; note: string; lender: string | null };
export type Pack = { entries: PackEntry[]; /** Left out by hand in the window. */ leftOut: { person: string; document: string; file: PackFile }[]; missing: PackMissing[]; mirMissing: PackMissing[]; /** Approved without a file here, so it cannot be in the pack. */ noFile: { person: string; document: string; mir: string | null }[]; notNeeded: { person: string; document: string; reason: string }[]; older: { person: string; document: string; count: number }[]; incomplete: boolean };

export function lenderPack(people: DocumentPerson[], documents: PackDocument[], options: { without?: string[]; /** What is inside each file, once read. */ prints?: Map<string, string> } = {}): Pack {
  const short = shortNames(people); const pack: Pack = { entries: [], leftOut: [], missing: [], mirMissing: [], noFile: [], notNeeded: [], older: [], incomplete: false };
  for (const person of people) {
    const own = documents.filter(doc => doc.owner === person.key); const name = person.name;
    const ordered = [...own.filter(doc => !doc.mir).sort((a, b) => rank(a.group) - rank(b.group)), ...own.filter(doc => doc.mir).sort((a, b) => time(a.mir!.requestedAt) - time(b.mir!.requestedAt))];
    const mine: PackEntry[] = [];
    for (const doc of ordered) {
      const mir = doc.mir ? mirWords(doc.mir) : null; const { status } = doc;
      if (status === 'waived') { pack.notNeeded.push({ person: name, document: doc.name, reason: doc.waiver?.reason ?? '' }); continue; }
      if (status !== 'checked') {
        const notes = [status === 'reupload' ? doc.reason : status === 'not_sent' ? 'not requested from the client yet' : '', doc.mir?.due ? `due ${packDay(doc.mir.due)}` : ''].filter(Boolean).join(' · ');
        (doc.mir ? pack.mirMissing : pack.missing).push({ person: name, document: doc.name, status: status === 'reupload' ? 'rejected' : status === 'awaiting_check' ? 'awaiting_check' : 'still_to_upload', note: notes, lender: doc.mir ? mir : null }); continue;
      }
      const { kept, older } = approvedFiles(doc);
      if (!kept.length) { pack.noFile.push({ person: name, document: doc.name, mir }); continue; }
      if (older.length) pack.older.push({ person: name, document: doc.name, count: older.length });
      const check = spread(kept); const going = kept.filter(file => !options.without?.includes(file.id)); pack.leftOut.push(...kept.filter(file => !going.includes(file)).map(file => ({ person: name, document: doc.name, file })));
      const added = going.filter(file => { const twin = doc.mir && mine.find(entry => entry.documentId !== doc.id && sameFile(entry.file, file, options.prints)); if (twin && mir) twin.alsoFor.push(`${doc.name} (${mir})`); return !twin; });
      mine.push(...added.map((file, i) => ({ fileName: '', person: name, owner: person.key, group: doc.mir ? MIR_GROUP : doc.group, document: doc.name, documentId: doc.id, requestId: doc.requestId, file, part: i + 1, parts: added.length, mir, alsoFor: [], check })));
    }
    pack.entries.push(...mine);
  }
  const width = Math.max(2, String(pack.entries.length).length); const lenderOf = new Map(documents.filter(doc => doc.mir).map(doc => [doc.id, doc.mir!.lender]));
  pack.entries.forEach((entry, i) => { entry.fileName = [String(i + 1).padStart(width, '0'), short.get(entry.owner), ...(entry.mir ? ['MIR', safePart(lenderOf.get(entry.documentId) ?? '', 30)] : []), safePart(entry.document) || 'Document', entry.parts > 1 ? `${entry.part}of${entry.parts}` : ''].filter(Boolean).join('_') + extension(entry.file); });
  pack.incomplete = pack.missing.length + pack.mirMissing.length + pack.noFile.length > 0;
  return pack;
}

/** The date in Melbourne, for the ZIP's name. */
const stamp = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const packName = (people: DocumentPerson[], now = new Date()) => `${safePart((people.find(person => person.primary) ?? people[0])?.name ?? '', 60) || 'Client'}_lender_pack_${stamp(now)}.zip`;
export const CHECKLIST_NAME = '00_Checklist.txt';
export const MISSING_LABEL: Record<PackMissing['status'], string> = { rejected: 'Rejected, needs a better copy', still_to_upload: 'Still to upload', awaiting_check: 'Uploaded, awaiting our check' };
export const MISSING_ORDER: PackMissing['status'][] = ['rejected', 'still_to_upload', 'awaiting_check'];
/** Rows under each person, in the order the page lists them. */
export const byPerson = <T extends { person: string }>(rows: T[]) => [...new Set(rows.map(row => row.person))].map(person => ({ person, rows: rows.filter(row => row.person === person) }));
export const count = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const incompleteWords = (pack: Pack) => [pack.missing.length ? `${count(pack.missing.length, 'requested document')} not approved yet` : '', pack.mirMissing.length ? `${count(pack.mirMissing.length, 'lender request item')} outstanding` : '', pack.noFile.length ? `${count(pack.noFile.length, 'approved document')} with no file in Connect` : ''].filter(Boolean).join(', ');
export const partWords = (entry: PackEntry) => entry.parts > 1 ? ` (file ${entry.part} of ${entry.parts})` : '';

/** The checklist saved in the ZIP: the same lists as the window. */
export function checklistText(pack: Pack, { client, now = new Date(), by, unread = [] }: { client: string; now?: Date; by?: string | null; /** Files that could not be read and were left out. */ unread?: string[] }) {
  const lines: string[] = ['LENDER PACK CHECKLIST', client, `Made ${now.toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short' })} (Melbourne)${by ? ` by ${by}` : ''}`, 'For your team. It lists reasons and gaps, so take this file out before sending the pack on.', ''];
  lines.push(pack.incomplete || unread.length ? `INCOMPLETE: ${[incompleteWords(pack), unread.length ? `${count(unread.length, 'file')} could not be read` : ''].filter(Boolean).join(', ')}.` : 'COMPLETE: every requested document is approved and included.', '');
  const section = (title: string, rows: string[]) => { lines.push(title, '-'.repeat(title.length), ...(rows.length ? rows : ['None']), ''); };
  section(`INCLUDED (${count(pack.entries.length, 'approved file')})`, byPerson(pack.entries).flatMap(({ person, rows }) => [person, ...[...new Set(rows.map(row => row.group))].flatMap(group => [`  ${group}`, ...rows.filter(row => row.group === group).flatMap(row => [`    [x] ${row.fileName}`, `        ${row.document}${partWords(row)}${row.mir ? ` | ${row.mir}` : ''}`, ...row.alsoFor.map(also => `        Also sent for: ${also}`)])])]));
  const missing = (rows: PackMissing[]) => byPerson(rows).flatMap(({ person, rows: own }) => [person, ...MISSING_ORDER.flatMap(status => { const these = own.filter(row => row.status === status); return these.length ? [`  ${MISSING_LABEL[status]}`, ...these.map(row => `    [ ] ${row.document}${row.lender ? ` | ${row.lender}` : ''}${row.note ? ` | ${row.note}` : ''}`)] : []; })]);
  section(`MISSING: REQUESTED BUT NOT APPROVED (${pack.missing.length})`, missing(pack.missing));
  section(`LENDER REQUESTS (MIR) OUTSTANDING (${pack.mirMissing.length})`, missing(pack.mirMissing));
  if (pack.noFile.length) section(`APPROVED, BUT NO FILE IN CONNECT (${pack.noFile.length})`, pack.noFile.map(row => `  ${row.person}: ${row.document}${row.mir ? ` | ${row.mir}` : ''}`));
  if (unread.length) section(`COULD NOT BE READ, LEFT OUT (${unread.length})`, unread.map(row => `  ${row}`));
  if (pack.leftOut.length) section(`LEFT OUT BY STAFF (${pack.leftOut.length})`, pack.leftOut.map(row => `  ${row.person}: ${row.document} | ${row.file.name}`));
  if (pack.older.length) section('OLDER REJECTED COPIES LEFT OUT', pack.older.map(row => `  ${row.person}: ${row.document} | ${count(row.count, 'older copy', 'older copies')}`));
  section(`NOT NEEDED (WAIVED) (${pack.notNeeded.length})`, pack.notNeeded.map(row => `  ${row.person}: ${row.document} | ${row.reason || 'no reason saved'}`));
  return lines.join('\r\n');
}
/** What the deal's timeline says; the note itself carries who and when. */
export const packNote = (pack: Pack, unread = 0) => `📄 Lender pack downloaded: ${count(pack.entries.length, 'approved file')} (${byPerson(pack.entries).map(({ person, rows }) => `${person} ${rows.length}`).join(', ')}). ${pack.incomplete ? `Incomplete: ${incompleteWords(pack)}.` : 'Nothing outstanding.'}${unread ? ` ${count(unread, 'approved file')} could not be read and ${unread === 1 ? 'was' : 'were'} left out.` : ''} Nothing was sent by Connect.`;
