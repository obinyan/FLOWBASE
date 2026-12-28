import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { DEMO_MODE, DEMO_AUTH_COOKIE, LIVE_DEMO_COOKIE } from "./demo";

// Pages anyone may open without being signed in.
// "/" is the public website, "/login" and "/signup" are the sign-in pages.
const PUBLIC_PATHS = ["/", "/login", "/signup", "/demo", "/invite", "/forgot-password", "/reset-password",
  // opened from campaign emails by people without an account, and by the campaign scheduler (checks its own secret)
  "/api/campaigns/unsubscribe", "/api/campaigns/run-due", "/api/health", "/privacy", "/terms"];
// Signed-in people skip these and go straight to their dashboard.
const SIGNED_OUT_ONLY = ["/", "/login", "/signup"];
const PUBLIC_PREFIXES = ["/auth/"];

export async function updateSession(request) {
  let response = NextResponse.next({ request });

  // Public live demo: the visitor uses sample data only. Never call Supabase for them,
  // and keep them away from the server routes that work with real accounts.
  if (request.cookies.get(LIVE_DEMO_COOKIE)?.value === "1") {
    const path = request.nextUrl.pathname;
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "This is not available in the live demo." }, { status: 403 });
    }
    if (path.startsWith("/auth/")) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      url.search = "";
      return NextResponse.redirect(url);
    }
    // The website stays visible to demo visitors (its demo buttons resume the demo), and the
    // sign-in / sign-up pages open normally: the page itself ends the demo when it loads.
    // (Never clear the cookie here: Next.js prefetches these links in the background.)
    if (path === "/" || path === "/login" || path === "/signup") return response;
    return routeFor(request, response, true);
  }

  // Local testing without Supabase keys: signed in unless the demo login cookie says "out".
  if (DEMO_MODE) {
    const signedIn = request.cookies.get(DEMO_AUTH_COOKIE)?.value !== "out";
    return routeFor(request, response, signedIn);
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // getUser() asks Supabase to verify the session, so it cannot be faked with a copied cookie.
  const { data: { user } } = await supabase.auth.getUser();

  return routeFor(request, response, Boolean(user));
}

function routeFor(request, response, signedIn) {
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.includes(path) || PUBLIC_PREFIXES.some((p) => path.startsWith(p));

  const redirectTo = (target) => {
    const url = request.nextUrl.clone();
    url.pathname = target;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    // keep any refreshed auth cookies on the redirect response
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (!signedIn && !isPublic) return redirectTo("/login");
  if (signedIn && SIGNED_OUT_ONLY.includes(path)) return redirectTo("/dashboard");
  return response;
}
