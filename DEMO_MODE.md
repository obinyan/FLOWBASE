# Flowbase demo mode (local testing without Supabase)

Run `pnpm install` then `pnpm dev` **without** a `.env.local` file and open http://localhost:3000.
Flowbase starts signed in as "Tolu Adeyemi" with a sample workspace. Nothing connects to Supabase.

- Any email and password work on the sign-in and sign-up pages.
- Everything you add, edit or delete is kept in this browser only.
- Browser console helpers: `flowbaseDemo.reset()` restores the sample data, `flowbaseDemo.empty()` gives an empty workspace, and `flowbaseDemo.actAs("member")` lets you try the app as a member (use `actAs("member", true)` for a member with edit access, `actAs("viewer")` for read-only, `actAs("owner")` to go back).
- The sample workspace includes two projects, four support requests and three automations, so Projects, Support, Automations and the Work report have something to show. Automations run in the browser just as they would on the server.
- Calendar sync (Google/Microsoft) does not run in demo mode; invitations are recorded but no email is sent.

Demo mode turns itself off when `NEXT_PUBLIC_SUPABASE_URL` is set, and it never runs in a production build
(`pnpm build` / Vercel), so the files are safe to push. The demo code is not even included in the live bundle.

Files involved: `lib/supabase/demo.js` (new) and small checks in `lib/supabase/client.js`,
`lib/supabase/server.js` and `lib/supabase/middleware.js`.

## Public live demo (the "Try live demo" buttons)

The same sample-data stand-in also powers the public live demo on the real site.

- Buttons on the website, the sign-in page and the sign-up page open `/demo`.
- `/demo` sets the `fb-live-demo` cookie for 24 hours and opens the dashboard with sample data
  (workspace "Brightline Studio"). The website's demo form can pick the kind of business,
  currency (NGN, USD, GBP) and Owner or Team member view.
- While the cookie is set, the browser never contacts Supabase, and the server's `/api/*`
  routes refuse demo visitors. Changes stay in that browser and reset after 24 hours.
- "Exit demo", "Log out", or opening the sign-in / sign-up pages ends the demo.
- If someone was signed in to a real account in the same browser, their cached data is kept
  and comes back when they sign in again.
