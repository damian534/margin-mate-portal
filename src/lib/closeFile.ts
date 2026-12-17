// Pure rules for "Close file / move to Lost" and "Reopen": the words every dialog and toast shows, what the screen
// changes, and how a close or reopen is run and reported. The database functions deal_close_to_lost and
// deal_reopen_to_onboarding do the saving; nothing here reads or writes the database, and nothing is ever deleted.
import type { FactFindRow } from './factFindBroker';

/** One line of a deal's close/reopen history, as the database functions write it. */
export type CloseEntry = {
  kind: 'closed' | 'reopened'; at: string; by?: string | null; by_name?: string | null;
  /** Closed: the broker's reason (empty when none was given), where the deal was, and the links that stopped working. */
  reason?: string | null; from_status?: string | null; from_wip_status?: string | null; from_label?: string | null; lost_status?: string | null; links_revoked?: number; links_active?: number;
  /** Closed by the manual close-off: the address the close-off email went to, its subject, and the document portal links switched off. */
  emailed_to?: string | null; email_subject?: string | null; portal_links_revoked?: number; portal_links_active?: number;
  /** Reopened: where the deal went, and whether that was the stage it had been closed from. */
  to_status?: string | null; to_wip_status?: string | null; to_label?: string | null; known?: boolean;
};
export interface CloseLead { id: string; status: string; wip_status?: string | null; close_history?: CloseEntry[] | null }
export interface StageName { name: string; label: string }

export const REASON_MAX = 300;
export const FALLBACK_STAGE: StageName = { name: 'pending_fact_find', label: 'Pending Fact Find' };
/** A readable name for a stage that has no label saved. */
export const prettyStage = (name: string) => name.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const history = (lead: Pick<CloseLead, 'close_history'> | null | undefined) => Array.isArray(lead?.close_history) ? lead!.close_history! : [];

/** The close this deal is still under: its latest entry, when that entry is a close. Empty once it has been reopened. */
export const lastClose = (lead: Pick<CloseLead, 'close_history'> | null | undefined) => { const last = history(lead).at(-1); return last?.kind === 'closed' ? last : null; };

/** The most recent close in the history, reopened since or not: links cancelled then stay cancelled. */
export const latestClose = (lead: Pick<CloseLead, 'close_history'> | null | undefined) => [...history(lead)].reverse().find(entry => entry.kind === 'closed') ?? null;

/** Where reopening returns a deal: the Onboarding stage it was closed from when that is known and still exists, otherwise Pending Fact Find. */
export function reopenStage(lead: Pick<CloseLead, 'close_history'>, onboardingStages: StageName[], /** Whether a stage name sits on the Onboarding board; defaults to the list given. */ isOnboarding: (name: string) => boolean = name => onboardingStages.some(item => item.name === name)): StageName & { known: boolean } {
  const closed = lastClose(lead); const from = closed?.from_wip_status;
  if (from && isOnboarding(from)) return { name: from, label: onboardingStages.find(item => item.name === from)?.label ?? closed?.from_label ?? prettyStage(from), known: true };
  const fallback = onboardingStages.find(item => item.name === FALLBACK_STAGE.name) ?? FALLBACK_STAGE;
  return { name: fallback.name, label: fallback.label, known: false };
}

/** Personal links that still work today on a fact find. */
export const activeLinkCount = (find: FactFindRow | null | undefined, now = Date.now()) =>
  (find?.fact_find_applicants ?? []).flatMap(applicant => applicant.fact_find_links ?? []).filter(link => !link.revoked_at && new Date(link.expires_at).getTime() > now).length;
/** The same fact find with every personal link cancelled, as the screen shows it after a close. Nothing is saved. */
export const withLinksRevoked = (find: FactFindRow, at: string): FactFindRow => ({ ...find, fact_find_applicants: find.fact_find_applicants.map(applicant => ({ ...applicant, fact_find_links: (applicant.fact_find_links ?? []).map(link => link.revoked_at ? link : { ...link, revoked_at: at }) })) });

