# bCourses calendar-feed import

Imports participate in daily background checks, throttled checks while the
dashboard is open, and manual **Sync all classes**. Deadline changes and source
problems produce persistent dashboard notices. See [background sync setup](BACKGROUND-SYNC.md)
to enable the unattended daily job on Vercel.

## Student setup

1. Sign in to Courseflow.
2. Open **Add class → Import from bCourses**, or **Sync & integrations → Connect / manage bCourses**.
3. In bCourses, open **Calendar → Calendar Feed** and copy the personal `.ics` link.
4. Paste the link into Courseflow and select **Preview courses**.
5. Check the full course labels and semesters, select courses, then save.

Only courses with supported dated assignments in the feed can be discovered.
New courses are opt-in; refresh available courses after a new enrollment.
Matching unverified/pending/reference presets are preselected for replacement
when the bCourses label explicitly identifies Fall 2026 and only one matching
section appears. Review the labels, then save. The saved class keeps its ID,
but bCourses becomes its sole assignment source, replacing old-source rows.
Completion is transferred for exact case-insensitive title matches; differently
named work starts open. A subsequent sync cannot restore the old public source.

Verified external feeds (and catalog feeds known to be public, even during a
temporary error) are kept by default. Use **Use bCourses instead** and confirm
to replace one deliberately. Custom sources, unknown semesters and other terms
also require explicit confirmation. Only one section per normalized course code
can be selected. This is source replacement, not assignment-by-assignment merging:
check that the personal feed includes the work you need before switching.

Imports appear in the regular dashboard, search, class filters, and calendar
exports. If Google Calendar is connected, saving/syncing/removing imports also
attempts a Google sync. Failures are reported separately from a successful
Courseflow import; retry **Sync Google Calendar** if needed. Deadlines remain
all-day markers on the Berkeley due date, with the exact time in their
description when Canvas specifies one.

If the same feed is already subscribed directly in Google Calendar, hide or
unsubscribe from that separate calendar to avoid displaying two copies.

## Limits and semantics

- Imports assignment, assignment-override, and discussion sub-assignment events.
  Ordinary calendar meetings, appointments, and personal events are excluded.
- No CalNet login cookies, passwords, Canvas API tokens, or institution OAuth key
  are used. This does not provide Canvas API access.
- No PDF/announcement extraction, grade import, submission-status import, or
  writes back to bCourses. Completion checkmarks remain local to Courseflow.
- Canvas documents a feed window of 30 days back / 366 days ahead and a limit of
  1,000 items. To Do items are excluded. Instructor content without a published
  calendar deadline cannot be inferred.
- Feed course labels, not the public catalog, identify a student's enrolled
  sections. Users choose the semester from those labels; dates are never shifted
  into Fall 2026 artificially.
- Failed reads leave assignments untouched. Missing/empty courses retain saved
  work and show pending status. A malformed or potentially truncated feed cannot
  cause inferred deletions. Explicit cancellations are handled. For complete,
  nonempty courses, absent future items within the feed horizon are removed;
  older history is retained. Consequently, if Canvas silently removes the last
  item of a course, it is retained until a later complete feed or user removal.

## Deployment / data handling

Use the existing GitHub → Vercel deployment. No additional service or OAuth
registration is needed. This reuses `DATABASE_URL` and
`GOOGLE_TOKEN_ENCRYPTION_KEY`; the encryption secret must have at least 32
characters. Do not rotate it casually: existing Google credentials and feed
connections require their original key. Keep it server-only.

The `bcourses_connections` table is created on first authenticated use. Feed
URLs are encrypted with AES-256-GCM using a domain-separated key derived from
the existing secret and user ID as authenticated data. Stored snapshots contain
only course metadata and parser counts, not raw feed bodies or descriptions.
Assignment rows and all integration queries are scoped to the signed-in user.
Public source links point to ordinary bCourses course/assignment pages, never
to the secret feed URL. API responses are `private, no-store`.

Only HTTPS personal-feed URLs on exactly `bcourses.berkeley.edu` are fetched;
`webcal:` is normalized to HTTPS. Credentials, query strings, fragments, other
hosts/ports, and redirects are rejected. Fetches omit cookies and have a 15-second
timeout and 4 MiB decoded-body limit. Mutations require same-origin requests,
and JSON bodies are limited to 8 KiB. Error messages do not echo feed links or
upstream response bodies.

Imports use real Postgres transactions and revision checks, so a delayed sync
cannot restore a disconnected/replaced connection. IDs incorporate the user,
Canvas course ID, and event UID; renaming/rescheduling preserves identity and
completion state. Disconnect deletes the stored feed credential and imported
classes/assignments, but does not revoke the original link at Berkeley. Anyone
who already knows that link can still read its feed.

## Verification

Tests cover Canvas-format ICS parsing, dates/timezones, malformed/oversized feeds,
SSRF boundaries, encryption, CSRF/body checks, and a real in-memory Postgres
import lifecycle. Database tests use PGlite solely as a development dependency;
production storage remains Neon. Google writes are simulated to validate
all-day creation, stable updates, and removal without touching a live account.
A student's actual private feed and deployed Google account still need a live
smoke test after deployment; never paste the feed into chat or commit it.

## Primary references

- [Berkeley calendar-feed instructions](https://berkeley.service-now.com/kb/en/bcourses/how-do-i-add-my-bcourses-calendar-to-bcal?id=kb_article_view&sys_kb_id=77279d856f5dc240e9c7dd1cbb3ee4f1)
- [Canvas feed behavior and limits](https://community.instructure.com/en/kb/articles/662797-how-do-i-subscribe-to-the-calendar-feed-using-google-calendar)
- [Canvas ICS serialization](https://github.com/instructure/canvas-lms/blob/master/app/models/calendar_event.rb) (`CalendarEvent::IcalEvent`)
