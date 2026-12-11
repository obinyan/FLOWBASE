import { createBrowserClient } from "@supabase/ssr";
import { DEMO_MODE, createDemoClient } from "./demo";

// Use this in client components ("use client") and in lib/ files that run in the browser.
export function createClient() {
  // Local testing without Supabase keys: use the demo stand-in (see lib/supabase/demo.js).
  if (DEMO_MODE) return createDemoClient();
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
}
