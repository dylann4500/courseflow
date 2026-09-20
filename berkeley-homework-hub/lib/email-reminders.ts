import type { database } from './database';
import { siteUrl } from './site-url.ts';

type DB = ReturnType<typeof database>;
type RecipientRow = { userId: string; name: string; email: string };
type AssignmentRow = {
  userId: string; title: string; courseCode: string; dueAt: string;
  dueDateOnly: boolean; dueNote: string; sourceUrl: string | null;
};

const PACIFIC_TIME_ZONE = 'America/Los_Angeles';
const UPCOMING_DAYS = 7;

function html(value: string) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function pacificDateKey(value: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const read = (type: string) => parts.find(part => part.type === type)!.value;
  return `${read('year')}-${read('month')}-${read('day')}`;
}

function dueLabel(assignment: AssignmentRow) {
  const due = new Date(assignment.dueAt);
  if (assignment.dueDateOnly) return new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric',
  }).format(due);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(due);
}

export function reminderEmail(name: string, rows: AssignmentRow[], settingsUrl: string) {
  // Scraped links end up in an href; only plain HTTPS links are ever emailed.
  const assignments = rows.map(item => ({ ...item, sourceUrl: item.sourceUrl && /^https:\/\//i.test(item.sourceUrl) ? item.sourceUrl : null }));
  const count = assignments.length;
  const subject = `${count} assignment${count === 1 ? '' : 's'} due in the next 7 days`;
  const lines = assignments.map(item => `${item.courseCode} — ${item.title}\nDue ${dueLabel(item)}${item.dueNote ? ` (${item.dueNote})` : ''}${item.sourceUrl ? `\n${item.sourceUrl}` : ''}`);
  const text = [`Hi ${name},`, '', `Here ${count === 1 ? 'is' : 'are'} your upcoming open assignment${count === 1 ? '' : 's'}:`, '', ...lines.flatMap(line => [line, '']), `Manage daily emails: ${settingsUrl}`].join('\n');
  const items = assignments.map(item => `<li style="margin:0 0 16px"><strong>${html(item.courseCode)} — ${html(item.title)}</strong><br><span>Due ${html(dueLabel(item))}${item.dueNote ? ` (${html(item.dueNote)})` : ''}</span>${item.sourceUrl ? `<br><a href="${html(item.sourceUrl)}">Open assignment</a>` : ''}</li>`).join('');
  const body = `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#172033;max-width:620px;margin:auto"><h1 style="font-size:24px">Your week in Courseflow</h1><p>Hi ${html(name)},</p><p>Here ${count === 1 ? 'is' : 'are'} your upcoming open assignment${count === 1 ? '' : 's'}:</p><ul style="padding-left:22px">${items}</ul><p style="font-size:13px;color:#667085">Sent by Courseflow each morning in Pacific Time. <a href="${html(settingsUrl)}">Manage daily emails</a>.</p></div>`;
  return { subject, text, html: body };
}

export function createEmailReminderService(db: DB, request: typeof fetch = fetch) {
  async function ensure() {
    await db.prepare(`CREATE TABLE IF NOT EXISTS email_reminder_deliveries (
      user_id TEXT NOT NULL,reminder_date TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
      assignment_count INTEGER NOT NULL DEFAULT 0,attempted_at TIMESTAMPTZ,sent_at TIMESTAMPTZ,
      provider_id TEXT,last_error TEXT,PRIMARY KEY(user_id,reminder_date)
    )`).run();
  }

  async function send(now = new Date()) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.REMINDER_FROM_EMAIL?.trim();
    if (!apiKey || !from) return { configured: false, sent: 0, failed: 0, skipped: 0 };
    await ensure();
    const recipients = await db.prepare(`SELECT user_id AS userId,name,email FROM user_profiles
      WHERE daily_reminder_enabled=TRUE AND email IS NOT NULL AND email<>'' ORDER BY user_id`).all<RecipientRow>();
    const assignmentRows = await db.prepare(`SELECT a.user_id AS userId,a.title,c.code AS courseCode,a.due_at AS dueAt,
      a.due_date_only AS dueDateOnly,a.due_note AS dueNote,a.source_url AS sourceUrl
      FROM assignments a JOIN courses c ON c.id=a.course_id
      WHERE a.status='open' ORDER BY a.user_id,a.due_at,a.id`).all<AssignmentRow>();
    const end = new Date(now.getTime() + UPCOMING_DAYS * 24 * 60 * 60 * 1000);
    const byUser = new Map<string, AssignmentRow[]>();
    for (const assignment of assignmentRows.results) {
      const due = new Date(assignment.dueAt);
      if (!Number.isFinite(due.getTime()) || due < now || due > end) continue;
      const list = byUser.get(assignment.userId) ?? [];
      if (list.length < 50) list.push(assignment);
      byUser.set(assignment.userId, list);
    }
    const reminderDate = pacificDateKey(now);
    const settingsUrl = `${siteUrl()}/settings`;
    let sent = 0; let failed = 0; let skipped = 0;
    for (const recipient of recipients.results) {
      const upcoming = byUser.get(recipient.userId) ?? [];
      if (!upcoming.length) { skipped++; continue; }
      await db.prepare(`INSERT INTO email_reminder_deliveries (user_id,reminder_date,assignment_count)
        VALUES (?,?,?) ON CONFLICT DO NOTHING`).bind(recipient.userId, reminderDate, upcoming.length).run();
      const claim = await db.prepare(`UPDATE email_reminder_deliveries SET status='sending',attempted_at=NOW(),last_error=NULL,assignment_count=?
        WHERE user_id=? AND reminder_date=? AND (status IN ('pending','failed') OR (status='sending' AND attempted_at<NOW()-INTERVAL '1 hour'))
        RETURNING user_id AS userId`).bind(upcoming.length, recipient.userId, reminderDate).first<{ userId: string }>();
      if (!claim) { skipped++; continue; }
      try {
        const message = reminderEmail(recipient.name, upcoming, settingsUrl);
        const response = await request('https://api.resend.com/emails', {
          method: 'POST', signal: AbortSignal.timeout(15_000),
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [recipient.email], ...message, headers: { 'List-Unsubscribe': `<${settingsUrl}>` } }),
        });
        const result = await response.json().catch(() => ({})) as { id?: string; message?: string };
        if (!response.ok || !result.id) throw new Error(result.message || `Email provider returned ${response.status}.`);
        await db.prepare(`UPDATE email_reminder_deliveries SET status='sent',sent_at=NOW(),provider_id=?,last_error=NULL
          WHERE user_id=? AND reminder_date=?`).bind(result.id, recipient.userId, reminderDate).run();
        sent++;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : 'Email delivery failed.';
        await db.prepare(`UPDATE email_reminder_deliveries SET status='failed',last_error=? WHERE user_id=? AND reminder_date=?`)
          .bind(message, recipient.userId, reminderDate).run();
        failed++;
      }
    }
    await db.prepare("DELETE FROM email_reminder_deliveries WHERE reminder_date < TO_CHAR(NOW()-INTERVAL '90 days','YYYY-MM-DD')").run();
    return { configured: true, sent, failed, skipped };
  }
  return { send };
}
