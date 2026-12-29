import { updateSession } from "@/lib/supabase/middleware";

// Next.js 15 uses the file name "middleware.js". (Next.js 16 renamed it "proxy.js".)
export async function middleware(request) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // run on every page except static files, images and the install files
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
