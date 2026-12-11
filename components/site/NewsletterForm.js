"use client";

import { useState } from "react";
import { NEWSLETTER_FORM_ACTION, SITE_EMAIL } from "@/lib/siteContent";

export default function NewsletterForm() {
  const [email, setEmail] = useState("");
  const submit = (event) => {
    if (NEWSLETTER_FORM_ACTION) return; // the browser sends the form to the email tool
    event.preventDefault();
    if (!email.trim()) return;
    const body = encodeURIComponent(`Please add ${email.trim()} to the Flowbase newsletter.`);
    window.location.href = `mailto:${SITE_EMAIL}?subject=${encodeURIComponent("Newsletter sign-up")}&body=${body}`;
  };
  return (
    <form className="site-newsletter" action={NEWSLETTER_FORM_ACTION || undefined} method="post" target={NEWSLETTER_FORM_ACTION ? "_blank" : undefined} onSubmit={submit}>
      <label><span className="site-sr">Email address</span><input type="email" name="email" required placeholder="Enter email address" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></label>
      <button type="submit" aria-label="Join the newsletter"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m7 7 10 10M17 8v9H8" /></svg></button>
    </form>
  );
}
