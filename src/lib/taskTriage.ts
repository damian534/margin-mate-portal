/** Pure rules for the Tasks section: due groups and counts, filters, snooze dates and the Acquire / Mortgage split. */

export const ACQUIRE_SOURCE = 'Margin Acquire landing page';
const ZONE = 'Australia/Melbourne';
const DEFAULT_HOUR = 9;

export type TaskSegment = 'acquire' | 'mortgage';
export type DueBucket = 'overdue' | 'today' | 'upcoming' | 'no_date' | 'completed';
export type TriageFilter = 'all' | 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'no_date' | 'completed';
export type SnoozeOption = 'plus_1_day' | 'plus_3_days' | 'next_monday';

export interface TriageTask {
  title: string;
  description?: string | null;
  due_date: string | null;
  completed: boolean;
  lead_id?: string | null;
  lead_name?: string | null;
  lead_source?: string | null;
  assigned_to?: string | null;
}

export interface TaskFilters {
  search?: string;
  /** Empty = everyone; may include '__unassigned__'. */
  assignees?: string[];
  clientId?: string | null;
  segment?: TaskSegment | 'all';
}

/** Acquire = the lead came from the Margin Acquire landing page. Everything else, personal tasks included, is Mortgage. */
export function taskSegment(leadSource: string | null | undefined): TaskSegment {
  return leadSource === ACQUIRE_SOURCE ? 'acquire' : 'mortgage';
}

interface Wall { year: number; month: number; day: number; hour: number; minute: number }

const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** The Melbourne calendar date and clock time of an instant. */
function wall(date: Date): Wall {
  const get = (type: string) => Number(partsFormat.formatToParts(date).find(p => p.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

/** The instant at which Melbourne clocks show the given date and time (daylight saving included). */
function fromWall(w: Wall): Date {
  const target = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const seen = wall(new Date(guess));
    const diff = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute) - target;
    if (!diff) break;
    guess -= diff;
  }
  return new Date(guess);
}

/** Days since 1970 for a Melbourne calendar date, so dates compare and add safely. */
const dayNumber = (w: Pick<Wall, 'year' | 'month' | 'day'>) => Math.round(Date.UTC(w.year, w.month - 1, w.day) / 86_400_000);

function parseDue(due: string | null | undefined): Date | null {
  if (!due) return null;
  const date = new Date(due);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Which group a task belongs to, by Melbourne calendar day. A task due today is not overdue until tomorrow. */
export function dueBucket(task: Pick<TriageTask, 'due_date' | 'completed'>, now: Date = new Date()): DueBucket {
  if (task.completed) return 'completed';
  const due = parseDue(task.due_date);
  if (!due) return 'no_date';
  const diff = dayNumber(wall(due)) - dayNumber(wall(now));
  return diff < 0 ? 'overdue' : diff === 0 ? 'today' : 'upcoming';
}

export function isDueTomorrow(task: Pick<TriageTask, 'due_date' | 'completed'>, now: Date = new Date()): boolean {
  const due = parseDue(task.due_date);
  return !task.completed && !!due && dayNumber(wall(due)) - dayNumber(wall(now)) === 1;
}

/** Does the task belong under the chosen chip? "All" is every open task; "Upcoming" includes tomorrow. */
export function matchesTriage(task: Pick<TriageTask, 'due_date' | 'completed'>, filter: TriageFilter, now: Date = new Date()): boolean {
  if (filter === 'all') return !task.completed;
  if (filter === 'tomorrow') return isDueTomorrow(task, now);
  return dueBucket(task, now) === filter;
}

export function triageCounts(tasks: readonly Pick<TriageTask, 'due_date' | 'completed'>[], now: Date = new Date()): Record<TriageFilter, number> {
  const counts: Record<TriageFilter, number> = { all: 0, overdue: 0, today: 0, tomorrow: 0, upcoming: 0, no_date: 0, completed: 0 };
  for (const task of tasks) {
    counts[dueBucket(task, now)]++;
    if (!task.completed) counts.all++;
    if (isDueTomorrow(task, now)) counts.tomorrow++;
  }
  return counts;
}

/** Every word typed must appear in the title, description or client name. */
export function matchesTaskSearch(task: Pick<TriageTask, 'title' | 'description' | 'lead_name'>, search: string | undefined): boolean {
  const words = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [task.title, task.description, task.lead_name].filter(Boolean).join(' ').toLowerCase();
  return words.every(word => text.includes(word));
}

/** Search, assignee, client and Acquire / Mortgage filters. Due-date chips are applied separately so their counts stay live. */
export function filterTasks<T extends TriageTask>(tasks: readonly T[], filters: TaskFilters): T[] {
  const assignees = filters.assignees ?? [];
  return tasks.filter(task => {
    if (assignees.length && !(task.assigned_to ? assignees.includes(task.assigned_to) : assignees.includes('__unassigned__'))) return false;
    if (filters.clientId && task.lead_id !== filters.clientId) return false;
    if (filters.segment && filters.segment !== 'all' && taskSegment(task.lead_source) !== filters.segment) return false;
    return matchesTaskSearch(task, filters.search);
  });
}

/**
 * The new due time for a quick snooze.
 * +1 / +3 days count from the due day, or from today when the task is overdue or has no date.
 * Next Monday is the first Monday after today. The time of day is kept (Melbourne clock); a task with no date gets 9am Melbourne.
 */
export function snoozeTarget(option: SnoozeOption, dueDate: string | null | undefined, now: Date = new Date()): string {
  const due = parseDue(dueDate);
  const today = wall(now);
  const dueWall = due ? wall(due) : null;
  const base = dueWall && dayNumber(dueWall) > dayNumber(today) ? dueWall : today;
  let from: Pick<Wall, 'year' | 'month' | 'day'> = base;
  let add = option === 'plus_1_day' ? 1 : 3;
  if (option === 'next_monday') {
    from = today;
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay(); // 0 = Sunday
    add = ((8 - weekday) % 7) || 7;
  }
  return fromWall({ year: from.year, month: from.month, day: from.day + add, hour: dueWall?.hour ?? DEFAULT_HOUR, minute: dueWall?.minute ?? 0 }).toISOString();
}

/** A follow-up copy is due two days from today at 9am Melbourne. */
export function followUpDue(now: Date = new Date()): string {
  const today = wall(now);
  return fromWall({ year: today.year, month: today.month, day: today.day + 2, hour: DEFAULT_HOUR, minute: 0 }).toISOString();
}
