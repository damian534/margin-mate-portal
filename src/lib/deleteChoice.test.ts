// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { DELETE_FACTS, deleteOptions, deleteToast, performDelete, sampleOutcome, type DeleteChoice } from './deleteChoice';
import { sampleFactFinds } from './factFindSamples';
import type { FactFindRow } from './factFindBroker';

const read = (path: string) => readFileSync(path, 'utf8');
const migrations = readdirSync('drizzle/migrations').filter(name => name.endsWith('.sql')).sort().map(name => read(`drizzle/migrations/${name}`)).join('\n');
const find = (): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, created_at: '2026-12-10T00:00:00Z', doc_purpose: 'other', fact_find_applicants: [
  { id: 'a1', name: 'Delete Test Dummy', display_order: 0, current_step: 0, revision: 0, answers: {} as never, signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [],
    fact_find_links: [{ id: 'l1', created_at: '2026-12-10T00:00:00Z', expires_at: '2027-01-09T00:00:00Z', revoked_at: null, sent_to: null }],
    document_requests: [{ id: 'r1', name: 'Payslip', fact_find_item: 'payslip', status: 'uploaded', document_request_files: [{ id: 'x1', file_name: 'x.pdf', uploaded_at: '2026-12-10T03:00:00Z' }] }] } as never,
] });
const option = (choice: DeleteChoice) => deleteOptions(find()).find(item => item.choice === choice)!;
const all = (choice: DeleteChoice) => { const o = option(choice); return [o.summary, o.confirmTitle, ...o.removes, ...o.keeps, o.recorded].join('\n'); };

