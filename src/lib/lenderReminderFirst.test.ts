// @vitest-environment node
// Runs the real daily reminder function against a made-up database and email service: never both reminders in one day.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const fake = vi.hoisted(() => ({ handler: null as null | ((req: Request) => Promise<Response>), rows: {} as Record<string, Row[]>, sent: [] as { to: string; subject: string }[], refuse: '', failRead: '' }));
// Enough of the database to filter, insert and update for real.
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => ({ from: (table: string) => {
  const tests: ((row: Row) => boolean)[] = []; let insert: Row | null = null; let patch: Row | null = null; let one = false; let columns = '';
  const at = (row: Row, key: string) => row[key] ?? null;
  const query: Record<string, unknown> = {
    select: (c = '') => { columns = c; return query; }, order: () => query, limit: () => query, or: () => query, delete: () => query,
    single: () => { one = true; return query; }, maybeSingle: () => { one = true; return query; },
    insert: (row: Row) => {
      // The database's own rule: one lender reminder per request, date, stage and person.
      const once = (one: Row) => JSON.stringify(['mir_request_id', 'mir_due_date', 'day_offset', 'recipient_email', 'recipient_name'].map(k => one[k]));
      if (row.mir_request_id && (fake.rows[table] ?? []).some(old => once(old) === once(row))) { tests.push(() => false); return query; }
      insert = { id: `${table}-${(fake.rows[table] ?? []).length + 1}`, sent_at: new Date().toISOString(), ...row }; (fake.rows[table] ??= []).push(insert); return query; },
    update: (row: Row) => { patch = row; return query; },
    eq: (k: string, v: unknown) => { tests.push(row => at(row, k) === v); return query; }, is: (k: string, v: unknown) => { tests.push(row => at(row, k) === v); return query; },
    not: (k: string, _op: string, v: unknown) => { tests.push(row => at(row, k) !== v); return query; }, in: (k: string, v: unknown[]) => { tests.push(row => v.includes(at(row, k))); return query; },
    gte: (k: string, v: string) => { tests.push(row => String(at(row, k)) >= v); return query; }, lte: (k: string, v: string) => { tests.push(row => String(at(row, k)) <= v); return query; },
    then: (done: (v: unknown) => void) => {
      if (fake.failRead && columns === fake.failRead) return done({ data: null, error: new Error('unavailable') });
      const rows = insert ? [insert] : (fake.rows[table] ?? []).filter(row => tests.every(test => test(row))); if (patch) rows.forEach(row => Object.assign(row, patch));
      done({ data: one ? rows[0] ?? null : rows, error: null });
    },
  };
  return query;
} }) }));

const iso = (day: number) => `2027-02-${String(day).padStart(2, '0')}T23:00:00.000Z`; // 10 am in Melbourne the next day
const run = async (day: number) => { vi.setSystemTime(new Date(iso(day))); fake.sent.length = 0; const res = await fake.handler!(new Request('http://localhost/x', { method: 'POST', headers: { Authorization: 'Bearer dummy' } })); return { status: res.status, sent: fake.sent.map(email => `${email.to.split('@')[0]}: ${/Dummy Bank/.test(email.subject) ? 'lender' : 'normal'}`).sort() }; };
const doc = (name: string, applicant_id: string, more: Row = {}) => ({ id: name, lead_id: 'lead', name, status: 'pending', requested_at: iso(1), section: 'Income', applicant_id, file_name: null, is_mir: false, fact_find_item: null, fact_find_applicant_id: null, removed_at: null, mir_batch_id: null, ...more });
const person = (id: string, name: string, order: number, item: string) => ({ id: `f-${id}`, name, email: `${id}@example.com`, source_applicant_id: `d-${id}`, display_order: order, signed_at: null, doc_id_type: null, doc_mode: 'manual', doc_waived: {}, answers: {}, fact_find_links: [], document_requests: [], doc_request: { keys: [], custom: [{ key: `custom-${id}`, name: item }], sent_at: iso(1) } });

beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => name === 'LOVABLE_CRON_SECRET' ? 'dummy' : 'x' }, serve: (handler: typeof fake.handler) => { fake.handler = handler; } });
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => { const email = JSON.parse(init.body); const to = email.to[0]; if (fake.refuse === to && /Dummy Bank/.test(email.subject)) return Response.json({ message: 'refused' }, { status: 422 }); fake.sent.push({ to, subject: email.subject }); return Response.json({ id: 'fake' }); });
  const file = '../../supabase/functions/send-document-reminders/index.ts'; await import(/* @vite-ignore */ file);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); fake.refuse = ''; fake.failRead = '';
  // Asked on day 1, so the normal chase falls on days 3, 5 and 8. Jordan's lender needs a payslip on the 6th: reminders on day 3 and day 5.
  fake.rows = {
    leads: [{ id: 'lead', first_name: 'Jordan', last_name: 'Dummy', email: 'jordan@example.com', broker_id: null, status: 'in_progress', wip_status: null, doc_reminders_paused: false }],
    lead_applicants: [{ id: 'd-jordan', lead_id: 'lead', name: 'Jordan Dummy', email: 'jordan@example.com', display_order: 0 }, { id: 'd-riley', lead_id: 'lead', name: 'Riley Dummy', email: 'riley@example.com', display_order: 1 }],
    client_portal_tokens: [{ lead_id: 'lead', token: 'dummy', is_active: true }],
    mir_requests: [{ id: 'm1', lead_id: 'lead', lender: 'Dummy Bank', due_date: '2027-02-06', requested_at: iso(1) }],
    document_requests: [doc('Lender payslip', 'd-jordan', { is_mir: true, mir_batch_id: 'm1' }), doc('Trust deed', 'd-jordan'), doc('Gift letter', 'd-riley')],
  };
});
afterEach(() => { vi.useRealTimers(); });
const withFactFind = () => { fake.rows.fact_finds = [{ id: 'ff', deal_id: 'lead', doc_purpose: null, email_history: [{ at: iso(1), kind: 'document_request', to: 'jordan@example.com' }], fact_find_applicants: [person('jordan', 'Jordan Dummy', 0, 'Payslip'), person('riley', 'Riley D', 1, 'HECS')] }]; };

describe.each([['the deal’s own list', () => undefined], ['a fact-find request', withFactFind]])('never both reminders in one day: %s', (_name, setup) => {
  beforeEach(setup);
  it('the lender’s wins, the other applicant is still chased, and the normal chase carries on at its next day', async () => {
    expect((await run(3)).sent).toEqual(['jordan: lender', 'riley: normal']);
    expect((await run(3)).sent).toEqual([]); // the job run again the same day
    expect((await run(4)).sent).toEqual([]);
    expect((await run(5)).sent).toEqual(['jordan: lender', 'riley: normal']);
    expect((await run(8)).sent).toEqual(['jordan: normal', 'riley: normal']);
  });
  it('with no lender date, everyone gets the normal reminder', async () => { fake.rows.mir_requests[0].due_date = null; expect((await run(3)).sent).toEqual(['jordan: normal', 'riley: normal']); });
  it('a couple sharing one address are still told apart', async () => {
    fake.rows.lead_applicants[1].email = 'jordan@example.com'; fake.rows.document_requests = fake.rows.document_requests.filter(row => row.name !== 'Trust deed');
    expect((await run(3)).sent).toEqual(['jordan: lender', 'jordan: normal']); // the normal one is Riley's
    expect(fake.rows.document_reminder_sends.map(row => String(row.recipient_name).split(' ')[0]).sort()).toEqual(['Jordan', 'Riley']);
  });
  it('a refused lender reminder reached nobody, so the normal one goes', async () => { fake.refuse = 'jordan@example.com'; expect((await run(3)).sent).toEqual(['jordan: normal', 'riley: normal']); });
  it('sends no normal reminder when today’s lender reminders cannot be read', async () => { fake.failRead = 'lead_id, recipient_email, recipient_name, sent_at, error'; expect(await run(3)).toEqual({ status: 500, sent: ['jordan: lender'] }); });
});
it('a reminder going to a corrected address is still the same person', async () => {
  withFactFind(); (fake.rows.fact_finds[0].email_history as Row[])[0].to = 'jordan.new@example.com'; expect((await run(3)).sent).toEqual(['jordan: lender', 'riley: normal']);
});
