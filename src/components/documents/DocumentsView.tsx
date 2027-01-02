import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ClipboardList, Download, RotateCcw, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SplitProgress } from '@/components/DealProgress';
import { BrokerDocuments } from '@/components/standalone-fact-find/BrokerDocuments';
import type { Sample } from '@/components/standalone-fact-find/ApplicantUpdates';
import { applicantStatuses, type DocumentsMeasure } from '@/lib/dealProgress';
import { portalGroups, type BrokerStatus } from '@/lib/brokerDocuments';
import { SHARED, checkedProgress, declinedByPerson, declinedOptional, documentOwner, documentPeople, type DealPersonRow, type DocumentPerson } from '@/lib/documentPeople';
import type { DocumentCopy } from '@/lib/dealDocumentSend';
import type { SendState } from '@/components/RecipientNotices';
import type { FactFindRow } from '@/lib/factFindBroker';
import { applicantUploads } from '@/lib/factFindBroker';
import { supersededId } from '../../../supabase/functions/_shared/factFindDocuments';
import { DocumentGroup, RemovedRequests, Tick, type RemovedRow } from './DocumentCard';
import { DocumentsBar } from './DocumentsBar';
import { ReRequestDialog } from './ReRequestDialog';

type DealDoc = { id: string; name: string; description: string | null; section: string | null; status: string; applicant_id: string | null; rejection_reason: string | null; requested_at: string | null };
/** The deal's own documents, as its panel hands them to this layout. The panel still owns every save, send and dialog. */
export type DealDocuments = {
  loading: boolean; applicants: DealPersonRow[]; docs: DealDoc[]; card: (id: string) => ReactNode; /** Where each counted one stands. */ statuses: (docs: DealDoc[]) => BrokerStatus[]; removed: (RemovedRow & { applicant_id: string | null })[];
  /** Sent back, and the client can be asked for them again. */ declined: DealDoc[]; copies: (ids: string[]) => DocumentCopy[]; afterSend: (copies: DocumentCopy[], results: Record<string, SendState>, sentNow: DocumentCopy[]) => Promise<void>;
  /** Added but never sent to the client. */ ready: { count: number; open: () => void }; download: { count: number; busy: boolean; run: () => void }; /** Points the add tools at a person, or at shared. */ aim: (id: string) => void; tools: ReactNode; duplicates: ReactNode;
};

/** Checked OK out of everything asked for, as a small ring that becomes a tick. */
function Ring({ checked, total, done }: { checked: number; total: number; done: boolean }) {
  if (done) return <Tick className="!h-5 !w-5" />;
  const round = 2 * Math.PI * 8;
  return <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0 -rotate-90" aria-hidden><circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" className="stroke-current opacity-20" /><circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" strokeLinecap="round" className={`docs-ring ${checked ? 'stroke-success' : 'stroke-transparent'}`} strokeDasharray={`${total ? round * checked / total : 0} ${round}`} /></svg>;
}

/**
 * The broker's Documents tab: names at the top, what needs attention next, then each person's documents. Both lists (fact
 * find and deal) are shown together under the person they belong to.
 */
