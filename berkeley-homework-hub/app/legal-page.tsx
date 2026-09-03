import Link from 'next/link';
import type { ReactNode } from 'react';

export default function LegalPage({ eyebrow, title, summary, children }: {
  eyebrow: string;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return <main className="legal-shell">
    <header className="legal-nav">
      <Link className="brand" href="/"><span className="brand-mark">C</span>Courseflow</Link>
      <nav aria-label="Legal pages"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></nav>
    </header>
    <article className="legal-card">
      <span className="section-kicker">{eyebrow}</span>
      <h1>{title}</h1>
      <p className="legal-summary">{summary}</p>
      <p className="legal-date">Effective September 3, 2026</p>
      <div className="legal-content">{children}</div>
    </article>
    <footer className="legal-footer"><span>Courseflow · Independent student project</span><Link href="/">Back to Courseflow →</Link></footer>
  </main>;
}
