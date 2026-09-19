import type { Metadata } from 'next';
import LegalPage from '../legal-page';

export const metadata: Metadata = {
  title: 'Terms of Service — Courseflow',
  description: 'Terms governing use of the Courseflow student assignment and calendar service.',
};

export default function TermsPage() {
  return <LegalPage eyebrow="TERMS OF SERVICE" title="A helpful tool, not the official record."
    summary="These terms set expectations for using Courseflow and its optional integrations.">
    <section>
      <h2>Agreement and eligibility</h2>
      <p>By accessing or using Courseflow, you agree to these Terms of Service and the <a href="/privacy">Privacy Policy</a>. If you do not agree, do not use the service. You must be able to enter into this agreement under applicable law and must obtain any legally required permission to use the service.</p>
    </section>

    <section>
      <h2>What Courseflow provides</h2>
      <p>Courseflow is an independent student project that aggregates assignment information from supported public course pages and user-authorized sources, tracks local completion status, optionally projects assignment deadlines to Google Calendar, and can place AI-powered assignment reminder calls when you opt in. Features, supported courses, and availability may change or be discontinued.</p>
      <p>Courseflow is not affiliated with UC Berkeley, bCourses, Canvas, Gradescope, Google, or Telnyx. Those services have their own terms and policies.</p>
    </section>

    <section>
      <h2>Not an official academic source</h2>
      <p>Courseflow may contain delayed, incomplete, incorrectly interpreted, or unavailable information. It is a convenience tool—not an official course record, learning-management system, submission service, instructor communication, or guarantee of a deadline. You remain responsible for checking official course materials and submitting work correctly and on time. Marking an assignment complete in Courseflow does not submit it.</p>
    </section>

    <section>
      <h2>Your account and connected services</h2>
      <p>You are responsible for activity under your account and for choosing which Google account, calendar, feeds, and browser-extension connections to authorize. You must have permission to provide any connected feed or course information. Keep connection links and browser keys confidential, and promptly disconnect access you no longer trust.</p>
      <p>Third-party services may change, restrict, suspend, or revoke access independently of Courseflow. Courseflow is not responsible for third-party services or their content.</p>
      <p>If you enable voice reminders, you authorize Courseflow and its calling and AI providers to send a one-time verification text and call the number you supply for assignment check-ins. You must provide and successfully verify a number you control, and standard carrier charges may apply. You can withdraw this authorization in Courseflow settings.</p>
    </section>

    <section>
      <h2>Acceptable use</h2>
      <p>You may use Courseflow only for lawful personal academic organization. You may not:</p>
      <ul>
        <li>Access another person’s account, private feed, calendar, or coursework without permission.</li>
        <li>Probe, disrupt, overload, scrape at unreasonable rates, reverse engineer, or bypass security controls.</li>
        <li>Use the service to distribute malware, infringe rights, harass others, or violate school or third-party rules.</li>
        <li>Resell Courseflow access or use it to build a competing dataset without permission.</li>
      </ul>
    </section>

    <section>
      <h2>Your content and permission to operate the service</h2>
      <p>You retain your rights in information you provide. You give Courseflow a limited permission to host, process, reproduce, and transmit that information only as necessary to provide, secure, and maintain the features you request. You represent that you have the rights needed to provide it.</p>
    </section>

    <section>
      <h2>Suspension and termination</h2>
      <p>You may stop using Courseflow and disconnect integrations at any time. Courseflow may limit or suspend access when reasonably necessary to protect users or the service, address misuse, comply with law, or discontinue the project. Sections that by their nature should survive termination—including ownership, disclaimers, and liability limits—will survive.</p>
    </section>

    <section>
      <h2>Disclaimers</h2>
      <p>To the fullest extent permitted by law, Courseflow is provided “as is” and “as available,” without warranties of accuracy, availability, fitness for a particular purpose, non-infringement, or uninterrupted operation. Nothing in these terms excludes warranties that cannot legally be excluded.</p>
    </section>

    <section>
      <h2>Limitation of liability</h2>
      <p>To the fullest extent permitted by law, the Courseflow operator will not be liable for indirect, incidental, special, consequential, exemplary, or punitive damages, or for lost data, missed deadlines, academic consequences, lost opportunities, or service interruption arising from Courseflow. Where liability cannot be excluded, it is limited to the greater of the amount you paid for Courseflow in the preceding twelve months or US $50.</p>
    </section>

    <section>
      <h2>Changes and contact</h2>
      <p>These terms may be updated as Courseflow changes. Continued use after updated terms take effect means you accept them, to the extent permitted by law. Questions may be directed through the <a href="https://github.com/dylann4500/dn-b" target="_blank" rel="noreferrer">project repository</a>; do not post private account information in a public issue.</p>
    </section>
  </LegalPage>;
}
