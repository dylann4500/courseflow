# Gradescope companion extension

Courseflow’s Gradescope integration is intentionally a browser extension rather than a server-side scraper. Gradescope has no public student assignment API for this use case, and Courseflow must not store a student’s Gradescope password or session cookie.

## What is implemented

- Manifest V3 Chrome extension in `browser-extension/`.
- Conservative parser for the signed-in Gradescope course assignment table.
- Exact Pacific-time deadline conversion, independent of the computer’s timezone.
- Editable course code/name preview before the first manual import.
- Optional automatic re-import when an identifiable Gradescope course page is opened and its visible snapshot changed.
- Revocable, per-device Courseflow keys. The raw key is shown once and only its SHA-256 hash is stored by Courseflow.
- Size, provider, hostname, semester, date-range, duplicate-ID, and field validation on the server.
- Stable assignment IDs, in-place deadline changes, stale Gradescope row removal, and preservation of Courseflow completion marks.
- Immediate Google Calendar projection through the existing OAuth connection.
- Sync-change notifications through Courseflow’s existing snapshot worker.

## Deploying Courseflow

No new environment variables are required. Deploy the same variables already needed by Courseflow (`DATABASE_URL`, Google OAuth values, `SESSION_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`, and `CRON_SECRET`). The extension tables are created lazily in Neon on first use.

Before committing a release, run:

```sh
npm run check
npm test
npm run build
npm run extension:package
```

The packaging command creates `public/courseflow-gradescope-extension.zip`. After Vercel deploys, the setup dialog downloads it from `/courseflow-gradescope-extension.zip`.

## Testing an unpacked build

1. Deploy/redeploy Courseflow so the new API routes exist.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select `browser-extension/` (or unzip the download and select the resulting directory).
5. Open Courseflow → **Sync & integrations → Connect Gradescope extension**.
6. Create a key for the browser and paste the Courseflow URL/key into the extension.
7. Open the Gradescope assignment-list page for CS 70.
8. Click the extension, verify the detected course code and previewed deadlines, then import.
9. Confirm the Courseflow assignments and the managed all-day Google Calendar deadlines.
10. Change a test deadline in a fixture/test course if available, refresh Gradescope, and import again; the same Courseflow/Google event should update rather than duplicate.

## Releasing to friends

Developer-mode installation is suitable for personal testing, but Chrome warns users about unpacked extensions. For a normal installation flow:

1. Create a Chrome Web Store developer account.
2. Upload the ZIP produced by `npm run extension:package`.
3. Add store listing assets, support contact, and a privacy-policy URL.
4. In the privacy disclosure, explain that the extension reads only Gradescope course/assignment pages, stores a Courseflow API key locally, and sends normalized course code, assignment title/type/deadline, and source links to the user’s Courseflow account.
5. Explain the narrow host permissions: Gradescope pages plus the Courseflow origin explicitly approved during connection.
6. Submit for review. Once published, replace the setup dialog’s developer-mode instructions with the Chrome Web Store listing link.

If Courseflow moves to a custom domain, add that exact origin to `optional_host_permissions` in `browser-extension/manifest.json`, update the default URL in `service-worker.js` and `popup.html`, increment the extension version, repackage, and submit an update.

## Important limits

- The parser imports only assignments with an explicit visible due date and time. It does not guess from release dates, lecture weeks, or late-submission cutoffs.
- Ed Discussion prose is not parsed. Announcements are unstructured and can mention corrections, grace periods, examples, or dates for other sections. Treating them as canonical deadlines would recreate the accuracy problem Courseflow is meant to solve.
- The extension can wake when Chrome runs and the user opens a matching Gradescope page. It cannot scrape while the browser/computer is completely shut down.
- Courseflow’s Vercel cron can continue syncing the last imported snapshot to Google Calendar, but it cannot independently discover a new private Gradescope deadline.
