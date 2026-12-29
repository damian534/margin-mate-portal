// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { CLOSE_OFF_REASON, closeOffKey, defaultWording, previewCloseOff, renderCloseOff, runCloseOff, type CloseOffDeps, type CloseOffEmail } from '../../supabase/functions/_shared/closeOff';
import { closeOffAllowed, closeOffBlockedReason, entryText } from '@/lib/closeFile';
import { closeOffPoints } from '@/components/CloseOff';

// A made-up file held in memory. `close` does what the database step does: cancel links, move to Lost, write the
// timeline — and removes nothing.
const fixture = () => ({
  lead: { id: 'lead-1', first_name: 'Dana', name: 'Dana Dummy', email: 'dana.dummy@example.com' as string | null, broker_id: 'broker-1', status: 'in_progress', wip_status: 'pending_documents' as string | null, close_history: [] as Record<string, unknown>[] },
  contact: { id: 'c1', name: 'Dana Dummy' }, factFind: { id: 'ff1', answers: { income: 90000 } }, documents: [{ id: 'doc1', name: 'Payslip.pdf' }], tasks: [{ id: 't1', title: 'Call Dana' }],
  notes: [{ id: 'n1', content: 'First call' }] as { id: string; content: string }[],
  links: [{ id: 'k1', revoked_at: null as string | null }, { id: 'k2', revoked_at: null as string | null }], portal: [{ id: 'p1', is_active: true }],
  saved: null as { subject: string; body: string } | null, sent: [] as (CloseOffEmail & { key: string })[],
});
let file: ReturnType<typeof fixture>; let deps: CloseOffDeps & { [K in keyof CloseOffDeps]: ReturnType<typeof vi.fn> };
beforeEach(() => {
  file = fixture();
  deps = {
    deal: vi.fn(async () => ({ id: file.lead.id, name: file.lead.name, firstName: file.lead.first_name, email: file.lead.email, brokerId: file.lead.broker_id, closedBefore: file.lead.close_history.filter(e => e.kind === 'closed').length })),
    check: vi.fn(async () => { if (file.lead.wip_status !== 'pending_documents') throw new Error('This deal is not on the Onboarding board.'); return { stage_label: 'Pending Documents', links_active: file.links.filter(k => !k.revoked_at).length, portal_links_active: file.portal.filter(p => p.is_active).length }; }),
    wording: vi.fn(async () => file.saved), brokerName: vi.fn(async () => 'Damian Medici'), sender: vi.fn(async () => ({ from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au' })),
    send: vi.fn(async (email: CloseOffEmail, _deal: unknown, key: string) => { file.sent.push({ ...email, key }); return { sent: true }; }),
    close: vi.fn(async (_id: string, email: CloseOffEmail) => {
      const links = file.links.filter(k => !k.revoked_at); links.forEach(k => { k.revoked_at = 'now'; }); const portal = file.portal.filter(p => p.is_active); portal.forEach(p => { p.is_active = false; });
      const entry = { kind: 'closed', at: '2026-12-18T00:00:00Z', by: 'user-1', by_name: 'Damian Medici', reason: CLOSE_OFF_REASON, from_status: file.lead.status, from_wip_status: file.lead.wip_status, from_label: 'Pending Documents', lost_status: 'lost', links_revoked: links.length, portal_links_revoked: portal.length, emailed_to: email.to, email_subject: email.subject };
      file.lead = { ...file.lead, status: 'lost', wip_status: null, close_history: [...file.lead.close_history, entry] };
      file.notes.push({ id: 'n2', content: `Close-off email sent to ${email.to}, then file closed by Damian Medici. Reason: ${CLOSE_OFF_REASON}.` });
      return entry;
    }),
  } as any;
});
const confirmed = async () => { const p = await previewCloseOff(deps, 'lead-1'); if (p.ok === false) throw new Error(p.error); return { to: p.preview.to, subject: p.preview.subject, body: p.preview.body }; };
const untouched = () => { expect(file.lead.status).toBe('in_progress'); expect(file.lead.wip_status).toBe('pending_documents'); expect(file.lead.close_history).toEqual([]); expect(file.links.every(k => k.revoked_at === null)).toBe(true); expect(file.portal.every(p => p.is_active)).toBe(true); expect(file.notes).toHaveLength(1); expect(deps.close).not.toHaveBeenCalled(); };

describe('manual close-off: preview', () => {
  it('shows the client, the deal’s own email and the saved wording with details filled in — and changes nothing', async () => {
    const result = await previewCloseOff(deps, 'lead-1');
    expect(result).toEqual({ ok: true, preview: expect.objectContaining({ name: 'Dana Dummy', to: 'dana.dummy@example.com', subject: 'Your File Has Been Closed', stageLabel: 'Pending Documents', links: 2, portalLinks: 1, from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au' }) });
    expect(deps.sender).toHaveBeenCalledWith('broker-1');
    const body = (result as any).preview.body as string;
    expect(body.startsWith('Hi Dana,')).toBe(true); expect(body).toContain("As I haven't heard back and the deadline has now passed, your file has been closed."); expect(body.endsWith('Thank you\n\nKind regards,\nThe Margin Finance team')).toBe(true); expect(body).not.toContain('Corina'); expect(body).not.toContain('{{');
    expect(deps.send).not.toHaveBeenCalled(); untouched();
  });
  it('uses the brokerage’s saved wording when there is one', async () => {
    file.saved = { subject: 'Closing your file, {{first_name}}', body: 'Hi {{first_name}}, from {{broker_name}}' };
    expect(await previewCloseOff(deps, 'lead-1')).toMatchObject({ ok: true, preview: { subject: 'Closing your file, Dana', body: 'Hi Dana, from Damian Medici' } });
  });
  it('refuses a deal with no client email, an invalid one, no access, or one that is not in Onboarding', async () => {
    file.lead.email = '  '; expect(await previewCloseOff(deps, 'lead-1')).toMatchObject({ ok: false, error: expect.stringContaining('has no client email') });
    file.lead.email = 'not-an-email'; expect(await previewCloseOff(deps, 'lead-1')).toMatchObject({ ok: false, error: expect.stringContaining('not a valid address') });
    file.lead.email = 'dana.dummy@example.com'; file.lead.wip_status = 'lodged'; expect(await previewCloseOff(deps, 'lead-1')).toEqual({ ok: false, error: 'This deal is not on the Onboarding board.' });
    deps.deal.mockResolvedValueOnce(null); expect(await previewCloseOff(deps, 'lead-1')).toMatchObject({ ok: false, error: expect.stringContaining('access') });
  });
  it('refuses wording with a placeholder that cannot be filled, rather than sending it as typed', () => {
    expect(renderCloseOff({ subject: 'S', body: 'By {{close_date}} open {{fact_find_link}}' }, { first_name: 'Dana', broker_name: 'B' })).toMatchObject({ ok: false, error: expect.stringContaining('{{close_date}}, {{fact_find_link}}') });
    expect(renderCloseOff(defaultWording(), { first_name: 'Dana', broker_name: 'B' }).ok).toBe(true);
  });
});

describe('manual close-off: confirm', () => {
  it('email accepted → file closed with the reason, links cancelled, audit written, everything kept', async () => {
    const before = JSON.stringify([file.contact, file.factFind, file.documents, file.tasks, file.notes[0]]);
    const result = await runCloseOff(deps, 'lead-1', await confirmed());
    expect(result.ok).toBe(true);
    expect(file.sent).toEqual([expect.objectContaining({ to: 'dana.dummy@example.com', subject: 'Your File Has Been Closed', key: 'close-off-lead-1-0' })]);
    expect(deps.send.mock.invocationCallOrder[0]).toBeLessThan(deps.close.mock.invocationCallOrder[0]);
    expect(file.lead.status).toBe('lost'); expect(file.lead.wip_status).toBeNull();
    expect(file.links.every(k => k.revoked_at)).toBe(true); expect(file.portal.every(p => !p.is_active)).toBe(true);
    const entry = file.lead.close_history[0];
    expect(entry).toMatchObject({ kind: 'closed', reason: 'Closed off, no response', by_name: 'Damian Medici', at: expect.any(String), from_wip_status: 'pending_documents', emailed_to: 'dana.dummy@example.com', links_revoked: 2, portal_links_revoked: 1 });
    expect(file.notes).toHaveLength(2); expect(file.notes[1].content).toContain('Closed off, no response');
    expect(JSON.stringify([file.contact, file.factFind, file.documents, file.tasks, file.notes[0]])).toBe(before);
    expect(file.links).toHaveLength(2); expect(file.portal).toHaveLength(1);
    expect(entryText(entry as any)).toBe('Close-off email sent to dana.dummy@example.com, then file closed and moved to Lost by Damian Medici — was in Pending Documents. Reason: Closed off, no response. 2 personal links and 1 document portal link cancelled');
  });
  it('email fails → nothing changes', async () => {
    const email = await confirmed(); deps.send.mockRejectedValueOnce(new Error('provider down'));
    expect(await runCloseOff(deps, 'lead-1', email)).toMatchObject({ ok: false, emailed: false, error: expect.stringContaining('could not be sent, so the file is still open') });
    untouched();
  });
  it('address unsubscribed or bounced → nothing changes', async () => {
    const email = await confirmed(); deps.send.mockResolvedValueOnce({ sent: false });
    expect(await runCloseOff(deps, 'lead-1', email)).toMatchObject({ ok: false, emailed: false });
    untouched();
  });
  it('no client email → nothing is sent and nothing changes', async () => {
    const email = await confirmed(); file.lead.email = null;
    expect(await runCloseOff(deps, 'lead-1', email)).toMatchObject({ ok: false, emailed: false, error: expect.stringContaining('has no client email') });
    expect(deps.send).not.toHaveBeenCalled(); untouched();
  });
  it('email or wording changed since the preview → nothing is sent', async () => {
    const email = await confirmed(); file.lead.email = 'someone.else@example.com';
    expect(await runCloseOff(deps, 'lead-1', email)).toMatchObject({ ok: false, emailed: false, error: expect.stringContaining('changed after this preview') });
    file.lead.email = 'dana.dummy@example.com'; file.saved = { subject: 'New', body: 'New' };
    expect((await runCloseOff(deps, 'lead-1', email)).ok).toBe(false);
    expect(deps.send).not.toHaveBeenCalled(); untouched();
  });
  it('a browser cannot choose the recipient: an address other than the deal’s is refused', async () => {
    const email = await confirmed();
    expect((await runCloseOff(deps, 'lead-1', { ...email, to: 'attacker@example.com' })).ok).toBe(false);
    expect(deps.send).not.toHaveBeenCalled(); untouched();
  });
  it('says so plainly when the email went but the close failed', async () => {
    const email = await confirmed(); deps.close.mockRejectedValueOnce(new Error('database busy'));
    expect(await runCloseOff(deps, 'lead-1', email)).toEqual({ ok: false, emailed: true, error: 'The close-off email was sent to dana.dummy@example.com, but the file could not be closed: database busy. Close it with “Close file” — do not send the email again.' });
  });
  it('one send per closing: the key repeats on a double press and changes after a reopen', () => {
    expect(closeOffKey({ id: 'x', closedBefore: 0 })).toBe('close-off-x-0'); expect(closeOffKey({ id: 'x', closedBefore: 1 })).toBe('close-off-x-1');
  });
});

describe('manual close-off: wiring', () => {
  const fn = readFileSync('supabase/functions/deal-close-off/index.ts', 'utf8'); const sql = readFileSync('drizzle/migrations/0044_reminders_documents_close_off.sql', 'utf8');
  it('the function sends only on an explicit confirm, to the deal’s own email, for staff', () => {
    expect(fn).toContain("z.object({ mode: z.literal('send'), confirm: z.literal(true)"); expect(fn).toContain('callerIsStaff(caller, user.id)');
    expect(fn).toContain("if (parsed.data.mode === 'preview') return reply(await previewCloseOff(deps, parsed.data.lead_id));");
    expect(fn.match(/sendAsBroker\(/g)).toHaveLength(1); expect(fn).toContain("sendAsBroker('fact-find-reminder', email.to,"); expect(fn).toContain('idempotencyKey: key'); expect(fn).not.toContain('sendTemplateEmail');
    expect(fn).toContain("caller.rpc('deal_close_off_after_email'"); expect(fn).toContain("caller.rpc('deal_close_off_check'");
  });
  it('the close reuses the Close file step, deletes nothing and keeps the plain Close file unchanged', () => {
    expect(sql).not.toMatch(/\bDELETE\b|\bDROP TABLE\b|\bTRUNCATE\b/i);
    expect(sql).toContain("'Closed off, no response'"); expect(sql).toContain('SELECT public._deal_close_to_lost(_lead_id, _reason, NULL, false);');
    expect(sql).toContain('UPDATE public.client_portal_tokens t SET is_active = false'); expect(sql).toContain('SET revoked_at = _now');
    expect(sql).toContain("personal fact-find link(s) cancelled. Everything on the file was kept and nothing was sent to the client.");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;');
  });
});

describe('manual close-off: which files it is offered on', () => {
  it('every open file — Leads, Onboarding, WIP, Pre-approved, Parked — and never a closed or settled one', () => {
    for (const board of ['leads', 'onboarding', 'wip', 'preapproved', 'parked']) { expect(closeOffAllowed(board)).toBe(true); expect(closeOffBlockedReason(board)).toBeNull(); }
    expect(closeOffAllowed('lost')).toBe(false); expect(closeOffAllowed('settled')).toBe(false); expect(closeOffAllowed(null)).toBe(false);
    expect(closeOffBlockedReason('lost')).toBe('This file is already closed and on the Lost board.'); expect(closeOffBlockedReason('settled')).toBe('This loan has settled, so the file cannot be closed off.');
  });
  it('a file outside Onboarding is previewed with its own stage and told where reopening puts it', async () => {
    deps.check.mockResolvedValueOnce({ stage_label: 'New', onboarding: false, links_active: 1, portal_links_active: 0 });
    const result = await previewCloseOff(deps, 'lead-1'); if (result.ok === false) throw new Error(result.error);
    expect(result.preview).toEqual(expect.objectContaining({ stageLabel: 'New', onboarding: false }));
    const points = closeOffPoints(result.preview);
    expect(points[2]).toBe('It moves the file from New to the Lost board with the reason “Closed off, no response”, recorded on the timeline with your name and the time.');
    expect(points[3]).toContain('Reopening returns it to Onboarding (Pending Fact Find), not New');
  });
  it('the saved step allows any open file for the close-off only, and keeps plain Close file Onboarding-only', () => {
    const sql = readFileSync('drizzle/migrations/0046_close_off_any_open_deal.sql', 'utf8');
    expect(sql).toContain("_close_off boolean := _email IS NOT NULL;");
    expect(sql).toContain("RAISE EXCEPTION 'This file is already closed or settled, so a close-off email cannot be sent for it.'");
    expect(sql).toContain("ELSIF NOT _onboarding"); expect(sql).toContain("RAISE EXCEPTION 'This deal is not on the Onboarding board.'");
    expect(sql).toContain("SELECT public._deal_close_to_lost(_lead_id, NULL, '{}'::jsonb, true);");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;');
    expect(sql).not.toMatch(/\bDELETE\b|\bDROP\b|\bTRUNCATE\b|cron\./i);
    const page = readFileSync('src/pages/AdminCRM.tsx', 'utf8'); const sheet = readFileSync('src/components/LeadDetailSheet.tsx', 'utf8');
    expect(page).toContain('if (closeOffAllowed(board)) return <section'); // Shown in the shared full file for all entry points.
    expect(sheet).not.toContain("SimpleLeadCard"); expect(sheet).not.toContain("simpleLead"); expect(sheet).toMatch(/\n\s+\{fileAction\}\n/);
  });
});
