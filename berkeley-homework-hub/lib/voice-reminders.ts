import type { database } from './database';
import { createTelnyxVoiceProvider, type VoiceCallProvider } from './voice-provider.ts';
import { isCallablePhoneNumber } from './phone-number.ts';

type DB = ReturnType<typeof database>;
type BusyPeriod = { start: Date; end: Date };
type Recipient = { userId: string; name: string; phoneNumber: string; reminderTime: string };
type Assignment = {
  userId: string; title: string; courseCode: string; dueAt: string;
  dueDateOnly: boolean; dueNote: string; sourceUrl: string | null;
};

const TIME_ZONE = 'America/Los_Angeles';
const UPCOMING_DAYS = 7;
const CALL_LENGTH_MINUTES = 15;
const SLOT_MINUTES = [20 * 60, 20 * 60 + 15, 20 * 60 + 30, 20 * 60 + 45, 21 * 60];

function zonedParts(value: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(value);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)!.value);
  return { year: read('year'), month: read('month'), day: read('day'), hour: read('hour'), minute: read('minute'), second: read('second') };
}

export function pacificDateKey(value: Date) {
  const parts = zonedParts(value);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function pacificInstant(dateKey: string, minuteOfDay: number) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const hour = Math.floor(minuteOfDay / 60); const minute = minuteOfDay % 60;
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  let guess = new Date(desired);
  for (let index = 0; index < 3; index++) {
    const actual = zonedParts(guess);
    const actualWallClock = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    guess = new Date(guess.getTime() + desired - actualWallClock);
  }
  return guess;
}

export function chooseCallSlot(now: Date, preferredTime: string, busy: BusyPeriod[]) {
  const dateKey = pacificDateKey(now);
  const [hour, minute] = preferredTime.split(':').map(Number);
  const preferredMinute = hour * 60 + minute;
  const available = SLOT_MINUTES.filter(candidate => {
    const start = pacificInstant(dateKey, candidate);
    const end = new Date(start.getTime() + CALL_LENGTH_MINUTES * 60_000);
    return !busy.some(period => period.start < end && period.end > start);
  });
  if (!available.length) return null;
  const chosen = available.sort((left, right) => Math.abs(left - preferredMinute) - Math.abs(right - preferredMinute) || left - right)[0];
  return pacificInstant(dateKey, chosen);
}

function voiceVariables(recipient: Recipient, assignments: Assignment[], dateKey: string) {
  const safeAssignments = assignments.slice(0, 30).map(item => ({
    course: item.courseCode,
    title: item.title,
    dueAt: item.dueAt,
    dueDateOnly: Boolean(item.dueDateOnly),
    dueNote: item.dueNote,
  }));
  return {
    student_name: recipient.name.slice(0, 100),
    assignments_json: JSON.stringify(safeAssignments).slice(0, 20_000),
    assignment_count: String(safeAssignments.length),
    opening_summary: openingAssignmentSummary(assignments, dateKey),
    call_date: dateKey,
    timezone: TIME_ZONE,
  };
}

function speechText(value: string, limit: number) {
  return value.replace(/[{}\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

export function openingAssignmentSummary(assignments: Assignment[], dateKey: string) {
  const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dateFormatter = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'long', month: 'short', day: 'numeric' });
  const timeFormatter = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });
  const listed = assignments.slice(0, 3).map(assignment => {
    const due = new Date(assignment.dueAt);
    const dueDateKey = Number.isFinite(due.getTime()) ? dateKeyFormatter.format(due) : '';
    const day = dueDateKey === dateKey ? 'tonight' : Number.isFinite(due.getTime()) ? dateFormatter.format(due) : 'soon';
    const deadline = assignment.dueDateOnly || !Number.isFinite(due.getTime()) ? day : `${day} at ${timeFormatter.format(due)}`;
    return `${speechText(assignment.courseCode, 30)} ${speechText(assignment.title, 120)}, due ${deadline}`;
  });
  if (assignments.length > listed.length) listed.push(`plus ${assignments.length - listed.length} more`);
  return listed.join('; ');
}

