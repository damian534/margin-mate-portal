// @vitest-environment node
// Documents can be requested before the fact find is completed (Damian, 21 Dec 2026). These hold the rules he set.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dealDocuments, documentsLabel } from './dealProgress';
import { sampleFactFinds } from './factFindSamples';
import { applicantDocuments, auditTrail, dealFactFindState, derivedStage, journeyStage, type FactFindRow } from './factFindBroker';
import { applyRequest, factFindComplete, requestEmail, requestEmailed, requestStatus, requestable, startingSelection, type Selections } from './factFindRequest';
import { CHASE_DAYS, CHASE_FROM, chaseDue, chasePlan, chaseRecipients, chaseStart, outstandingDocuments } from '../../supabase/functions/_shared/factFindChase';
import { dealChecklistKeys } from '../../supabase/functions/_shared/factFindDocuments';

const read = (path: string) => readFileSync(path, 'utf8');
/** A made-up fact find the client has not completed. */
const open = (): FactFindRow => { const find = sampleFactFinds()[0]; expect(find.fact_find_applicants.every(a => !a.signed_at)).toBe(true); return find; };
const pick = (find: FactFindRow, items: string[], custom: { key: string; name: string }[] = []): Selections => ({ [find.fact_find_applicants[0].id]: { items, custom } });
const requested = (find = open(), items = ['medicare', 'bank_statements']) => applyRequest(find, pick(find, items), 'TEST Staff', '2026-12-22T01:00:00.000Z');
const emailed = (find: FactFindRow, at = '2026-12-22T01:05:00.000Z'): FactFindRow => ({ ...find, email_history: [...(find.email_history ?? []), { at, kind: 'document_request', to: 'test-dummy@example.com', by_name: 'TEST Staff', subject: 'Documents needed' }] });
const received = (find: FactFindRow, item: string): FactFindRow => ({ ...find, fact_find_applicants: find.fact_find_applicants.map((a, i) => i ? a : { ...a, document_requests: [...(a.document_requests ?? []), { id: `t-${item}`, name: item, fact_find_item: item, status: 'uploaded', document_request_files: [{ id: `f-${item}`, file_name: 'test.pdf', uploaded_at: '2026-12-23T00:00:00.000Z' }] }] }) });
const submitted = (find: FactFindRow): FactFindRow => ({ ...find, fact_find_applicants: find.fact_find_applicants.map(a => ({ ...a, signed_at: '2026-12-26T00:00:00.000Z', current_step: 6, fact_find_consents: [{ typed_name: a.name, accepted_at: '2026-12-20T00:00:00.000Z', ip: null, privacy_version: 'v', privacy_text: 't', user_agent: 'u' }] })) });
const waiting = (find: FactFindRow) => applicantDocuments(find.fact_find_applicants[0], find.doc_purpose)?.waiting.map(line => line.item.key) ?? [];

describe('requesting before the fact find is completed', () => {
  it('is allowed for an applicant who has not submitted, and nothing is ticked for staff', () => {
    const find = open();
    expect(requestable(find).map(a => a.id)).toEqual(find.fact_find_applicants.map(a => a.id));
    expect(startingSelection(find.fact_find_applicants[0], find.doc_purpose).items).toEqual([]);
    expect(requestStatus(find.fact_find_applicants[0]).label).toContain('can still be requested now');
    expect(requested(find).changed).toBe(true);
  });
  it('is no longer refused by the database step or the client upload', () => {
    const sql = read('supabase/sql/request_documents_before_completion.sql');
    expect(sql).not.toContain('has not completed their fact find yet');
    expect(sql).toContain('_move := _complete AND'); expect(sql).toContain('IF _complete AND (_move OR _first)');
    expect(sql).toContain('public.can_manage_lead(_find.deal_id)'); // same staff access as before
    const fn = read('supabase/functions/fact-find/index.ts');
    expect(fn).not.toContain('if (!applicant.signed_at) return reply');
    expect(fn.match(/canAddDocuments\(applicant\)/g)?.length).toBe(3);
  });
  it('leaves the stage, the fact-find-complete flag and the deal exactly where they were', () => {
    const before = open(); const result = requested(before);
    expect(result.stageMoved).toBe(false); expect(result.find.stage ?? null).toBe(before.stage ?? null);
    expect(journeyStage(result.find)).toBe('pending_fact_find'); expect(derivedStage(result.find)).toBe('pending_fact_find');
    expect(factFindComplete(result.find)).toBe(false); expect(result.find.fact_find_applicants.every(a => !a.signed_at)).toBe(true);
    expect(result.find.status).toBe(before.status);
    const chip = dealFactFindState(result.find);
    expect(chip.label).toBe('Pending fact find'); expect(chip.detail).toContain('documents outstanding');
  });
  it('makes the chosen documents outstanding, and a received one clears before the fact find is finished', () => {
    const find = requested().find;
    expect(waiting(find)).toEqual(['medicare', 'bank_statements']); expect(documentsLabel(dealDocuments(find))).toBe('0 of 2 uploaded, 0 checked');
    const partly = received(find, 'medicare');
    expect(waiting(partly)).toEqual(['bank_statements']); expect(documentsLabel(dealDocuments(partly))).toBe('1 of 2 uploaded, 0 checked');
    expect(dealChecklistKeys(partly.doc_purpose, partly.fact_find_applicants)[0]).toEqual(expect.arrayContaining(['medicare', 'bank_statements']));
  });
  it('records who asked, when and for what, and the email separately', () => {
    const find = emailed(requested().find);
    const lines = auditTrail(find).map(event => event.text);
    expect(lines.some(text => text.startsWith('Documents requested') && text.includes('Medicare') && text.includes('by TEST Staff') && text.includes('fact find not completed yet'))).toBe(true);
    expect(lines.some(text => text.startsWith('Document request email sent to test-dummy@example.com'))).toBe(true);
    const chased = { ...find, email_history: [...find.email_history!, { at: '2026-12-24T00:00:00.000Z', kind: 'document_reminder', to: 'test-dummy@example.com', day: 2, outstanding: 2 }] };
    expect(auditTrail(chased).some(event => event.text === 'Automatic document reminder (day 2) emailed to test-dummy@example.com · 2 documents still outstanding')).toBe(true);
  });
  it('saving a selection is not a send: only a confirmed email counts as sent and shows per-applicant documents', () => {
    const find = requested().find;
    expect(requestEmailed(find)).toBeNull(); expect(chaseStart(find)).toBeNull();
    const mail = requestEmail(open(), pick(open(), ['medicare']));
    expect(mail.people).toEqual([{ name: open().fact_find_applicants[0].name, labels: ['Medicare card'] }]); expect(mail.items).toEqual(['Medicare card']);
    expect(requestEmailed(emailed(find))?.to).toBe('test-dummy@example.com');
  });
});

