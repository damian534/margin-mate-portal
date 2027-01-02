import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { logAudit } from '@/lib/leadAudit';
import type { DocumentPerson } from '@/lib/documentPeople';
import { MISSING_LABEL, MISSING_ORDER, byPerson, count, incompleteWords, lenderPack, packName, packNote, partWords, type PackDocument, type PackEntry, type PackMissing } from '@/lib/lenderPack';
import { makeLenderPack, readClientFile, readSampleFile, stillApproved } from '@/lib/lenderPackZip';
import { toast } from 'sonner';

const Block = ({ title, n, testId, children }: { title: string; n: number; testId: string; children: ReactNode }) => <section aria-label={title} data-testid={testId} data-count={n} className="space-y-2"><h3 className="text-sm font-semibold">{title} <span className="font-sans font-normal tracking-normal text-muted-foreground tabular-nums">{n || 'None'}</span></h3>{children}</section>;
const Missing = ({ rows }: { rows: PackMissing[] }) => <div className="space-y-3">{byPerson(rows).map(({ person, rows: own }) => <div key={person} data-person={person}><h4 className="text-[13px] font-semibold leading-5">{person}</h4>{MISSING_ORDER.map(status => { const these = own.filter(row => row.status === status);
  return these.length > 0 && <div key={status} className="pt-1"><p className="text-xs text-muted-foreground">{MISSING_LABEL[status]}</p><ul>{these.map((row, i) => <li key={i} data-testid="pack-missing-item" data-document={row.document} data-status={status} className="text-[13px] leading-5"><span className="break-words">{row.document}</span>{(row.lender || row.note) && <span className="text-muted-foreground"> — {[row.lender, row.note].filter(Boolean).join(' · ')}</span>}</li>)}</ul></div>; })}</div>)}</div>;

/**
 * The lender pack, checked before anything is downloaded: what goes in under which name, and what is still missing.
 * Only approved documents are ever in it, and it is only ever saved to this computer.
 */