export interface CloseTarget {
  lead: CloseLead; /** The client's name as the screen shows it. */ name: string; /** The Onboarding stage it sits in now. */ stageLabel?: string | null;
  /** False when the file is open but not on the Onboarding board (close-off only). */ onboarding?: boolean;
  /** Whether the deal has a fact find; unknown where the screen does not load it. */ hasFactFind?: boolean | null; /** Links that still work; unknown where the screen does not load them. */ links?: number | null;
}
export interface ReopenTarget { lead: CloseLead; name: string; stage: StageName & { known: boolean } }

/** The confirmation for closing a file. Built once, shown by the one dialog wherever the button is pressed. */
export function closeWording(target: CloseTarget) {
  const links = target.hasFactFind === false ? 'This deal has no fact find, so there is no personal link to cancel.'
    : target.links == null ? 'Any personal fact-find link is cancelled, so a link the client already has stops working.'
    : target.links === 0 ? 'There is no working personal fact-find link to cancel.'
    : `${count(target.links, 'personal fact-find link')} ${target.links === 1 ? 'is' : 'are'} cancelled, so the link the client already has stops working.`;
  return {
    title: `Close the file for ${target.name} and move it to Lost?`,
    lead: 'This is not a deletion. Nothing is removed and it can be reopened.',
    points: [
      `The deal leaves Onboarding${target.stageLabel ? ` (${target.stageLabel})` : ''} and moves to the Lost board.`,
      'Everything is kept: the contact, the lead and deal, the fact find and its answers, documents, notes, tasks and the timeline.',
      links,
      'No email, text or message is sent to anyone, and no workflow is started.',
      `It is recorded on the timeline with your name${target.stageLabel ? ` and the stage it was in, so reopening returns it to ${target.stageLabel}` : ''}. Cancelled links stay cancelled; issue a fresh one with “New link”.`,
    ],
    reasonLabel: 'Reason (optional)', reasonPlaceholder: 'e.g. Client went with another lender', action: 'Close file and move to Lost',
  };
}
/** The confirmation for reopening a file. */
export function reopenWording(target: ReopenTarget) {
  return {
    title: `Reopen the file for ${target.name}?`,
    lead: 'The deal moves from Lost back to Onboarding. Nothing else on the file changes.',
    points: [
      target.stage.known ? `It returns to ${target.stage.label}, the stage it was closed from.` : `It returns to ${target.stage.label}, because the stage it was closed from is not known.`,
      'Personal fact-find links that were cancelled stay cancelled. Use “New link” on the fact find when the client needs one.',
      'No email, text or message is sent to anyone, and no workflow is started.',
      'It is recorded on the timeline with your name.',
    ],
    action: 'Reopen and move to Onboarding',
  };
}

/** The manual close-off (email, then close) is for any open file. It must not run on one already on the Lost board, or on a settled loan. */
export const closeOffAllowed = (board: string | null | undefined) => !!board && board !== 'lost' && board !== 'settled';
/** Why the close-off is not offered, for the boards where it is not. */
export const closeOffBlockedReason = (board: string | null | undefined) => board === 'lost' ? 'This file is already closed and on the Lost board.' : board === 'settled' ? 'This loan has settled, so the file cannot be closed off.' : null;

export interface CloseApi { close: (leadId: string, reason: string | null) => Promise<CloseEntry>; reopen: (leadId: string) => Promise<CloseEntry> }
export type CloseOutcome = { ok: true; entry: CloseEntry } | { ok: false; error: string };
const message = (error: unknown) => (error instanceof Error && error.message) || 'Please try again.';
export const cleanReason = (reason: string | null | undefined) => (reason ?? '').trim().slice(0, REASON_MAX) || null;

/** Runs a close through the one database step, which changes everything or nothing. A failure is returned, never hidden. */
export async function performClose(target: CloseTarget, reason: string | null | undefined, api: CloseApi): Promise<CloseOutcome> {
  try { const entry = await api.close(target.lead.id, cleanReason(reason)); if (entry?.kind !== 'closed') throw new Error('The file was not closed. Please try again.'); return { ok: true, entry }; }
  catch (error) { return { ok: false, error: message(error) }; }
}
/** Runs a reopen through the one database step. Links are never touched. */
export async function performReopen(target: ReopenTarget, api: CloseApi): Promise<CloseOutcome> {
  try { const entry = await api.reopen(target.lead.id); if (entry?.kind !== 'reopened') throw new Error('The file was not reopened. Please try again.'); return { ok: true, entry }; }
  catch (error) { return { ok: false, error: message(error) }; }
}

