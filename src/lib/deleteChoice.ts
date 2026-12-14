import { deletionSummary, findName, type FactFindRow } from './factFindBroker';

// One place for the "delete fact find, lead or both" choice: what each option really removes and keeps, the words the
// dialog shows, the order the two existing deletions run in, and the toast afterwards. No database access here.

export type DeleteChoice = 'fact_find' | 'lead' | 'both';

/**
 * What the database and the two existing delete paths really do. The wording below is built from these, and a test
 * checks each one against the schema and the code, so the dialog cannot promise something that does not happen.
 */
export const DELETE_FACTS = {
  /** fact_finds.deal_id is required and cascades from leads: a fact find cannot outlive its lead. */
  factFindGoesWithLead: true,
  /** Lead deletion never touches the contacts table. */
  contactKeptOnLeadDelete: true,
  /** Both deletions remove the rows for good; there is no archive or bin. */
  permanent: true,
  /** The fact-find deletion writes a line on the deal timeline; nothing outlives a deleted lead to hold a record. */
  factFindDeletionOnTimeline: true,
  globalAuditLog: false,
} as const;

export interface DeleteOption {
  choice: DeleteChoice;
  /** The option on the first screen. */ label: string; summary: string;
  /** The confirmation step. */ confirmTitle: string; removes: string[]; keeps: string[]; recorded: string;
  /** The final button names the action. */ action: string;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The three options for one fact find, in the order shown, worded from its real counts. */
export function deleteOptions(find: FactFindRow): DeleteOption[] {
  const name = findName(find); const summary = deletionSummary(find);
  const factFindParts = [
    `answers, consent and signature records for ${count(summary.applicants, 'applicant')}`,
    `${count(summary.links, 'personal link')} — any link already sent stops working`,
    `${count(summary.items, 'document checklist item')}${summary.files ? `, including ${count(summary.files, 'uploaded file')}` : ''}`,
  ];
  const leadParts = [
    `the lead for ${name} and its details`,
    'every note, the timeline and every task on the lead',
    'the lead’s documents and document requests, messages log, deal chat and any workflow it is enrolled in',
  ];
  const withLead = DELETE_FACTS.factFindGoesWithLead
    ? `the fact find as well, because a fact find cannot exist without its lead: ${factFindParts.join('; ')}; its uploaded files are cleared from storage too`
    : '';
  const keptWithLeadGone = [
    ...(DELETE_FACTS.contactKeptOnLeadDelete ? [`${name}’s contact record in Contacts — deleting a lead never deletes the contact`] : []),
    'settlements, e-sign documents and meetings already recorded — kept, but no longer linked to a lead',
  ];
  const noRecord = 'No record of this deletion is kept, because the timeline is deleted with the lead.';
  return [
    {
      choice: 'fact_find', label: 'Delete fact find only', action: 'Delete fact find only',
      summary: 'Removes the fact find: answers, consents, personal links and the document checklist with its uploaded files. The lead stays on the board with its notes and tasks.',
      confirmTitle: `Delete the fact find for ${name}?`,
      removes: factFindParts,
      keeps: [`the lead for ${name}, with its contact details, notes, timeline and tasks`, 'the lead’s other documents', `${name}’s contact record in Contacts`],
      recorded: 'The deletion is recorded on the lead’s timeline.',
    },
    {
      choice: 'lead', label: 'Delete lead only', action: 'Delete lead only',
      summary: DELETE_FACTS.factFindGoesWithLead
        ? 'Deletes the lead with its notes and tasks. A fact find cannot exist without its lead, so the fact find is deleted with it, uploaded files included — the same as “Delete both”. The contact in Contacts is kept.'
        : 'Deletes the lead with its notes and tasks. The contact in Contacts is kept.',
      confirmTitle: `Delete the lead for ${name}?`,
      removes: [...leadParts, ...(withLead ? [withLead] : [])],
      keeps: keptWithLeadGone, recorded: noRecord,
    },
    {
      choice: 'both', label: 'Delete both', action: 'Delete both',
      summary: 'Deletes the fact find and the lead together, with the lead’s notes and tasks. The contact in Contacts is kept.',
      confirmTitle: `Delete the fact find and the lead for ${name}?`,
      removes: [`the fact find: ${factFindParts.join('; ')}`, ...leadParts],
      keeps: keptWithLeadGone, recorded: noRecord,
    },
  ];
}

export interface DeleteOutcome { factFindDeleted: boolean; leadDeleted: boolean; /** Stored files that could not be cleared. */ filesLeft: number; error: string | null }
export interface DeleteApi {
  /** The existing fact-find deletion (all or nothing, recorded on the deal timeline). */ deleteFactFind: (find: FactFindRow) => Promise<{ files_left?: number } | null | undefined>;
  /** The existing lead deletion used inside the deal. */ deleteLead: (leadId: string) => Promise<void>;
}
const reason = (error: unknown) => (error instanceof Error && error.message) || 'Please try again.';

/**
 * Runs the chosen deletion with the two existing delete paths and reports what really happened. "Lead only" and
 * "both" delete the fact find first, through the fact-find deletion, so its uploaded files are cleared from storage
 * by the same cleanup, then the lead; if a step fails the rest is skipped and the outcome says exactly what was and
 * was not deleted. For "lead only", files that could not be cleared also stop the lead deletion and are reported.
 */
export async function performDelete(choice: DeleteChoice, find: FactFindRow, api: DeleteApi): Promise<DeleteOutcome> {
  const outcome: DeleteOutcome = { factFindDeleted: false, leadDeleted: false, filesLeft: 0, error: null };
  // The lead on its own would take the fact find's records by cascade and leave its uploaded files behind in storage.
  if (choice !== 'lead' || DELETE_FACTS.factFindGoesWithLead) {
    try { const result = await api.deleteFactFind(find); outcome.factFindDeleted = true; outcome.filesLeft = result?.files_left ?? 0; }
    catch (error) { outcome.error = reason(error); return outcome; }
  }
  if (choice === 'lead' && outcome.filesLeft) {
    outcome.error = `${count(outcome.filesLeft, 'uploaded file')} could not be cleared from storage, so the lead was not deleted. Delete the lead again once storage is working.`;
    return outcome;
  }
  if (choice !== 'fact_find') {
    try { await api.deleteLead(find.deal_id); outcome.leadDeleted = true; }
    catch (error) { outcome.error = reason(error); }
  }
  return outcome;
}

/** Sample mode: what the screen should show for each option. Nothing is called or saved. */
export const sampleOutcome = (choice: DeleteChoice): DeleteOutcome => ({ factFindDeleted: true, leadDeleted: choice !== 'fact_find', filesLeft: 0, error: null });

/** The toast after a deletion: names what was deleted, or says plainly what was not. */
export function deleteToast(choice: DeleteChoice, name: string, outcome: DeleteOutcome, sample = false): { ok: boolean; title: string; description: string } {
  if (outcome.error && !outcome.factFindDeleted && !outcome.leadDeleted) return { ok: false, title: `Nothing was deleted for ${name}`, description: outcome.error };
  if (outcome.error) return { ok: false, title: `Only the fact find for ${name} was deleted`, description: `The lead was not deleted and is still on the board. ${outcome.error}` };
  const files = outcome.filesLeft ? ' Some stored files could not be cleared and are no longer reachable.' : '';
  const said = choice === 'fact_find' ? { title: `Fact find for ${name} deleted`, description: `The lead was kept.${files}` }
    : choice === 'lead' ? { title: `Lead for ${name} deleted`, description: 'Its fact find and uploaded files were deleted with it. The contact in Contacts was kept.' }
    : { title: `Fact find and lead for ${name} deleted`, description: `The contact in Contacts was kept.${files}` };
  return { ok: true, title: said.title, description: sample ? 'Sample mode — this screen only. Nothing was saved or deleted.' : said.description };
}