export function LenderPack({ open, onClose, leadId, sample, people, documents, loading, unread, onRefresh }: { open: boolean; onClose: () => void; leadId: string; sample: boolean; people: DocumentPerson[]; documents: PackDocument[]; loading: boolean; /** The lists could not be read, so the pack would be wrong. */ unread: boolean; /** Reads both lists again. */ onRefresh: () => Promise<void> }) {
  const [without, setWithout] = useState<string[]>([]); const [checking, setChecking] = useState(false); const [making, setMaking] = useState(false); const [problem, setProblem] = useState(''); const [failed, setFailed] = useState<PackEntry[]>([]);
  const refresh = async () => { if (sample) return; setChecking(true); try { await onRefresh(); } finally { setChecking(false); } };
  useEffect(() => { if (!open) return; setWithout([]); setProblem(''); setFailed([]); void refresh(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pack = lenderPack(people, documents, { without }); const wait = loading || checking; const empty = !pack.entries.length && !pack.leftOut.length; const client = people.map(person => person.name).join(' and ') || 'Client';
  const offered = lenderPack(people, documents).entries.filter(entry => entry.check);
  const download = async (skipUnread = false) => {
    setMaking(true); setProblem(''); setFailed([]);
    try {
      if (!sample && !(await stillApproved(pack.entries))) { await refresh(); setProblem('A document changed since you opened this. The list below is now up to date. Check it, then download again.'); return; }
      const { data } = sample ? { data: null } : await supabase.auth.getUser();
      const made = await makeLenderPack({ people, documents, without, client, by: sample ? 'Sample Broker' : data?.user?.user_metadata?.full_name || data?.user?.email, read: sample ? readSampleFile : readClientFile, skipUnread });
      if ('failed' in made) { setFailed(made.failed); return; }
      const url = URL.createObjectURL(made.blob); const a = document.createElement('a'); a.href = url; a.download = packName(people); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await logAudit(leadId, packNote(made.pack, made.unread), { isPreview: sample });
      toast.success(`Lender pack downloaded: ${count(made.pack.entries.length, 'file')} and a checklist`, { description: sample ? 'Sample — made-up files, and nothing was recorded or sent.' : 'Noted on the deal. Nothing was sent.' }); onClose();
    } catch (error) { setProblem((error as Error).message || 'The pack could not be made. Nothing was downloaded.'); } finally { setMaking(false); }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next && !making) onClose(); }}><DialogContent className="ff-paper flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" data-testid="lender-pack" data-state-ready={!wait}>
    <DialogHeader className="space-y-1 border-b border-border px-5 py-4 text-left"><DialogTitle>Lender pack</DialogTitle><DialogDescription>Approved documents only, named and in order. Check the list, then download it to this computer. Nothing is sent to anyone.</DialogDescription></DialogHeader>
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
      {wait ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Checking what’s approved…</p>
        : unread ? <p role="alert" className="text-sm text-destructive">The documents could not be read, so a pack can’t be made. Close this and try again.</p> : <>
        {problem && <p role="alert" className="text-sm font-medium text-destructive" data-testid="pack-problem">{problem}</p>}
        {failed.length > 0 && <div role="alert" className="space-y-2 text-sm" data-testid="pack-unread"><p className="font-medium text-destructive">Nothing was downloaded. {count(failed.length, 'file')} could not be read:</p><ul className="list-disc pl-5">{failed.map(entry => <li key={entry.file.id}>{entry.person}: {entry.document} ({entry.file.name})</li>)}</ul>{failed.length < pack.entries.length && <Button size="sm" variant="outline" disabled={making} onClick={() => void download(true)}>Download without {failed.length === 1 ? 'it' : 'them'}</Button>}</div>}
        {empty ? <div className="rounded-xl bg-muted/70 px-4 py-5 text-sm leading-6" data-testid="pack-empty"><p className="font-semibold">No approved files yet, so there’s nothing to download.</p><p className="text-muted-foreground">Approve a document in Documents or MIR and it will appear here.</p></div>
          : pack.incomplete ? <div className="flex gap-3 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm leading-6" data-testid="pack-incomplete"><AlertTriangle className="mt-1 h-4 w-4 shrink-0 text-warning" aria-hidden /><div><p className="font-semibold">This pack is incomplete</p><p>{incompleteWords(pack)}. You can still download it.</p></div></div>
            : <div className="flex gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm leading-6" data-testid="pack-complete"><CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-success" aria-hidden /><p className="font-semibold">Every requested document is approved and included.</p></div>}
        {!empty && <Block title="Included" n={pack.entries.length} testId="pack-included"><div className="space-y-4">{byPerson(pack.entries).map(({ person, rows }) => <div key={person} data-person={person}><h4 className="text-[13px] font-semibold leading-5">{person}</h4>{[...new Set(rows.map(row => row.group))].map(group => <div key={group} className="pt-1"><p className="text-xs text-muted-foreground">{group}</p><ul>{rows.filter(row => row.group === group).map(row => <li key={row.file.id} data-testid="pack-file" data-file={row.fileName} className="flex items-start gap-2 py-1"><FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><div className="min-w-0 text-[13px] leading-5"><p className="font-medium [overflow-wrap:anywhere]">{row.fileName}</p><p className="text-muted-foreground">{row.document}{partWords(row)}{row.mir && <span data-testid="pack-mir"> · {row.mir}</span>}</p>{row.alsoFor.map(also => <p key={also} className="text-muted-foreground">Also sent for {also}</p>)}</div></li>)}</ul></div>)}</div>)}</div></Block>}
        {offered.length > 0 && <section aria-label="Check these files" data-testid="pack-check" className="space-y-1.5 rounded-xl border border-border px-4 py-3"><h3 className="text-sm font-semibold">Sent at different times</h3><p className="text-[13px] leading-5 text-muted-foreground">These approved documents hold more than one file. Untick any that shouldn’t go to the lender.</p>{offered.map(entry => <label key={entry.file.id} className="flex cursor-pointer items-start gap-2.5 py-1 text-[13px] leading-5"><Checkbox className="mt-px h-[18px] w-[18px]" checked={!without.includes(entry.file.id)} disabled={making} onCheckedChange={on => setWithout(now => on === true ? now.filter(id => id !== entry.file.id) : [...now, entry.file.id])} aria-label={`Include ${entry.file.name}`} /><span className="min-w-0 [overflow-wrap:anywhere]">{entry.person}: {entry.document}, {entry.file.name}{entry.file.uploadedAt ? `, ${new Date(entry.file.uploadedAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</span></label>)}</section>}
        {pack.older.length > 0 && <p className="text-[13px] leading-5 text-muted-foreground" data-testid="pack-older">Older rejected copies left out: {pack.older.map(row => `${row.document} (${row.person}, ${row.count})`).join('; ')}.</p>}
        <Block title="Missing" n={pack.missing.length} testId="pack-missing"><Missing rows={pack.missing} /></Block>
        {pack.mirMissing.length > 0 && <Block title="Lender requests (MIR) outstanding" n={pack.mirMissing.length} testId="pack-mir-missing"><Missing rows={pack.mirMissing} /></Block>}
        {pack.noFile.length > 0 && <Block title="Approved, but no file in Connect" n={pack.noFile.length} testId="pack-no-file"><ul className="text-[13px] leading-5">{pack.noFile.map((row, i) => <li key={i}>{row.person}: {row.document}{row.mir && ` · ${row.mir}`}</li>)}</ul><p className="text-[13px] leading-5 text-muted-foreground">Add these yourself if the lender needs them.</p></Block>}
        {pack.notNeeded.length > 0 && <Block title="Not needed" n={pack.notNeeded.length} testId="pack-not-needed"><ul className="text-[13px] leading-5">{pack.notNeeded.map((row, i) => <li key={i}>{row.person}: {row.document}<span className="text-muted-foreground"> — {row.reason || 'no reason saved'}</span></li>)}</ul></Block>}
      </>}
    </div>
    <DialogFooter className="gap-2 border-t border-border px-5 py-3 sm:items-center">{!empty && !wait && !unread && <p className="mr-auto text-xs leading-4 text-muted-foreground">The ZIP also holds this checklist. Take it out before sending the pack on.</p>}<Button variant="ghost" disabled={making} onClick={onClose}>{empty ? 'Close' : 'Cancel'}</Button>
      {!empty && <Button disabled={wait || unread || making || !pack.entries.length} data-testid="pack-download" onClick={() => void download()}>{making ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{making ? 'Making the pack…' : `Download ${pack.incomplete ? 'incomplete ' : ''}pack (${count(pack.entries.length, 'file')})`}</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}