export function createVoiceReminderService(
  db: DB,
  request: typeof fetch = fetch,
  busyLookup: (userId: string, start: Date, end: Date) => Promise<BusyPeriod[]> = async (userId, start, end) => {
    const { googleCalendarBusyPeriods } = await import('./google-calendar.ts');
    return googleCalendarBusyPeriods(userId, start, end);
  },
  provider: VoiceCallProvider | null = createTelnyxVoiceProvider(request),
) {
  async function ensure() {
    await db.prepare(`CREATE TABLE IF NOT EXISTS voice_call_deliveries (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,call_date TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
      scheduled_for TIMESTAMPTZ NOT NULL,assignment_count INTEGER NOT NULL DEFAULT 0,attempted_at TIMESTAMPTZ,
      accepted_at TIMESTAMPTZ,provider TEXT,provider_event_id TEXT,last_error TEXT,UNIQUE(user_id,call_date)
    )`).run();
    await db.prepare('ALTER TABLE voice_call_deliveries ADD COLUMN IF NOT EXISTS provider TEXT').run();
    await db.prepare('ALTER TABLE voice_call_deliveries ADD COLUMN IF NOT EXISTS provider_event_id TEXT').run();
  }

  async function send(now = new Date()) {
    if (!provider) return { configured: false, sent: 0, failed: 0, skipped: 0 };
    await ensure();
    const recipients = await db.prepare(`SELECT user_id AS userId,name,phone_number_e164 AS phoneNumber,voice_reminder_time AS reminderTime
      FROM user_profiles WHERE voice_reminder_enabled=TRUE AND phone_verified_at IS NOT NULL
      AND phone_number_e164 IS NOT NULL AND phone_number_e164<>'' ORDER BY user_id`).all<Recipient>();
    const assignmentRows = await db.prepare(`SELECT a.user_id AS userId,a.title,c.code AS courseCode,a.due_at AS dueAt,
      a.due_date_only AS dueDateOnly,a.due_note AS dueNote,a.source_url AS sourceUrl
      FROM assignments a JOIN courses c ON c.id=a.course_id WHERE a.status='open' ORDER BY a.user_id,a.due_at,a.id`).all<Assignment>();
    const end = new Date(now.getTime() + UPCOMING_DAYS * 24 * 60 * 60 * 1000);
    const byUser = new Map<string, Assignment[]>();
    for (const assignment of assignmentRows.results) {
      const due = new Date(assignment.dueAt);
      if (!Number.isFinite(due.getTime()) || due < now || due > end) continue;
      const list = byUser.get(assignment.userId) ?? [];
      if (list.length < 50) list.push(assignment);
      byUser.set(assignment.userId, list);
    }
    let sent = 0; let failed = 0; let skipped = 0;
    for (const recipient of recipients.results) {
      const assignments = byUser.get(recipient.userId) ?? [];
      // Numbers verified before destination rules existed are never dialed.
      if (!assignments.length || !isCallablePhoneNumber(recipient.phoneNumber)) { skipped++; continue; }
      const dateKey = pacificDateKey(now);
      const windowStart = pacificInstant(dateKey, SLOT_MINUTES[0]);
      const windowEnd = new Date(pacificInstant(dateKey, SLOT_MINUTES.at(-1)!).getTime() + CALL_LENGTH_MINUTES * 60_000);
      if (now >= windowEnd) { skipped++; continue; }
      let busy: BusyPeriod[] = [];
      try { busy = await busyLookup(recipient.userId, windowStart, windowEnd); } catch { /* A Calendar outage must not disable reminders. */ }
      const slot = chooseCallSlot(now, recipient.reminderTime || '20:30', busy);
      if (!slot || slot <= now) { skipped++; continue; }
      const candidateId = crypto.randomUUID().replaceAll('-', '');
      const claimed = await db.prepare(`INSERT INTO voice_call_deliveries (id,user_id,call_date,status,scheduled_for,assignment_count,attempted_at,provider)
        VALUES (?,?,?,'scheduling',?,?,NOW(),?) ON CONFLICT (user_id,call_date) DO UPDATE SET
        status='scheduling',scheduled_for=excluded.scheduled_for,assignment_count=excluded.assignment_count,attempted_at=NOW(),last_error=NULL,provider=excluded.provider
        WHERE voice_call_deliveries.status='failed' RETURNING id`)
        .bind(candidateId, recipient.userId, dateKey, slot.toISOString(), assignments.length, provider.name).first<{ id: string }>();
      if (!claimed) { skipped++; continue; }
      const deliveryId = claimed.id;
      try {
        const scheduled = await provider.schedule({
          deliveryId,
          to: recipient.phoneNumber,
          scheduledAt: slot,
          variables: voiceVariables(recipient, assignments, dateKey),
          metadata: { courseflow_delivery_id: deliveryId, courseflow_user_id: recipient.userId },
        });
        await db.prepare("UPDATE voice_call_deliveries SET status='scheduled',provider=?,provider_event_id=?,last_error=NULL WHERE id=?")
          .bind(scheduled.provider, scheduled.providerEventId, deliveryId).run();
        sent++;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : 'Call provider failed.';
        await db.prepare("UPDATE voice_call_deliveries SET status='failed',last_error=? WHERE id=?").bind(message, deliveryId).run();
        failed++;
      }
    }
    await db.prepare("DELETE FROM voice_call_deliveries WHERE call_date < TO_CHAR(NOW()-INTERVAL '90 days','YYYY-MM-DD')").run();
    return { configured: true, sent, failed, skipped };
  }
  return { ensure, send };
}

export type VoiceAssignment = Assignment;
