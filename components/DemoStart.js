"use client";

import { useEffect, useState } from "react";
import { startLiveDemo } from "@/lib/supabase/demo";

const BUSINESSES = ["studio", "consulting", "agency", "other"];
const CURRENCIES = ["NGN", "USD", "GBP"];
const ROLES = ["owner", "member"];

// /demo — sets up the sample workspace in this browser, then opens the dashboard.
export default function DemoStart() {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const pick = (key, allowed) => (allowed.includes(params.get(key)) ? params.get(key) : undefined);
      startLiveDemo({ business: pick("business", BUSINESSES), currency: pick("currency", CURRENCIES), role: pick("role", ROLES) });
      window.location.replace("/dashboard");
    } catch (error) {
      console.error("Could not start the live demo:", error);
      setFailed(true);
    }
  }, []);

  return (
    <main className="demo-start" aria-live="polite">
      <div className="demo-start-card">
        <span className="demo-start-spinner" aria-hidden="true" />
        <h1>{failed ? "The demo could not start" : "Opening the live demo…"}</h1>
        <p>{failed ? "Your browser may be blocking site storage. Allow cookies and storage for this site, then try again." : "Setting up a sample workspace in your browser. Nothing you do here is saved to a real account."}</p>
        {failed && <a href="/">Back to the website</a>}
      </div>
    </main>
  );
}
