import Link from "next/link";
import { FlowbaseMark } from "./HomePage";

// Shared layout for the Privacy policy and Terms of use (public pages, same look as the home page).
// Each page passes its sections; the contents list is built from them.
export const LEGAL = {
  company: "PlugNet Web Enterprise",
  email: "plugnetwebenterprise@gmail.com",
  updated: "19 December 2026",
};

export default function LegalPage({ title, intro, sections, other }) {
  return (
    <main className="site legal-site">
      <header className="site-header"><div className="site-wrap site-nav">
        <div className="site-nav-inner">
          <Link href="/" className="site-brand" aria-label="Flowbase home"><FlowbaseMark /><span>FLOWBASE</span></Link>
          <div className="site-nav-actions">
            <Link href="/login" className="site-link">Sign in</Link>
            <Link href="/signup" className="site-btn">Create account</Link>
          </div>
        </div>
      </div></header>

      <section className="legal-hero"><div className="site-wrap">
        <p className="legal-kicker">Flowbase</p>
        <h1>{title}</h1>
        <p className="legal-lead">{intro}</p>
        <p className="legal-updated">Last updated {LEGAL.updated}</p>
      </div></section>

      <div className="site-wrap legal-grid">
        <nav className="legal-toc" aria-label="On this page">
          <b>On this page</b>
          {sections.map((s) => <a key={s.id} href={`#${s.id}`}>{s.title}</a>)}
        </nav>
        <div className="legal-body">
          {sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              {s.body}
            </section>
          ))}
          <p className="legal-note">This is a plain-language summary written to be accurate today. If anything here is unclear, email <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. See also our <Link href={other.href}>{other.label}</Link>.</p>
        </div>
      </div>

      <footer className="legal-footer"><div className="site-wrap">
        <span>© {new Date().getFullYear()} Flowbase, a product of {LEGAL.company}</span>
        <span><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a></span>
      </div></footer>
    </main>
  );
}
