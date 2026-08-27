export function icsDateFields(assignment: { dueAt: string; dueDateOnly?: boolean }) {
  const due = new Date(assignment.dueAt);
  if (!Number.isFinite(due.getTime())) throw new Error('Invalid assignment date');
  const formatInstant = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  if (!assignment.dueDateOnly) return [`DTSTART:${formatInstant(due)}`, `DTEND:${formatInstant(new Date(due.getTime() + 30 * 60_000))}`];
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(due);
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  const start = `${part('year')}-${part('month')}-${part('day')}`;
  const next = new Date(`${start}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return [`DTSTART;VALUE=DATE:${start.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replaceAll('-', '')}`];
}
