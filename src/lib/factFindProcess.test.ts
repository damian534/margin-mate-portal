// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { STEP_TITLES, STATUS_LABEL, dealProgress } from '../../supabase/functions/_shared/factFindAnswers';
import { YEAR_KEYS, checklistFor, docLabel, documentCatalogue, withYear, yearFor, yearParts } from '../../supabase/functions/_shared/factFindDocuments';
import { factFindPack } from '../../supabase/functions/_shared/factFindPack';
import { JOURNEY_LABEL, NEXT_STEP_KEYS, auditTrail, dealFactFindState, holdEntryText, reminderLogText, stateText, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { NEXT_STEPS, TICK_NOTE, applyTick, currentStep, tickBlocked, untickBlocked } from './factFindNextSteps';
import { applyRequest, normalise, requestOptions, requestedLabels, startingSelection, yearsOf } from './factFindRequest';
import { applyYears, yearItems } from '@/components/factfind/TemplateYearDialog';

const read = (path: string) => readFileSync(path, 'utf8');
const wage = { jobs: [{ type: 'full_time' }] };
const person = (extra: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow => ({ id: 'a1', name: 'Dana Dummy', display_order: 0, current_step: 6, revision: 3, answers: wage as never, signed_at: '2026-12-18T02:00:00Z', signature_name: null, declaration_text: null, signature_ip: null, doc_id_type: 'passport', doc_mode: 'manual', fact_find_consents: [{ typed_name: 'Dana Dummy', accepted_at: '2026-12-18T01:00:00Z', ip: null, privacy_version: 'v2', privacy_text: 'I consent.', user_agent: '' }], ...extra });
const find = (people: FactFindApplicantRow[], extra: Partial<FactFindRow> = {}): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: 'signed', progress_pct: 100, created_at: '2026-12-17T00:00:00Z', doc_purpose: null, fact_find_applicants: people, ...extra });

describe('the client fact find ends with Submit, not a signature', () => {
  const client = read('src/pages/FactFindClient.tsx'); const steps = read('src/components/standalone-fact-find/FactFindSteps.tsx'); const docs = read('src/components/standalone-fact-find/FactFindDocuments.tsx'); const fn = read('supabase/functions/fact-find/index.ts');
  it('the journey is consent → … → review, with no Sign and no Documents step', () => {
    expect(client).toContain("export const JOURNEY = ['Consent', 'About you', 'Address', 'Income', 'Dependants', 'Position', 'Review'] as const;");
    expect(docs).toContain("const JOURNEY = ['Consent', 'About you', 'Address', 'Income', 'Dependants', 'Position', 'Review'] as const;");
    expect(STEP_TITLES.at(-1)).toBe('Review & submit');
  });
  it('the last screen has a Submit button and no declaration tick or typed signature', () => {
    expect(client).toContain('Submit fact find</>'); expect(client).toContain("action: 'submit'"); expect(client).not.toMatch(/Sign and submit|action: 'sign'/);
    const review = steps.slice(steps.indexOf('export function ReviewStep'));
    expect(review).not.toMatch(/declaration|signature_name|acts as your signature/); expect(review).toContain('There is nothing to sign and nothing to upload');
  });
  it('consent stays at the start (tick and name) without the signature wording', () => {
    expect(client).toContain('field="privacy"'); expect(client).toContain('id="typed_name"'); expect(client).not.toContain('acts as your signature');
  });
  it('no client screen in the journey still talks about signing', () => {
    for (const path of ['src/pages/FactFindClient.tsx', 'src/components/standalone-fact-find/FactFindJoint.tsx']) {
      const visible = read(path).split('\n').filter(line => !line.trim().startsWith('//') && !line.trim().startsWith('*') && !line.trim().startsWith('/*')).join('\n').replace(/signed_at|\.signed\b|signed:|setSigned|\bsigned\b(?=[ ,;)\]}=!?&|.])|Signed\b(?= \| null|>| =)|type Signed/g, '');
      expect(visible, path).not.toMatch(/\b(sign|signs|signing|signature)\b/i);
    }
  });
  it('the server submits through its own step, which records no signature; the earlier sign step still works for a page loaded before the change', () => {
    expect(fn).toContain("if (body.action === 'submit') {"); expect(fn).toContain("db.rpc('fact_find_submit'"); expect(fn).toContain("signed: { name: null, at: row?.signed_at }");
    expect(fn).toContain("firstIncompleteStep(body.answers, sydneyToday(), { primary: isPrimary, signature: true, skipRequired: true })");
    const sql = read('drizzle/migrations/0047_fact_find_process_dec18.sql');
    expect(sql).toContain('signed_at = now(), signature_name = NULL, declaration_text = NULL'); expect(sql).toContain('REVOKE ALL ON FUNCTION public.fact_find_submit(uuid, integer, jsonb, text, text) FROM PUBLIC, anon, authenticated;');
  });
  it('documents are not part of the fact find: nothing is asked until the broker requests it', () => {
    expect(checklistFor({ idType: null, answers: wage, mode: 'manual', request: null })).toEqual([]);
    expect(checklistFor({ idType: 'passport', answers: wage, mode: 'manual', request: { items: ['photo_id', 'payslip_recent'] } })!.map(item => item.key)).toEqual(['passport', 'payslip_recent']);
    // A file already held is never hidden.
    expect(checklistFor({ idType: 'passport', answers: wage, mode: 'manual', request: null, uploads: [{ item: 'medicare', files: [{ id: 'x' }] }] })!.map(item => item.key)).toEqual(['medicare']);
    expect(docs).toContain('Thank you — your fact find is complete.'); expect(docs).not.toContain('In the meantime you can add your ID below');
  });
});

