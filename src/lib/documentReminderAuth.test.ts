// @vitest-environment node
// Runs the real daily document-reminder function with made-up secrets, a fake database and a fake email service.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  handler: null as null | ((req: Request) => Promise<Response>),
  work: [] as string[],
  rows: {} as Record<string, unknown[]>,
}));

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => {
    fake.work.push('client');
    return {
      from: (table: string) => {
        let one = false; const query: unknown = new Proxy({}, {
          get: (_t, key) => {
            if (key === 'then') return (done: (v: unknown) => void) => done({ data: one ? fake.rows[table]?.[0] ?? null : fake.rows[table] ?? [], error: null });
            return () => { if (/single/i.test(String(key))) one = true; fake.work.push(`${String(key)} ${table}`); return query; };
          },
        });
        return query;
      },
    };
  },
}));

const call = (method: string, token?: string) => fake.handler!(new Request('http://localhost/send-document-reminders', {
  method, headers: token === undefined ? {} : { Authorization: token },
}));

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => fake.env[name] },
    serve: (handler: typeof fake.handler) => { fake.handler = handler; },
  });
  vi.stubGlobal('fetch', async (url: string) => { fake.work.push(`fetch ${url}`); return Response.json({ id: 'fake-email' }); });
  // Held in a variable so the app's typecheck does not follow it into the server function's own runtime types.
  const functionFile = '../../supabase/functions/send-document-reminders/index.ts';
  await import(/* @vite-ignore */ functionFile);
});

beforeEach(() => {
  fake.work.length = 0;
  fake.env = { LOVABLE_CRON_SECRET: 'dummy-current', LOVABLE_CRON_SECRET_PREVIOUS: 'dummy-previous' };
  // One dummy client whose reminder is due today, so any run that gets through would email them.
  fake.rows = {
    document_requests: [{ lead_id: 'dummy', name: 'Dummy payslip', status: 'pending', requested_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), section: 'Income', applicant_id: null, file_name: null, is_mir: false, fact_find_item: null }],
    leads: [{ id: 'dummy', first_name: 'Dummy', last_name: 'Client', email: 'dummy@example.com', broker_id: null, status: 'in_progress', wip_status: null, doc_reminders_paused: false }],
    client_portal_tokens: [{ lead_id: 'dummy', token: 'dummy-link', is_active: true }],
  };
});

describe('daily documents reminder: only the schedule may run it', () => {
  it.each([
    ['no credentials', undefined],
    ['wrong credentials', 'Bearer dummy-wrong'],
    ['a secret without the Bearer scheme', 'dummy-current'],
    ['an empty credential', 'Bearer '],
  ])('refuses %s and does no work', async (_name, token) => {
    expect((await call('POST', token)).status).toBe(401);
    expect(fake.work).toEqual([]);
  });

  it.each(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE'])('refuses %s even with the right secret, and does no work', async method => {
    expect((await call(method, 'Bearer dummy-current')).status).toBe(405);
    expect(fake.work).toEqual([]);
  });

  it('fails closed when the server has no secret, even if only the previous one is set', async () => {
    fake.env.LOVABLE_CRON_SECRET = undefined;
    expect((await call('POST', 'Bearer dummy-previous')).status).toBe(500);
    expect((await call('POST')).status).toBe(500);
    expect((await call('POST', 'Bearer undefined')).status).toBe(500);
    expect(fake.work).toEqual([]);
  });

  it('answers a browser preflight without doing any work', async () => {
    expect((await call('OPTIONS')).status).toBe(200);
    expect(fake.work).toEqual([]);
  });

  it.each([['current', 'dummy-current'], ['previous', 'dummy-previous']])('runs the job with the %s secret', async (_name, secret) => {
    const res = await call('POST', `Bearer ${secret}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, scanned: 1, sent: 1, errors: 0 });
    expect(fake.work.filter(w => w.startsWith('fetch'))).toEqual(['fetch https://api.resend.com/emails']);
  });

  it('no longer accepts the previous secret once it has been retired', async () => {
    fake.env.LOVABLE_CRON_SECRET_PREVIOUS = undefined;
    expect((await call('POST', 'Bearer dummy-previous')).status).toBe(401);
    expect(fake.work).toEqual([]);
  });
});
