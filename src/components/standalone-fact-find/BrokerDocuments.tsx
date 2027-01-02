import { useState, type ReactNode } from 'react';
import { Ban, FilePlus2, Inbox, RotateCcw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from '@/lib/factFindApi';
import { applicantDocuments, type DocLine, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { applyDocRemoval, applyDocReview, canReview, removalName, removedRequests, requestedOn, statusFromState, type ReviewState } from '@/lib/brokerDocuments';
import { FACT_FIND_CHANGED, REQUEST_SECTIONS, awaitingRequest, groupedChecklist, isBankStatementItem, purposeLabel, requestKey } from '../../../supabase/functions/_shared/factFindDocuments';
import { applicantStatuses } from '@/lib/dealProgress';
import { DeclineDialog, DocumentCard, DocumentGroup, DocumentProgress, RemoveDialog, RemovedRequests, type RemovedRow } from '@/components/documents/DocumentCard';
import { BankStatementsChip, IdIndicator } from './FactFindWaitingOn';
import { ApplicantUpdates, askReupload } from './ApplicantUpdates';
import { documentUpdates } from '../../../supabase/functions/_shared/documentUpdates';
import { firstNameOf } from '../../../supabase/functions/_shared/documentRecipients';
import { toast } from 'sonner';

/**
 * The broker's view of what one applicant sees on their document page: same groups, order, titles and instructions,
 * with each item's status, files and Approve / Decline / Remove. Nothing here ever emails or messages the client.
 */
export function BrokerDocuments({ find, applicant, onChanged, onSample, part, dealGroups = [], dealRemoved = [] }: { /** In the Documents tab: the declined ones, or everything else. Left out, the whole list with its own heading and progress. */ part?: 'attention' | 'rest'; /** The same person's documents from the deal's own list, placed under the same headings. */ dealGroups?: { title: string; node: ReactNode }[]; dealRemoved?: RemovedRow[]; find: FactFindRow; applicant: FactFindApplicantRow; onChanged?: () => void | Promise<void>; /** Sample mode: applies the change on screen instead of saving it. */ onSample?: (change: (find: FactFindRow) => FactFindRow) => void }) {
  const [busy, setBusy] = useState(''); const [declining, setDeclining] = useState<DocLine | null>(null); const [removing, setRemoving] = useState<DocLine | null>(null); const [adding, setAdding] = useState<string | null>(null);
  const documents = applicantDocuments(applicant, find.doc_purpose); const sample = !!onSample;
  const removed = <RemovedRequests sample={sample} rows={[...removedRequests(applicant).map((row, i) => ({ id: row.id ?? String(i), name: row.name ?? 'Document', removedAt: row.removed_at, files: row.document_request_files })), ...dealRemoved]} />;
  const heading = <div><p className="text-sm font-semibold break-words" data-testid="broker-view-label">What {applicant.name} sees — broker view</p><p className="text-xs text-muted-foreground">The same list, order and instructions as their document page.</p></div>;
  const first = firstNameOf(applicant.name); const waiting = new Map(documentUpdates(applicant, find.doc_purpose).lines.map(line => [line.key, line]));
  const updates = <ApplicantUpdates find={find} applicant={applicant} adding={adding} onAdding={setAdding} onChanged={onChanged} onSample={onSample} />;
  const none = <p className="text-sm text-muted-foreground" data-testid="awaiting-request">No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.</p>;
  const dealOnly = (titles: string[]) => dealGroups.filter(group => !titles.includes(group.title)).map(group => <DocumentGroup key={`deal-${group.title}`} title={group.title}>{group.node}</DocumentGroup>);
  if (!documents) return part === 'attention' ? null : <div className="space-y-5" data-testid="waiting-on">{!part && heading}{!dealGroups.length && none}{dealOnly([])}{updates}{removed}</div>;
  const save = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try { await work(); await onChanged?.(); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); toast.success(done); return true; }
    catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(''); }
  };
  const mark = (line: DocLine, state: ReviewState, done: string, reason?: string) => onSample
    ? (onSample(current => applyDocReview(current, applicant.id, line.item, state, reason)), toast.success(`${done} Sample — nothing saved or sent.`))
    : void save(line.item.key, () => factFindCall({ action: 'doc_review', applicant_id: applicant.id, item: line.item.key, state, reason }), done);
  const decline = (line: DocLine, reason: string, ask: boolean) => {
    const done = ask ? `Declined, and added to ${first}’s pending updates. No email was sent.` : 'Declined — needs re-upload. No email was sent.';
    if (onSample) { mark(line, 'flagged', done, reason); if (ask) void askReupload(applicant, line.item.key, true, onSample); return; }
    void save(line.item.key, async () => { await factFindCall({ action: 'doc_review', applicant_id: applicant.id, item: line.item.key, state: 'flagged', reason }); if (ask) await askReupload(applicant, line.item.key, true).catch(async error => { await onChanged?.(); throw new Error(`Declined, but not added to the pending updates. ${(error as Error).message}`); }); }, done);
  };
  const askAgain = (line: DocLine) => void save(line.item.key, () => askReupload(applicant, line.item.key, true, onSample), `Added to ${first}’s pending updates. No email was sent.`);
  const remove = async (line: DocLine) => {
    const done = 'Request removed. Nothing was sent to the client.';
    if (onSample) { onSample(current => applyDocRemoval(current, applicant.id, line.item, 'Sample Broker')); setRemoving(null); toast.success(`${done} Sample — nothing saved.`); return; }
    const ok = await save(line.item.key, async () => {
      const { error } = await supabase.rpc('fact_find_remove_document', { _applicant_id: applicant.id, _key: requestKey(line.item) });
      if (error) throw new Error(error.code === '42501' ? 'You don’t have access to change documents on this fact find.' : error.code === '22023' ? error.message : 'Could not remove this request. Please try again.');
    }, done);
    if (ok) setRemoving(null);
  };
  const groups = groupedChecklist(documents.lines.filter(line => !part || (line.state === 'flagged') === (part === 'attention')).map(line => line.item)); const attention = part === 'attention';
  const statusOf = (line: DocLine) => statusFromState(line.state); const counted = applicantStatuses(applicant, find.doc_purpose);
  const quiet = 'h-11 sm:h-9 gap-1.5 text-muted-foreground';
  return <div className="space-y-6" data-testid={attention ? 'attention-list' : 'waiting-on'}>
    {!attention && <div className="flex flex-wrap items-start justify-between gap-2 empty:hidden">{!part && heading}<span className="flex flex-wrap items-center gap-2"><IdIndicator received={documents.idReceived} />{find.doc_purpose && <span className="text-xs text-muted-foreground">{purposeLabel(find.doc_purpose)}</span>}</span></div>}
    {!part && updates}
    {!attention && !dealGroups.length && awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request }) && none}
    {!part && counted.length > 0 && <DocumentProgress statuses={counted} />}
    {(groups.length > 0 || (!attention && dealGroups.length > 0)) && <div className="space-y-7" data-testid="document-checklist">{groups.map(group => { const lines = group.items.map(item => documents.lines.find(line => line.item.key === item.key)!);
      return <DocumentGroup key={group.title} plain={attention} title={group.title} statuses={part ? [] : lines.filter(line => !line.item.optional).map(statusOf)}>{lines.map(line => { const review = canReview(line) && line.state !== 'waived'; const bank = isBankStatementItem(line.item);
        return <DocumentCard key={line.item.key} testId={`broker-doc-${line.item.key}`} name={`${line.item.name}${line.item.optional ? ' · only if it applies' : ''}`} description={line.item.hint} status={statusOf(line)} state={line.state} sample={sample}
          requestedAt={requestedOn(find, applicant, line.item)} uploadedAt={line.files.map(file => file.uploaded_at).sort().at(-1)} files={line.files} reason={line.reason} busy={busy === line.item.key} disabled={!!busy}
          badges={bank ? <BankStatementsChip /> : undefined}
          note={line.state === 'flagged' ? <p className="text-sm text-muted-foreground" data-testid="ask-state">{!waiting.has(line.item.key) ? `${first} hasn’t been asked by email to send this again.` : waiting.get(line.item.key)!.pending ? `In ${first}’s pending updates — not emailed yet.` : `${first} has been emailed to send this again.`}</p> : line.external && !line.files.length ? <p className="text-sm text-muted-foreground" data-testid="bank-received-note">Marked received through BankStatements — no file is held in Connect.</p> : undefined}
          onApprove={review && line.state !== 'checked' ? () => mark(line, 'checked', 'Approved — Checked OK.') : undefined}
          onDecline={review && line.state !== 'flagged' ? () => setDeclining(line) : undefined}
          onRemove={() => setRemoving(line)}
          more={line.item.placeholder ? undefined : <>
            {line.state === 'flagged' && !waiting.has(line.item.key) && <Button size="sm" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} onClick={() => askAgain(line)}><RotateCcw className="h-4 w-4" />Ask {first} to re-upload</Button>}
            {review && <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} aria-label={`Need something extra for ${line.item.name}`} onClick={() => setAdding((REQUEST_SECTIONS as readonly string[]).includes(line.item.section) ? line.item.section : 'Additional')}><FilePlus2 className="h-4 w-4" />Need something extra</Button>}
            {bank && (line.state === 'needed' || line.state === 'requested') && <Button size="sm" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} title="Statements arrived through the BankStatements link" onClick={() => mark(line, 'received', 'Marked received.')}><Inbox className="h-4 w-4" />Mark received</Button>}
            {(['checked', 'flagged', 'waived'].includes(line.state) || (line.state === 'received' && line.external && !line.files.length)) && <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} aria-label={`Undo ${line.item.name}`} onClick={() => mark(line, 'clear', 'Undone.')}><Undo2 className="h-4 w-4" />Undo</Button>}
            {(line.state === 'needed' || line.state === 'requested') && <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} title="Not needed, but keep it on the list" onClick={() => mark(line, 'waived', 'Waived.')}><Ban className="h-4 w-4" />Waive</Button>}
          </>} />; })}{!attention && dealGroups.find(entry => entry.title === group.title)?.node}</DocumentGroup>; })}{!attention && dealOnly(groups.map(group => group.title))}</div>}
    {part && !attention && updates}
    {!attention && removed}
    <DeclineDialog name={declining?.item.name ?? null} onCancel={() => setDeclining(null)} askName={first} onConfirm={(reason, ask) => { const line = declining; setDeclining(null); if (line) decline(line, reason, ask); }} />
    <RemoveDialog target={removing ? { name: removalName(removing.item), who: applicant.name, files: documents.lines.filter(line => requestKey(line.item) === requestKey(removing.item)).reduce((sum, line) => sum + line.files.length, 0) } : null} busy={!!busy} onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }} />
  </div>;
}