describe('what staff read once a fact find is completed', () => {
  it('says “Fact find completed — awaiting review” on the pipeline, the deal chip and the fact find', () => {
    const done = find([person()]);
    expect(JOURNEY_LABEL.fact_find_completed).toBe('Fact find completed — awaiting review');
    expect(stateText(dealFactFindState(done))).toBe('Fact find completed — awaiting review');
    expect(STATUS_LABEL.signed).toBe('Completed'); expect(dealProgress([{ signed_at: 'x' }, {}]).label).toBe('1 of 2 applicants completed');
  });
  it('a submission is never called signed; a fact find signed earlier still is', () => {
    expect(auditTrail(find([person()])).map(e => e.text)).toContain('Fact find submitted by Dana Dummy');
    expect(auditTrail(find([person({ signature_name: 'Dana D. Dummy' })])).map(e => e.text)).toContain('Signed by Dana D. Dummy');
    const moved = find([person()], { stage_history: [{ at: '2026-12-18T02:00:00Z', auto: true, reason: 'submitted', from: 'pending_fact_find', to: 'fact_find_completed' }] });
    expect(auditTrail(moved).find(e => e.kind === 'stage')?.text).toBe('Stage moved automatically: Pending fact find → Fact find completed — awaiting review — fact find submitted by the client');
    const pack = (name: string | null) => factFindPack({}, { consent: null, signature: { name, at: '2026-12-18T02:00:00Z', declaration: name ? 'I declare.' : null } }).map(section => section.title);
    expect(pack(null)).toContain('Submission'); expect(pack(null)).not.toContain('Declaration and signature'); expect(pack('Dana')).toContain('Declaration and signature');
  });
  it('lists automatic sends, skips, closes and deadline changes in the audit trail', () => {
    expect(reminderLogText({ id: '1', reminder_key: 'close_off_warning', status: 'sent', sent_to: 'dana.dummy@example.com', close_at: '2026-12-13T06:00:00Z', cycle_at: 'x', created_at: 'x' })).toBe('Automatic Close-off warning emailed to dana.dummy@example.com · deadline given: 5:00 pm on Sunday, 13 December 2026 (Melbourne time)');
    expect(reminderLogText({ id: '2', reminder_key: 'close_off_warning', status: 'skipped', reason: 'dana is on the do-not-email list.', cycle_at: 'x', created_at: 'x' })).toBe('Automatic Close-off warning not sent: dana is on the do-not-email list.');
    expect(reminderLogText({ id: '3', reminder_key: 'close_off_final', status: 'closed', sent_to: 'dana.dummy@example.com', cycle_at: 'x', created_at: 'x', test: true })).toBe('TEST — Automatic close-off: “file closed” email sent to dana.dummy@example.com, file closed and moved to Lost');
    expect(holdEntryText({ at: 'x', action: 'pause', by_name: 'Corina Spiteri', reason: 'Client overseas' })).toBe('Automatic reminders and close-off paused — by Corina Spiteri · Reason: Client overseas');
    expect(holdEntryText({ at: 'x', action: 'extend', until: '2026-12-20T06:00:00Z', by_name: 'Corina Spiteri' })).toContain('Close-off deadline extended to Sun 20 Dec 2026, 5:00 pm (Melbourne time) — by Corina Spiteri');
    const trail = auditTrail(find([person()], { next_steps_history: [{ at: '2026-12-18T03:00:00Z', step: 'review', done: true, by_name: 'Corina Spiteri' }], close_off_history: [{ at: '2026-12-18T04:00:00Z', action: 'resume', by_name: 'Corina Spiteri' }] }));
    expect(trail.map(e => e.text)).toEqual(expect.arrayContaining(['Next steps — ticked: Review the fact find — by Corina Spiteri', 'Automatic reminders and close-off resumed — by Corina Spiteri']));
  });
});