describe('document chase', () => {
  const day = (n: number) => new Date(Date.parse('2026-12-22T01:05:00.000Z') + n * 86_400_000);
  it('starts from the confirmed request email even though the fact find is incomplete, and lists only what is outstanding', () => {
    const find = emailed(requested().find);
    expect(chasePlan(find, day(1))?.dayOffset).toBe(1); expect(chaseDue(chasePlan(find, day(1)))).toBe(false);
    const plan = chasePlan(find, day(CHASE_DAYS[0]))!;
    expect(chaseDue(plan)).toBe(true); expect(chaseRecipients(find, plan, { first_name: 'Test', email: 'old@example.com' })[0].to).toBe('test-dummy@example.com');
    expect(plan.people).toEqual([{ applicantId: find.fact_find_applicants[0].id, name: find.fact_find_applicants[0].name, primary: true, names: ['Medicare card', expect.stringContaining('statements')] }]);
    expect(chasePlan(received(find, 'medicare'), day(2))!.people[0].names).toHaveLength(1);
  });
  it('stops once everything is received, and never chases a request that was only saved or emailed before go-live', () => {
    const find = emailed(requested().find);
    expect(chasePlan(received(received(find, 'medicare'), 'bank_statements'), day(2))).toBeNull();
    expect(chasePlan(requested().find, day(2))).toBeNull();
    expect(chasePlan(emailed(requested().find, '2026-12-19T00:00:00.000Z'), day(2))).toBeNull(); expect('2026-12-19T00:00:00.000Z' < CHASE_FROM).toBe(true);
  });
  it('re-requesting or adding documents keeps one sequence and no duplicate items', () => {
    const first = emailed(requested().find);
    expect(applyRequest(first, pick(first, ['medicare', 'bank_statements']), 'TEST Staff').changed).toBe(false);
    const more = applyRequest(first, pick(first, ['medicare', 'bank_statements', 'payslip_recent', 'medicare']), 'TEST Staff', '2026-12-24T00:00:00.000Z');
    const again = emailed(more.find, '2026-12-24T00:05:00.000Z');
    expect(again.fact_find_applicants[0].doc_request?.items).toEqual(['medicare', 'payslip_recent', 'bank_statements']);
    expect(again.fact_find_applicants[0].doc_request?.requested_at).toBe('2026-12-22T01:00:00.000Z');
    expect(again.request_history).toHaveLength(2);
    expect(chaseStart(again)?.at).toBe('2026-12-22T01:05:00.000Z'); // the second email does not start a second sequence
    const names = outstandingDocuments(again)[0].names; expect(new Set(names).size).toBe(names.length); expect(names).toHaveLength(3);
    const job = read('supabase/functions/send-document-reminders/index.ts');
    expect(job).toContain('reminderStopped(lead)');
  });
  it('does not touch the fact find chase, which reads nothing about documents', () => {
    for (const path of ['supabase/functions/fact-find-reminders-run/index.ts', 'supabase/functions/_shared/reminderSchedule.ts']) expect(read(path)).not.toMatch(/doc_request|document_requests|email_history/);
  });
});

describe('carry-over when the fact find is submitted later', () => {
  it('keeps the request, what was received and the history, with nothing asked twice', () => {
    const before = received(emailed(requested().find), 'medicare'); const after = submitted(before);
    expect(after.fact_find_applicants[0].doc_request).toEqual(before.fact_find_applicants[0].doc_request);
    expect(waiting(after)).toEqual(['bank_statements']); expect(documentsLabel(dealDocuments(after))).toBe('1 of 2 uploaded, 0 checked');
    expect(after.request_history).toEqual(before.request_history); expect(chaseStart(after)).toEqual(chaseStart(before));
    expect(derivedStage(after)).toBe('documents_requested');
    expect(applyRequest(after, pick(after, ['medicare', 'bank_statements']), 'TEST Staff').changed).toBe(false);
  });
});
