# First-time setup and returning users

## Student flow

- Signed-out visitors see a welcome page with **Get started with Google** and
  **Log in**, plus two labeled previews: the demo dashboard (`/?demo=1`) and a
  setup walkthrough (`/?demo=setup`). Both sign-in buttons use the same Google
  account identity; there is no second password or duplicate signup.
- New accounts take four steps. The display name comes from the Google profile
  and can be changed in Settings.
  1. **Classes.** Link bCourses (recommended) or search the Fall 2026 catalog;
     a class that isn't listed can be requested, and Courseflow checks public
     course sites. Gradescope is optional, through the browser extension after
     setup. This reuses the real bCourses importer and catalog, including
     source precedence.
  2. **Google Calendar**, optional. Any Google account works, including a
     personal one that differs from the sign-in account.
  3. **Morning email**, one toggle that starts on (the column default).
  4. **Nightly calls**, optional, with SMS verification inline. The same
     component powers Settings.
- New accounts start with no courses. CS 61A and Math 54 are not automatically
  added. Skipping imports leaves a dashboard with an **Add your first class**
  action rather than invented assignments.
- Steps persist in Neon. Returning to an unfinished first-time setup resumes
  the last saved step.
- Finishing the last step, with or without calls, marks setup complete and
  retires the dashboard's "new reminders" notice. Subsequent logins go directly
  to the dashboard. Existing accounts with saved coursework are backfilled as
  already set up, preserving their classes and connections.
- **Setup & profile** in the sidebar and **Run setup again** in Settings open
  `/?setup=1`. Replaying does not clear coursework or reset a completed account.

## Setup preview

`/?demo=setup` renders the real setup screens for signed-out visitors and routes
their API calls to `lib/setup-demo.ts`, an in-browser stand-in. Nothing reaches
the server: no account, database write, text message, or call. The stand-in
applies production's phone-number rules and labels its messages as demo output.
Finishing the preview opens the demo dashboard.
- Sign out has its own clearly labeled sidebar link. It ends the browser
  session, not the account's background syncing or integrations.

## Google authorization

Sign-in now requests `openid email profile` only. It does not require a refresh
token, save a Calendar credential, or write calendar events. Calendar access is
requested separately when a signed-in user presses **Connect Google Calendar**,
using the existing `calendar.events` scope and offline access. The connected
Calendar's account is shown separately from the Courseflow login account.
Connecting a different calendar does not replace the user's login identity.

The client ID, client secret, session/encryption secrets, and callback URL do
not change. Review the Google Cloud consent configuration so identity/profile
scopes and the existing Calendar events scope are declared accurately. The
calendar permission remains optional in Courseflow, but granting it is required
to enable Calendar syncing. Existing Google testing/audience restrictions still
apply; this change does not publish or verify the Google OAuth app.

OAuth requests are single-use, expire after ten minutes, and require the
matching browser's HTTP-only, SameSite=Lax state cookie. Calendar authorization
also requires the same signed-in Courseflow account that initiated it. Return
paths are limited to the same origin. The callback verifies Google identity
via Google's userinfo endpoint and requires a verified email; IDs use the
stable Google subject rather than an email address. No raw OAuth errors,
authorization codes, or refresh tokens are rendered in the UI.

Calendar event syncing happens separately after authorization. A failed first
sync no longer turns successful Google sign-in/authorization into a login
failure. Current assignments can be retried from Sync & integrations and are
also included in normal background checks.

## Deployment and incognito testing

Use the existing GitHub → Vercel workflow. No new environment variables or
manual migrations are required. `user_profiles` and `courseflow_oauth_requests`
are created automatically. The old OAuth state table is not used for new
requests; anyone in the middle of authorization during deployment should start
again. Existing session and Calendar credentials remain valid.

1. Deploy the changes, then open the production URL in incognito. You should
   see the welcome page, not someone else's dashboard or a fake logged-in user.
2. Use a **new Google account** to exercise first-time setup. An existing account
   remains existing even in incognito; replay setup from **Setup & profile**
   if you want to test with your own account instead.
3. Import a bCourses course or add a public class, refresh after moving to the
   next step, and verify that progress resumes. Check the imported counts and
   source status; reference-only sources may have no work.
4. Skip Calendar once to verify that the dashboard is usable without it.
   Reopen setup and connect it. Google should request Calendar access separately
   and return to the Calendar step. Verify your actual calendar after the sync.
5. Leave the morning email on, verify a phone number or skip calls, and finish.
   Sign out and back in. Your classes, completion marks, reminder choices, and
   connections should remain, with no repeated setup.
6. Try canceling Google permission. Courseflow should show a readable error
   and keep saved classes. Start sign-in in the same browser where you finish it.

For localhost OAuth testing, use server-only `.env.local` settings and set
`APP_URL=http://localhost:3000`. Register
`http://localhost:3000/api/integrations/google/callback` as an additional
authorized redirect URI in the Google OAuth client. Restart the dev server
after environment changes. Do not point local callbacks at the production URL:
the browser-state cookie belongs to the host that started the flow. Never
commit `.env.local`, and do not change Production's `APP_URL` to localhost.

## Verification

The automated suite uses real in-memory Postgres for account progress and OAuth
request lifecycles, simulated Google responses, and server-rendered wizard
component tests. It checks optional Calendar permission, existing-user
preservation, consent cancellation, expired/replayed/wrong-session requests,
state-cookie matching, safe return paths, and all four wizard screens.
Non-browser HTTP checks cover the welcome/demo pages, auth errors, unauthenticated
setup mutations, and invalid callbacks. Production Google consent, private
bCourses imports, and real calendar writes still need the above live smoke test.

References: [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server),
[Google identity/userinfo](https://developers.google.com/identity/openid-connect/reference).
