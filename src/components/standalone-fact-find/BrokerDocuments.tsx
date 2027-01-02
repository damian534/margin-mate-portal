import { useState, type ReactNode } from 'react';
import { Ban, FilePlus2, Inbox, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from '@/lib/factFindApi';
import { applicantDocuments, type DocLine, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { setDocumentNeeded } from '@/lib/documentNeeded';
import { DOCUMENT_SECTIONS, applyDocRemoval, applyDocReview, applyDocWaiver, canReview, canWaive, removalName, removedRequests, requestedOn, sectionOf, statusFromState, type DocumentSectionKey, type ReviewState, type Waiver } from '@/lib/brokerDocuments';
import { FACT_FIND_CHANGED, PHOTO_ID, awaitingRequest, groupedChecklist, isBankStatementItem, purposeLabel, requestKey } from '../../../supabase/functions/_shared/factFindDocuments';
import { applicantStatuses } from '@/lib/dealProgress';
import { DeclineDialog, DocumentCard, DocumentGroup, DocumentProgress, DocumentSection, NotNeededDialog, RemoveDialog, RemovedRequests, type CardSelect, type RemovedRow } from '@/components/documents/DocumentCard';
import { BankStatementsChip, IdIndicator } from './FactFindWaitingOn';
import { ApplicantUpdates } from './ApplicantUpdates';
import { documentUpdates } from '../../../supabase/functions/_shared/documentUpdates';
import { firstNameOf } from '../../../supabase/functions/_shared/documentRecipients';
import { toast } from 'sonner';

export type DealSections = Record<DocumentSectionKey, { title: string; nodes: ReactNode[] }[]>;
/**
 * The broker's view of what one applicant sees on their document page: same groups, order, titles and instructions,
 * with each item's status, files and Approve / Reject / Remove. Nothing here ever emails or messages the client.
 */
export function BrokerDocuments({ find, applicant, onChanged, onSample, deal, select, dealRemoved = [], onRequestMore }: { /** Opens Request documents on this person. */ onRequestMore?: () => void; /** In the Documents tab: the same person's documents from the deal's own list, placed in the same sections and order. Left out, the whole list with its own heading and progress. */ deal?: DealSections; /** Ticks one checklist item for the next request. */ select?: (item: string) => CardSelect | undefined; dealRemoved?: RemovedRow[]; find: FactFindRow; applicant: FactFindApplicantRow; onChanged?: () => void | Promise<void>; /** Sample mode: applies the change on screen instead of saving it. */ onSample?: (change: (find: FactFindRow) => FactFindRow) => void }) {
  const [busy, setBusy] = useState(''); const [declining, setDeclining] = useState<DocLine | null>(null); const [removing, setRemoving] = useState<DocLine | null>(null); const [waiving, setWaiving] = useState<DocLine | null>(null);
  const documents = applicantDocuments(applicant, find.doc_purpose); const sample = !!onSample;
  const removed = <RemovedRequests sample={sample} rows={[...removedRequests(applicant).map((row, i) => ({ id: row.id ?? String(i), name: row.name ?? 'Document', removedAt: row.removed_at, files: row.document_request_files })), ...dealRemoved]} />;
  const heading = <div><p className="text-sm font-semibold break-words" data-testid="broker-view-label">What {applicant.name} sees — broker view</p><p className="text-xs text-muted-foreground">The same list, order and instructions as their document page.</p></div>;
  const first = firstNameOf(applicant.name); const waiting = new Map(documentUpdates(applicant, find.doc_purpose).lines.map(line => [line.key, line]));
  const updates = <ApplicantUpdates find={find} applicant={applicant} onRequestMore={onRequestMore} onChanged={onChanged} onSample={onSample} />;
  const none = <p className="text-sm text-muted-foreground" data-testid="awaiting-request">No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.</p>;
  const dealCount = deal ? Object.values(deal).flat().length : 0; const hasDeal = dealCount > 0;
  if (!documents && !hasDeal) return <div className="space-y-3" data-testid="waiting-on">{!deal && heading}{none}{updates}{removed}</div>;
  const save = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try { await work(); await onChanged?.(); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); toast.success(done); return true; }
    catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(''); }
  };
  const mark = (line: DocLine, state: ReviewState, done: string, reason?: string) => onSample
    ? (onSample(current => applyDocReview(current, applicant.id, line.item, state, reason)), toast.success(`${done} Sample — nothing saved or sent.`))
    : void save(line.item.key, () => factFindCall({ action: 'doc_review', applicant_id: applicant.id, item: line.item.key, state, reason }), done);
  const decline = (line: DocLine, reason: string) => mark(line, 'flagged', 'Rejected. No email was sent.', reason);
  const remove = async (line: DocLine) => {
    const done = 'Request removed. Nothing was sent to the client.';
    if (onSample) { onSample(current => applyDocRemoval(current, applicant.id, line.item, 'Sample Broker')); setRemoving(null); toast.success(`${done} Sample — nothing saved.`); return; }
    const ok = await save(line.item.key, async () => {
      const { error } = await supabase.rpc('fact_find_remove_document', { _applicant_id: applicant.id, _key: requestKey(line.item) });
      if (error) throw new Error(error.code === '42501' ? 'You don’t have access to change documents on this fact find.' : error.code === '22023' ? error.message : 'Could not remove this request. Please try again.');
    }, done);
    if (ok) setRemoving(null);
  };
  /** Marks one item as not needed, or needed again. Never emails anyone. */
  const setNeeded = async (line: DocLine, needed: boolean, reason = '') => {
    const done = needed ? 'Back on their list. Nothing was sent.' : 'Marked as not needed. Nothing was sent to the client.';
    if (onSample) { onSample(current => applyDocWaiver(current, applicant.id, line.item, needed, reason, 'Sample Broker')); setWaiving(null); toast.success(`${done} Sample — nothing saved.`); return; }
    if (await save(line.item.key, () => setDocumentNeeded({ applicantId: applicant.id, key: requestKey(line.item) }, needed, reason), done)) setWaiving(null);
  };
  const lines = documents?.lines ?? []; const statusOf = (line: DocLine) => statusFromState(line.state); const counted = applicantStatuses(applicant, find.doc_purpose); const quiet = 'h-10 sm:h-9 gap-2';
  const notNeeded = (line: DocLine) => <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} onClick={() => setWaiving(line)}><Ban className="h-4 w-4" />Not needed</Button>;
  const card = (line: DocLine, group?: string) => { const review = canReview(line) && line.state !== 'waived'; const bank = isBankStatementItem(line.item); const sent = waiting.get(line.item.key);
    return <DocumentCard key={line.item.key} testId={`broker-doc-${line.item.key}`} group={group} name={`${line.item.name}${line.item.optional ? ' · only if it applies' : ''}`} description={line.item.hint} status={statusOf(line)} state={line.state} sample={sample}
      requestedAt={requestedOn(find, applicant, line.item)} uploadedAt={line.files.map(file => file.uploaded_at).sort().at(-1)} files={line.files} reviewedAt={applicant.document_requests?.find(row => row.fact_find_item === line.item.key && !row.removed_at)?.reviewed_at} reason={line.reason} busy={busy === line.item.key} disabled={!!busy} select={select?.(line.item.key)}
      badges={bank ? <BankStatementsChip /> : undefined}
      note={line.state === 'flagged' ? <p className="text-xs leading-5 text-muted-foreground" data-testid="ask-state">{line.item.optional ? 'Only asked for if it applies, so request emails leave it out.' : sent && !sent.pending ? `${first} has been emailed for a better copy.` : `${first} hasn’t been emailed for a better copy yet.`}</p> : line.external && !line.files.length ? <p className="text-xs leading-5 text-muted-foreground" data-testid="bank-received-note">Marked received through BankStatements — no file is held in Connect.</p> : undefined}
      onApprove={review && line.state !== 'checked' ? () => mark(line, 'checked', 'Approved.') : undefined}
      onDecline={review && line.state !== 'flagged' ? () => setDeclining(line) : undefined}
      onRemove={() => setRemoving(line)} waiver={line.state === 'waived' ? applicant.doc_waived?.[line.item.key] as Waiver : undefined} onRestore={line.state === 'waived' ? () => void setNeeded(line, true) : undefined}
      more={line.state === 'waived' ? undefined : line.item.placeholder ? notNeeded(line) : <>
        {(['checked', 'flagged'].includes(line.state) || (line.state === 'received' && line.external && !line.files.length)) && <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} aria-label={`Undo ${line.item.name}`} onClick={() => mark(line, 'clear', 'Undone.')}><Undo2 className="h-4 w-4" />Undo</Button>}
        {bank && (line.state === 'needed' || line.state === 'requested') && <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} title="Statements arrived through the BankStatements link" onClick={() => mark(line, 'received', 'Marked received.')}><Inbox className="h-4 w-4" />Mark received</Button>}
        {canWaive(statusOf(line)) && notNeeded(line)}
        {review && onRequestMore && <Button size="sm" variant="ghost" className={quiet} disabled={!!busy} aria-label={`Need something extra for ${line.item.name}`} onClick={onRequestMore}><FilePlus2 className="h-4 w-4" />Need something extra</Button>}
      </>} />; };
  const grouped = (list: DocLine[]) => groupedChecklist(list.map(line => line.item)).map(group => ({ title: group.title, lines: group.items.map(item => lines.find(line => line.item.key === item.key)!) }));
  const info = <span className="flex flex-wrap items-center gap-2 empty:hidden">{documents && <IdIndicator received={documents.idReceived} />}{find.doc_purpose && <span className="text-xs text-muted-foreground">{purposeLabel(find.doc_purpose)}</span>}</span>;
  return <div className="space-y-4" data-testid="waiting-on">
    {deal ? info : <div className="flex flex-wrap items-start justify-between gap-2">{heading}{info}</div>}
    {!deal && updates}
    {!hasDeal && awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request }) && none}
    {!deal && counted.length > 0 && <DocumentProgress statuses={counted} />}
    {(lines.length > 0 || hasDeal) && <div className="space-y-4" data-testid="document-checklist">{deal ? DOCUMENT_SECTIONS.map(([section]) => { const own = grouped(lines.filter(line => sectionOf(statusOf(line)) === section)); const extra = deal[section]; const count = own.reduce((sum, group) => sum + group.lines.length, 0) + extra.reduce((sum, group) => sum + group.nodes.length, 0);
      return section === 'not_needed' && !count ? null : <DocumentSection key={section} section={section} count={count}>
        {own.map(group => <DocumentGroup key={group.title} plain title={group.title}>{group.lines.map(line => card(line, group.title))}{extra.find(entry => entry.title === group.title)?.nodes}</DocumentGroup>)}
        {extra.filter(entry => !own.some(group => group.title === entry.title)).map(entry => <DocumentGroup key={`deal-${entry.title}`} plain title={entry.title}>{entry.nodes}</DocumentGroup>)}</DocumentSection>; })
      : grouped(lines).map(group => <DocumentGroup key={group.title} title={group.title} statuses={group.lines.filter(line => !line.item.optional).map(statusOf)}>{group.lines.map(line => card(line))}</DocumentGroup>)}</div>}
    {deal && updates}
    {removed}
    <DeclineDialog name={declining?.item.name ?? null} onCancel={() => setDeclining(null)} onConfirm={reason => { const line = declining; setDeclining(null); if (line) decline(line, reason); }} />
    <NotNeededDialog target={waiving ? { name: requestKey(waiving.item) === PHOTO_ID ? 'Photo ID' : waiving.item.name, who: applicant.name } : null} busy={!!busy} onCancel={() => setWaiving(null)} onConfirm={reason => { if (waiving) void setNeeded(waiving, false, reason); }} />
    <RemoveDialog target={removing ? { name: removalName(removing.item), who: applicant.name, files: lines.filter(line => requestKey(line.item) === requestKey(removing.item)).reduce((sum, line) => sum + line.files.length, 0) } : null} busy={!!busy} onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }} />
  </div>;
}
