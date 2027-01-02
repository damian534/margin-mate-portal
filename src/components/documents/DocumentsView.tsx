import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { ChevronRight, ClipboardList, Copy, Download, FolderCheck, Link2, Mail, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SplitProgress } from '@/components/DealProgress';
import { BrokerDocuments, type DealSections } from '@/components/standalone-fact-find/BrokerDocuments';
import type { Sample } from '@/components/standalone-fact-find/ApplicantUpdates';
import { applicantStatuses, type DocumentsMeasure } from '@/lib/dealProgress';
import { DOCUMENT_SECTIONS, portalGroups, sectionOf, statusFromRequest, type BrokerStatus } from '@/lib/brokerDocuments';
import { NEEDED_LABEL, checkedProgress, documentOwner, documentPeople, neededDocuments, neededGroups, requestGroups, startsTicked, wasShared, type DealPersonRow, type DocumentPerson, type NeededDealDocument, type NeededDocument } from '@/lib/documentPeople';
import type { DocumentCopy } from '@/lib/dealDocumentSend';
import type { SendState } from '@/components/RecipientNotices';
import type { FactFindRow } from '@/lib/factFindBroker';
import { applicantUploads } from '@/lib/factFindBroker';
import { supersededId } from '../../../supabase/functions/_shared/factFindDocuments';
import { DocumentGroup, DocumentSection, RemovedRequests, Tick, type CardSelect, type RemovedRow } from './DocumentCard';
import { ReRequestDialog } from './ReRequestDialog';
import { RequestFlow } from './RequestFlow';
import { LenderPack } from './LenderPack';
import { packDocuments, type PackRow } from '@/lib/lenderPack';
import { draftEmail, draftRequest, draftSelections, type ChecklistItem, type NewDealDocument, type Picks, type RequestDraft } from '@/lib/documentRequestFlow';
import { selectionFrom, type ProposedDocuments } from '@/lib/factFindAssistant';
import { outstandingSummary, summaryText, type MirDocument } from '@/lib/outstandingSummary';
import { personalUploadLink } from '@/lib/documentNeeded';
import { logAudit } from '@/lib/leadAudit';
import type { waiverEntry } from '@/lib/brokerDocuments';
import type { OutstandingPurpose } from '../../../supabase/functions/_shared/connectEmail';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { sampleComposer, type Selections } from '@/lib/factFindRequest';
import { prepareConnectEmail } from '@/lib/connectEmailApi';

type DealDoc = { id: string; name: string; description: string | null; section: string | null; status: string; applicant_id: string | null; rejection_reason: string | null; requested_at: string | null };
/** The deal's own documents, as its panel hands them to this layout. The panel still owns every save, send and dialog. */
export type DealDocuments = {
  loading: boolean; applicants: DealPersonRow[]; docs: DealDoc[]; card: (id: string, options?: { select?: CardSelect; group?: string }) => ReactNode; /** Where each counted one stands. */ statuses: (docs: DealDoc[]) => BrokerStatus[]; removed: (RemovedRow & { applicant_id: string | null })[];
  /** The lender's documents, for the outstanding summary only. */ mir?: MirDocument[]; /** The deal's own upload page, for someone with no place on the fact find. */ uploadLink?: (applicantId: string) => Promise<string>; /** Sample mode: hands a change made on the deal's list to the history shown here. */ onSampleHistory?: MutableRefObject<((entry: ReturnType<typeof waiverEntry>) => void) | null>;
  /** Rejected or not uploaded yet, and the client can be asked for them. */ needed: NeededDealDocument[]; copies: (ids: string[], unsaved?: NewDealDocument[]) => DocumentCopy[]; /** Saves new documents to the list, not requested yet; the way back takes them off again. */ create: (rows: NewDealDocument[]) => Promise<() => Promise<void>>; afterSend: (copies: DocumentCopy[], results: Record<string, SendState>, sentNow: DocumentCopy[]) => Promise<void>;
  /** The lender pack: the deal's own and the lender's documents with their files, and its window, which the MIR tab opens too. */ pack?: { leadId: string; open: boolean; setOpen: (open: boolean) => void; rows: PackRow[]; /** The list could not be read in full. */ unread: boolean; refresh: () => Promise<void> };
  download: { count: number; busy: boolean; run: () => void }; /** The brokerage's checklists from Settings. */ templates: { id: string; name: string; items: ChecklistItem[] }[]; bankUrl: string; /** The tools that are not document requests. */ tools: ReactNode; duplicates: ReactNode;
};
/** One labelled tool under Other tools. */
export const OtherTool = ({ title, about, children }: { title: string; about?: string; children: ReactNode }) => <section aria-label={title} data-testid="other-tool" className="space-y-2 py-4 first:pt-3 last:pb-1"><div><h4 className="text-sm font-semibold">{title}</h4>{about && <p className="text-[13px] leading-5 text-muted-foreground">{about}</p>}</div>{children}</section>;