/** Sample mode: the entry the screen pretends was written. Nothing is called or saved. */
export const sampleCloseEntry = (target: CloseTarget, reason: string | null | undefined, lostStatus: string, at = new Date().toISOString()): CloseEntry => ({
  kind: 'closed', at, by: null, by_name: 'Sample Broker', reason: cleanReason(reason), from_status: target.lead.status, from_wip_status: target.lead.wip_status ?? null, from_label: target.stageLabel ?? null,
  lost_status: lostStatus, links_revoked: target.links ?? 0, links_active: target.links ?? 0,
});
export const sampleReopenEntry = (target: ReopenTarget, at = new Date().toISOString()): CloseEntry => {
  const from = lastClose(target.lead)?.from_status;
  return { kind: 'reopened', at, by: null, by_name: 'Sample Broker', to_status: from && !/parked|lost|archived|settled/i.test(from) ? from : 'in_progress', to_wip_status: target.stage.name, to_label: target.stage.label, known: target.stage.known };
};

/** What a close or reopen changes on the deal itself, for showing it at once without a reload. */
export function applyEntry<L extends CloseLead>(lead: L, entry: CloseEntry, lostStatus = 'lost'): L {
  const close_history = [...history(lead), entry]; const stage_entered_at = entry.at;
  return entry.kind === 'closed' ? { ...lead, status: entry.lost_status || lostStatus, wip_status: null, close_history, stage_entered_at }
    : { ...lead, status: entry.to_status || 'in_progress', wip_status: entry.to_wip_status || FALLBACK_STAGE.name, close_history, stage_entered_at };
}

export type CloseToast = { ok: boolean; title: string; description: string };
const SAMPLE = 'Sample mode — this screen only. Nothing was saved or sent.';
/** The toast after a close: names the client and says what happened, or that nothing changed. */
export function closeToast(name: string, outcome: CloseOutcome, sample = false): CloseToast {
  if (outcome.ok === false) return { ok: false, title: `The file for ${name} was not closed`, description: `Nothing was changed: the deal is still in Onboarding and its links still work. ${outcome.error}` };
  const links = outcome.entry.links_active ?? outcome.entry.links_revoked ?? 0;
  return { ok: true, title: `File closed for ${name} — moved to Lost`, description: sample ? SAMPLE : `${links ? `${count(links, 'personal link')} cancelled. ` : ''}Everything was kept and nothing was sent. Reopen it from the Lost board.` };
}
export function reopenToast(name: string, outcome: CloseOutcome, sample = false): CloseToast {
  if (outcome.ok === false) return { ok: false, title: `The file for ${name} was not reopened`, description: `Nothing was changed: the deal is still on the Lost board. ${outcome.error}` };
  return { ok: true, title: `File reopened for ${name} — back in Onboarding`, description: sample ? SAMPLE : `It is in ${outcome.entry.to_label ?? FALLBACK_STAGE.label}. Cancelled links stay cancelled; nothing was sent.` };
}

/** One line for an audit trail or banner, from a history entry. */
export function entryText(entry: CloseEntry): string {
  const by = entry.by_name ? ` by ${entry.by_name}` : '';
  if (entry.kind === 'closed' && entry.emailed_to) return `Close-off email sent to ${entry.emailed_to}, then file closed and moved to Lost${by}${entry.from_label ? ` — was in ${entry.from_label}` : ''}. Reason: ${entry.reason ?? 'none given'}. ${count(entry.links_revoked ?? 0, 'personal link')} and ${count(entry.portal_links_revoked ?? 0, 'document portal link')} cancelled`;
  if (entry.kind === 'closed') return `File closed and moved to Lost${by}${entry.from_label ? ` — was in ${entry.from_label}` : ''}. ${entry.reason ? `Reason: ${entry.reason}` : 'No reason given'}. ${count(entry.links_revoked ?? 0, 'personal link')} cancelled; nothing was sent`;
  return `File reopened${by} — back in Onboarding${entry.to_label ? ` (${entry.to_label})` : ''}. Cancelled links stay cancelled; nothing was sent`;
}
