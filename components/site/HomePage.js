import Link from "next/link";
import { COMPANY_LINKS, COMPARE_PLANS_URL, INDUSTRIES, PLANS, SITE_EMAIL, SOCIAL_LINKS } from "@/lib/siteContent";
import NewsletterForm from "@/components/site/NewsletterForm";
import BackToTop from "@/components/site/BackToTop";
import { InstallButton } from "@/components/InstallApp";

/* Flowbase logo: blue marks on a transparent background. */
export function FlowbaseMark({ size = 34, color = "#1429AD" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="site-mark">
      <g stroke={color} strokeWidth="3.5" strokeLinecap="round" fill="none">
        <path d="M50 14v20M50 66v20M14 50h20M66 50h20M23 23l13 13M36 64 23 77" />
      </g>
      <rect x="40" y="40" width="20" height="20" rx="6" fill={color} />
    </svg>
  );
}

const Arrow = ({ diagonal = false }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    {diagonal ? <path d="m7 7 10 10M17 8v9H8" /> : <path d="M5 12h14m-6-6 6 6-6 6" />}
  </svg>
);

const SOCIAL_ICONS = {
  instagram: ["Instagram", <><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" /></>],
  linkedin: ["LinkedIn", <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M8 10.5V17M8 7.5v.01M12 17v-6.5M12 13.5c0-1.7 1.2-3 2.8-3S17 11.6 17 13.3V17" /></>],
  tiktok: ["TikTok", <path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5M14 4c.4 2.4 2 4 4.5 4.3" />],
  x: ["X", <path d="M4 4l16 16M20 4L4 20" />],
  facebook: ["Facebook", <path d="M14 21v-8h3l.5-3.5H14V7.8c0-1 .3-1.8 1.8-1.8H18V3.1A24 24 0 0 0 15.4 3C12.9 3 11 4.5 11 7.4v2.1H8V13h3v8" />],
  pinterest: ["Pinterest", <><circle cx="12" cy="12" r="9" /><path d="M10.5 20l1.8-7.5M12.3 12.5c-.3-1.6.5-3.5 2.2-3.5 1.5 0 2 1.2 2 2.4 0 2-1.2 3.6-2.8 3.6-1 0-1.6-.7-1.4-1.6" /></>],
};
const link = (url) => url || "#";

const STAGE_COLORS = { New: "#58C8F0", Contacted: "#9B82FF", Qualified: "#F4BB4D", Proposal: "#F28D77", Won: "#53D5AA" };
const BOARD = [
  { stage: "New", leads: [["Brightline Studio", "₦450,000 · Instagram"], ["Sky Beauty", "₦250,000 · Referral"]] },
  { stage: "Contacted", leads: [["Kola Foods", "₦800,000 · Website"]] },
  { stage: "Qualified", leads: [["Greenleaf Haulage", "₦1,200,000 · LinkedIn", "focus"]] },
  { stage: "Proposal", leads: [["Delta Clinics", "₦2,100,000 · Event"]] },
  { stage: "Won", leads: [["Oak & Co", "Paid ₦300,000", "won"]] },
];

export default function HomePage() {
  return (
    <main className="site">
      {/* NAV */}
      <header className="site-header"><div className="site-wrap site-nav">
        <div className="site-nav-inner">
        <Link href="/" className="site-brand" aria-label="Flowbase home"><FlowbaseMark /><span>FLOWBASE</span></Link>
        <nav className="site-nav-links" aria-label="Main">
          <a href="#features">Features</a><a href="#pipeline">Pipeline</a><a href="#teams">Teams</a><a href="#pricing">Pricing</a>
        </nav>
        <div className="site-nav-actions">
          <InstallButton variant="site" />
          <Link href="/login" className="site-link">Sign in</Link>
          <Link href="/demo" className="site-btn">Try live demo</Link>
        </div>
        </div>
      </div></header>

      {/* HERO */}
      <section className="site-wrap site-hero">
        <h1>Run Every Client Relationship <br /><span className="site-hero-accent"><span className="site-hero-icon"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4" /></svg></span>In One Flow</span></h1>
        <p className="site-lead">Leads, pipeline, clients, payments, tasks and your team: one workspace built for small businesses that live on client work.</p>
        <form className="site-hero-form" action="/signup" method="get" aria-label="Start with Flowbase">
          <label className="site-pill"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg><span className="site-sr">Work email</span><input type="email" name="email" placeholder="Your work email" autoComplete="email" /></label>
          <label className="site-pill"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 21V8l8-5 8 5v13M9 21v-6h6v6" /></svg><span className="site-sr">Business name</span><input type="text" name="business" placeholder="Business name" autoComplete="organization" /></label>
          <button type="submit" className="site-btn dark">Start free <Arrow /></button>
        </form>

        <div className="site-hero-visual">
          <svg className="site-hide-sm site-hero-lines" width="1100" height="240" viewBox="0 0 1100 240" fill="none" aria-hidden="true"><path d="M10 200 C 200 200, 220 120, 330 120" /><circle cx="10" cy="200" r="7" /><path d="M770 70 C 880 30, 960 40, 1080 50" /><circle cx="1080" cy="50" r="7" /></svg>
          <div className="site-dash" aria-hidden="true">
            <div className="site-dash-top"><span className="site-orbitron">FLOWBASE</span><span>Good morning, Tolu</span></div>
            <div className="site-dash-stats">
              <div><small>OPEN LEADS</small><b>24</b></div><div><small>PIPELINE</small><b>₦6.7M</b></div><div><small>CLIENTS</small><b>12</b></div><div><small>TASKS TODAY</small><b>5</b></div>
            </div>
            <div className="site-dash-cols">{Object.values(STAGE_COLORS).map((color) => <span key={color} style={{ "--c": color }} />)}</div>
          </div>
          <Link href="/demo" className="site-demo-badge" aria-label="Open the live demo">LIVE <br />DEMO</Link>
        </div>
      </section>

      {/* DARK PANEL */}
      <section className="site-panel-outer">
        <div className="site-panel">
          <div className="site-wrap">
            <p className="site-kicker">BUILT FOR BUSINESSES THAT RUN ON CLIENTS</p>
            <div className="site-industries">{INDUSTRIES.map((item) => <span key={item}>{item}</span>)}</div>
            <div className="site-split site-panel-split">
              <div className="site-panel-visual" aria-hidden="true">
                <div className="site-mini-board">
                  <div className="site-mini-head"><span>Pipeline</span><span>₦6,750,000 total</span></div>
                  <div className="site-mini-cols">
                    <div><span style={{ color: "#58C8F0" }}>● New</span><p>Brightline Studio<small>₦450,000</small></p><p>Sky Beauty<small>₦250,000</small></p></div>
                    <div><span style={{ color: "#F4BB4D" }}>● Qualified</span><p>Greenleaf Haulage<small>₦1,200,000</small></p></div>
                    <div><span style={{ color: "#53D5AA" }}>● Won</span><p className="won">Oak &amp; Co<small>Paid ₦300,000</small></p></div>
                  </div>
                </div>
                <div className="site-mini-row">
                  <div className="site-mini-toast"><span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#53D5AA" strokeWidth="2" strokeLinecap="round"><path d="m5 12 5 5 9-10" /></svg></span>Payment recorded · Oak &amp; Co</div>
                  <div className="site-mini-star"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" /></svg></div>
                </div>
              </div>
              <div>
                <h2><span className="site-soft">From first hello</span> to final payment, in one place</h2>
                <p className="site-panel-copy">Capture a lead, move it through your pipeline, turn it into a client and record every payment against it. Notes, tasks and follow-ups stay attached, so nothing lives in a spreadsheet or a WhatsApp chat again.</p>
                <div className="site-actions"><Link href="/demo" className="site-btn">Try live demo</Link><a href="#features" className="site-btn ghost-light">See features</a></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FACTS */}
      <section className="site-wrap site-facts">
        <div><b>5<sup>stages</sup></b><p>A pipeline from New to Won</p></div>
        <div><b>4<sup>roles</sup></b><p>Owner, Admin, Member and Viewer</p></div>
        <div><b>0<sup>sign-ups</sup></b><p>needed to try the live demo</p></div>
      </section>

      {/* FEATURES */}
      <section id="features" className="site-features">
        <div className="site-wrap">
          <h2 className="site-h2 center">Everything Your Client <br />Business Runs On</h2>
          <div className="site-grid3 site-feature-cards">
            <a href="#pipeline" className="site-feature blue">
              <div className="site-feature-steps" aria-hidden="true">{["#58C8F0", "#9B82FF", "#F4BB4D", "#53D5AA"].map((c, i) => <span key={c} style={{ "--c": c, marginLeft: i * 28 }} />)}</div>
              <div className="site-feature-foot"><span>Leads &amp; pipeline</span><i><Arrow diagonal /></i></div>
            </a>
            <a href="#teams" className="site-feature navy">
              <div className="site-feature-paid" aria-hidden="true"><small>PAID SO FAR</small><b>₦1,350,000</b><div>{[40, 65, 50, 90, 70].map((h, i) => <span key={i} className={i === 3 ? "hi" : ""} style={{ height: `${h}%` }} />)}</div></div>
              <div className="site-feature-foot"><span>Clients &amp; payments</span><i><Arrow diagonal /></i></div>
            </a>
            <a href="#teams" className="site-feature purple">
              <div className="site-feature-cal" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i} className={i === 2 || i === 11 ? "on" : i === 5 || i === 8 ? "mid" : ""} />)}</div>
              <div className="site-feature-task" aria-hidden="true">✓ Send proposal to Greenleaf · 10:00</div>
              <div className="site-feature-foot"><span>Tasks &amp; calendar</span><i><Arrow diagonal /></i></div>
            </a>
          </div>
        </div>
      </section>

      {/* TEAMS */}
      <section id="teams" className="site-wrap site-teams">
        <div className="site-split">
          <div>
            <h2 className="site-h2">Powering client work <br />across your whole team</h2>
            <p className="site-body">Work alone in a personal workspace, or invite your team and decide exactly who can change what.</p>
            <ul className="site-checklist">
              <li><span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .7 3 2.8 3 6" /></svg></span>Team roles and edit permissions</li>
              <li><span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 7v5l3 2" /><circle cx="12" cy="12" r="9" /></svg></span>Full activity history for every client</li>
              <li><span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h3" /></svg></span>Payment tracking in your own currency</li>
            </ul>
          </div>
          <div className="site-team-card" aria-hidden="true">
            <small>Team</small>
            {[["T", "Tolu Adeyemi", "Owner", "#9B82FF"], ["C", "Chinedu Okeke", "Admin", "#58C8F0"], ["A", "Amaka Eze", "Member", "#F4BB4D"]].map(([initial, name, role, color]) => (
              <div className="site-team-row" key={name}><span style={{ background: color }}>{initial}</span><b>{name}</b><em>{role}</em></div>
            ))}
            <div className="site-team-request">
              <b>Amaka is asking for edit access</b>
              <p>She wants to update the Greenleaf Haulage payment.</p>
              <div><span className="primary">Give access</span><span>Not now</span></div>
            </div>
          </div>
        </div>
      </section>

      {/* PIPELINE BOARD */}
      <section id="pipeline" className="site-wrap site-board-section">
        <h2 className="site-h2 center">See Where Every Deal Stands, <br />At A Glance</h2>
        <div className="site-board" aria-label="Example pipeline">
          <div className="site-board-cols">
            {BOARD.map((col) => (
              <div key={col.stage} className="site-board-col">
                <div className="site-board-head"><span style={{ color: STAGE_COLORS[col.stage] }}>●</span> {col.stage} <em>· {col.leads.length}</em></div>
                {col.leads.map(([name, meta, kind]) => <div key={name} className={`site-board-card ${kind || ""}`}>{name}<small>{meta}</small></div>)}
              </div>
            ))}
          </div>
          <div className="site-board-callout site-hide-sm"><small>Next follow-up</small><b>Call Greenleaf · Dec 17</b><small>+234 801 000 0000</small></div>
        </div>
      </section>

      {/* DEMO BANNER */}
      <section id="demo" className="site-wrap site-demo-section">
        <div className="site-demo">
          <svg className="site-hide-sm site-demo-lines" width="520" height="300" viewBox="0 0 520 300" fill="none" aria-hidden="true"><path d="M0 260 C 120 260, 160 140, 280 140 S 440 40, 520 40" stroke="#9B82FF" /><path d="M0 290 C 140 290, 180 190, 300 190 S 450 110, 520 110" stroke="#58C8F0" /></svg>
          <div className="site-demo-copy">
            <h2>Try Flowbase with <br />real sample data</h2>
            <p>No sign-up. Your changes stay in your browser and reset after 24 hours.</p>
            <fieldset className="site-view-toggle" form="site-demo-form">
              <legend className="site-sr">Explore the demo as</legend>
              <label><input type="radio" name="role" value="owner" form="site-demo-form" defaultChecked /><span>Owner view</span></label>
              <label><input type="radio" name="role" value="member" form="site-demo-form" /><span>Team member view</span></label>
            </fieldset>
          </div>
          <form id="site-demo-form" className="site-demo-form" action="/demo" method="get" aria-label="Open the live demo">
            <b>Open the live demo</b>
            <label>Your kind of business<select name="business" defaultValue="studio"><option value="studio">Creative studio</option><option value="consulting">Consulting</option><option value="agency">Agency</option><option value="other">Other</option></select></label>
            <label>Workspace currency<select name="currency" defaultValue="NGN"><option value="NGN">NGN — Naira</option><option value="USD">USD — Dollar</option><option value="GBP">GBP — Pound</option></select></label>
            <button type="submit" className="site-btn">Open demo</button>
          </form>
        </div>
      </section>

      {/* PRICING */}
      <section id="pricing" className="site-wrap site-pricing">
        <div className="site-pricing-head">
          <h2 className="site-h2">Pick the plan that <br />fits your business</h2>
          <a href={link(COMPARE_PLANS_URL)} className="site-btn outline">Compare plans</a>
        </div>
        <div className="site-grid3">
          {PLANS.map((plan) => (
            <div key={plan.id} className="site-plan">
              <div className={`site-plan-art ${plan.tone}`}><span className="site-orbitron">{plan.badge}</span></div>
              <div className="site-plan-foot">
                <div><b>{plan.name}</b><p>{plan.price ? <>{plan.price} <small>{plan.period}</small></> : <>Coming soon</>}</p></div>
                <Link href="/signup" aria-label={`Choose ${plan.name}`} className={`site-round ${plan.tone === "blue" ? "filled" : ""}`}><Arrow /></Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="site-cta">
        <svg className="site-hide-sm site-cta-lines" width="1200" height="260" viewBox="0 0 1200 260" fill="none" aria-hidden="true"><path d="M60 220 C 260 220, 300 120, 420 110" /><circle cx="60" cy="220" r="7" /><path d="M800 30 C 920 20, 1000 40, 1140 30" /><circle cx="1140" cy="30" r="7" /></svg>
        <div className="site-wrap">
          <h2>Let Flowbase Carry Your Clients <br />From Lead To Paid</h2>
          <div className="site-actions center"><Link href="/signup" className="site-btn">Start free</Link><Link href="/demo" className="site-btn outline">Try live demo</Link></div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="site-footer-outer">
        <div className="site-footer">
          <div className="site-wrap site-footer-grid">
            <div><span className="site-brand light"><FlowbaseMark size={36} color="#C9D1F7" /><span>FLOWBASE</span></span><p>The simple way to run leads, clients and payments for your business.</p></div>
            <nav aria-label="Product"><b>Product</b><a href="#features">Features</a><a href="#pipeline">Pipeline</a><a href="#pricing">Pricing</a><Link href="/demo">Live demo</Link></nav>
            <nav aria-label="Company"><b>Company</b>{COMPANY_LINKS.map((item) => <a key={item.label} href={link(item.url)}>{item.label}</a>)}<Link href="/login">Sign in</Link></nav>
            <div>
              <b>Join our newsletter</b>
              <NewsletterForm />
              <div className="site-socials">
                {Object.entries(SOCIAL_ICONS).map(([key, [label, icon]]) => (
                  <a key={key} href={link(SOCIAL_LINKS[key])} aria-label={label} target={SOCIAL_LINKS[key] ? "_blank" : undefined} rel="noreferrer"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg></a>
                ))}
              </div>
            </div>
          </div>
          <div className="site-wrap site-footer-bottom"><span>© {new Date().getFullYear()} Flowbase</span><span><a href={link(COMPANY_LINKS.find((item) => item.label === "Privacy policy")?.url)}>Privacy</a> · <a href={link(COMPANY_LINKS.find((item) => item.label === "Terms")?.url)}>Terms</a> · <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a></span></div>
          <div className="site-footer-word site-orbitron" aria-hidden="true">FLOWBASE</div>
        </div>
      </footer>
      <BackToTop />
    </main>
  );
}
