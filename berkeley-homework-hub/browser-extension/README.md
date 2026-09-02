# Courseflow for Gradescope

This Manifest V3 Chrome extension reads assignment titles and exact deadlines from the Gradescope course page that the student already opened and sends only that normalized course/assignment data to Courseflow. It never reads, transmits, or stores a Gradescope password or session cookie.

## Local installation

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this `browser-extension` directory.
4. In Courseflow, open **Sync & integrations → Connect Gradescope extension** and create a device key.
5. Paste the Courseflow URL and key into the extension.
6. Open a Gradescope course assignment list and click the extension.

The extension imports the due date shown to that student, including a personalized extension when Gradescope displays one. Automatic import is conservative: it only runs while a signed-in Gradescope course page is open, and only sends again when the visible assignment snapshot changes.

## Privacy and limitations

- Host access is limited to Gradescope plus the Courseflow deployment the user explicitly approves.
- The Courseflow key is stored in `chrome.storage.local` and can be revoked in Courseflow.
- Undated/unreleased Gradescope assignments are skipped instead of guessed.
- Ed Discussion forum prose is intentionally not parsed. A phrase in a post is not a reliable canonical deadline.
- Chrome extensions cannot run while Chrome and the computer are fully shut down. Courseflow can continue projecting the last imported data to Google Calendar, but it cannot discover a later Gradescope change until the extension sees a refreshed course page.

## Chrome Web Store release

Zip the files in this directory so `manifest.json` is at the root of the archive. Upload that archive in the Chrome Web Store Developer Dashboard, complete the privacy disclosures, add screenshots/icons, and submit for review. The extension contains no remotely hosted executable code.