/** Approved out of everything asked for, as a small ring that becomes a tick. */
function Ring({ checked, total, done }: { checked: number; total: number; done: boolean }) {
  if (done) return <Tick className="!h-4 !w-4" />;
  const round = 2 * Math.PI * 8;
  return <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 -rotate-90" aria-hidden><circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" className="stroke-current opacity-20" /><circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" strokeLinecap="round" className={`docs-ring ${checked ? 'stroke-success' : 'stroke-transparent'}`} strokeDasharray={`${total ? round * checked / total : 0} ${round}`} /></svg>;
}

/**
 * The broker's Documents tab: names at the top, one Outstanding list split by person into Rejected and Still to upload, then each
 * person's Approved, Rejected, Still to upload and Awaiting check sections. Both lists (fact find and deal) sit under their person. “Request documents”
 * is the one way to ask for something new and “Request selected” to ask again; both end in one review, one confirm, one email per person.
 * Everything that is not a document request waits, closed, under Other tools.
 */
export function DocumentsView({ find, sample, overall, deal, canRequest = true, signal, onSaveRequest, onRequested, savedList, notice, history, extra, onChanged, onSample }: {
  find: FactFindRow | null; sample: boolean; /** The deal's Documents measure; null when shown without one. */ overall: DocumentsMeasure | null; deal?: DealDocuments;
  /** False while the lists could not be read, so nothing is asked for twice. */ canRequest?: boolean; /** Opens Request documents from elsewhere each time `n` changes, ticked from `proposal` when given. */ signal?: { n: number; proposal?: ProposedDocuments[] | null };
  /** Saves the ticks to the fact find's list, added to whatever is saved there by then. Emails nobody. */ onSaveRequest?: (build: (latest: FactFindRow) => Selections) => Promise<void>; /** A confirmed request was saved: read everything again. */ onRequested?: () => void | Promise<void>; /** The saved list and its editor, for Other tools. */ savedList?: ReactNode; notice?: ReactNode; history?: ReactNode; extra?: ReactNode; onChanged?: () => void | Promise<void>; onSample?: Sample;
}) {
  const [picked, setPicked] = useState('all'); const [asking, setAsking] = useState<NeededDocument[] | null>(null); /** Ticks changed by hand; everything else follows startsTicked. */ const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const people = useMemo(() => documentPeople(find?.fact_find_applicants ?? [], deal?.applicants ?? []), [find, deal?.applicants]);
  const docs = deal?.docs ?? []; const mine = (key: string) => docs.filter(doc => documentOwner(people, doc.applicant_id) === key); const removedOf = (key: string) => (deal?.removed ?? []).filter(row => documentOwner(people, row.applicant_id) === key);
  const view = picked === 'all' || people.some(person => person.key === picked) ? picked : 'all';
  const statuses = (person: DocumentPerson) => [...(person.applicant ? applicantStatuses(person.applicant, find?.doc_purpose) : []), ...(deal?.statuses(mine(person.key)) ?? [])];
  const everything = people.flatMap(statuses); const moved = wasShared(people, [...docs, ...(deal?.removed ?? [])]);
  const showing = people.filter(person => view === 'all' || view === person.key);
  const first = (name: string) => name.trim().split(/\s+/)[0]; const main = people.find(person => person.primary) ?? people[0];

  const needed = neededDocuments(people, find?.doc_purpose, deal?.needed ?? []); const inView = needed.filter(doc => view === 'all' || doc.owner === view);
  const ticked = (doc: NeededDocument) => doc.requestable && (ticks[doc.key] ?? startsTicked(doc)); const selected = inView.filter(ticked); const open = inView.filter(doc => doc.requestable);
  const tick = (list: NeededDocument[], on: boolean) => setTicks(current => ({ ...current, ...Object.fromEntries(list.map(doc => [doc.key, on])) }));
  const select = (doc?: NeededDocument): CardSelect | undefined => doc?.requestable ? { checked: ticked(doc), toggle: on => tick([doc], on), only: () => setAsking([doc]) } : undefined;
  const factFindSelect = (owner: string) => (item: string) => select(needed.find(doc => doc.owner === owner && doc.source === 'fact_find' && doc.covers.includes(item)));

  const tabs = [{ key: 'all', label: 'All', progress: checkedProgress(everything) }, ...people.map(person => ({ key: person.key, label: person.name, progress: checkedProgress(statuses(person)) }))];
  const sectionsOf = (list: DealDoc[]) => Object.fromEntries(DOCUMENT_SECTIONS.map(([section]) => [section, portalGroups(list.filter(doc => sectionOf(statusFromRequest(doc)) === section)).map(group => ({ title: group.title, nodes: group.items.map(doc => deal!.card(doc.id, { group: group.title, select: select(needed.find(one => one.source === 'deal' && one.id === doc.id)) })) }))])) as DealSections;
  const dealOnly = (list: DealDoc[]) => { const by = sectionsOf(list); return <div className="space-y-4">{DOCUMENT_SECTIONS.map(([section]) => { const count = by[section].reduce((sum, group) => sum + group.nodes.length, 0); return section === 'not_needed' && !count ? null : <DocumentSection key={section} section={section} count={count}>{by[section].map(group => <DocumentGroup key={group.title} plain title={group.title}>{group.nodes}</DocumentGroup>)}</DocumentSection>; })}</div>; };
  const head = (name: string, role: string, list: BrokerStatus[]) => { const progress = checkedProgress(list); return <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border pb-1.5"><h3 className="text-lg font-semibold break-words">{name}{role && <span className="pl-2 font-sans text-xs font-normal tracking-normal text-muted-foreground">{role}</span>}</h3><p className="text-[13px] text-muted-foreground" data-testid="person-progress">{progress.label}{progress.toCheck > 0 && ` · ${progress.toCheck} awaiting check`}</p></div>; };
  // Everything still outstanding for the whole deal, whoever is picked above: read by the assistant from this page, and copied as words.
  const summary = outstandingSummary({ dealId: find?.deal_id, people, needed, statuses, mir: deal?.mir, ownerOf: id => documentOwner(people, id) });
  const copySummary = async () => { const text = summaryText(summary); try { await navigator.clipboard.writeText(text); toast.success('Outstanding summary copied'); } catch { setManual({ key: 'summary', text }); } };
  /** Shown to copy by hand when the browser will not. */ const [manual, setManual] = useState<{ key: string; text: string } | null>(null); const [linking, setLinking] = useState('');
  const [whole, setWhole] = useState<{ purpose: OutstandingPurpose; docs: NeededDocument[] } | null>(null);
  const copyLink = async (person: DocumentPerson) => {
    setLinking(person.key); setManual(null);
    try {
      const url = person.applicant ? await personalUploadLink(person.applicant.id, sample ? person.primary ? 'jordan' : 'riley' : undefined) : await deal!.uploadLink!(person.dealId!);
      let copied = true; try { await navigator.clipboard.writeText(url); } catch { copied = false; setManual({ key: person.key, text: url }); }
      toast.success(copied ? `${first(person.name)}’s upload link copied` : `${first(person.name)}’s upload link is ready to copy`, { description: 'It opens only their own documents. Nothing was sent.' });
      if (!sample && find) { await logAudit(find.deal_id, `📄 Upload link for ${person.name} ${copied ? 'copied' : 'made'} to share by hand. Nothing was sent by Connect.`); void onChanged?.(); }
    } catch (error) { toast.error((error as Error).message); } finally { setLinking(''); }
  };
  const reach = (person: DocumentPerson) => { const owed = needed.filter(doc => doc.owner === person.key && doc.requestable); const none = !owed.length; const quiet = 'h-10 sm:h-8 gap-1.5 px-2.5 text-[13px]'; const why = none ? `${first(person.name)} has nothing outstanding` : undefined;
    return <div className="space-y-2" data-testid="person-actions"><div className="flex flex-wrap gap-1.5">
      <Button type="button" variant="outline" size="sm" className={quiet} disabled={none} title={why} aria-label={`Send ${person.name} what’s outstanding`} onClick={() => setWhole({ purpose: 'outstanding', docs: owed })}><Mail className="h-3.5 w-3.5" />Send what’s outstanding</Button>
      <Button type="button" variant="ghost" size="sm" className={quiet} disabled={none} title={why} aria-label={`Resend ${person.name}’s link`} onClick={() => setWhole({ purpose: 'link', docs: owed })}><Send className="h-3.5 w-3.5" />Resend link</Button>
      {(person.applicant || (deal?.uploadLink && person.dealId)) && <Button type="button" variant="ghost" size="sm" className={quiet} disabled={!!linking} aria-label={`Copy ${person.name}’s link`} onClick={() => void copyLink(person)}><Link2 className="h-3.5 w-3.5" />{linking === person.key ? 'Copying…' : 'Copy link'}</Button>}</div>
      {manual?.key === person.key && <Input readOnly aria-label={`${person.name}’s upload link`} value={manual.text} onFocus={event => event.target.select()} />}</div>; };
  const sampleHistory = deal?.onSampleHistory; if (sampleHistory) sampleHistory.current = entry => onSample?.(current => ({ ...current, request_history: [...(current.request_history ?? []), entry] }));
  const unsent = needed.filter(doc => doc.status === 'not_sent');

  // Request documents: what is ticked lives here only, until the review is confirmed.
  const [flow, setFlow] = useState(false); const [flowPerson, setFlowPerson] = useState(''); const [picks, setPicks] = useState<Picks>({}); const [draft, setDraft] = useState<RequestDraft | null>(null);
  const flowDocs = (owner: string) => mine(owner); const ready = canRequest && !deal?.loading && (people.length > 0 || !!deal);
  const startRequest = (person?: string, proposal?: ProposedDocuments[] | null) => {
    setPicks(proposal && find ? Object.fromEntries(people.flatMap(one => { if (!one.applicant) return []; const chosen = selectionFrom(one.applicant, find.doc_purpose, proposal); const saved = new Set((one.applicant.doc_request?.custom ?? []).map(doc => doc.key)); const extras = chosen.custom.filter(doc => !saved.has(doc.key)).map(doc => ({ key: doc.key, name: doc.name, note: doc.note ?? '', section: doc.section ?? 'Additional' })); return [[one.key, { items: chosen.items.filter(key => !extras.some(extra => extra.key === key)), extras, years: {} }]]; })) : {});
    setFlowPerson(person ?? (view !== 'all' ? view : main?.key ?? '')); setDraft(null); setFlow(true);
  };
  const signalled = useRef(0);
  useEffect(() => { if (!signal?.n || signal.n === signalled.current || !ready) return; signalled.current = signal.n; startRequest(undefined, signal.proposal); }, [signal?.n, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeRequest = () => { setFlow(false); setDraft(null); setPicks({}); };
  const review = draft ? { onBack: () => { setDraft(null); setFlow(true); },
    preview: async (group: RequestDraft['groups'][number]) => { const sender = sample ? { ...sampleComposer(find!), from: 'Sample Broker <notifications@margin.com.au>', replyTo: null } : await prepareConnectEmail({ factFindId: find!.id }); return draftEmail(draft, group, sender, sender.recipients?.find(person => person.applicantId === group.person.applicant!.id)); },
    save: async (going: string[]) => {
      // Saved only for the people whose email is going.
      const rows = draft.rows.filter(row => draft.groups.some(group => going.includes(group.person.key) && group.documents.some(doc => doc.id === row.id))); const undo = rows.length ? await deal!.create(rows) : null;
      const build = (latest: FactFindRow) => draftSelections(latest, documentPeople(latest.fact_find_applicants, deal?.applicants ?? []), draft.picks, flowDocs, going);
      try { if (find && Object.keys(build(find)).length) await onSaveRequest!(build); } catch (error) { await undo?.(); throw error; }
    } } : null;
  const going = requestGroups(people, selected);
  return <div className="docs-calm space-y-5" data-testid="documents-view">
    <header className="z-10 -mx-1 space-y-2.5 border-b border-border bg-card px-1 pb-2.5 pt-2 sm:sticky sm:top-[var(--docs-top,0px)]" data-testid="documents-header">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-60" data-testid="deal-documents-summary">{overall ? <SplitProgress only="documents" find={find} documents={overall} className="max-w-sm" /> : <h3 className="text-lg font-semibold">Documents</h3>}</div>
        <div className="flex flex-wrap gap-2">
          {deal && <Button variant="ghost" size="sm" className="h-10 sm:h-9 gap-2 text-muted-foreground" disabled={deal.download.busy || !deal.download.count} onClick={deal.download.run} title="Download every uploaded document as a ZIP, any sent for an MIR included"><Download className="h-4 w-4" />{deal.download.busy ? 'Preparing…' : `Download all (${deal.download.count})`}</Button>}
          {deal?.pack && <Button variant="outline" size="sm" className="h-10 sm:h-9 gap-2" data-testid="lender-pack-button" title="Approved documents only, named and in order for the lender. You check the list first." onClick={() => deal.pack!.setOpen(true)}><FolderCheck className="h-4 w-4" />Lender pack</Button>}
          {canRequest && <Button disabled={!ready} size="sm" variant={selected.length ? 'outline' : 'default'} className="h-10 sm:h-9 gap-2 px-4" data-testid="header-request" onClick={() => startRequest()}><ClipboardList className="h-4 w-4" />Request documents</Button>}
        </div>
      </div>
      {people.length > 0 && <div role="group" aria-label="Whose documents to show" className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid="people-tabs">{tabs.map(tab => <button key={tab.key} type="button" aria-pressed={view === tab.key} data-testid="person-tab" onClick={() => setPicked(tab.key)}
        className={`flex min-h-10 shrink-0 items-center gap-2 rounded-lg border px-3 py-1 text-left transition-colors ${view === tab.key ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:bg-muted'}`}>
        <Ring checked={tab.progress.checked} total={tab.progress.total} done={tab.progress.done} /><span><span className="block text-[13px] font-semibold leading-4">{tab.label}</span><span className="block text-[11px] leading-4 opacity-70">{tab.progress.label}</span></span></button>)}</div>}
    </header>
    {people.length > 0 && !deal?.loading && canRequest && <script type="application/json" data-testid="outstanding-data">{JSON.stringify(summary)}</script>}
    {notice}
    {unsent.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/70 px-4 py-2.5" data-testid="ready-banner"><p className="text-sm">{unsent.length} document{unsent.length === 1 ? ' is' : 's are'} on the list but not sent to the client yet.</p><Button variant="outline" size="sm" className="h-10 sm:h-9 gap-2 bg-card" onClick={() => setAsking(unsent)}><Send className="h-4 w-4" />Review and send</Button></div>}

    <div key={view} className="docs-in space-y-8">
      {view === 'all' && everything.length > 0 && <section aria-label="Outstanding for everyone" data-testid="outstanding-overview" data-count={needed.length} className="docs-card rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-2.5"><h3 className="text-base font-semibold">Outstanding <span className="font-sans text-[13px] font-normal tracking-normal text-muted-foreground">{needed.length ? `${needed.length} document${needed.length === 1 ? '' : 's'} needed from clients` : 'Nothing needed from clients'}</span></h3>
          <div className="flex flex-wrap items-center gap-x-4"><button type="button" data-testid="copy-summary" className="inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium text-primary underline-offset-4 hover:underline" onClick={() => void copySummary()}><Copy className="h-3.5 w-3.5" />Copy outstanding summary</button>{open.length > 0 && <button type="button" className="min-h-8 text-[13px] font-medium text-primary underline-offset-4 hover:underline" onClick={() => tick(open, selected.length < open.length)}>{selected.length < open.length ? `Select all ${open.length}` : 'Clear all'}</button>}</div>{manual?.key === 'summary' && <textarea readOnly rows={8} aria-label="Outstanding summary" className="w-full rounded-md border border-border bg-card p-2 text-xs" value={manual.text} onFocus={event => event.target.select()} />}</div>
        <ul className="grid md:grid-cols-2">{people.map(owner => { const list = needed.filter(doc => doc.owner === owner.key); const asked = statuses(owner); const check = checkedProgress(asked).toCheck; const groups = neededGroups(list);
          return <li key={owner.key} className="min-w-0 border-b border-border px-4 py-2.5 last:border-b-0 md:odd:border-r md:last:odd:col-span-2 md:last:odd:border-r-0" data-testid="outstanding-person" data-person={owner.name} data-count={list.length}>
            <h4 className="text-[13px] font-semibold leading-5">{owner.name}<span className="font-normal text-muted-foreground"> {list.length ? `needs ${list.length}` : asked.length ? 'needs nothing' : 'has not been asked for anything yet'}{check > 0 && ` · ${check} for us to check`}</span></h4>
            {!asked.length && !list.length && canRequest && <button type="button" disabled={!ready} className="min-h-8 text-[13px] font-medium text-primary underline-offset-4 hover:underline" onClick={() => startRequest(owner.key)}>Choose documents for {first(owner.name)}</button>}
            {list.length > 0 && <div className="grid gap-2.5 pt-2">{groups.map(group => <section key={group.key} aria-label={`${group.label} for ${owner.name}`} data-testid="outstanding-group" data-group={group.key} data-person={owner.name} data-count={group.documents.length} className="min-w-0 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2">
              <h5 className="flex items-baseline justify-between gap-2 text-xs font-semibold leading-5"><span>{group.label}</span><span className="font-normal text-muted-foreground tabular-nums">{group.documents.length || 'None'}</span></h5>
              {group.documents.length > 0 ? <ul className="pt-1">{group.documents.map(doc => <li key={doc.key} data-testid="outstanding-document" data-document={doc.name} data-status={doc.status} data-person={owner.name} data-group={group.key}><label className={`flex items-start gap-2.5 rounded-md py-1 ${doc.requestable ? 'cursor-pointer' : ''}`}>
                <Checkbox className="mt-px h-[18px] w-[18px] shrink-0" disabled={!doc.requestable} checked={ticked(doc)} onCheckedChange={value => tick([doc], value === true)} aria-label={`Request ${doc.name} from ${owner.name}`} />
                <span className="min-w-0 flex-1 text-[13px] leading-5"><span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-medium break-words">{doc.name}</span><span className={`text-[11px] font-semibold ${doc.status === 'rejected' ? 'text-destructive' : 'text-muted-foreground'}`}>{NEEDED_LABEL[doc.status]}{doc.asked && ' · asked again'}</span></span>{doc.reason && <span className="block text-xs leading-4 text-muted-foreground">{doc.reason}</span>}</span></label></li>)}</ul> : <p className="text-xs leading-5 text-muted-foreground">None</p>}
            </section>)}</div>}</li>; })}</ul>
      </section>}

      {showing.map(person => { const old = person.applicant && supersededId(person.applicant.doc_id_type, applicantUploads(person.applicant));
        return <section key={person.key} aria-label={`${person.name}’s documents`} data-testid="deal-documents-applicant" data-person={person.name} className="space-y-3">
          {head(person.name, people.length > 1 ? person.primary ? 'Primary applicant' : 'Co-applicant' : '', statuses(person))}
          {reach(person)}
          {person.applicant && find ? <BrokerDocuments find={find} applicant={person.applicant} deal={sectionsOf(mine(person.key))} select={factFindSelect(person.key)} dealRemoved={removedOf(person.key)} onRequestMore={canRequest ? () => startRequest(person.key) : undefined} onChanged={onChanged} onSample={onSample} />
            : <div className="space-y-4">{mine(person.key).length > 0 ? dealOnly(mine(person.key)) : !deal?.loading && <p className="text-sm text-muted-foreground">Nothing requested yet.</p>}<RemovedRequests sample={sample} rows={removedOf(person.key)} /></div>}
          {old && <p className="text-xs text-muted-foreground" data-testid="superseded-id">Superseded ID: {old.label} — {old.files} file{old.files === 1 ? '' : 's'} kept, not counted</p>}
        </section>; })}
    </div>
    {(savedList || deal || history || extra || moved.length > 0) && <details className="group rounded-xl border border-border bg-card" data-testid="other-tools"><summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden"><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden /><span className="min-w-0"><span className="block text-sm font-semibold">Other tools</span><span className="block text-[13px] leading-5 text-muted-foreground">People on this deal, automatic reminders, what’s already requested and history</span></span></summary>
      <div className="divide-y divide-border border-t border-border px-4 pb-3">{deal?.tools}{extra && <OtherTool title="Automatic reminders">{extra}</OtherTool>}{savedList && <OtherTool title="What’s already requested" about="See who was emailed, change a year, or take something off the list. This never emails anyone.">{savedList}{deal?.duplicates}</OtherTool>}{!savedList && deal?.duplicates && <div className="py-4">{deal.duplicates}</div>}{(history || moved.length > 0) && <OtherTool title="History">{moved.length > 0 && <ul className="space-y-1 text-[13px] leading-5 text-muted-foreground" data-testid="was-shared">{moved.map(row => <li key={row.id}>{row.text}</li>)}</ul>}{history}</OtherTool>}</div></details>}
    {selected.length > 0 && <div role="region" aria-label="Documents selected to request" data-testid="selection-bar" data-count={selected.length} className="docs-in sticky bottom-3 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5 shadow-lg">
      <Button size="sm" className="h-11 sm:h-9 gap-2 px-4" data-testid="request-selected" onClick={() => setAsking(selected)}><Send className="h-4 w-4" />Request selected ({selected.length})</Button><Button variant="ghost" size="sm" className="h-11 sm:h-9 text-muted-foreground" onClick={() => tick(open, false)}>Clear</Button>
      <p className="min-w-0 text-[13px] leading-5"><span className="font-semibold">{going.map(group => `${first(group.person.name)} ${group.documents.length}`).join(' · ')}</span><span className="text-muted-foreground"> — {going.length === 1 ? 'one email' : 'one email each'}, after you review</span></p></div>}
    {deal?.pack && <LenderPack open={deal.pack.open} onClose={() => deal.pack!.setOpen(false)} leadId={deal.pack.leadId} sample={sample} people={people} documents={packDocuments({ find, people, rows: deal.pack.rows, needed: deal.needed.map(doc => doc.id) })} loading={deal.loading} unread={!canRequest || deal.pack.unread} onRefresh={async () => { await Promise.all([deal.pack!.refresh(), onChanged?.()]); }} />}
    <ReRequestDialog open={!!asking} groups={requestGroups(people, asking ?? [])} find={find} sample={sample} copies={ids => deal?.copies(ids) ?? []} onClose={() => setAsking(null)} onSent={() => setTicks({})} onDealSent={deal?.afterSend} onDone={onChanged} onSample={onSample} />
    <ReRequestDialog open={!!whole} purpose={whole?.purpose} groups={requestGroups(people, whole?.docs ?? [])} find={find} sample={sample} copies={ids => deal?.copies(ids) ?? []} onClose={() => setWhole(null)} onSent={() => setTicks({})} onDealSent={deal?.afterSend} onDone={onChanged} onSample={onSample} />
    <RequestFlow open={flow} person={flowPerson} find={find} people={people} docs={flowDocs} templates={deal?.templates ?? []} picks={picks} onPicks={setPicks} onPerson={setFlowPerson} onClose={closeRequest}
      onReview={() => { setDraft(draftRequest({ find, people, picks, docs: flowDocs, bankUrl: deal?.bankUrl })); setFlow(false); }} />
    <ReRequestDialog open={!!draft} draft={review} groups={draft?.groups ?? []} find={find} sample={sample} copies={ids => deal?.copies(ids, draft?.rows) ?? []} onClose={closeRequest} onDealSent={deal?.afterSend} onDone={onRequested ?? onChanged} onSample={onSample} />
  </div>;
}
