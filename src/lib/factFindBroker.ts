// Pure helpers behind the broker Fact Finds list, detail and deal card: link state, document states,
// overall progress and the audit trail are all derived from saved records, never stored separately.
import { dealProgress, type FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';
import { checklistDuplicates, type DealDocument } from '../../supabase/functions/_shared/dealChecklist';
import type { UpdateEntries } from '../../supabase/functions/_shared/documentUpdates';
import type { AssistantRequest } from './factFindAssistant';
import { entryText, type CloseEntry } from './closeFile';
import { formatDeadline, formatWhen } from '../../supabase/functions/_shared/melbourneTime';
import { BANKSTATEMENTS_RECEIVED, awaitingRequest, checklistFor, documentCatalogue, documentProgress, hasRequest, isManualMode, itemState, stateWaiting, type DocItem, type DocRequest, type DocStateKey, type DocUpload } from '../../supabase/functions/_shared/factFindDocuments';

export type FactFindLinkRow = { id: string; created_at: string; expires_at: string; revoked_at: string | null; sent_to: string | null };
export type FactFindFileRow = { id: string; file_name: string; file_path?: string; file_size?: number | null; uploaded_at: string; /** What the upload page noticed (documentChecks). */ checks?: unknown };
export type FactFindRequestRow = { id?: string; name?: string; fact_find_item: string | null; status: string; rejection_reason?: string | null; reviewed_at?: string | null; superseded_at?: string | null; /** Taken off the client's list by a broker; the row and its files are kept. */ removed_at?: string | null; file_name?: string | null; uploaded_at?: string | null; /** Files up to here were rejected, then replaced. */ rejected_copies_before?: string | null; document_request_files: FactFindFileRow[] };
export type FactFindApplicantRow = {
  id: string; name: string; display_order: number; current_step: number; revision: number; answers: FactFindAnswers; updated_at?: string | null;
  signed_at: string | null; signature_name: string | null; declaration_text: string | null; signature_ip: string | null;
  added_by_applicant_id?: string | null; entered_by_applicant_id?: string | null; partner_entered_at?: string | null;
  email?: string | null; phone?: string | null; /** Their place on the deal's own people list. */ source_applicant_id?: string | null; invited_at?: string | null; invited_to?: string | null; pack_path?: string | null; pack_generated_at?: string | null;
  doc_id_type?: string | null; /** 'manual' once signed under the broker-request flow; empty keeps the automatic checklist. */ doc_mode?: string | null; /** What the broker has requested from this applicant. */ doc_request?: DocRequest | null; doc_waived?: Record<string, { at?: string } | unknown> | null; /** Asked of them by item key; without `sent_at` it has not been emailed yet. */ doc_updates?: UpdateEntries | null;
  document_requests?: FactFindRequestRow[]; fact_find_links?: FactFindLinkRow[];
  fact_find_consents: { typed_name: string; accepted_at: string; ip: string | null; privacy_version: string; privacy_text: string; user_agent: string }[];
};
export type StageMove = { at: string; by?: string | null; by_name?: string | null; from: string; to: string; /** Made by the system when the last applicant signed (or when existing signed records were first placed). */ auto?: boolean; reason?: string; /** Set when the deal was also moved on the Onboarding board. */ deal_from?: string | null; deal_to?: string | null };
/** One confirmed document request or change to it, as the database function records it. */
export type RequestEntry = { at: string; by?: string | null; by_name?: string | null; first?: boolean; /** One document taken off the list; files already sent are kept. */ removal?: boolean; /** One document marked as not needed, or needed again, with the reason given. */ waiver?: 'waived' | 'restored'; reason?: string; files_kept?: number; /** Requested while the fact find was not completed: no stage or deal move. */ before_completion?: boolean; applicants?: { applicant: string; /** What a waiver was about. */ documents?: string[]; added?: string[]; removed?: string[]; /** Year or period changes on items already requested, e.g. "Income statement: 2025 → 2026". */ years?: string[] }[]; stage_from?: string | null; stage_to?: string | null; deal_from?: string | null; deal_to?: string | null };
/** One email a broker sent from Connect, as the database records it. Never the message or the link itself. */
export type EmailEntry = { at: string; by?: string | null; by_name?: string | null; kind?: string; to?: string; subject?: string; resend_id?: string; link_included?: boolean; link_id?: string | null; /** Automatic document reminders only: the day in the sequence and how many items were still outstanding. */ day?: number; outstanding?: number };
/** One internal "Next steps" tick: who and when. */
export type StepTick = { at: string; by?: string | null; by_name?: string | null };
export type StepEntry = StepTick & { step: string; done: boolean };
/** A pause, resume or extension of the automatic close-off on this file. */
export type HoldEntry = { at: string; by?: string | null; by_name?: string | null; action: 'pause' | 'resume' | 'extend' | 'clear_extension'; until?: string | null; reason?: string | null };
/** One automatic reminder, skip, failure or close, as the sending job recorded it. */
export type ReminderLogRow = { id: string; reminder_key: string; status: 'sending' | 'sent' | 'skipped' | 'failed' | 'closed'; reason?: string | null; sent_to?: string | null; subject?: string | null; due_at?: string | null; close_at?: string | null; link_id?: string | null; test?: boolean; cycle_at: string; created_at: string; updated_at?: string | null };
/** A document requested on the deal itself, outside the fact-find checklist. */
export type DealDocumentRow = DealDocument & { status: string; removed_at?: string | null; fact_find_applicant_id?: string | null };
export type LeadApplicantRow = { id: string; lead_id: string; display_order: number | null };
export type FactFindRow = { id: string; deal_id: string; broker_id?: string; status: string; progress_pct: number; created_at?: string; doc_purpose?: string | null; email_history?: EmailEntry[] | null; next_steps?: Record<string, StepTick> | null; next_steps_history?: StepEntry[] | null; /** What Damian has asked the assistant to do, with its status and any draft. */ fact_find_assistant_requests?: AssistantRequest[] | null; close_off_paused?: boolean | null; close_off_extended_until?: string | null; close_off_history?: HoldEntry[] | null; fact_find_reminder_log?: ReminderLogRow[] | null; /** Stage a broker set by hand; empty means it is worked out from signatures and documents. */ stage?: string | null; stage_basis?: string | null; stage_set_at?: string | null; stage_history?: StageMove[] | null; request_history?: RequestEntry[] | null; leads?: { first_name: string | null; last_name: string | null; opportunity_name?: string | null; email?: string | null; /** The deal's own stage, and its close/reopen history. */ status?: string | null; wip_status?: string | null; close_history?: CloseEntry[] | null; document_requests?: DealDocumentRow[] } | null; /** The deal's own active document requests, attached by withDealDocuments when the fact find is loaded. */ deal_documents?: DealDocumentRow[]; fact_find_applicants: FactFindApplicantRow[] };
export const FACT_FIND_SELECT = '*,leads(first_name,last_name,opportunity_name,email,status,wip_status,close_history,document_requests(lead_id,name,status,requested_at,removed_at,applicant_id,is_mir,file_name,fact_find_item,fact_find_applicant_id)),fact_find_assistant_requests(id,step,status,reason,proposal,proposal_status,created_at,updated_at),fact_find_reminder_log(id,reminder_key,status,reason,sent_to,subject,due_at,close_at,link_id,test,cycle_at,created_at,updated_at),fact_find_applicants(*,fact_find_consents(*),fact_find_links(id,created_at,expires_at,revoked_at,sent_to),document_requests(id,name,fact_find_item,status,rejection_reason,reviewed_at,superseded_at,removed_at,file_name,uploaded_at,rejected_copies_before,document_request_files(id,file_name,file_path,file_size,uploaded_at,checks)))';

export const consentsOf = (applicant: FactFindApplicantRow) => Array.isArray(applicant.fact_find_consents) ? applicant.fact_find_consents : applicant.fact_find_consents ? [applicant.fact_find_consents as never] : [];
export const applicantUploads = (applicant: FactFindApplicantRow): DocUpload[] => (applicant.document_requests ?? []).map(row => ({ item: row.fact_find_item, status: row.status, rejection_reason: row.rejection_reason, external: row.file_name === BANKSTATEMENTS_RECEIVED, files: row.document_request_files ?? [] }));
/** The client counts as asked once a link has been issued for them or an invitation emailed. */
export const applicantRequested = (applicant: FactFindApplicantRow) => !!applicant.invited_at || (applicant.fact_find_links ?? []).length > 0;

export type DocLine = { item: DocItem; state: DocStateKey; files: FactFindFileRow[]; reason?: string | null; /** Marked received through BankStatements, with no file. */ external?: boolean };
/** One applicant's checklist with a state per item, or null until they have signed and a purpose is chosen. */
export function applicantDocuments(applicant: FactFindApplicantRow, purpose?: string | null) {
  // Documents can be requested before the fact find is completed, so a request alone gives the applicant a checklist.
  if (!applicant.signed_at && !hasRequest(applicant.doc_request)) return null;
  const uploads = applicantUploads(applicant); const requested = applicantRequested(applicant);
  const items = checklistFor({ purpose, idType: applicant.doc_id_type, answers: applicant.answers, mode: applicant.signed_at ? applicant.doc_mode : 'manual', request: applicant.doc_request, uploads });
  if (!items) return null;
  const lines: DocLine[] = items.map(item => {
    const upload = uploads.find(u => u.item === item.key);
    return { item, state: item.placeholder && !(item.key in (applicant.doc_waived ?? {})) ? (requested ? 'requested' : 'needed') : itemState(item.key, uploads, { waived: applicant.doc_waived, requested }), files: (upload?.files ?? []) as FactFindFileRow[], reason: upload?.rejection_reason, external: !!upload?.external };
  });
  // Optional items (asked only if they apply) are never waited on.
  return { ...documentProgress(items, uploads, applicant.doc_waived), lines, waiting: lines.filter(line => !line.item.optional && stateWaiting(line.state)) };
}

export type LinkState = { state: 'none' | 'active' | 'expired' | 'cancelled'; reissued: boolean; expires: string | null; label: string };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
/** Whether the applicant currently holds a working personal link, and whether an earlier one was replaced. */
export function linkState(links: FactFindLinkRow[] | undefined, now = Date.now()): LinkState {
  const all = links ?? []; const reissued = all.some(link => link.revoked_at);
  const live = all.filter(link => !link.revoked_at && new Date(link.expires_at).getTime() > now);
  if (live.length) { const expires = live.map(link => link.expires_at).sort().at(-1)!; return { state: 'active', reissued, expires, label: `${reissued ? 'Reissued · active' : 'Active'} · expires ${day(expires)}` }; }
  if (!all.length) return { state: 'none', reissued: false, expires: null, label: 'No link issued yet' };
  const lapsed = all.filter(link => !link.revoked_at).map(link => link.expires_at).sort().at(-1);
  return lapsed ? { state: 'expired', reissued, expires: lapsed, label: `Expired ${day(lapsed)}` } : { state: 'cancelled', reissued, expires: null, label: 'Cancelled — issue a new link' };
}

/** The deal's own requests that have been sent to the client: never fact-find checklist rows, removed ones or ones not sent yet. */
export const ownDealDocuments = (find: FactFindRow) => (find.leads?.document_requests ?? []).filter(doc => !!doc.requested_at && !doc.removed_at && doc.status !== 'waived' && !doc.fact_find_item && !doc.fact_find_applicant_id);
/** Of those, the ones really asked for on the deal: a duplicate of a checklist item is asked for through the checklist (shared rule). */
export function activeDealDocuments(find: FactFindRow, leadApplicants: LeadApplicantRow[] = []) {
  const duplicate = checklistDuplicates([find], leadApplicants);
  return ownDealDocuments(find).filter(doc => !duplicate(doc));
}
/**
 * True while someone has signed and any active document request is not Checked OK. Received is not enough: the
 * reminders and the client's page use itemComplete for that, this does not. Optional, waived and removed items never
 * hold it up, nor does a file sent before anything was requested from that applicant. A record still waiting for its
 * automatic checklist to start counts as outstanding.
 */
export function awaitingDocuments(find: FactFindRow) {
  return find.fact_find_applicants.some(applicant => { if (!applicant.signed_at || awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request })) return false; const documents = applicantDocuments(applicant, find.doc_purpose); return !documents || documents.lines.some(line => !line.item.optional && line.state !== 'checked' && !(line.item.key in (applicant.doc_waived ?? {}))); })
    || (find.fact_find_applicants.some(applicant => applicant.signed_at) && (find.deal_documents ?? []).some(doc => doc.status !== 'approved'));
}

