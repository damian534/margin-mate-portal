import { CircleCheck, Clock, IdCard, Landmark } from 'lucide-react';
import { applicantDocuments, type FactFindApplicantRow } from '@/lib/factFindBroker';
import { BANKSTATEMENTS_CHIP, awaitingRequest, purposeLabel } from '../../../supabase/functions/_shared/factFindDocuments';
import { brokerSummary } from '@/lib/brokerDocuments';
import { applicantStatuses, documentsLabel, type DocumentsMeasure } from '@/lib/dealProgress';
import { StateChip } from './FactFindLook';

/** Shown on bank-statement items: these are requested through the brokerage's BankStatements link, and the broker records their arrival. */
export const BankStatementsChip = () => <span data-testid="bank-chip" className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 text-primary px-2 py-0.5 text-[11px] font-semibold"><Landmark className="w-3 h-3" aria-hidden />{BANKSTATEMENTS_CHIP}</span>;

/** ID received, from the real upload records. Shown in the fact find's detail view only, never on board cards or list rows. */
export const IdIndicator = ({ received }: { received: boolean }) => <span data-testid="id-received" data-received={received} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${received ? 'bg-success/10 text-success border-success/30' : 'bg-muted text-foreground border-border'}`}><IdCard className="w-3 h-3" aria-hidden />ID {received ? 'received' : 'not received'}</span>;

/** Nothing left for the client to send. The green tick is kept for when the broker has checked it all too. */
const NothingWaiting = ({ measure, done }: { measure: DocumentsMeasure; done: string }) => measure.toCheck > 0
  ? <span className="inline-flex items-center gap-1 font-medium" data-testid="all-uploaded"><Clock className="h-3.5 w-3.5 text-warning" aria-hidden />Everything uploaded — {measure.toCheck} awaiting check</span>
  : <span className="inline-flex items-center gap-1 font-medium text-success"><CircleCheck className="h-3.5 w-3.5" aria-hidden />{done}</span>;

/** "Waiting on" for one applicant: documents uploaded x of y and how many are checked, ID received and every outstanding item by name with its state. The reviewable list is BrokerDocuments. */
export function WaitingOn({ applicant, purpose, limit, dense = false }: { applicant: FactFindApplicantRow; purpose?: string | null; /** One wrapped line for the compact list. */ dense?: boolean; /** Most outstanding items to name before "+ n more". */ limit?: number }) {
  const documents = applicantDocuments(applicant, purpose);
  const measure = brokerSummary(applicantStatuses(applicant, purpose));
  if (dense) {
    const waiting = documents?.waiting ?? []; const first = limit ? waiting.slice(0, limit) : waiting; const rest = waiting.length - first.length;
    return <div className="contents" data-testid="waiting-on">
      <span className="font-medium" data-testid="documents-count">{documents ? `Documents: ${documentsLabel(measure)}` : 'No docs requested yet'}</span>
      {documents && (waiting.length ? <><span className="text-muted-foreground">Waiting on:</span><ul className="contents" data-testid="waiting-items">{first.map(line => <li key={line.item.key} className="inline-flex items-center gap-1 min-w-0 list-none"><span className="break-words">{line.item.name}</span><StateChip state={line.state} /></li>)}{rest > 0 && <li className="list-none text-muted-foreground">+{rest} more</li>}</ul></>
        : <NothingWaiting measure={measure} done="Nothing outstanding from the client" />)}
    </div>;
  }
  if (!documents) return <div className="space-y-1.5 text-sm" data-testid="waiting-on">
    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Documents</span><IdIndicator received={false} /></div>
    <p className="text-muted-foreground">{applicant.signed_at ? 'No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.' : 'No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.'}</p>
  </div>;
  const shown = limit ? documents.waiting.slice(0, limit) : documents.waiting; const more = documents.waiting.length - shown.length;
  return <div className="space-y-3 text-sm" data-testid="waiting-on">
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-medium" data-testid="documents-count">Documents: {documentsLabel(measure)}</span>
      <IdIndicator received={documents.idReceived} />
      {purpose && <span className="text-xs text-muted-foreground">{purposeLabel(purpose)}</span>}
    </div>
    {awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request }) && <p className="text-muted-foreground" data-testid="awaiting-request">No documents requested yet — staff can manually select and request documents now, before the fact find is completed.</p>}
    {documents.waiting.length ? <div className="space-y-1.5"><p className="ff-eyebrow">Waiting on</p><ul className="flex flex-wrap gap-x-4 gap-y-1.5" data-testid="waiting-items">{shown.map(line => <li key={line.item.key} className="inline-flex items-center gap-1.5 min-w-0"><span className="break-words">{line.item.name}</span><StateChip state={line.state} /></li>)}{more > 0 && <li className="text-muted-foreground">+ {more} more</li>}</ul></div>
      : <NothingWaiting measure={measure} done="Nothing outstanding — everything on the checklist is checked or waived." />}
  </div>;
}
