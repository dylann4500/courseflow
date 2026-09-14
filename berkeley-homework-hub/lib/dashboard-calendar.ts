import type { AssignmentRecord } from './types';

export type CalendarView = 'week' | 'month';
export const CALENDAR_TIME_ZONE = 'America/Los_Angeles';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

export function calendarDateKey(value: string | Date): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = dayFormat.formatToParts(date);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}

export function isPastDeadline(dueAt: string, currentTime: string | Date): boolean {
  const due = new Date(dueAt).getTime();
  const now = new Date(currentTime).getTime();
  return Number.isFinite(due) && Number.isFinite(now) && due < now;
}

// UTC is used only for arithmetic on civil dates, never to interpret a deadline.
export function civilDate(key: string): Date { return new Date(`${key}T00:00:00Z`); }
export function shiftDays(key: string, amount: number): string {
  const date = civilDate(key);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
export function shiftCalendar(key: string, view: CalendarView, direction: number): string {
  if (view === 'week') return shiftDays(key, 7 * direction);
  const date = civilDate(key);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + direction);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}
export function calendarDays(anchor: string, view: CalendarView): string[] {
  const first = view === 'month' ? `${anchor.slice(0, 7)}-01` : anchor;
  const start = shiftDays(first, -((civilDate(first).getUTCDay() + 6) % 7));
  const date = civilDate(first);
  const length = view === 'week' ? 7 : Math.ceil((((date.getUTCDay() + 6) % 7) + new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()) / 7) * 7;
  return Array.from({ length }, (_, index) => shiftDays(start, index));
}
export function assignmentsByDay(assignments: AssignmentRecord[]) {
  const grouped = new Map<string, AssignmentRecord[]>();
  for (const assignment of assignments) {
    const key = calendarDateKey(assignment.dueAt);
    if (!key || assignment.status === 'complete') continue;
    grouped.set(key, [...(grouped.get(key) ?? []), assignment]);
  }
  for (const items of grouped.values()) items.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime() || a.title.localeCompare(b.title));
  return grouped;
}
