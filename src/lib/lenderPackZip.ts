// Makes the lender pack's ZIP in the browser, with the signed-in person's own access to each file: the same access that opens it.
import { supabase } from '@/integrations/supabase/client';
import { CHECKLIST_NAME, checklistText, lenderPack, type Pack, type PackDocument, type PackEntry, type PackFile } from './lenderPack';
import type { DocumentPerson } from './documentPeople';

export async function readClientFile(file: PackFile): Promise<Blob> {
  if (!file.path) throw new Error('No file');
  const { data, error } = await supabase.storage.from('client-documents').download(file.path);
  if (error || !data?.size) throw new Error('Could not read this file');
  return data;
}
/** Sample mode holds no client files: one picked on screen is itself, a made-up one is a labelled page. */
export async function readSampleFile(file: PackFile): Promise<Blob> {
  if (file.path?.startsWith('blob:')) return (await fetch(file.path)).blob();
  const { jsPDF } = await import('jspdf'); const page = new jsPDF(); page.text(['Sample document', file.name, 'Made up for testing. No client file is behind this.'], 20, 30);
  return page.output('blob');
}
/** True when everything about to go in is still approved and still on the list. */
export async function stillApproved(entries: PackEntry[]): Promise<boolean> {
  const ids = [...new Set(entries.map(entry => entry.requestId).filter((id): id is string => !!id))];
  const { data, error } = await supabase.from('document_requests').select('id,status,removed_at,superseded_at').in('id', ids);
  if (error) throw new Error('Could not check these documents. Nothing was downloaded. Please try again.');
  return ids.length > 0 && ids.every(id => data?.some(row => row.id === id && row.status === 'approved' && !row.removed_at && !row.superseded_at));
}
const print = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), byte => byte.toString(16).padStart(2, '0')).join('');

export type PackResult = { blob: Blob; pack: Pack; /** Left out because they could not be read. */ unread: number } | { failed: PackEntry[] };
/** Reads every file first. If any cannot be read, nothing is made unless `skipUnread` says to go on without it. */
export async function makeLenderPack({ people, documents, without, client, by, read, skipUnread = false, now = new Date() }: { people: DocumentPerson[]; documents: PackDocument[]; without: string[]; client: string; by?: string | null; read: (file: PackFile) => Promise<Blob>; skipUnread?: boolean; now?: Date }): Promise<PackResult> {
  // Everything approved is read, a likely repeat included, so the contents decide whether it really is one.
  const first = lenderPack(people, documents, { without, prints: new Map() }); const blobs = new Map<string, Blob>(); const prints = new Map<string, string>(); const failed: PackEntry[] = [];
  for (const entry of first.entries) { try { const blob = await read(entry.file); blobs.set(entry.file.id, blob); prints.set(entry.file.id, await print(blob)); } catch { failed.push(entry); } }
  if (failed.length && (!skipUnread || failed.length === first.entries.length)) return { failed };
  const unread = new Set(failed.map(entry => entry.file.id)); const pack = lenderPack(people, documents, { without: [...without, ...unread], prints }); pack.leftOut = pack.leftOut.filter(row => !unread.has(row.file.id));
  const { default: JSZip } = await import('jszip'); const zip = new JSZip();
  zip.file(CHECKLIST_NAME, `\uFEFF${checklistText(pack, { client, by, now, unread: failed.map(entry => `${entry.person}: ${entry.document} | ${entry.file.name}`) })}`);
  for (const entry of pack.entries) zip.file(entry.fileName, await blobs.get(entry.file.id)!.arrayBuffer());
  return { blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' }), pack, unread: failed.length };
}
