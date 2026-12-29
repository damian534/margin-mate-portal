// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { activeLinkCount, applyEntry, latestClose, closeToast, closeWording, entryText, lastClose, performClose, performReopen, reopenStage, reopenToast, reopenWording, sampleCloseEntry, sampleReopenEntry, withLinksRevoked, type CloseEntry, type CloseLead, type CloseTarget } from './closeFile';
import { auditTrail, linkState, type FactFindRow } from './factFindBroker';
import { getDealDashboard } from './crmDashboardGroups';
import { boardColumns, placeCards } from './onboardingBoard';

const read = (path: string) => readFileSync(path, 'utf8');
const sql = read('drizzle/migrations/0035_deal_close_to_lost_and_reopen.sql');
const fn = (name: string) => { const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`); return sql.slice(start, sql.indexOf('$function$;', start)); };
const closeSql = fn('deal_close_to_lost'); const reopenSql = fn('deal_reopen_to_onboarding'); const metaSql = fn('queue_meta_capi_stage');

const leadStatuses = [{ name: 'new', label: 'New', dashboard: 'leads' }, { name: 'lost/archived', label: 'Lost/Archived', dashboard: 'lost' }, { name: 'parked', label: 'Parked', dashboard: 'parked' }];
const wipStatuses = [{ name: 'pending_fact_find', label: 'Pending Fact Find', dashboard: 'onboarding', display_order: 3 }, { name: 'pending_documents', label: 'Pending Documents', dashboard: 'onboarding', display_order: 4 }, { name: 'lodged', label: 'Lodged', dashboard: 'wip', display_order: 9 }];
const onboarding = wipStatuses.filter(stage => stage.dashboard === 'onboarding');
const lead = (patch: Partial<CloseLead> = {}): CloseLead => ({ id: 'd1', status: 'new', wip_status: 'pending_documents', close_history: [], ...patch });
const find = (): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, created_at: '2026-12-10T00:00:00Z', doc_purpose: 'other', leads: { first_name: 'Close Test', last_name: 'Dummy', opportunity_name: null, status: 'new', wip_status: 'pending_documents', close_history: [] }, fact_find_applicants: [
  { id: 'a1', name: 'Close Test Dummy', display_order: 0, current_step: 0, revision: 0, answers: {} as never, signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [],
    fact_find_links: [{ id: 'l1', created_at: '2026-12-10T00:00:00Z', expires_at: '2999-01-01T00:00:00Z', revoked_at: null, sent_to: null }, { id: 'l0', created_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-02T00:00:00Z', revoked_at: null, sent_to: null }], document_requests: [] } as never,
] });
const target = (patch: Partial<CloseTarget> = {}): CloseTarget => ({ lead: lead(), name: 'Close Test Dummy', stageLabel: 'Pending Documents', hasFactFind: true, links: 1, ...patch });
const closedEntry: CloseEntry = { kind: 'closed', at: '2026-12-15T01:00:00Z', by_name: 'Damian Medici', reason: 'Went elsewhere', from_status: 'new', from_wip_status: 'pending_documents', from_label: 'Pending Documents', lost_status: 'lost/archived', links_revoked: 2, links_active: 1 };
const reopenedEntry: CloseEntry = { kind: 'reopened', at: '2026-12-15T02:00:00Z', by_name: 'Damian Medici', to_status: 'new', to_wip_status: 'pending_documents', to_label: 'Pending Documents', known: true };

describe('the database step that closes a file', () => {
  it('uses exactly the access check the delete uses: signed in, and able to manage the deal', () => {
    for (const body of [closeSql, reopenSql]) {
      expect(body).toMatch(/IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in\.' USING ERRCODE = '42501'/);
      expect(body).toMatch(/IF NOT FOUND OR NOT public\.can_manage_lead\(_lead_id\) THEN\s+RAISE EXCEPTION 'You cannot access this deal\.' USING ERRCODE = '42501'/);
    }
    expect(read('drizzle/migrations/0028_fact_find_stage_and_delete.sql')).toMatch(/NOT public\.can_manage_lead\(_find\.deal_id\)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.deal_close_to_lost\(uuid, text\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.deal_reopen_to_onboarding\(uuid\) FROM PUBLIC, anon;/);
  });
  it('only closes a deal that is on the Onboarding board', () => expect(closeSql).toMatch(/FROM public\.wip_statuses WHERE name = _lead\.wip_status AND dashboard = 'onboarding';[\s\S]*RAISE EXCEPTION 'This deal is not on the Onboarding board\.'/));
  it('cancels every personal link of the deal’s fact find, then moves the deal to Lost, in one function so a failure changes nothing', () => {
    const revoke = closeSql.indexOf('UPDATE public.fact_find_links k SET revoked_at = _now'); const move = closeSql.indexOf('SET status = _lost, wip_status = NULL');
    expect(revoke).toBeGreaterThan(0); expect(move).toBeGreaterThan(revoke);
    expect(closeSql).toMatch(/WHERE k\.revoked_at IS NULL\s+AND k\.applicant_id IN \(SELECT a\.id FROM public\.fact_find_applicants a JOIN public\.fact_finds f ON f\.id = a\.fact_find_id WHERE f\.deal_id = _lead_id\)/);
    // No handler swallows an error: a failed step aborts the whole call.
    expect(closeSql).not.toMatch(/EXCEPTION WHEN/); expect(reopenSql).not.toMatch(/EXCEPTION WHEN/);
  });
  it('deletes nothing', () => { for (const body of [closeSql, reopenSql]) expect(body).not.toMatch(/\bDELETE\b|\bTRUNCATE\b|\bDROP\b/); });
  it('remembers the Onboarding stage and writes who, when and the reason (or that none was given) on the timeline', () => {
    expect(closeSql).toMatch(/'from_status', _lead\.status, 'from_wip_status', _lead\.wip_status, 'from_label', _stage\.label/);
    expect(closeSql).toMatch(/'at', _now, 'by', _uid, 'by_name', _actor, 'reason', _why/);
    expect(closeSql).toMatch(/INSERT INTO public\.notes \(lead_id, author_id, content, notify_partner\)\s+VALUES \(_lead_id, _uid, '🗂️ File closed and moved to Lost by ' \|\| _actor/);
    expect(closeSql).toMatch(/CASE WHEN _why IS NULL THEN 'No reason given\.' ELSE 'Reason: ' \|\| _why END/);
    expect(closeSql).toMatch(/, false\);/);
  });
  it('sends nothing: no workflow enrolment, no Meta report and no outgoing request', () => {
    for (const body of [closeSql, reopenSql]) {
      expect(body).toMatch(/set_config\('app\.fact_find_stage_move', 'on', true\);\s+UPDATE public\.leads/);
      expect(body).not.toMatch(/http_post|net\.|workflow_enrollments|lead_sms_jobs|meta_capi/);
    }
    expect(metaSql).toMatch(/IF current_setting\('app\.fact_find_stage_move', true\) = 'on' THEN RETURN NEW; END IF;/);
    expect(metaSql.indexOf("app.fact_find_stage_move")).toBeLessThan(metaSql.indexOf('INSERT INTO public.meta_capi_stage_jobs'));
  });
  it('the Meta mapping itself is unchanged', () => expect(metaSql).toMatch(/NEW\.wip_status IN \('lite_onboard','pending_fact_find','sent_for_onboarding'\)/));
});

describe('the database step that reopens a file', () => {
  it('only reopens a deal that is on the Lost board', () => expect(reopenSql).toMatch(/RAISE EXCEPTION 'This deal is not on the Lost board\.'/));
  it('returns to the stage it was closed from when known, otherwise Pending Fact Find', () => {
    expect(reopenSql).toMatch(/IF _last ->> 'kind' = 'closed' THEN\s+SELECT name, label INTO _stage FROM public\.wip_statuses WHERE name = _last ->> 'from_wip_status' AND dashboard = 'onboarding';/);
    expect(reopenSql).toMatch(/IF NOT _known THEN\s+SELECT name, label INTO _stage FROM public\.wip_statuses WHERE name = 'pending_fact_find' AND dashboard = 'onboarding';/);
  });
  it('never touches personal links, so cancelled links stay cancelled', () => expect(reopenSql).not.toMatch(/fact_find_links|revoked_at/));
  it('records who reopened it and when on the timeline', () => expect(reopenSql).toMatch(/VALUES \(_lead_id, _uid, '🗂️ File reopened by ' \|\| _actor/));
});

describe('the confirmation wording', () => {
  it('names the client, says it is not a deletion, and names the action on the button', () => {
    const words = closeWording(target());
    expect(words.title).toBe('Close the file for Close Test Dummy and move it to Lost?');
    expect(words.lead).toBe('This is not a deletion. Nothing is removed and it can be reopened.');
    expect(words.action).toBe('Close file and move to Lost');
    expect(words.reasonLabel).toBe('Reason (optional)');
  });
  it('says the deal moves to Lost, everything is kept, the link stops working and nothing is sent', () => {
    const text = closeWording(target()).points.join('\n');
    expect(text).toContain('leaves Onboarding (Pending Documents) and moves to the Lost board');
    expect(text).toContain('Everything is kept: the contact, the lead and deal, the fact find and its answers, documents, notes, tasks and the timeline.');
    expect(text).toContain('1 personal fact-find link is cancelled, so the link the client already has stops working.');
    expect(text).toContain('No email, text or message is sent to anyone, and no workflow is started.');
    expect(text).toContain('reopening returns it to Pending Documents');
  });
  it('is honest about links for every case', () => {
    const line = (patch: Partial<CloseTarget>) => closeWording(target(patch)).points[2];
    expect(line({ links: 2 })).toBe('2 personal fact-find links are cancelled, so the link the client already has stops working.');
    expect(line({ links: 0 })).toBe('There is no working personal fact-find link to cancel.');
    expect(line({ hasFactFind: false, links: 0 })).toBe('This deal has no fact find, so there is no personal link to cancel.');
    expect(line({ hasFactFind: null, links: null })).toBe('Any personal fact-find link is cancelled, so a link the client already has stops working.');
  });
  it('never uses the words of the delete dialog', () => expect(JSON.stringify(closeWording(target()))).not.toMatch(/cannot be undone|removes for good|Delete /));
  it('reopen names the client, the stage and says links stay cancelled and nothing is sent', () => {
    const words = reopenWording({ lead: lead(), name: 'Close Test Dummy', stage: { name: 'pending_documents', label: 'Pending Documents', known: true } });
    expect(words.title).toBe('Reopen the file for Close Test Dummy?'); expect(words.action).toBe('Reopen and move to Onboarding');
    expect(words.points[0]).toBe('It returns to Pending Documents, the stage it was closed from.');
    expect(words.points.join(' ')).toContain('stay cancelled'); expect(words.points.join(' ')).toContain('No email, text or message is sent');
    expect(reopenWording({ lead: lead(), name: 'X', stage: { name: 'pending_fact_find', label: 'Pending Fact Find', known: false } }).points[0]).toBe('It returns to Pending Fact Find, because the stage it was closed from is not known.');
  });
});

describe('closing: move to Lost', () => {
  it('runs the one database step with the trimmed reason, or none', async () => {
    const api = { close: vi.fn().mockResolvedValue(closedEntry), reopen: vi.fn() };
    expect(await performClose(target(), '  Went elsewhere  ', api)).toEqual({ ok: true, entry: closedEntry });
    expect(api.close).toHaveBeenCalledWith('d1', 'Went elsewhere');
    await performClose(target(), '   ', api); expect(api.close).toHaveBeenLastCalledWith('d1', null);
    expect(api.reopen).not.toHaveBeenCalled();
  });
  it('the deal leaves Onboarding and appears on Lost, with its history kept', () => {
    const before = lead(); expect(getDealDashboard(before, leadStatuses, wipStatuses)).toBe('onboarding');
    const after = applyEntry(before, closedEntry);
    expect(after).toMatchObject({ id: 'd1', status: 'lost/archived', wip_status: null }); expect(after.close_history).toEqual([closedEntry]);
    expect(getDealDashboard(after, leadStatuses, wipStatuses)).toBe('lost');
    expect(lastClose(after)).toBe(closedEntry);
  });
  it('counts and tiles follow at once: the card leaves its column', () => {
    const deals = [lead(), lead({ id: 'd2', wip_status: 'pending_fact_find' })]; const columns = boardColumns(wipStatuses, deals);
    const onBoard = (list: CloseLead[]) => list.filter(deal => getDealDashboard(deal, leadStatuses, wipStatuses) === 'onboarding');
    expect(placeCards(onBoard(deals), [], columns).counts['deal:pending_documents']).toBe(1);
    const closed = deals.map(deal => deal.id === 'd1' ? applyEntry(deal, closedEntry) : deal);
    const placed = placeCards(onBoard(closed), [find()], columns);
    expect(placed.cards.map(card => card.deal.id)).toEqual(['d2']); expect(placed.counts['deal:pending_documents']).toBe(0);
    // Its fact find is not dropped: it is listed with the fact finds on deals outside Onboarding.
    expect(placed.elsewhere.map(item => item.id)).toEqual(['f1']);
  });
  it('every personal link stops working: the link shows as cancelled', () => {
    expect(activeLinkCount(find())).toBe(1);
    const revoked = withLinksRevoked(find(), closedEntry.at);
    expect(activeLinkCount(revoked)).toBe(0);
    expect(revoked.fact_find_applicants[0].fact_find_links!.every(link => link.revoked_at === closedEntry.at)).toBe(true);
    expect(linkState(revoked.fact_find_applicants[0].fact_find_links).state).toBe('cancelled');
  });
  it('the client page refuses a cancelled link exactly as it refuses an expired or unknown one', () =>
    expect(read('supabase/functions/fact-find/index.ts')).toMatch(/if \(!link \|\| link\.revoked_at \|\| new Date\(link\.expires_at\)\.getTime\(\) <= Date\.now\(\)\) return null;/));
  it('the timeline and audit line names who, the reason, or that none was given', () => {
    expect(entryText(closedEntry)).toBe('File closed and moved to Lost by Damian Medici — was in Pending Documents. Reason: Went elsewhere. 2 personal links cancelled; nothing was sent');
    expect(entryText({ ...closedEntry, reason: null, links_revoked: 1 })).toContain('No reason given. 1 personal link cancelled');
    const row = find(); row.leads!.close_history = [closedEntry];
    expect(auditTrail(row).find(event => event.kind === 'closed')).toMatchObject({ at: closedEntry.at, text: entryText(closedEntry) });
  });
  it('the toast names the client', () => {
    expect(closeToast('Close Test Dummy', { ok: true, entry: closedEntry })).toEqual({ ok: true, title: 'File closed for Close Test Dummy — moved to Lost', description: '1 personal link cancelled. Everything was kept and nothing was sent. Reopen it from the Lost board.' });
    expect(closeToast('Close Test Dummy', { ok: true, entry: { ...closedEntry, links_active: 0, links_revoked: 0 } }).description).toBe('Everything was kept and nothing was sent. Reopen it from the Lost board.');
  });
});

describe('failure handling', () => {
  it('a refused or failed close is reported, changes nothing and is never shown as closed', async () => {
    const api = { close: vi.fn().mockRejectedValue(new Error('You don’t have access to this deal.')), reopen: vi.fn() };
    const outcome = await performClose(target(), '', api);
    expect(outcome).toEqual({ ok: false, error: 'You don’t have access to this deal.' });
    expect(closeToast('Close Test Dummy', outcome)).toEqual({ ok: false, title: 'The file for Close Test Dummy was not closed', description: 'Nothing was changed: the deal is still in Onboarding and its links still work. You don’t have access to this deal.' });
  });
  it('an answer that is not a saved close is treated as a failure', async () => {
    expect((await performClose(target(), '', { close: vi.fn().mockResolvedValue(null), reopen: vi.fn() })).ok).toBe(false);
    expect((await performReopen({ lead: lead(), name: 'X', stage: { ...onboarding[0], known: false } }, { close: vi.fn(), reopen: vi.fn().mockResolvedValue(closedEntry) })).ok).toBe(false);
  });
  it('a failed reopen says the deal is still on Lost', async () => {
    const outcome = await performReopen({ lead: lead(), name: 'X', stage: { ...onboarding[0], known: false } }, { close: vi.fn(), reopen: vi.fn().mockRejectedValue(new Error('Could not reopen this file. Please try again.')) });
    expect(reopenToast('Close Test Dummy', outcome)).toEqual({ ok: false, title: 'The file for Close Test Dummy was not reopened', description: 'Nothing was changed: the deal is still on the Lost board. Could not reopen this file. Please try again.' });
  });
});

describe('reopening', () => {
  it('returns to the stage it was closed from', () => {
    const closed = applyEntry(lead(), closedEntry);
    expect(reopenStage(closed, onboarding)).toEqual({ name: 'pending_documents', label: 'Pending Documents', known: true });
    const reopened = applyEntry(closed, reopenedEntry);
    expect(reopened).toMatchObject({ status: 'new', wip_status: 'pending_documents' });
    expect(getDealDashboard(reopened, leadStatuses, wipStatuses)).toBe('onboarding');
    expect(reopened.close_history).toEqual([closedEntry, reopenedEntry]); expect(lastClose(reopened)).toBeNull();
  });
  it('falls back to Pending Fact Find when the stage is unknown, gone, or the deal was lost some other way', () => {
    expect(reopenStage(lead({ close_history: [] }), onboarding)).toEqual({ name: 'pending_fact_find', label: 'Pending Fact Find', known: false });
    expect(reopenStage(lead({ close_history: [{ ...closedEntry, from_wip_status: 'removed_stage' }] }), onboarding).known).toBe(false);
    expect(reopenStage(lead({ close_history: [closedEntry, reopenedEntry] }), onboarding).name).toBe('pending_fact_find');
    expect(reopenStage(lead({ close_history: null }), []).label).toBe('Pending Fact Find');
  });
  it('a stage the board places in Onboarding by name still counts as known, with the label saved at closing', () =>
    expect(reopenStage(lead({ close_history: [closedEntry] }), [onboarding[0]], name => name === 'pending_documents')).toEqual({ name: 'pending_documents', label: 'Pending Documents', known: true }));
  it('old links stay cancelled: reopening changes the deal only', () => {
    const revoked = withLinksRevoked(find(), closedEntry.at); const reopened = applyEntry(lead({ close_history: [closedEntry] }), reopenedEntry);
    expect(Object.keys(reopened).sort()).toEqual(['close_history', 'id', 'stage_entered_at', 'status', 'wip_status']);
    expect(activeLinkCount(revoked)).toBe(0); expect(linkState(revoked.fact_find_applicants[0].fact_find_links).state).toBe('cancelled');
  });
  it('sample mode keeps showing the links as cancelled after a reopen', () => {
    const reopened = applyEntry(applyEntry(lead(), closedEntry), reopenedEntry);
    expect(lastClose(reopened)).toBeNull(); expect(latestClose(reopened)).toBe(closedEntry); expect(latestClose(lead())).toBeNull();
    expect(read('src/components/OnboardingBoard.tsx')).toMatch(/const closed = latestClose\(deal\); return closed \? \[\[deal\.id, closed\.at\]/);
  });
  it('the toast names the client and the stage', () => expect(reopenToast('Close Test Dummy', { ok: true, entry: reopenedEntry })).toEqual({ ok: true, title: 'File reopened for Close Test Dummy — back in Onboarding', description: 'It is in Pending Documents. Cancelled links stay cancelled; nothing was sent.' }));
  it('is listed in the audit trail', () => expect(entryText(reopenedEntry)).toBe('File reopened by Damian Medici — back in Onboarding (Pending Documents). Cancelled links stay cancelled; nothing was sent'));
});

describe('sample mode', () => {
  it('builds the same change on screen without calling anything', () => {
    const entry = sampleCloseEntry(target(), ' Trying it ', 'lost', '2026-12-15T03:00:00Z');
    expect(entry).toMatchObject({ kind: 'closed', by_name: 'Sample Broker', reason: 'Trying it', from_wip_status: 'pending_documents', from_label: 'Pending Documents', lost_status: 'lost', links_revoked: 1 });
    const closed = applyEntry(lead(), entry, 'lost'); expect(closed).toMatchObject({ status: 'lost', wip_status: null });
    const back = sampleReopenEntry({ lead: closed, name: 'X', stage: reopenStage(closed, onboarding) }, '2026-12-15T04:00:00Z');
    expect(applyEntry(closed, back)).toMatchObject({ status: 'new', wip_status: 'pending_documents' });
  });
  it('says so in the toast', () => {
    expect(closeToast('X', { ok: true, entry: closedEntry }, true).description).toBe('Sample mode — this screen only. Nothing was saved or sent.');
    expect(reopenToast('X', { ok: true, entry: reopenedEntry }, true).description).toBe('Sample mode — this screen only. Nothing was saved or sent.');
  });
});

describe('one shared button and dialog, never looking like delete', () => {
  const shared = read('src/components/CloseFile.tsx');
  it('every screen uses the shared buttons and the shared flow', () => {
    for (const path of ['src/components/OnboardingBoard.tsx', 'src/pages/AdminCRM.tsx']) expect(read(path)).toMatch(/from '@\/components\/CloseFile'/);
    expect(read('src/components/OnboardingBoard.tsx').match(/<CloseFileButton /g)).toHaveLength(2); // board card and list row
    expect(read('src/pages/AdminCRM.tsx')).toMatch(/rowAction=\{stage === 'lost' \? lead => <ReopenFileButton /);
    expect(read('src/pages/AdminCRM.tsx')).toContain('fileAction={selectedLead && fileLead ?');
    for (const path of ['src/components/OnboardingBoard.tsx', 'src/components/standalone-fact-find/DealFactFindTab.tsx', 'src/pages/AdminCRM.tsx', 'src/components/StageDashboard.tsx', 'src/components/LeadDetailSheet.tsx']) expect(read(path)).not.toMatch(/rpc\('deal_(close_to_lost|reopen_to_onboarding)'/);
  });
  it('has its own label, icon and colour', () => {
    expect(shared).toContain('>Close file</Button>'); expect(shared).toContain('FolderClosed');
    expect(shared).not.toMatch(/Trash2|destructive/);
  });
  it('the three-option delete dialog is untouched by this', () => expect(read('src/components/standalone-fact-find/DeleteChoice.tsx')).not.toMatch(/CloseFile|closeFile/));
});
