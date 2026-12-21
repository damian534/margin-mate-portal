// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { reminderStopped } from '../../supabase/functions/send-document-reminders/rules';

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