describe('what the two existing deletions really do (the wording is built from these)', () => {
  it('a fact find cannot exist without its lead: the link is required and cascades', () => {
    expect(migrations).toMatch(/deal_id uuid NOT NULL REFERENCES public\.leads\(id\) ON DELETE CASCADE/);
    expect(migrations).not.toMatch(/ALTER TABLE public\.fact_finds[^;]*deal_id[^;]*(DROP NOT NULL|SET NULL)/i);
    expect(DELETE_FACTS.factFindGoesWithLead).toBe(true);
  });
  it('the lead deletion removes notes, tasks and the lead, and never touches contacts', () => {
    const code = read('src/lib/deleteLead.ts');
    expect([...code.matchAll(/from\('(\w+)'\)\.delete\(/g)].map(match => match[1])).toEqual(['notes', 'tasks', 'leads']);
    expect(code).not.toMatch(/from\('contacts'\)/);
    expect(DELETE_FACTS.contactKeptOnLeadDelete).toBe(true);
  });
  it('the lead deletion refuses to report success when no lead was deleted', () => expect(read('src/lib/deleteLead.ts')).toMatch(/count === 0\) throw/));
  it('the deal view and the delete options share that one lead deletion', () => {
    const crm = read('src/pages/AdminCRM.tsx');
    expect(crm).toContain('await deleteLeadRecords(leadId)');
    expect(crm).not.toMatch(/from\('leads'\)\.delete\(/);
    expect(read('src/components/standalone-fact-find/DeleteChoice.tsx')).toContain('deleteLead: deleteLeadRecords');
  });
  it('the fact-find deletion leaves a line on the deal timeline, the only record that remains', () => {
    expect(migrations).toMatch(/INSERT INTO public\.notes \(lead_id, author_id, content, notify_partner\)\s*VALUES \(_find\.deal_id, _uid, '⚙️ Fact find deleted by '/);
    expect(DELETE_FACTS.factFindDeletionOnTimeline).toBe(true);
  });
  it('there is no separate audit log that outlives a deleted lead', () => {
    expect(migrations).not.toMatch(/CREATE TABLE[^;]*(audit_log|deletion_log|deleted_leads)/i);
    expect(DELETE_FACTS.globalAuditLog).toBe(false);
  });
});

describe('the three options and their confirmations', () => {
  it('offers fact find only, lead only and both, in that order, each with a final button that names the action', () => {
    expect(deleteOptions(find()).map(item => [item.choice, item.label, item.action])).toEqual([
      ['fact_find', 'Delete fact find only', 'Delete fact find only'], ['lead', 'Delete lead only', 'Delete lead only'], ['both', 'Delete both', 'Delete both']]);
  });
  it('every confirmation names the client', () => { for (const item of deleteOptions(find())) expect(item.confirmTitle).toContain('Delete Test Dummy'); });
  it('fact find only: lists the real counts, keeps the lead, notes, tasks and contact, and is recorded on the timeline', () => {
    const o = option('fact_find');
    expect(o.removes).toEqual(['answers, consent and signature records for 1 applicant', '1 personal link — any link already sent stops working', '1 document checklist item, including 1 uploaded file']);
    expect(o.keeps.join(' ')).toMatch(/the lead for Delete Test Dummy.*notes, timeline and tasks/);
    expect(o.keeps.join(' ')).toContain('contact record in Contacts');
    expect(o.removes.join(' ')).not.toMatch(/\blead\b/);
    expect(o.recorded).toBe('The deletion is recorded on the lead’s timeline.');
  });
  it('lead only: says honestly that the fact find goes with the lead, in the option and in the confirmation', () => {
    const o = option('lead');
    expect(o.summary).toContain('A fact find cannot exist without its lead, so the fact find is deleted with it, uploaded files included — the same as “Delete both”');
    expect(o.removes.at(-1)).toMatch(/1 document checklist item, including 1 uploaded file; its uploaded files are cleared from storage too$/);
    expect(o.removes.at(-1)).toMatch(/^the fact find as well, because a fact find cannot exist without its lead: answers, consent and signature records for 1 applicant; 1 personal link/);
    expect(all('lead')).not.toMatch(/fact find (is|stays|will be) kept/i);
    expect(o.keeps.join(' ')).not.toMatch(/fact find/i);
  });
  it('lead only and both remove the same things and keep the same things', () => {
    const lead = option('lead'); const both = option('both');
    expect(both.keeps).toEqual(lead.keeps);
    for (const part of ['the lead for Delete Test Dummy and its details', 'every note, the timeline and every task on the lead']) { expect(lead.removes).toContain(part); expect(both.removes).toContain(part); }
    expect(both.removes[0]).toMatch(/^the fact find: answers, consent and signature records for 1 applicant/);
  });
  it('lead only and both keep the contact, and say no record of the deletion remains', () => {
    for (const choice of ['lead', 'both'] as const) {
      expect(option(choice).keeps[0]).toBe('Delete Test Dummy’s contact record in Contacts — deleting a lead never deletes the contact');
      expect(option(choice).summary).toContain('The contact in Contacts is kept.');
      expect(option(choice).recorded).toBe('No record of this deletion is kept, because the timeline is deleted with the lead.');
    }
  });
  it('counts follow the fact find', () => {
    const two = find(); two.fact_find_applicants.push({ ...two.fact_find_applicants[0], id: 'a2', display_order: 1, fact_find_links: [], document_requests: [] } as never);
    expect(deleteOptions(two)[0].removes[0]).toBe('answers, consent and signature records for 2 applicants');
  });
});

describe('running the chosen deletion with the existing delete paths', () => {
  const api = (patch: Partial<{ ff: () => Promise<{ files_left?: number }>; lead: () => Promise<void> }> = {}) => {
    const calls: string[] = [];
    return { calls, deleteFactFind: vi.fn(async () => { calls.push('fact_find'); return (patch.ff ?? (async () => ({ files_left: 0 })))(); }), deleteLead: vi.fn(async (id: string) => { calls.push(`lead:${id}`); return (patch.lead ?? (async () => {}))(); }) };
  };
  it('fact find only never touches the lead', async () => { const a = api(); expect(await performDelete('fact_find', find(), a)).toEqual({ factFindDeleted: true, leadDeleted: false, filesLeft: 0, error: null }); expect(a.calls).toEqual(['fact_find']); });
  it('lead only runs the fact-find deletion first, so its storage cleanup clears the uploaded files, then the lead', async () => { const a = api(); expect(await performDelete('lead', find(), a)).toEqual({ factFindDeleted: true, leadDeleted: true, filesLeft: 0, error: null }); expect(a.calls).toEqual(['fact_find', 'lead:d1']); expect(a.deleteFactFind).toHaveBeenCalledTimes(1); });
  it('the fact-find deletion that lead only reuses is the one that clears storage', () => {
    expect(read('src/components/standalone-fact-find/FactFindStage.tsx')).toMatch(/deleteFactFind = \(find: FactFindRow\) => factFindCall\(\{ action: 'delete'/);
    expect(read('supabase/functions/fact-find/index.ts')).toMatch(/body\.action === 'delete'[\s\S]{0,1200}storage\.from\('client-documents'\)\.remove\(paths\)[\s\S]{0,300}files_left: filesLeft/);
  });
  it('lead only: files that could not be cleared stop the lead deletion and are reported, never swallowed', async () => {
    const a = api({ ff: async () => ({ files_left: 2 }) }); const outcome = await performDelete('lead', find(), a);
    expect(a.calls).toEqual(['fact_find']); expect(a.deleteLead).not.toHaveBeenCalled();
    expect(outcome).toEqual({ factFindDeleted: true, leadDeleted: false, filesLeft: 2, error: '2 uploaded files could not be cleared from storage, so the lead was not deleted. Delete the lead again once storage is working.' });
    const said = deleteToast('lead', 'Dummy', outcome);
    expect(said.ok).toBe(false); expect(said.title).toBe('Only the fact find for Dummy was deleted'); expect(said.description).toContain('2 uploaded files could not be cleared from storage');
  });
  it('lead only: when the cleanup step itself fails nothing is deleted and the error is shown', async () => {
    const a = api({ ff: async () => { throw new Error('Could not delete this fact find. Nothing was removed.'); } }); const outcome = await performDelete('lead', find(), a);
    expect(a.deleteLead).not.toHaveBeenCalled(); expect(outcome).toMatchObject({ factFindDeleted: false, leadDeleted: false, error: 'Could not delete this fact find. Nothing was removed.' });
    expect(deleteToast('lead', 'Dummy', outcome)).toEqual({ ok: false, title: 'Nothing was deleted for Dummy', description: 'Could not delete this fact find. Nothing was removed.' });
  });
  it('both deletes the fact find first, then the lead', async () => { const a = api(); expect(await performDelete('both', find(), a)).toMatchObject({ factFindDeleted: true, leadDeleted: true, error: null }); expect(a.calls).toEqual(['fact_find', 'lead:d1']); });
  it('both: when the fact find step fails nothing else runs and nothing is reported deleted', async () => {
    const a = api({ ff: async () => { throw new Error('Could not delete this fact find.'); } }); const outcome = await performDelete('both', find(), a);
    expect(outcome).toEqual({ factFindDeleted: false, leadDeleted: false, filesLeft: 0, error: 'Could not delete this fact find.' }); expect(a.calls).toEqual(['fact_find']);
    expect(deleteToast('both', 'Dummy B', outcome)).toEqual({ ok: false, title: 'Nothing was deleted for Dummy B', description: 'Could not delete this fact find.' });
  });
  it('both: when the lead step fails the toast says only the fact find went, never a success', async () => {
    const outcome = await performDelete('both', find(), api({ lead: async () => { throw new Error('The lead could not be deleted. Please try again.'); } }));
    expect(outcome).toMatchObject({ factFindDeleted: true, leadDeleted: false });
    const said = deleteToast('both', 'Dummy B', outcome);
    expect(said.ok).toBe(false); expect(said.title).toBe('Only the fact find for Dummy B was deleted'); expect(said.description).toContain('still on the board');
  });
  it('lead only: when the lead step fails the toast says only the fact find went, never a success', async () => {
    const outcome = await performDelete('lead', find(), api({ lead: async () => { throw new Error('no access'); } }));
    expect(outcome).toMatchObject({ factFindDeleted: true, leadDeleted: false, error: 'no access' });
    expect(deleteToast('lead', 'X', outcome)).toEqual({ ok: false, title: 'Only the fact find for X was deleted', description: 'The lead was not deleted and is still on the board. no access' });
  });
  it('the success toast names what was deleted', () => {
    const done = (choice: DeleteChoice) => deleteToast(choice, 'Dummy A', { factFindDeleted: true, leadDeleted: choice !== 'fact_find', filesLeft: 0, error: null });
    expect(done('fact_find')).toEqual({ ok: true, title: 'Fact find for Dummy A deleted', description: 'The lead was kept.' });
    expect(done('lead')).toEqual({ ok: true, title: 'Lead for Dummy A deleted', description: 'Its fact find and uploaded files were deleted with it. The contact in Contacts was kept.' });
    expect(done('both')).toEqual({ ok: true, title: 'Fact find and lead for Dummy A deleted', description: 'The contact in Contacts was kept.' });
  });
});

describe('sample mode', () => {
  it('fact find only leaves the lead (the card becomes "No fact find"); lead only and both remove the card', () => {
    expect(sampleOutcome('fact_find')).toMatchObject({ factFindDeleted: true, leadDeleted: false });
    expect(sampleOutcome('lead')).toMatchObject({ factFindDeleted: true, leadDeleted: true });
    expect(sampleOutcome('both')).toMatchObject({ factFindDeleted: true, leadDeleted: true });
  });
  it('every sample toast says it is sample mode and nothing was saved', () => { for (const choice of ['fact_find', 'lead', 'both'] as const) expect(deleteToast(choice, 'Alex Pilot (Sample)', sampleOutcome(choice), true).description).toBe('Sample mode — this screen only. Nothing was saved or deleted.'); });
  it('the shared flow calls no delete path in sample mode', () => expect(read('src/components/standalone-fact-find/DeleteChoice.tsx')).toContain('sample ? sampleOutcome(choice) : await performDelete('));
  it('the sample banner mentions deleting a lead too', () => expect(read('src/components/OnboardingBoard.tsx')).toContain('deleting a fact find or a lead, changes this screen only'));
  it('works on every sample fact find', () => { for (const sample of sampleFactFinds()) expect(deleteOptions(sample)).toHaveLength(3); });
});

describe('one shared dialog behind every bin', () => {
  const board = read('src/components/OnboardingBoard.tsx'); const detail = read('src/components/standalone-fact-find/DealFactFindTab.tsx');
  it('the board card and the list row both open it', () => { expect(board.match(/onClick=\{\(\) => deletion\.ask\(find\)\}/g)).toHaveLength(2); expect(board).toContain('{deletion.dialog}'); });
  it('the Fact Find tab opens the same one and tells the deal file what is left', () => { expect(detail).toContain('deletion.ask(find)'); expect(detail).toContain('{deletion.dialog}'); expect(detail).toMatch(/useDeleteChoice\([\s\S]*await onDeleted\(gone, outcome\)/); });
  it('no screen has a delete dialog of its own', () => {
    for (const code of [board, detail]) { expect(code).toContain("import { useDeleteChoice } from '@/components/standalone-fact-find/DeleteChoice'"); expect(code).not.toMatch(/DeleteFactFindDialog|deleteFactFind\(|deleteLeadRecords/); }
    expect(read('src/components/standalone-fact-find/FactFindStage.tsx')).not.toContain('DeleteFactFindDialog');
  });
  it('the board drops a deleted lead from the CRM list without a reload', () => { expect(board).toContain('if (outcome.leadDeleted) onDealDeleted?.(find.deal_id)'); expect(read('src/pages/AdminCRM.tsx')).toContain('onDealDeleted={dealId => setLeads(prev => prev.filter(l => l.id !== dealId))}'); });
});