// ── Journey stage ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Pending fact find → Fact find completed → Documents requested → Documents complete. The stage is worked out from the
// saved records unless a broker moved it by hand; a manual stage holds until real progress overtakes it.
export const JOURNEY_STAGES = ['pending_fact_find', 'fact_find_completed', 'documents_requested', 'documents_complete'] as const;
export type JourneyStage = typeof JOURNEY_STAGES[number];
export const JOURNEY_LABEL: Record<JourneyStage, string> = { pending_fact_find: 'Pending fact find', fact_find_completed: 'Fact find completed — awaiting review', documents_requested: 'Documents requested', documents_complete: 'Documents complete' };
export const isJourneyStage = (value: unknown): value is JourneyStage => typeof value === 'string' && (JOURNEY_STAGES as readonly string[]).includes(value);
const stageRank = (stage: JourneyStage) => JOURNEY_STAGES.indexOf(stage);
const overallStatus = (find: FactFindRow) => dealProgress(find.fact_find_applicants.map(applicant => ({ ...applicant, consented: consentsOf(applicant).length > 0 }))).status;
/** Signed under the manual flow: documents are asked for only once a broker confirms a request. */
export const manualFlow = (find: FactFindRow) => find.fact_find_applicants.some(applicant => !!applicant.signed_at && isManualMode(applicant.doc_mode));
/** A broker has confirmed a document request for at least one applicant. */
export const documentsRequested = (find: FactFindRow) => find.fact_find_applicants.some(applicant => hasRequest(applicant.doc_request));
/** Signed and waiting for the broker to review it and choose what to ask for. */
export const awaitingReview = (find: FactFindRow) => manualFlow(find) && !documentsRequested(find);
/**
 * Where the records alone put a fact find. Once every applicant has signed it is Fact find completed until a broker
 * requests documents, then Documents requested, then Documents complete once every active request,
 * the deal's own included, is Checked OK. Records
 * signed before the manual flow keep their automatic checklist, so they read Documents requested as soon as signed.
 */
