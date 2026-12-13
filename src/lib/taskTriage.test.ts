// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ACQUIRE_SOURCE, dueBucket, filterTasks, followUpDue, isDueTomorrow, matchesTaskSearch, matchesTriage, snoozeTarget, taskSegment, triageCounts,
} from './taskTriage';

// Sunday 13 Dec 2026, 10:00pm in Melbourne (AEDT, UTC+11).
const now = new Date('2026-12-13T11:00:00.000Z');
const task = (due: string | null, completed = false) => ({ due_date: due, completed });

describe('taskSegment', () => {
  it('is Acquire only for the Margin Acquire landing page', () => {
    expect(taskSegment(ACQUIRE_SOURCE)).toBe('acquire');
  });
  it('is Mortgage for every other source and for tasks with no client', () => {
    for (const source of ['existing_client', 'paid_ads', 'margin acquire landing page', '', null, undefined]) expect(taskSegment(source)).toBe('mortgage');
  });
});

describe('dueBucket', () => {
  it('uses the Melbourne calendar day', () => {
    expect(dueBucket(task('2026-12-12T12:59:00.000Z'), now)).toBe('overdue'); // 11:59pm Sat 12 Dec in Melbourne
    expect(dueBucket(task('2026-12-12T13:00:00.000Z'), now)).toBe('today'); // midnight Sun 13 Dec
    expect(dueBucket(task('2026-12-13T00:00:00.000Z'), now)).toBe('today'); // a date-only task saved for the 13th
    expect(dueBucket(task('2026-12-13T12:59:00.000Z'), now)).toBe('today'); // 11:59pm Sun 13 Dec
    expect(dueBucket(task('2026-12-13T13:00:00.000Z'), now)).toBe('upcoming'); // midnight Mon 14 Dec
  });
  it('a task due earlier today is not overdue', () => {
    expect(dueBucket(task('2026-12-12T22:00:00.000Z'), now)).toBe('today'); // 9am today, now is 10pm
  });
  it('puts completed tasks in Completed whatever their date', () => {
    expect(dueBucket(task('2020-01-01T00:00:00.000Z', true), now)).toBe('completed');
    expect(dueBucket(task(null, true), now)).toBe('completed');
  });
  it('treats a missing or unreadable date as no date', () => {
    expect(dueBucket(task(null), now)).toBe('no_date');
    expect(dueBucket(task('not a date'), now)).toBe('no_date');
  });
});

describe('triage counts and chips', () => {
  const tasks = [
    task('2026-12-01T00:00:00.000Z'), task('2026-12-12T00:00:00.000Z'), // overdue x2
    task('2026-12-13T00:00:00.000Z'), // today
    task('2026-12-14T00:00:00.000Z'), // tomorrow
    task('2026-12-20T00:00:00.000Z'), // later
    task(null),
    task('2026-12-01T00:00:00.000Z', true), task('2026-12-14T00:00:00.000Z', true), // completed x2
  ];
  it('counts each group, with tomorrow inside Upcoming and completed tasks only under Completed', () => {
    expect(triageCounts(tasks, now)).toEqual({ all: 6, overdue: 2, today: 1, tomorrow: 1, upcoming: 2, no_date: 1, completed: 2 });
  });
  it('counts nothing for an empty list', () => {
    expect(triageCounts([], now)).toEqual({ all: 0, overdue: 0, today: 0, tomorrow: 0, upcoming: 0, no_date: 0, completed: 0 });
  });
  it('each chip shows exactly the tasks it counts', () => {
    const counts = triageCounts(tasks, now);
    for (const chip of ['all', 'overdue', 'today', 'tomorrow', 'upcoming', 'no_date', 'completed'] as const) {
      expect(tasks.filter(t => matchesTriage(t, chip, now))).toHaveLength(counts[chip]);
    }
  });
  it('a completed task due tomorrow is not counted as tomorrow', () => {
    expect(isDueTomorrow(task('2026-12-14T00:00:00.000Z', true), now)).toBe(false);
  });
});