describe('Next steps checklist', () => {
  it('is exactly the seven steps, in order', () => {
    expect(NEXT_STEPS.map(step => [step.number, step.label])).toEqual([[1, 'Review the fact find'], [2, 'Enter in MyCRM and send the Hello Pack'], [3, 'Credit check'], [4, 'Select the documents to request'], [5, 'Send the document request'], [6, 'Review uploaded documents'], [7, 'Documents complete']]);
    expect(NEXT_STEPS.map(step => step.key)).toEqual([...NEXT_STEP_KEYS]);
    for (const step of NEXT_STEPS) { expect(step.todo.length).toBeGreaterThan(40); expect(step.done.startsWith('Done when')).toBe(true); }
  });
  it('steps are ticked in order and unticked from the end', () => {
    expect(tickBlocked({}, 'review')).toBeNull(); expect(tickBlocked({}, 'credit_check')).toBe('Finish step 1 first: Review the fact find.');
    const two = applyTick(applyTick({}, 'review', true, 'Corina Spiteri', '2026-12-18T03:00:00Z'), 'mycrm_pack', true, 'Corina Spiteri', '2026-12-18T03:05:00Z');
    expect(two.review).toEqual({ at: '2026-12-18T03:00:00Z', by_name: 'Corina Spiteri' }); expect(currentStep(two)?.key).toBe('credit_check');
    expect(untickBlocked(two, 'review')).toBe('Untick step 2 first: Enter in MyCRM and send the Hello Pack.'); expect(untickBlocked(two, 'mycrm_pack')).toBeNull();
    expect(Object.keys(applyTick(two, 'mycrm_pack', false, 'x'))).toEqual(['review']);
  });
  it('ticking only records who and when: the database step sends nothing and enforces the same order', () => {
    const sql = read('drizzle/migrations/0047_fact_find_process_dec18.sql'); const fn = sql.slice(sql.indexOf('FUNCTION public.fact_find_next_step'), sql.indexOf('FUNCTION public.fact_find_close_off_hold'));
    expect(fn).toContain("ARRAY['review', 'mycrm', 'hello_pack', 'select_documents', 'send_request']"); expect(fn).toContain("RAISE EXCEPTION 'Finish step % first: %.'"); expect(fn).toContain('NOT public.can_manage_lead(_find.deal_id)');
    expect(fn).toContain("jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor)"); expect(fn).toContain('Nothing was sent to the client.'); expect(fn).not.toMatch(/net\.http|pg_net|functions\/v1/i);
    expect(TICK_NOTE).toContain('never emails, texts or sends anything');
    const panel = read('src/components/standalone-fact-find/FactFindNextSteps.tsx'); expect(panel).not.toMatch(/functions\.invoke|sendConnectEmail|factFindCall/);
  });
  it('a pause or an extension of the deadline is recorded with who and why', () => {
    const sql = read('drizzle/migrations/0047_fact_find_process_dec18.sql'); const fn = sql.slice(sql.indexOf('FUNCTION public.fact_find_close_off_hold'), sql.indexOf('ADD COLUMN IF NOT EXISTS reminders_auto boolean'));
    expect(fn).toContain("_action NOT IN ('pause', 'resume', 'extend', 'clear_extension')"); expect(fn).toContain("jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'action', _action, 'until', _extended, 'reason', _why)"); expect(fn).toContain('INSERT INTO public.notes');
  });
});

