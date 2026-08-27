# Automatic source checks and deadline alerts

Courseflow checks connected bCourses feeds and supported public assignment
sources, then updates a connected Google Calendar. Background work belongs to
each signed-in account; it does not use a browser session or a shared Google
calendar. All-day deadline markers are retained. Unchanged Google events are
not rewritten.

## Enable on Vercel

1. Generate a new random secret locally, for example `openssl rand -hex 32`.
   Do not paste it in chat or commit it.
2. In the Courseflow Vercel project, add **CRON_SECRET** under **Environment
   Variables → Production** with that value. Keep it server-only; do not prefix
   it with `NEXT_PUBLIC_`. Leave the existing session, encryption and Google
   secrets unchanged.
3. Use Fluid Compute and a function duration that permits **300 seconds**.
   The cron and authenticated source-sync routes export `maxDuration = 300`.
   Legacy Hobby functions without Fluid Compute may time out much sooner.
4. Commit/push these changes through the existing GitHub workflow and deploy
   to **Production**. Environment changes require a fresh deployment.
5. Check **Vercel project → Settings → Cron Jobs** for `/api/cron/sync`.
   Its **Run** action can trigger a check; inspect its function logs afterward.
   Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically. Opening
   that URL in an ordinary browser should return **401**, not run a job.
6. Sign in to Courseflow and check the status panel above the assignments.
   Confirm last-check times and any per-source warnings. Background results
   appear within about a minute on a visible dashboard. A source check with no
   changes correctly produces no new deadline notice.

The database creates `sync_jobs`, `sync_observations`, and `sync_notifications`
automatically; no manual SQL migration is needed. Existing `DATABASE_URL`,
Google OAuth, and bCourses encryption configuration are reused. If Google
authorization expires or is revoked, Courseflow retains assignments and reports
the calendar failure instead of claiming that Google is current.

## Frequency and capacity

- `vercel.json` schedules one daily production invocation at **15:00 UTC**
  (8 a.m. Berkeley daylight time / 7 a.m. standard time). Vercel Hobby allows
  only daily schedules and may start within the scheduled hour, not exactly
  on the minute. Preview deployments do not run the cron.
- A visible signed-in dashboard also requests checks on entry, on returning
  to the tab, and every **15 minutes**. Server-side throttling applies across
  tabs. A manual check bypasses freshness throttling but not an active lease.
- The daily job queues every persisted account with classes. Pending accounts
  are processed oldest first; identical public sources share a fetch within
  that invocation. Private feeds are fetched separately per account, once per
  check, never shared between students.
- The worker stops starting new accounts after 75 seconds to leave room inside
  the 300-second function limit for the last account. Unfinished accounts stay
  queued; the next cron invocation resumes them. A student opening the site
  can process their own queued account sooner. Large feeds or a growing user
  base can therefore take more than one daily invocation to drain: this is not
  a guaranteed real-time monitoring service.
- For more frequent unattended checks or a sustained backlog, use a Vercel
  plan supporting more frequent cron invocations and update the schedule, or
  use a trusted external scheduler that supplies the same Authorization
  header. Never place the secret in a URL or a public status monitor. Review
  scheduler/compute/database quotas before increasing frequency.

## Changes, safety, and source precedence

The dashboard records new/removed work, renames, old → new deadlines (Pacific
time), transitions from pending to a usable feed, source failures, source
replacement, and Google sync failures. Notices persist until marked as read;
unchanged checks do not repeat them. Completion toggles are not deadline changes.
Read notices older than 90 days are cleaned up; unread notices are retained.

Failed or empty source reads do not erase saved work. bCourses retains its
existing rolling-window, truncation and cancellation safeguards. Unsupported
reference-only catalog pages remain reference-only: background checks do not
guess an instructor's new URL, log into bCourses, or invent
instructor verification. Import a personal bCourses feed for those classes, or
add a supported public parser/source when one becomes available.

Known public/verified sources remain authoritative by default. A matching
explicitly Fall 2026 bCourses section takes priority over an unverified preset
when the student saves the import; other replacements require confirmation.
See [bCourses import semantics](BCOURSES-INTEGRATION.md). New enrollments are
not imported without the student selecting them.

Postgres leases serialize scheduled/automatic **Sync all classes** work per
account. Leases expire after seven minutes so killed functions can recover.
Failed jobs remain queued with a 15-minute retry delay. Snapshots, notices,
and job completion are committed together; interrupted runs can still
report changes already saved before interruption. Failed Google writes do not
roll back valid assignment imports. Stable event IDs and bounded writes avoid
duplicate calendar entries on retries. Removed classes are not restored by an
old public scrape, and public scrapes cannot overwrite a bCourses replacement.

## Verification

Run `npm test`, `npm run check`, `npm run lint`, and `npm run build`.
Tests use isolated in-memory Postgres (PGlite), fixtures, and simulated Google
writes. They cover authorization, queue freshness/backoff, lease expiry,
transaction rollback, persistent per-user notices, source switching, semester
guards, stale public scrapes, completion preservation, unchanged Google syncs,
and all-day dates. They do not access private feeds or production Neon data.
After deploying, verify the cron's actual run and your own Google Calendar.

## References

- [Vercel cron frequency and pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- [Vercel cron authorization and operation](https://vercel.com/docs/cron-jobs/manage-cron-jobs)
- [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration)
- [Google Calendar event fields](https://developers.google.com/workspace/calendar/api/v3/reference/events)
