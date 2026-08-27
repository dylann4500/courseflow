import type { AssignmentRecord } from './types';

const DEADLINE_TIME_ZONE = 'America/Los_Angeles';

type CalendarAssignment = Pick<AssignmentRecord, 'id' | 'courseCode' | 'title' | 'kind' | 'dueAt' | 'dueDateOnly' | 'dueNote' | 'sourceUrl' | 'status'>;
type CalendarWrite = (path: string, init: { method: 'POST' | 'PUT' | 'DELETE'; body?: string }) => Promise<unknown>;
export type ExistingGoogleEvent = {
  id: string; summary?: string; description?: string; transparency?: string;
  start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
};

export async function buildGoogleDeadlineEvent(assignment: CalendarAssignment) {
  const due = new Date(assignment.dueAt);
  if (!Number.isFinite(due.getTime())) throw new Error('Cannot sync an assignment with an invalid deadline.');

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: DEADLINE_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(due);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === name)!.value;
  const dueDate = `${part('year')}-${part('month')}-${part('day')}`;

  // Google's all-day end date is exclusive. Advance the calendar date, not the deadline instant.
  const nextDate = new Date(`${dueDate}T00:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);

  const dueTime = due.toLocaleTimeString('en-US', {
    timeZone: DEADLINE_TIME_ZONE, hour: 'numeric', minute: '2-digit',
    ...(due.getUTCSeconds() ? { second: '2-digit' as const } : {}),
  });
  const dateLabel = due.toLocaleDateString('en-US', {
    timeZone: DEADLINE_TIME_ZONE, year: 'numeric', month: 'long', day: 'numeric',
  });
  const endOfDay = part('hour') === '23' && part('minute') === '59';

  // Keep the original ID algorithm so timed events are updated in place on the next sync.
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(assignment.id)));
  const id = `cf${Array.from(digest).map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;

  return {
    id,
    summary: `${endOfDay || assignment.dueDateOnly ? 'Due' : `Due ${dueTime} PT`}: ${assignment.courseCode} · ${assignment.title}`,
    description: [
      assignment.dueDateOnly ? `Due date: ${dateLabel} (Berkeley). Exact time is not specified by this feed.` : `Deadline: ${dateLabel} at ${dueTime} Pacific (${DEADLINE_TIME_ZONE}).`,
      'This all-day entry marks the due date, not scheduled work time.',
      ...(assignment.dueDateOnly ? [] : [`Exact deadline: ${assignment.dueAt}`]),
      ...(assignment.dueNote ? [assignment.dueNote] : []),
      'Synced by Courseflow',
      assignment.kind,
      ...(assignment.sourceUrl ? [assignment.sourceUrl] : []),
    ].join('\n'),
    start: { date: dueDate },
    end: { date: nextDate.toISOString().slice(0, 10) },
    transparency: 'transparent',
    extendedProperties: { private: { courseflow: '1', assignmentId: assignment.id } },
    reminders: { useDefault: true },
  };
}

export async function syncGoogleDeadlineEvents(
  assignments: CalendarAssignment[],
  existing: ExistingGoogleEvent[],
  write: CalendarWrite,
) {
  const existingEvents = new Map(existing.map((event) => [event.id, event]));
  const desired = new Set<string>();
  const pending = assignments.filter((item) => item.status !== 'complete');
  const update = async (assignment: CalendarAssignment) => {
    const event = await buildGoogleDeadlineEvent(assignment);
    desired.add(event.id);
    const saved = existingEvents.get(event.id);
    // Ignore Google's extra metadata (etag, updated, creator, etc.). Only write
    // when the managed deadline changes; leave custom reminders alone otherwise.
    if (saved && saved.summary === event.summary && saved.description === event.description
      && saved.start?.date === event.start.date && !saved.start.dateTime
      && saved.end?.date === event.end.date && !saved.end.dateTime
      && saved.transparency === event.transparency
      && saved.extendedProperties?.private?.assignmentId === assignment.id
      && saved.extendedProperties.private.courseflow === '1') return;
    const method = saved ? 'PUT' : 'POST';
    const path = method === 'PUT' ? `/calendars/primary/events/${event.id}` : '/calendars/primary/events';
    // PUT replaces the old timed start/end instead of merging date and dateTime fields.
    await write(path, { method, body: JSON.stringify(event) });
  };
  // Personal Canvas feeds can contain hundreds of assignments. Bound concurrency
  // rather than serializing every Google round trip or flooding the API.
  for (let index = 0; index < pending.length; index += 5) {
    const results = await Promise.allSettled(pending.slice(index, index + 5).map(update));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }
  for (const event of existing) {
    if (!desired.has(event.id)) await write(`/calendars/primary/events/${event.id}`, { method: 'DELETE' });
  }
}
