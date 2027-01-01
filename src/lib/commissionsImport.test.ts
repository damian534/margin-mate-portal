// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { MAX_ROWS, handle } from '../../supabase/functions/commissions-import/handler.ts';

const secret = 'test-only-secret-'.repeat(3);
const today = new Date('2027-01-02T00:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({
  source: 'choice', agreement: 'TEST', run_label: 'TEST Run', invoiced_date: '2026-12-31', month: '2026-12', book: 'Choice — Sam Polizzi', introducer: 'Sam Polizzi',
  reference: 'TEST-1', customer: 'TEST ONLY', payment_type: 'trail', amt_ex_gst: 1.5, loan_key: 'choice|TEST-1', filename: 'TEST.csv', ...over,
});
const send = async (body: unknown, token: string | null = `Bearer ${secret}`, configured: string | undefined = secret, method = 'POST') => {
  const importRows = vi.fn(async () => ({ data: { ok: true, imported: 1 }, error: null }));
  const res = await handle(new Request('http://localhost/x', { method, headers: token ? { Authorization: token } : {}, body: method === 'GET' ? undefined : JSON.stringify(body) }), { secret: configured, importRows }, today);
  return { status: res.status, body: await res.json(), importRows };
};

describe('commission monthly sync endpoint', () => {
  it('refuses anyone without the secret, a signed-in person included, before touching the database', async () => {
    for (const token of [null, 'Bearer wrong', secret, 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.sig']) {
      const r = await send({ rows: [row()] }, token);
      expect(r.status).toBe(401);
      expect(r.importRows).not.toHaveBeenCalled();
    }
  });
  it('stays closed while no secret, or a short one, is set', async () => {
    const importRows = vi.fn();
    for (const value of [undefined, '', 'short']) {
      const res = await handle(new Request('http://localhost/x', { method: 'POST', headers: { Authorization: `Bearer ${value}` }, body: '{}' }), { secret: value, importRows });
      expect(res.status).toBe(503);
    }
    expect(importRows).not.toHaveBeenCalled();
    expect((await send({}, `Bearer ${secret}`, secret, 'GET')).status).toBe(405);
  });
  it('passes good rows through unchanged', async () => {
    const r = await send({ run_id: 'dec-2026', rows: [row()] });
    expect(r.status).toBe(200);
    expect(r.importRows).toHaveBeenCalledWith([row()], 'dec-2026');
  });
  it.each([
    ['amt_ex_gst', { amt_ex_gst: '1,500' }], ['amt_ex_gst', { amt_ex_gst: undefined }], ['invoiced_date', { invoiced_date: '2026-02-31' }], ['month', { month: '2026-11' }],
    ['source', { source: 'other' }], ['payment_type', { payment_type: 'bonus' }], ['loan_key', { loan_key: 'TEST-1' }], ['balance', { balance: 5 }], ['customer', { customer: '' }],
  ])('one bad row (%s) refuses the whole call', async (field, over) => {
    const r = await send({ rows: [row(), row(over)] });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ imported: 0, rejected: 2 });
    expect(r.body.errors).toContainEqual(expect.objectContaining({ row: 1, field }));
    expect(r.importRows).not.toHaveBeenCalled();
  });
  it('limits the number of rows in a call', async () => {
    expect((await send({ rows: Array.from({ length: MAX_ROWS + 1 }, () => row()) })).status).toBe(413);
    expect((await send({ rows: [] })).status).toBe(400);
  });
});
