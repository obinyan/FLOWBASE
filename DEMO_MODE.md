# Flowbase demo mode (local testing without Supabase)

Run `pnpm install` then `pnpm dev` **without** a `.env.local` file and open http://localhost:3000.
Flowbase starts signed in as "Tolu Adeyemi" with a sample workspace. Nothing connects to Supabase.

- Any email and password work on the sign-in and sign-up pages.
- Everything you add, edit or delete is kept in this browser only.
- Browser console helpers: `flowbaseDemo.reset()` restores the sample data, `flowbaseDemo.empty()` gives an empty workspace, and `flowbaseDemo.actAs("member")` lets you try the app as a member (use `actAs("member", true)` for a member with edit access, `actAs("viewer")` for read-only, `actAs("owner")` to go back).
- Calendar sync (Google/Microsoft) does not run in demo mode; invitations are recorded but no email is sent.

Demo mode turns itself off when `NEXT_PUBLIC_SUPABASE_URL` is set, and it never runs in a production build
(`pnpm build` / Vercel), so the files are safe to push. The demo code is not even included in the live bundle.

Files involved: `lib/supabase/demo.js` (new) and small checks in `lib/supabase/client.js`,
`lib/supabase/server.js` and `lib/supabase/middleware.js`.
