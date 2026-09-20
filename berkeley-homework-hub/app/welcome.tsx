import Link from 'next/link';

export default function Welcome({ signInPath, error, localSetup }: { signInPath: string; error?: string; localSetup?: string[] }) {
  return <main className="welcome-shell">
    <header className="welcome-nav"><Link className="brand" href="/"><span className="brand-mark">C</span>Courseflow</Link><a className="welcome-login" href={signInPath}>Already have an account? <strong>Log in →</strong></a></header>
    <section className="welcome-hero">
      <div className="welcome-copy"><span className="welcome-pill">BUILT FOR YOUR BERKELEY SEMESTER</span><h1>Less tab hopping.<br/><em>More headspace.</em></h1><p>Your homework lives everywhere. Bring it together in one calm place—with the latest deadlines, course updates, and a calendar that keeps up.</p>
        {error && <p className="onboarding-error" role="alert">{error}</p>}
        {!!localSetup?.length && <aside className="local-auth-help" aria-label="Local sign-in configuration">
          <strong>This is a local-preview setup issue.</strong>
          <p>Your Vercel settings are not loaded on localhost. Add these missing values to <code>.env.local</code> in the app folder, then restart the local server:</p>
          <ul>{localSetup.map(key => <li key={key}><code>{key}</code></li>)}</ul>
          <p>For Calendar sync, also set <code>GOOGLE_TOKEN_ENCRYPTION_KEY</code>. Set <code>APP_URL=http://localhost:3000</code> and register <code>http://localhost:3000/api/integrations/google/callback</code> in your Google OAuth client.</p>
          <p>Or deploy these changes to your Vercel project and test there with its existing settings. Never share your secrets in chat or commit this file.</p>
        </aside>}
        <a className="welcome-cta" href={signInPath}>Get started with Google <span aria-hidden="true">→</span></a><small>New here? We’ll create your account. Returning? You’re logging in.<br/>Calendar access is a separate, optional step.</small><Link className="welcome-demo" href="/?demo=1">Take a look at the demo first ↗</Link><Link className="welcome-demo" href="/?demo=setup">Preview setup ↗</Link>
      </div>
      <div className="welcome-preview" aria-label="An illustrative preview of Courseflow, not live assignment data"><div className="welcome-preview-heading"><span>YOUR SEMESTER, TOGETHER</span><span className="welcome-pill">EXAMPLE</span></div><h2>A little more clarity.</h2><p>One view. Every connected class.</p><div className="welcome-task"><span className="welcome-check">✓</span><div><small>PUBLIC COURSE WEBSITE</small><strong>Problem set</strong></div><span className="welcome-tag">Due Friday</span></div><div className="welcome-task"><span className="welcome-check gold">□</span><div><small>YOUR BCOURSES FEED</small><strong>Reading response</strong></div><span className="welcome-tag">Due Monday</span></div><div className="welcome-update"><span>↻</span><div><strong>A deadline moved? You’ll know.</strong><p>Changes stay visible until you mark them as read.</p></div></div><div className="welcome-preview-footer"><span>Courseflow</span><span>→</span><span>Your Google Calendar</span></div></div>
    </section>
    <section className="welcome-how" aria-label="How to get started">{[['01', 'Bring your classes', 'Link bCourses or find classes that post homework on their own sites.'], ['02', 'Keep your calendar close', 'Optionally sync due dates to any Google Calendar.'], ['03', 'Get a nudge', 'A morning email, plus an optional nightly check-in call.']].map(([number, title, copy]) => <article key={number}><span>{number}</span><h2>{title}</h2><p>{copy}</p></article>)}</section>
    <footer className="welcome-footer"><span>Courseflow · Made for Berkeley students</span><nav aria-label="Legal information"><Link href="/privacy">Privacy Policy</Link><Link href="/terms">Terms of Service</Link></nav><span>Independent student project. Not affiliated with UC Berkeley.</span></footer>
  </main>;
}
