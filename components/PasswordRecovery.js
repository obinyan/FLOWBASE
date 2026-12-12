"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { endLiveDemo, isLiveDemo } from "@/lib/supabase/demo";

function Layout({ children }) {
  return (
    <div className="auth-page is-signin">
      <main className="auth-signin">
        <div className="signin-left">
          <Link href="/" className="auth-brand signin-brand" aria-label="Flowbase"><span>FLOWBASE</span></Link>
          <div className="orbit-art" aria-hidden="true"><i className="orbit-line vertical"/><i className="orbit-line horizontal-left"/><i className="orbit-line horizontal-right"/><i className="orbit-line diagonal-one"/><i className="orbit-line diagonal-two"/><i className="orbit-line diagonal-three"/><i className="orbit-line diagonal-four"/><i className="orbit-center"/></div>
        </div>
        <section className="signin-card recover-card">{children}</section>
      </main>
    </div>
  );
}

/** /forgot-password — ask for an email and send a reset link. */
export function ForgotPassword() {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (isLiveDemo()) endLiveDemo();
    setExpired(new URLSearchParams(window.location.search).get("expired") === "1");
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const email = String(new FormData(event.currentTarget).get("email") || "").trim();
    if (!email) { setError("Enter the email you signed up with."); return; }
    setBusy(true);
    try {
      const { error: resetError } = await createClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
      });
      if (resetError && !/rate|security purposes/i.test(resetError.message || "")) throw resetError;
      if (resetError) throw new Error("Please wait a minute before asking for another link.");
      setSent(true);
    } catch (err) {
      setError(err.message || "Could not send the reset link. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      <div className="signin-topline"><span>Forgot your password?</span><Link href="/login">Back to login</Link></div>
      {sent ? (
        <div className="recover-body">
          <h1>Check your email</h1>
          <p className="recover-copy">If an account uses that email, we’ve sent a link to choose a new password. The link works once and expires after a short time.</p>
          <p className="recover-copy">No email after a few minutes? Check your spam folder, or <button type="button" className="recover-link" onClick={() => setSent(false)}>try again</button>.</p>
        </div>
      ) : (
        <form className="recover-body" onSubmit={submit}>
          <h1>Reset password</h1>
          <p className="recover-copy">Enter the email you use for Flowbase and we’ll send you a link to choose a new password.</p>
          {expired && <p className="auth-error" role="alert">That reset link has expired or was already used. Ask for a new one below.</p>}
          <label className="recover-field">Email<input type="email" name="email" autoComplete="email" required /></label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="recover-submit" type="submit" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
    </Layout>
  );
}

/** /reset-password — reached from the email link (signed in by /auth/callback); set a new password. */
export function ResetPassword() {
  const router = useRouter();
  const [state, setState] = useState("checking"); // checking | ready | expired
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => setState(data?.user ? "ready" : "expired")).catch(() => setState("expired"));
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    const confirm = String(form.get("confirm") || "");
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== confirm) { setError("The two passwords don’t match."); return; }
    setBusy(true);
    try {
      const { error: updateError } = await createClient().auth.updateUser({ password });
      if (updateError) throw updateError;
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err.message || "Could not update your password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      <div className="signin-topline"><span>Choose a new password</span><Link href="/login">Back to login</Link></div>
      {state === "checking" && <div className="recover-body"><h1>One moment…</h1></div>}
      {state === "expired" && (
        <div className="recover-body">
          <h1>Link expired</h1>
          <p className="recover-copy">This reset link has expired or was already used. Ask for a new one and use it straight away.</p>
          <Link className="recover-submit" href="/forgot-password">Get a new link</Link>
        </div>
      )}
      {state === "ready" && (
        <form className="recover-body" onSubmit={submit}>
          <h1>New password</h1>
          <label className="recover-field">New password<input type={show ? "text" : "password"} name="password" autoComplete="new-password" minLength={8} required /></label>
          <label className="recover-field">Confirm new password<input type={show ? "text" : "password"} name="confirm" autoComplete="new-password" minLength={8} required /></label>
          <label className="recover-show"><input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} />Show passwords</label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="recover-submit" type="submit" disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
        </form>
      )}
    </Layout>
  );
}
