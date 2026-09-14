# Deploy Courseflow on Vercel

Courseflow is a standard Next.js app. Its server routes use Neon Postgres for course data and Google OAuth for both account identity and Calendar access.

## 1. Import and provision the database

1. Import this repository into Vercel.
2. In the Vercel project, add a Neon Postgres integration from the Storage or Marketplace section.
3. Confirm that the integration created a `DATABASE_URL` environment variable for Production, Preview, and Development.

The app creates its tables automatically on the first authenticated request.

## 2. Add secrets

Generate two independent secrets locally:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Set the first value as `SESSION_SECRET` and the second as `GOOGLE_TOKEN_ENCRYPTION_KEY` in Vercel. Never prefix either variable with `NEXT_PUBLIC_`.

For daily assignment emails, verify a sending domain in Resend and add `RESEND_API_KEY`
and `REMINDER_FROM_EMAIL` (for example, `Courseflow <reminders@your-domain.com>`).
The existing daily cron sends each enabled user a digest of open assignments due
in the next seven days. It runs at 15:00 UTC, which is 7:00 a.m. Pacific Standard
Time and 8:00 a.m. Pacific Daylight Time.

Deploy once to reserve the production hostname. You can leave the Google client variables empty for this first deployment; the public preview will still render.

## 3. Configure Google OAuth

In Google Cloud Console:

1. Create or select a project and enable the Google Calendar API.
2. Configure the OAuth consent screen.
   For a deployed app, set the audience publishing status to **In production**.
   Google's **Testing** status expires refresh tokens after seven days when
   Calendar scope is requested, which stops background sync until the user
   reconnects. Complete Google's verification process if the consent screen
   requires it for your audience and scopes.
3. Create an OAuth client with application type **Web application**.
4. Add the production origin, for example `https://courseflow-berkeley.vercel.app`, as an authorized JavaScript origin.
5. Add this exact authorized redirect URI:

   `https://courseflow-berkeley.vercel.app/api/integrations/google/callback`

6. Add the OAuth client ID and secret to Vercel as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
7. Set `APP_URL` to the same production origin, with no trailing slash, and redeploy.

The callback path is fixed. If you later add a custom domain, update `APP_URL`, add the custom-domain callback URI in Google Cloud, and redeploy. Google requires the scheme, hostname, path, and trailing-slash behavior to match exactly.

## 4. Local development

Copy `.env.example` to `.env.local`, fill in the values, and add this local redirect URI to the same Google OAuth client:

`http://localhost:3000/api/integrations/google/callback`

Then run:

```bash
npm install
npm run dev
```

## Routes

- `/api/integrations/google/start` starts sign-in and Calendar consent.
- `/api/integrations/google/callback` validates the OAuth state, stores the encrypted refresh token, creates the signed session cookie, and performs the first Calendar sync.
- `/api/integrations/google/sync` updates Courseflow-managed Calendar events.
- `/api/integrations/google/disconnect` revokes Google access and deletes the stored credential.
- `/api/auth/signout` clears the Courseflow session without revoking Calendar access.

## Assignment deadlines in Google Calendar

Homework, labs, and project deadlines sync as single-day all-day entries on their
Berkeley (`America/Los_Angeles`) due date. The description retains the exact
deadline and source link. Deadlines other than 11:59 p.m. also show their Pacific
due time in the event title. Events are marked Free so they do not block availability;
reminders continue to use the calendar's defaults (now its all-day defaults).

After deploying this update, click **Sync Google Calendar**. Existing Courseflow
events keep their IDs and are updated in place, including replacing the old
30-minute time blocks. No OAuth reconnection or database migration is required.
This change affects direct Google Calendar sync; downloaded/subscribed ICS feeds
are unchanged.
