// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { noShowUpdate } from './noShow';

describe('noShowUpdate', () => {
  const now = new Date('2026-12-13T02:30:00.000Z');

  it('records the no-show time and moves the lead to the No Show stage in one update', () => {
    expect(noShowUpdate({}, now)).toEqual({ metadata: { calendly_no_show_at: '2026-12-13T02:30:00.000Z' }, wip_status: 'no_show' });
  });

  it('keeps every other saved detail on the lead', () => {
    const metadata = { calendly_booked_at: '2026-12-10T00:00:00.000Z', meta_tracking: { fbp: 'fb.1' }, submission_history: [1, 2] };
    const update = noShowUpdate(metadata, now);
    expect(update.metadata).toEqual({ ...metadata, calendly_no_show_at: '2026-12-13T02:30:00.000Z' });
    expect(metadata).not.toHaveProperty('calendly_no_show_at');
  });

  it('replaces an earlier no-show time', () => {
    expect(noShowUpdate({ calendly_no_show_at: '2026-01-01T00:00:00.000Z' }, now).metadata.calendly_no_show_at).toBe('2026-12-13T02:30:00.000Z');
  });

  it('starts from empty details when none are saved or they are not an object', () => {
    for (const bad of [null, undefined, 'text', [1, 2], 5]) {
      expect(noShowUpdate(bad, now)).toEqual({ metadata: { calendly_no_show_at: '2026-12-13T02:30:00.000Z' }, wip_status: 'no_show' });
    }
  });
});