export function derivedStage(find: FactFindRow): JourneyStage {
  if (overallStatus(find) !== 'signed') return 'pending_fact_find';
  if (awaitingReview(find)) return 'fact_find_completed';
  return awaitingDocuments(find) ? 'documents_requested' : 'documents_complete';
}
/**
 * The stage to show. A manual move wins, so a reload never undoes it; automatic progress takes over only when the
 * derived stage has changed since that move (`basis`) AND is further along than the manual stage.
 */
export function resolveStage(manual: unknown, basis: unknown, derived: JourneyStage): JourneyStage {
  if (!isJourneyStage(manual)) return derived;
  return stageRank(derived) > stageRank(manual) && derived !== basis ? derived : manual;
}
export const journeyStage = (find: FactFindRow) => resolveStage(find.stage, find.stage_basis, derivedStage(find));
export const nextStage = (stage: JourneyStage): JourneyStage | null => JOURNEY_STAGES[stageRank(stage) + 1] ?? null;
/** Kanban columns: every stage is present, in journey order, even when empty. */
export function groupByStage(finds: FactFindRow[]) {
  const columns = Object.fromEntries(JOURNEY_STAGES.map(stage => [stage, [] as FactFindRow[]])) as Record<JourneyStage, FactFindRow[]>;
  for (const find of finds) columns[journeyStage(find)].push(find);
  return columns;
}
/** The fact find as it reads straight after a manual move, mirroring what the database function saves. */
export function applyStageMove(find: FactFindRow, to: JourneyStage, byName: string, at = new Date().toISOString()): FactFindRow {
  const from = journeyStage(find);
  if (from === to) return find;
  return { ...find, stage: to, stage_basis: derivedStage(find), stage_set_at: at, stage_history: [...(find.stage_history ?? []), { at, by_name: byName, from, to }] };
}
/** What deleting a fact find takes with it, for the confirmation wording. */
export function deletionSummary(find: FactFindRow) {
  const requests = find.fact_find_applicants.flatMap(applicant => applicant.document_requests ?? []);
  return { applicants: find.fact_find_applicants.length, links: find.fact_find_applicants.reduce((sum, applicant) => sum + (applicant.fact_find_links ?? []).length, 0), items: requests.length, files: requests.reduce((sum, request) => sum + (request.document_request_files ?? []).length, 0) };
}

