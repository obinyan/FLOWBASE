import { createBrowserClient } from "@supabase/ssr";
import { isDemoActive, createDemoClient } from "./demo";

// Use this in client components ("use client") and in lib/ files that run in the browser.
export function createClient() {
  // Local testing without Supabase keys, or a visitor in the public live demo:
  // use the demo stand-in (see lib/supabase/demo.js). It never contacts Supabase.
  if (isDemoActive()) return createDemoClient();
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
}
