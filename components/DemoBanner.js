"use client";

import { useEffect, useState } from "react";
import { exitLiveDemo, isLiveDemo } from "@/lib/supabase/demo";

// Shown across the app while a visitor is using the public live demo.
export default function DemoBanner() {
  const [live, setLive] = useState(false);
  useEffect(() => { setLive(isLiveDemo()); }, []);
  if (!live) return null;
  return (
    <div className="demo-banner" role="region" aria-label="Live demo">
      <p><b>You’re exploring the live demo.</b> <span>Changes stay in this browser and reset after 24 hours.</span></p>
      <div className="demo-banner-actions">
        <button type="button" className="demo-banner-primary" onClick={() => exitLiveDemo("/signup")}>Create your free account</button>
        <button type="button" onClick={() => exitLiveDemo("/")}>Exit demo</button>
      </div>
    </div>
  );
}
