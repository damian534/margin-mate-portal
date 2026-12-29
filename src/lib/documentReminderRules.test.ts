// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { declinedDealDocumentChaseable, reminderStopped } from '../../supabase/functions/send-document-reminders/rules';

describe('daily documents reminder: files that are never chased', () => {
  it('leaves Lost, Parked and Settled files alone', () => {
    expect(reminderStopped({ status: 'lost/archived' })).toBe(true);
    expect(reminderStopped({ status: 'parked' })).toBe(true);
    expect(reminderStopped({ status: 'Lost' })).toBe(true);
    expect(reminderStopped({ status: 'in_progress', wip_status: 'settled' })).toBe(true);
  });
  it('leaves a paused file alone', () => {
    expect(reminderStopped({ status: 'in_progress', doc_reminders_paused: true })).toBe(true);
  });
  it('still chases an open file', () => {
    expect(reminderStopped({ status: 'pre_onboard', wip_status: 'pending_documents', doc_reminders_paused: false })).toBe(false);
    expect(reminderStopped({ status: 'in_progress', wip_status: 'rework' })).toBe(false);
  });
});

describe('daily documents reminder: outstanding deal documents', () => {
  it('treats a rejected, previously requested, not removed deal document as outstanding', () => {
    const job = readFileSync(new URL('../../supabase/functions/send-document-reminders/index.ts', import.meta.url), 'utf8');
    expect(job).toContain('.in("status", ["pending", "rejected"])');
    expect(job).toContain('.is("removed_at", null)');
    expect(job).toContain('.not("requested_at", "is", null)');
  });
});

describe('daily documents reminder: declined deal document cutoff', () => {
  it('excludes a rejected deal document requested on 17 Dec 2026', () => {
    expect(declinedDealDocumentChaseable({ status: 'rejected', requested_at: '2026-12-17T00:00:00+11:00' })).toBe(false);
  });

  it('excludes a rejected deal document requested at 23:00 Melbourne on 20 Dec 2026', () => {
    expect(declinedDealDocumentChaseable({ status: 'rejected', requested_at: '2026-12-20T12:00:00Z' })).toBe(false);
  });

  it('includes a rejected deal document requested at 00:30 Melbourne on 21 Dec 2026', () => {
    expect(declinedDealDocumentChaseable({ status: 'rejected', requested_at: '2026-12-20T13:30:00Z' })).toBe(true);
  });

  it('still includes a pending deal document requested on 1 Dec 2026', () => {
    expect(declinedDealDocumentChaseable({ status: 'pending', requested_at: '2026-12-01T00:00:00+11:00' })).toBe(true);
  });
});
