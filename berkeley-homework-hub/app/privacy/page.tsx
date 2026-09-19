import type { Metadata } from 'next';
import LegalPage from '../legal-page';

export const metadata: Metadata = {
  title: 'Privacy Policy — Courseflow',
  description: 'How Courseflow accesses, uses, stores, and shares information, including Google user data.',
};

export default function PrivacyPage() {
  return <LegalPage eyebrow="PRIVACY POLICY" title="Your coursework is personal."
    summary="This policy explains what Courseflow collects, why it needs that information, and the choices you have.">
    <section>
      <h2>About Courseflow</h2>
      <p>Courseflow is an independent student project that brings assignment deadlines from supported course sources into one dashboard and, when you choose, syncs those deadlines to your Google Calendar. Courseflow is not affiliated with or endorsed by the University of California, Berkeley.</p>
    </section>

    <section>
      <h2>Information Courseflow collects</h2>
      <h3>Google account information</h3>
      <p>When you sign in with Google, Courseflow receives your Google account identifier, verified email address, and profile name. Courseflow uses this information to create and secure your account, display your name, keep different users’ data separate, and send enabled assignment reminders.</p>
      <h3>Google Calendar information</h3>
      <p>If you separately connect Google Calendar, Courseflow requests the <code>calendar.events</code> permission and offline access. This permission can technically allow the app to view and edit events on calendars you can access. Courseflow uses it only on your primary calendar to find events marked as created by Courseflow, create, update, or remove Courseflow-managed assignment events, and—if you enable voice reminders—check event timing and availability near your preferred call time. Courseflow does not use the titles, descriptions, attendees, or other content of unrelated events for voice reminders.</p>
      <h3>Course and assignment information</h3>
      <p>Courseflow stores the classes you select, assignment names and types, deadlines, source links, completion status, sync history, and notifications about changes. If you connect a personal bCourses calendar feed, Courseflow retrieves assignment information from that feed and stores the feed URL in encrypted form.</p>
      <h3>Gradescope browser extension information</h3>
      <p>If you choose to use the Courseflow browser extension, it reads supported Gradescope course and assignment pages you open and sends normalized course codes, assignment names, types, deadlines, and source links to your Courseflow account. The extension stores a connection key in your browser; Courseflow stores only a hash of that key on the server.</p>
      <h3>Voice reminder information</h3>
      <p>If you opt in to nightly calls, Courseflow stores the phone number and preferred call time you provide, whether the number was verified, and limited delivery and verification-attempt records used to prevent abuse, duplicate calls, and diagnose failures. Courseflow sends the number to Telnyx to deliver a one-time SMS verification code, then sends your name and upcoming assignment details so its AI assistant can place and conduct the check-in. Courseflow does not store the verification code after it is checked, record the call, or store its audio or transcript in its own database; Telnyx processes the verification and call under its own terms and privacy policy.</p>
      <h3>Technical information</h3>
      <p>Courseflow uses an HTTP-only session cookie to keep you signed in. Its hosting and database providers may process standard request information such as timestamps, IP addresses, browser details, and diagnostic logs for security and reliable operation.</p>
    </section>

    <section>
      <h2>How Courseflow uses information</h2>
      <ul>
        <li>Provide the dashboard, imports, completion tracking, notifications, and calendar sync you request.</li>
        <li>Authenticate users, protect connections, prevent cross-account access, and diagnose failures.</li>
        <li>Maintain and improve Courseflow’s reliability and supported course integrations.</li>
      </ul>
      <p>Courseflow does not sell personal information, serve targeted advertising, or use Google user data to train advertising models or generalized artificial-intelligence models.</p>
    </section>

    <section>
      <h2>How information is stored and shared</h2>
      <p>Account, coursework, and integration records are stored in Courseflow’s hosted database. Google refresh tokens and bCourses feed URLs are encrypted before storage, and browser-extension connection keys are stored as hashes. Information is disclosed only as needed to operate the service: to Google for sign-in and Calendar actions you request, to the email delivery provider for enabled assignment reminders, to Telnyx for voice reminders you enable, and to infrastructure providers such as the application host and database provider acting on Courseflow’s behalf. Courseflow may also disclose information when required by law or to protect users and the service.</p>
      <p>Courseflow does not transfer Google user data to data brokers, advertising platforms, or unrelated third parties.</p>
    </section>

    <section>
      <h2>Google API Services User Data Policy</h2>
      <p>Courseflow’s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>
    </section>

    <section>
      <h2>Retention, security, and your choices</h2>
      <p>Courseflow keeps account and coursework information while your account is in use or as needed to operate and secure the service. Backup and diagnostic records may remain for a limited period. No online system can guarantee absolute security, but Courseflow uses encryption, signed sessions, access controls, and account isolation to reduce risk.</p>
      <ul>
        <li>You can disconnect Google Calendar in Courseflow settings. This removes the stored Google refresh token and stops future calendar updates; events already placed on your calendar may remain.</li>
        <li>You can revoke Courseflow’s access at any time from your Google Account permissions.</li>
        <li>You can remove bCourses and browser-extension connections from Courseflow.</li>
        <li>You can turn daily assignment emails on or off in Courseflow settings.</li>
        <li>You can turn nightly calls off and remove or replace your phone number in Courseflow settings.</li>
        <li>For access or deletion requests, contact the Courseflow operator through the <a href="https://github.com/dylann4500/dn-b" target="_blank" rel="noreferrer">project repository</a>. Do not post private account information in a public issue.</li>
      </ul>
    </section>

    <section>
      <h2>Children and international use</h2>
      <p>Courseflow is intended for college students and is not directed to children under 13. If local law requires permission from a parent, guardian, school, or other person before using the service, you must obtain that permission. Information may be processed in the United States where Courseflow’s providers operate.</p>
    </section>

    <section>
      <h2>Changes to this policy</h2>
      <p>Courseflow may update this policy as the service changes. The effective date above will be updated when material changes are published. If Courseflow materially changes how it uses Google user data, users will be notified and asked for consent when required.</p>
    </section>
  </LegalPage>;
}