export type DealFactFindState = { key: 'not_started' | 'in_progress' | 'awaiting_documents' | 'documents_requested' | 'complete'; pending: boolean; label: string; detail: string; /** What joins the label and the detail on a chip; ' · ' unless set. */ join?: string };
/** The chip's words, the same on every card, row and header. */
export const stateText = (state: DealFactFindState) => state.pending ? `${state.label}${state.join ?? ' · '}${state.detail}` : state.label;
const STATE_DETAIL = { not_started: 'Not started', in_progress: 'In progress', awaiting_documents: 'Awaiting documents', documents_requested: 'Documents requested', complete: 'Completed, documents checked OK' } as const;
/** The deal's fact-find state: pending until the journey stage reaches Documents complete (every applicant signed and every document Checked OK, or moved there by a broker). */
export function dealFactFindState(find: FactFindRow): DealFactFindState {
  // Follows the journey stage, so a manual move shows the same on deal cards as on the Fact Finds page.
  const stage = journeyStage(find);
  const key = stage === 'documents_complete' ? 'complete' : stage === 'documents_requested' ? 'documents_requested' : stage === 'fact_find_completed' ? 'awaiting_documents' : overallStatus(find) === 'not_started' ? 'not_started' : 'in_progress';
  // Signed under the manual flow with nothing requested yet: the broker's review is what is outstanding, not documents.
  // The first words name what is outstanding now, so a signed fact find never still reads "Pending fact find".
  const review = key === 'awaiting_documents' && awaitingReview(find);
  const label = key === 'complete' ? 'Fact find complete' : key === 'documents_requested' ? 'Pending documents' : key === 'awaiting_documents' ? 'Fact find completed' : 'Pending fact find';
  // Submitted and waiting for the broker: the chip reads "Fact find completed — awaiting review".
  // Documents asked for before the fact find is finished: the fact find is still what is pending, and the chip says documents are out too.
  const early = (key === 'not_started' || key === 'in_progress') && documentsRequested(find) && find.fact_find_applicants.some(applicant => (applicantDocuments(applicant, find.doc_purpose)?.waiting.length ?? 0) > 0);
  return { key, pending: key !== 'complete', label, detail: review ? 'awaiting review' : early ? `${STATE_DETAIL[key]} · documents outstanding` : STATE_DETAIL[key], ...(review ? { join: ' — ' } : {}) };
}