describe('document year', () => {
  it('the client sees the year in front of the document name', () => {
    expect(docLabel('income statement', '2026')).toBe('2026 income statement'); expect(docLabel('income statement', '')).toBe('Income statement'); expect(docLabel('BAS statements — last 6 months', ' FY2026  Q1 ')).toBe('FY2026 Q1 BAS statements — last 6 months');
  });
  it('an existing template item keeps its year until someone edits it', () => {
    expect(yearParts({ name: '2025 income statement' })).toEqual({ label: 'income statement', year: '2025' });
    expect(withYear({ name: '2025 income statement', section: 'Income' }, 'income statement', '2025').name).toBe('2025 income statement');
    expect(yearParts({ name: 'Most recent payslip' })).toEqual({ label: 'Most recent payslip', year: '' }); expect(yearParts({ name: '3 months — savings account' }).year).toBe('');
    expect(yearParts({ name: 'FY2026 Q1 BAS statements' })).toEqual({ label: 'BAS statements', year: 'FY2026 Q1' });
    const edited = withYear({ name: '2025 income statement', section: 'Income', description: 'myGov' }, 'income statement', '2026');
    expect(edited).toEqual({ name: '2026 income statement', section: 'Income', description: 'myGov', label: 'income statement', year: '2026' }); expect(yearParts(edited)).toEqual({ label: 'income statement', year: '2026' });
    // Clearing the year leaves just the name; adding one to a plain item works too.
    expect(withYear(edited, 'income statement', '').name).toBe('income statement'); expect(withYear({ name: 'Most recent year tax return' }, 'Tax return', '2026').name).toBe('2026 Tax return');
  });
  it('adding a checklist to a deal can change the year for that request only, and says what changed', () => {
    const items = [{ section: 'Income', name: 'Most recent payslip' }, { section: 'Income', name: '2025 income statement' }];
    expect(yearItems(items)).toEqual([{ index: 1, label: 'income statement', year: '2025' }]);
    const applied = applyYears(items, { 1: '2026' });
    expect(applied.items.map(item => item.name)).toEqual(['Most recent payslip', '2026 income statement']); expect(applied.changes).toEqual(['income statement: 2025 → 2026']);
    expect(applyYears(items, { 1: '2025' }).changes).toEqual([]); expect(items[1].name).toBe('2025 income statement');
  });
  it('the fact-find checklist items that belong to a year start from 2025 for the income statement and none for the rest', () => {
    expect(YEAR_KEYS).toEqual(['income_statement', 'tax_returns', 'noa', 'company_tax_returns', 'bas']); expect(yearFor('income_statement')).toBe('2025'); expect(yearFor('bas')).toBe('');
    const name = (key: string, years?: Record<string, string>) => documentCatalogue('passport', wage, { years }).find(item => item.key === key)!.name;
    expect(name('income_statement')).toBe('2025 income statement'); expect(name('tax_returns')).toBe('Tax returns — last 2 years'); expect(name('noa')).toBe('ATO Notices of Assessment');
    expect(name('income_statement', { income_statement: '2026' })).toBe('2026 income statement'); expect(name('bas', { bas: 'FY2026 Q1' })).toBe('FY2026 Q1 BAS statements — last 6 months');
    expect(documentCatalogue('passport', wage, { years: { income_statement: '2026' } }).find(item => item.key === 'income_statement')!.hint).toContain('June 2026');
  });
  it('the year chosen when requesting is what the client, the email list and every staff view show', () => {
    const applicant = person(); const start = startingSelection(applicant, null);
    expect(start.years).toEqual({ income_statement: '2025', tax_returns: '', noa: '', company_tax_returns: '', bas: '' });
    const chosen = normalise(applicant, { ...start, items: [...start.items, 'income_statement'], years: { ...start.years, income_statement: '2026' } }, null);
    expect(requestOptions(applicant, null, chosen.custom, chosen.years).find(option => option.key === 'income_statement')).toMatchObject({ name: '2026 income statement', yearKey: true, year: '2026' });
    const { find: after } = applyRequest(find([applicant]), { a1: chosen }, 'Corina Spiteri', '2026-12-18T04:00:00Z');
    const saved = after.fact_find_applicants[0];
    expect(saved.doc_request?.years).toEqual({ income_statement: '2026' }); expect(requestedLabels(saved, null)).toContain('2026 income statement');
    expect(checklistFor({ idType: 'passport', answers: wage, mode: 'manual', request: saved.doc_request })!.map(item => item.name)).toContain('2026 income statement');
  });
  it('changing only the year on a request already made is recorded with both years', () => {
    const applicant = person({ doc_request: { items: ['medicare', 'income_statement'], custom: [], years: { income_statement: '2025' }, requested_at: '2026-12-18T04:00:00Z' } });
    const same = applyRequest(find([applicant]), { a1: startingSelection(applicant, null) }, 'Corina Spiteri');
    expect(same.changed).toBe(false);
    const start = startingSelection(applicant, null);
    const changed = applyRequest(find([applicant]), { a1: { ...start, years: { ...start.years, income_statement: '2026' } } }, 'Corina Spiteri', '2026-12-19T00:00:00Z');
    expect(changed.changed).toBe(true); expect(changed.find.fact_find_applicants[0].doc_request?.years).toEqual({ income_statement: '2026' });
    expect(auditTrail(changed.find).find(event => event.kind === 'request')?.text).toBe('Document request changed — year changed — Income statement: 2025 → 2026 — by Corina Spiteri');
    expect(yearsOf({ income_statement: '2026' }).income_statement).toBe('2026');
  });
  it('the database saves the year on the request and records a change', () => {
    const sql = read('drizzle/migrations/0047_fact_find_process_dec18.sql'); const fn = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.fact_find_request_documents'));
    expect(fn).toContain("_year_keys text[] := ARRAY['income_statement','tax_returns','noa','company_tax_returns','bas'];"); expect(fn).toContain("'custom', _new_custom, 'years', _years, 'requested_at'"); expect(fn).toContain("'year changed — '");
    expect(fn).toContain("IF NOT (_k = ANY(_year_keys)) OR length(_yv) > 20 THEN RAISE EXCEPTION"); expect(fn).toContain('Nothing was sent to the client.');
  });
});
