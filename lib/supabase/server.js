import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { isDemoActive, createDemoClient } from "./demo";

// Use this in server code only (route handlers, server components, server actions).
export async function createClient() {
  const cookieStore = await cookies();
  // Local testing without Supabase keys: use the demo stand-in (see lib/supabase/demo.js).
  const getCookie = (name) => cookieStore.get(name)?.value;
  if (isDemoActive(getCookie)) return createDemoClient({ getCookie });
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component: safe to ignore, middleware refreshes the session.
          }
        },
      },
    }
  );
}