export type AuditEvent = { at: string; text: string; kind: 'created' | 'link' | 'invite' | 'consent' | 'signed' | 'upload' | 'review' | 'stage' | 'request' | 'email' | 'closed' | 'reopened' | 'step' | 'hold' | 'auto' };
const list = (names?: string[]) => (names ?? []).join(', ');
/** One line for a confirmed request or a change to it: who, what was added or removed, and any stage or deal move it caused. */
export function requestEntryText(entry: RequestEntry, many = true) {
  if (entry.waiver) return `${entry.waiver === 'restored' ? 'Needed again' : 'Marked as not needed'}: ${(entry.applicants ?? []).map(person => `${list(person.documents)}${many ? ` — ${person.applicant}` : ''}`).join(' · ')}${entry.reason ? ` · Reason: ${entry.reason}` : ''}${entry.by_name ? ` — by ${entry.by_name}` : ''}`;
  const parts = (entry.applicants ?? []).map(person => { const changes = [person.added?.length ? `added ${list(person.added)}` : '', person.removed?.length ? `removed ${list(person.removed)}` : '', person.years?.length ? `year changed — ${list(person.years)}` : ''].filter(Boolean).join('; ') || 'nothing beyond what is already in'; return many ? `${person.applicant}: ${changes}` : changes; });
  return `${entry.removal ? 'Document request removed' : entry.first ? 'Documents requested' : 'Document request changed'}${parts.length ? ` — ${parts.join(' · ')}` : ''}${entry.by_name ? ` — by ${entry.by_name}` : ''}${entry.stage_to && isJourneyStage(entry.stage_to) ? ` · stage: ${isJourneyStage(entry.stage_from) ? JOURNEY_LABEL[entry.stage_from] : entry.stage_from ?? '—'} → ${JOURNEY_LABEL[entry.stage_to]}` : ''}${entry.deal_to ? ` · deal moved on the Onboarding board: ${entry.deal_from ?? '—'} → ${entry.deal_to}` : ''}${entry.before_completion ? ' · fact find not completed yet, so its stage and the deal were left as they are' : ''}${entry.files_kept ? ` · ${entry.files_kept} uploaded file${entry.files_kept === 1 ? '' : 's'} kept on record` : ''}`;
}
/** One line for an email sent from Connect: type, recipient, sender, subject and whether the secure link went with it. */
export const emailEntryText = (entry: EmailEntry) => entry.kind === 'document_reminder' ? `Automatic document reminder${entry.day != null ? ` (day ${entry.day})` : ''} emailed to ${entry.to ?? 'the client'}${entry.outstanding != null ? ` · ${entry.outstanding} document${entry.outstanding === 1 ? '' : 's'} still outstanding` : ''}` : `${entry.kind === 'document_request' ? 'Document request email' : 'Email'} sent to ${entry.to ?? 'the client'}${entry.by_name ? ` — by ${entry.by_name}` : ''}${entry.subject ? ` · Subject: “${entry.subject}”` : ''}${entry.link_included ? ' · secure link included' : ''}`;
/** Everything that has happened on a fact find, newest first, read from the saved records themselves. */
export function auditTrail(find: FactFindRow): AuditEvent[] {
  const events: AuditEvent[] = []; const many = find.fact_find_applicants.length > 1;
  if (find.created_at) events.push({ at: find.created_at, kind: 'created', text: 'Fact find created' });
  for (const move of find.stage_history ?? []) if (move?.at) events.push({ at: move.at, kind: 'stage', text: `Stage moved${move.auto ? ' automatically' : ''}: ${isJourneyStage(move.from) ? JOURNEY_LABEL[move.from] : move.from} → ${isJourneyStage(move.to) ? JOURNEY_LABEL[move.to] : move.to}${move.auto ? (move.reason === 'submitted' ? ' — fact find submitted by the client' : move.reason === 'signed' ? ' — fact find signed' : ' — already signed') : move.by_name ? ` — by ${move.by_name}` : ''}${move.deal_to ? ` · deal moved on the Onboarding board: ${move.deal_from ?? '—'} → ${move.deal_to}` : ''}` });
  // Closing the deal's file to Lost and reopening it are recorded on the deal and shown here too.
  for (const entry of find.leads?.close_history ?? []) if (entry?.at) events.push({ at: entry.at, kind: entry.kind, text: entryText(entry) });
  for (const entry of find.request_history ?? []) if (entry?.at) events.push({ at: entry.at, kind: 'request', text: requestEntryText(entry, many) });
  for (const entry of find.next_steps_history ?? []) if (entry?.at) events.push({ at: entry.at, kind: 'step', text: `Next steps — ${entry.done ? 'ticked' : 'unticked'}: ${stepLabel(entry.step)}${entry.by_name ? ` — by ${entry.by_name}` : ''}` });
  for (const entry of find.close_off_history ?? []) if (entry?.at) events.push({ at: entry.at, kind: 'hold', text: holdEntryText(entry) });
  for (const row of find.fact_find_reminder_log ?? []) if (row?.created_at && row.status !== 'sending') events.push({ at: row.updated_at ?? row.created_at, kind: 'auto', text: reminderLogText(row) });
  // A link added for a sent email (by a person or automatically) is part of that email's entry, not a separate "link issued" line.
  const emailLinks = new Set([...(find.email_history ?? []).map(entry => entry?.link_id), ...(find.fact_find_reminder_log ?? []).map(row => row?.link_id)].filter(Boolean));
  for (const entry of find.email_history ?? []) if (entry?.at) events.push({ at: entry.at, kind: 'email', text: emailEntryText(entry) });
  for (const applicant of find.fact_find_applicants) {
    const who = many ? ` — ${applicant.name}` : ''; const links = (applicant.fact_find_links ?? []).filter(link => !emailLinks.has(link.id));
    for (const link of links) {
      const made = new Date(link.created_at).getTime();
      const replaced = links.some(other => other.id !== link.id && other.revoked_at && Math.abs(new Date(other.revoked_at).getTime() - made) < 15_000);
      events.push(link.sent_to ? { at: link.created_at, kind: 'invite', text: `Invitation emailed to ${link.sent_to}${who}` }
        : { at: link.created_at, kind: 'link', text: `${replaced ? 'New link issued — earlier links cancelled' : 'Personal link issued'}${who}` });
    }
    // Invitations sent before each one was recorded on its link: only the latest is known.
    if (applicant.invited_at && !links.some(link => link.sent_to && Math.abs(new Date(link.created_at).getTime() - new Date(applicant.invited_at!).getTime()) < 120_000))
      events.push({ at: applicant.invited_at, kind: 'invite', text: `Invitation emailed to ${applicant.invited_to ?? 'the client'}${who}` });
    for (const consent of consentsOf(applicant)) events.push({ at: consent.accepted_at, kind: 'consent', text: `Consent given by ${consent.typed_name}` });
    if (applicant.partner_entered_at) events.push({ at: applicant.partner_entered_at, kind: 'consent', text: `Details entered by their partner${who}` });
    // Fact finds completed since 18 Dec 2026 are submitted without a signature; earlier ones were signed.
    if (applicant.signed_at) events.push({ at: applicant.signed_at, kind: 'signed', text: applicant.signature_name ? `Signed by ${applicant.signature_name}` : `Fact find submitted by ${applicant.name}` });
    if (applicant.pack_generated_at) events.push({ at: applicant.pack_generated_at, kind: 'signed', text: `Answer pack (PDF) created${who}` });
    for (const request of applicant.document_requests ?? []) {
      const name = (request.name ?? 'Document').trim();
      if (request.file_name === BANKSTATEMENTS_RECEIVED && request.uploaded_at) events.push({ at: request.uploaded_at, kind: 'upload', text: `Marked received via BankStatements: ${name}${who}` });
      for (const file of request.document_request_files ?? []) events.push({ at: file.uploaded_at, kind: 'upload', text: `Document uploaded: ${name} (${file.file_name})${who}` });
      if (request.reviewed_at && (request.status === 'approved' || request.status === 'rejected')) events.push({ at: request.reviewed_at, kind: 'review', text: `${request.status === 'approved' ? 'Checked OK' : 'Flagged'}: ${name}${request.status === 'rejected' && request.rejection_reason ? ` — ${request.rejection_reason}` : ''}${who}` });
    }
    const items = documentCatalogue(applicant.doc_id_type, applicant.answers, applicant.doc_request);
    for (const [key, entry] of Object.entries(applicant.doc_waived ?? {})) { const { at, reason } = (entry ?? {}) as { at?: string; reason?: string }; /* One with a reason is in the request history already. */ if (at && !reason) events.push({ at, kind: 'review', text: `Waived: ${items.find(item => item.key === key)?.name ?? key}${who}` }); }
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}
/**
 * The six internal steps after a fact find is completed, in order. `send_request` is the merged “Approve and send” step; choosing
 * documents (`select_documents`) was a step of its own until 30 Dec 2026. The database function accepts these keys and the older ones below.
 */
export const NEXT_STEP_KEYS = ['review', 'mycrm_pack', 'credit_check', 'send_request', 'review_documents', 'documents_complete'] as const;
/** `mycrm`, `hello_pack` and `select_documents` were separate steps until 30 Dec 2026: kept so earlier ticks still read in the history. */
export const NEXT_STEP_LABEL: Record<string, string> = { review: 'Review the fact find', mycrm_pack: 'Enter in MyCRM and send the Hello Pack', credit_check: 'Credit check', select_documents: 'Select the documents to request', send_request: 'Approve and send the document request', review_documents: 'Review uploaded documents', documents_complete: 'Documents complete', mycrm: 'Upload the fact find to MyCRM', hello_pack: 'Send the Hello Pack' };
export const stepLabel = (key: string) => NEXT_STEP_LABEL[key] ?? key;
const REMINDER_NAME: Record<string, string> = { day2_not_started: 'Day 2 reminder', day5_not_started: 'Day 5 reminder', day10_not_started: 'Day 7 reminder', started_not_signed: 'Started but not finished reminder', close_off_warning: 'Close-off warning', close_off_final: 'File closed email' };
/** One line for an automatic send, skip, failure or close. */
export function reminderLogText(row: ReminderLogRow) {
  const name = REMINDER_NAME[row.reminder_key] ?? row.reminder_key; const test = row.test ? 'TEST — ' : '';
  const deadline = row.close_at ? ` · deadline given: ${formatDeadline(new Date(row.close_at))}` : '';
  if (row.status === 'sent') return `${test}Automatic ${name} emailed to ${row.sent_to ?? 'the client'}${deadline}`;
  if (row.status === 'closed') return `${test}Automatic close-off: “file closed” email sent to ${row.sent_to ?? 'the client'}, file closed and moved to Lost`;
  return `${test}Automatic ${name} ${row.status === 'skipped' ? 'not sent' : 'failed'}: ${row.reason ?? 'no reason recorded'}`;
}
/** One line for a pause, resume or extension of the automatic close-off. */
export function holdEntryText(entry: HoldEntry) {
  const what = entry.action === 'pause' ? 'Automatic reminders and close-off paused' : entry.action === 'resume' ? 'Automatic reminders and close-off resumed'
    : entry.action === 'extend' ? `Close-off deadline extended to ${entry.until ? formatWhen(new Date(entry.until)) : 'a later date'} (Melbourne time)` : 'Close-off deadline extension removed';
  return `${what}${entry.by_name ? ` — by ${entry.by_name}` : ''}${entry.reason ? ` · Reason: ${entry.reason}` : ''}`;
}
/** The most recent thing that happened, including a client saving answers. */
export function lastActivity(find: FactFindRow) {
  const times = [...auditTrail(find).map(event => event.at), ...find.fact_find_applicants.flatMap(applicant => applicant.updated_at ? [applicant.updated_at] : [])].map(at => new Date(at).getTime());
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}
export function daysSince(iso: string | null, now = Date.now()) {
  if (!iso) return '';
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'Active today' : days === 1 ? 'Active yesterday' : `Active ${days} days ago`;
}
export const findName = (find: FactFindRow) => find.leads?.opportunity_name?.trim() || `${find.leads?.first_name ?? ''} ${find.leads?.last_name ?? ''}`.trim() || find.fact_find_applicants.find(a => a.display_order === 0)?.name || 'Fact find';
