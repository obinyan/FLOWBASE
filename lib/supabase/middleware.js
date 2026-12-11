import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { DEMO_MODE, DEMO_AUTH_COOKIE } from "./demo";

// Pages anyone may open without being signed in.
const PUBLIC_PATHS = ["/", "/signup"];
const PUBLIC_PREFIXES = ["/auth/"];

export async function updateSession(request) {
  let response = NextResponse.next({ request });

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

  if (!signedIn && !isPublic) return redirectTo("/");
  if (signedIn && PUBLIC_PATHS.includes(path)) return redirectTo("/dashboard");
  return response;
}