describe('search and filters', () => {
  const tasks = [
    { id: 1, title: 'Call back after 5pm', description: 'About the refinance', due_date: null, completed: false, lead_id: 'a', lead_name: 'Assaad Diwaneh', lead_source: ACQUIRE_SOURCE, assigned_to: 'u1' },
    { id: 2, title: 'Send payslips reminder', description: null, due_date: null, completed: false, lead_id: 'b', lead_name: 'Jane Smith', lead_source: 'existing_client', assigned_to: 'u2' },
    { id: 3, title: 'Renew licence', description: null, due_date: null, completed: false, lead_id: null, lead_name: 'Personal task', lead_source: null, assigned_to: null },
  ];
  const ids = (filters: Parameters<typeof filterTasks>[1]) => filterTasks(tasks, filters).map(t => t.id);

  it('searches title, description and client name, ignoring case', () => {
    expect(matchesTaskSearch(tasks[0], 'CALL BACK')).toBe(true);
    expect(matchesTaskSearch(tasks[0], 'refinance')).toBe(true);
    expect(matchesTaskSearch(tasks[0], 'diwaneh')).toBe(true);
    expect(matchesTaskSearch(tasks[0], 'assaad refinance')).toBe(true);
    expect(matchesTaskSearch(tasks[0], 'assaad payslips')).toBe(false);
    expect(matchesTaskSearch(tasks[0], '   ')).toBe(true);
  });
  it('returns everything when no filter is set', () => {
    expect(ids({})).toEqual([1, 2, 3]);
    expect(ids({ search: '', assignees: [], clientId: null, segment: 'all' })).toEqual([1, 2, 3]);
  });
  it('splits Acquire from Mortgage, with personal tasks under Mortgage', () => {
    expect(ids({ segment: 'acquire' })).toEqual([1]);
    expect(ids({ segment: 'mortgage' })).toEqual([2, 3]);
  });
  it('filters by client and by assignee, including unassigned', () => {
    expect(ids({ clientId: 'b' })).toEqual([2]);
    expect(ids({ assignees: ['u1'] })).toEqual([1]);
    expect(ids({ assignees: ['__unassigned__'] })).toEqual([3]);
    expect(ids({ assignees: ['u2', '__unassigned__'] })).toEqual([2, 3]);
  });
  it('combines filters', () => {
    expect(ids({ segment: 'mortgage', search: 'payslips', assignees: ['u2'] })).toEqual([2]);
    expect(ids({ segment: 'acquire', search: 'payslips' })).toEqual([]);
  });
});

describe('snoozeTarget', () => {
  it('+1 day and +3 days count from today for an overdue task and keep its time of day', () => {
    // Due Thu 10 Dec at 2:30pm Melbourne.
    expect(snoozeTarget('plus_1_day', '2026-12-10T03:30:00.000Z', now)).toBe('2026-12-14T03:30:00.000Z');
    expect(snoozeTarget('plus_3_days', '2026-12-10T03:30:00.000Z', now)).toBe('2026-12-16T03:30:00.000Z');
  });
  it('counts from the due day when the task is not yet due', () => {
    expect(snoozeTarget('plus_1_day', '2026-12-20T03:30:00.000Z', now)).toBe('2026-12-21T03:30:00.000Z');
    expect(snoozeTarget('plus_3_days', '2026-12-20T03:30:00.000Z', now)).toBe('2026-12-23T03:30:00.000Z');
  });
  it('defaults to 9am Melbourne when the task has no date', () => {
    expect(snoozeTarget('plus_1_day', null, now)).toBe('2026-12-13T22:00:00.000Z'); // Mon 14 Dec 9:00am AEDT
    expect(snoozeTarget('plus_3_days', 'not a date', now)).toBe('2026-12-15T22:00:00.000Z');
  });
  it('Next Monday is the first Monday after today, even on a Monday', () => {
    expect(snoozeTarget('next_monday', null, now)).toBe('2026-12-13T22:00:00.000Z'); // Sunday -> tomorrow
    const monday = new Date('2026-12-14T01:00:00.000Z'); // Mon 14 Dec, midday
    expect(snoozeTarget('next_monday', null, monday)).toBe('2026-12-20T22:00:00.000Z'); // Mon 21 Dec
    const wednesday = new Date('2026-12-16T01:00:00.000Z');
    expect(snoozeTarget('next_monday', '2026-12-10T03:30:00.000Z', wednesday)).toBe('2026-12-21T03:30:00.000Z'); // keeps 2:30pm
  });
  it('Next Monday ignores a far-off due date', () => {
    expect(snoozeTarget('next_monday', '2027-03-01T03:30:00.000Z', now)).toBe('2026-12-14T03:30:00.000Z');
  });
  it('keeps the Melbourne clock time across the end of daylight saving', () => {
    // Sat 3 Apr 2027 9:00am AEDT (UTC+11); clocks go back on Sun 4 Apr, so Mon 5 Apr 9:00am is AEST (UTC+10).
    const saturday = new Date('2027-04-02T23:00:00.000Z');
    expect(snoozeTarget('next_monday', '2027-04-02T22:00:00.000Z', saturday)).toBe('2027-04-04T23:00:00.000Z');
  });
  it('rolls over month and year ends', () => {
    const newYearsEve = new Date('2026-12-31T01:00:00.000Z');
    expect(snoozeTarget('plus_3_days', null, newYearsEve)).toBe('2027-01-02T22:00:00.000Z');
  });
});

describe('followUpDue', () => {
  it('is two days from today at 9am Melbourne', () => {
    expect(followUpDue(now)).toBe('2026-12-14T22:00:00.000Z'); // Tue 15 Dec 9:00am AEDT
  });
});