export function DocumentsView({ find, sample, overall, deal, onRequest, request, notice, history, extra, onChanged, onSample }: {
  find: FactFindRow | null; sample: boolean; /** The deal's Documents measure; null when shown without one. */ overall: DocumentsMeasure | null; deal?: DealDocuments;
  /** Opens the manual Request documents window. */ onRequest?: () => void; /** What has been requested and emailed, with its actions. */ request?: ReactNode; notice?: ReactNode; history?: ReactNode; extra?: ReactNode; onChanged?: () => void | Promise<void>; onSample?: Sample;
}) {
  const [picked, setPicked] = useState('all'); const [asking, setAsking] = useState(false);
  const people = useMemo(() => documentPeople(find?.fact_find_applicants ?? [], deal?.applicants ?? []), [find, deal?.applicants]);
  const docs = deal?.docs ?? []; const mine = (key: string) => docs.filter(doc => documentOwner(people, doc.applicant_id) === key); const removedOf = (key: string) => (deal?.removed ?? []).filter(row => documentOwner(people, row.applicant_id) === key);
  const shared = mine(SHARED); const hasShared = shared.length > 0 || removedOf(SHARED).length > 0;
  const view = picked === 'all' || people.some(person => person.key === picked) || (picked === SHARED && hasShared) ? picked : 'all';
  const statuses = (person: DocumentPerson) => [...(person.applicant ? applicantStatuses(person.applicant, find?.doc_purpose) : []), ...(deal?.statuses(mine(person.key)) ?? [])];
  const sharedStatuses = deal?.statuses(shared) ?? []; const everything = [...people.flatMap(statuses), ...sharedStatuses];
  const showing = people.filter(person => view === 'all' || view === person.key); const showShared = hasShared && (view === 'all' || view === SHARED);
  const only = view === 'all' ? null : view; const declined = declinedByPerson(people, find?.doc_purpose, deal?.declined ?? [], only); const count = declined.reduce((sum, row) => sum + row.documents.length, 0);
  const isDeclined = (doc: DealDoc) => doc.status === 'rejected';
  const attention = (person: DocumentPerson) => (person.applicant?.document_requests ?? []).some(row => row.status === 'rejected' && !row.removed_at && !row.superseded_at) || mine(person.key).some(isDeclined);
  const needs = showing.filter(attention); const sharedNeeds = showShared ? shared.filter(isDeclined) : []; const optional = needs.flatMap(person => declinedOptional(person, find?.doc_purpose));
  const aimed = view === SHARED ? SHARED : people.find(person => person.key === view)?.dealId;
  useEffect(() => { if (aimed) deal?.aim(aimed); }, [aimed]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = (name: string) => name.trim().split(/\s+/)[0];
  const tabs = [{ key: 'all', label: 'All', progress: checkedProgress(everything) }, ...people.map(person => ({ key: person.key, label: person.name, progress: checkedProgress(statuses(person)) })), ...(hasShared ? [{ key: SHARED, label: 'Shared', progress: checkedProgress(sharedStatuses) }] : [])];
  const groupsOf = (list: DealDoc[]) => portalGroups(list.filter(doc => !isDeclined(doc))).map(group => ({ title: group.title, node: group.items.map(doc => deal!.card(doc.id)) }));
  const head = (name: string, role: string, list: BrokerStatus[]) => { const progress = checkedProgress(list); return <div className="space-y-3"><div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h3 className="text-2xl font-semibold break-words sm:text-[28px]">{name}{role && <span className="block pt-0.5 font-sans text-sm font-normal tracking-normal text-muted-foreground">{role}</span>}</h3><p className="text-[15px] text-muted-foreground" data-testid="person-progress">{progress.label}{progress.toCheck > 0 && ` · ${progress.toCheck} awaiting check`}</p></div>{progress.total > 0 && <DocumentsBar docs={progress} className="h-1.5" />}</div>; };
  const primaryRequest = onRequest ?? (deal?.ready.count ? deal.ready.open : undefined);
  return <div className="docs-calm space-y-10" data-testid="documents-view">
    <header className="z-10 -mx-1 space-y-4 border-b border-border bg-card px-1 pb-4 pt-3 sm:sticky sm:top-[var(--docs-top,0px)]" data-testid="documents-header">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-60" data-testid="deal-documents-summary">{overall ? <SplitProgress only="documents" find={find} documents={overall} className="max-w-sm" /> : <h3 className="text-xl font-semibold">Documents</h3>}</div>
        <div className="flex flex-wrap gap-2">
          {deal && <Button variant="ghost" className="h-11 gap-2 text-muted-foreground" disabled={deal.download.busy || !deal.download.count} onClick={deal.download.run} title="Download every uploaded document as a ZIP"><Download className="h-4 w-4" />{deal.download.busy ? 'Preparing…' : `Download all (${deal.download.count})`}</Button>}
          {primaryRequest && <Button variant={count ? 'outline' : 'default'} className="h-11 gap-2 px-5" data-testid="header-request" onClick={primaryRequest}><ClipboardList className="h-4 w-4" />Request documents</Button>}
        </div>
      </div>
      {(people.length > 0 || hasShared) && <div role="group" aria-label="Whose documents to show" className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid="people-tabs">{tabs.map(tab => <button key={tab.key} type="button" aria-pressed={view === tab.key} data-testid="person-tab" onClick={() => setPicked(tab.key)}
        className={`flex min-h-12 shrink-0 items-center gap-2.5 rounded-xl border px-4 py-1.5 text-left transition-colors ${view === tab.key ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:bg-muted'}`}>
        <Ring checked={tab.progress.checked} total={tab.progress.total} done={tab.progress.done} /><span><span className="block text-sm font-semibold leading-5">{tab.label}</span><span className="block text-xs leading-4 opacity-70">{tab.progress.label}</span></span></button>)}</div>}
    </header>
    {notice}
    {!!onRequest && !!deal?.ready.count && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/70 px-5 py-4" data-testid="ready-banner"><p className="text-[15px]">{deal.ready.count} document{deal.ready.count === 1 ? ' is' : 's are'} on the list but not sent to the client yet.</p><Button variant="outline" className="h-11 gap-2 bg-card" onClick={deal.ready.open}><Send className="h-4 w-4" />Review and send</Button></div>}

    <div key={view} className="docs-in space-y-12">
      {(needs.length > 0 || sharedNeeds.length > 0) && <section aria-label="Needs attention" data-testid="needs-attention" className="space-y-6 rounded-xl border border-destructive/20 bg-destructive/5 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4"><div className="min-w-0"><h3 className="text-2xl font-semibold">Needs attention</h3><p className="text-[15px] text-muted-foreground">Declined, and waiting for a better copy.</p></div>
          {count > 0 && <Button className="h-11 gap-2 px-5" data-testid="re-request-all" onClick={() => setAsking(true)}><RotateCcw className="h-4 w-4" />{only ? `Re-request ${only === SHARED ? 'shared' : `${first(people.find(person => person.key === only)?.name ?? '')}’s`} declined (${count})` : `Re-request all declined (${count})`}</Button>}</div>
        {needs.map(person => <div key={person.key} className="space-y-3" data-testid="attention-person" data-person={person.name}><h4 className="text-base font-semibold">{person.name}</h4>
          {person.applicant && find && <BrokerDocuments part="attention" find={find} applicant={person.applicant} onChanged={onChanged} onSample={onSample} />}
          {mine(person.key).some(isDeclined) && <ul className="space-y-3">{mine(person.key).filter(isDeclined).map(doc => deal!.card(doc.id))}</ul>}</div>)}
        {sharedNeeds.length > 0 && <div className="space-y-3" data-testid="attention-person" data-person="Shared"><h4 className="text-base font-semibold">Shared</h4><ul className="space-y-3">{sharedNeeds.map(doc => deal!.card(doc.id))}</ul></div>}
        {optional.length > 0 && <p className="text-sm text-muted-foreground">Not in the re-request email, because it was only asked for if it applies: {optional.join(', ')}.</p>}
      </section>}

      {showing.map(person => { const old = person.applicant && supersededId(person.applicant.doc_id_type, applicantUploads(person.applicant)); const groups = groupsOf(mine(person.key));
        return <section key={person.key} aria-label={`${person.name}’s documents`} data-testid="deal-documents-applicant" data-person={person.name} className="space-y-6">
          {head(person.name, people.length > 1 ? person.primary ? 'Primary applicant' : 'Co-applicant' : '', statuses(person))}
          {person.applicant && find ? <BrokerDocuments part="rest" find={find} applicant={person.applicant} dealGroups={groups} dealRemoved={removedOf(person.key)} onChanged={onChanged} onSample={onSample} />
            : <div className="space-y-7">{groups.map(group => <DocumentGroup key={group.title} title={group.title}>{group.node}</DocumentGroup>)}{!mine(person.key).length && !deal?.loading && <p className="text-[15px] text-muted-foreground">Nothing requested yet.</p>}<RemovedRequests sample={sample} rows={removedOf(person.key)} /></div>}
          {old && <p className="text-sm text-muted-foreground" data-testid="superseded-id">Superseded ID: {old.label} — {old.files} file{old.files === 1 ? '' : 's'} kept, not counted</p>}
        </section>; })}
      {showShared && <section aria-label="Shared documents" data-testid="shared-documents" className="space-y-6">{head('Shared', 'Not for one person in particular', sharedStatuses)}
        <div className="space-y-7">{groupsOf(shared).map(group => <DocumentGroup key={group.title} title={group.title}>{group.node}</DocumentGroup>)}<RemovedRequests sample={sample} rows={removedOf(SHARED)} /></div></section>}
    </div>
    {(request || deal || history || extra) && <div className="space-y-6 border-t border-border pt-8">{deal?.duplicates}{request}{deal && <section className="docs-card rounded-xl border border-border bg-card p-5 sm:p-6">{deal.tools}</section>}{extra}{history}</div>}
    <ReRequestDialog open={asking} groups={declined} find={find} sample={sample} copies={ids => deal?.copies(ids) ?? []} onClose={() => setAsking(false)} onDealSent={deal?.afterSend} onDone={onChanged} onSample={onSample} />
  </div>;
}
