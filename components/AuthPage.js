"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { endLiveDemo, isLiveDemo } from "@/lib/supabase/demo";

function Brand({ className = "" }) {
  return <Link href="/" className={`auth-brand ${className}`} aria-label="Flowbase"><span>FLOWBASE</span></Link>;
}

function GoogleMark() {
  return <span className="google-mark" aria-hidden="true">G</span>;
}

function Eye({ hidden }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/>{hidden && <path d="m4 4 16 16"/>}</svg>;
}

// The business name becomes the name of the new workspace (used by lib/workspace.js).
function rememberBusiness(value) {
  const name = String(value || "").trim().slice(0, 80);
  try { if (name) window.localStorage.setItem("fbsite:business", name); } catch {}
}

function DemoMark() {
  return <svg className="auth-demo-mark" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>;
}

function AuthForm({ mode }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const isSignup = mode === "signup";

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef(null);

  // Pre-fill email and name passed from the website (e.g. /signup?email=...&name=...).
  useEffect(() => {
    // Opening sign-in or sign-up ends the live demo, so the real account flow is used.
    if (isLiveDemo()) endLiveDemo();
    const params = new URLSearchParams(window.location.search);
    const form = formRef.current;
    if (!form) return;
    for (const key of ["email", "name", "business"]) {
      const value = params.get(key);
      if (value && form.elements[key] && !form.elements[key].value) form.elements[key].value = value.slice(0, 120);
    }
    // Business name from the website becomes the new workspace's name.
    const business = params.get("business");
    if (business) { try { window.localStorage.setItem("fbsite:business", business.slice(0, 80)); } catch {} }
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    const supabase = createClient();
    try {
      if (isSignup) {
        rememberBusiness(form.get("business"));
        const [firstName, ...rest] = String(form.get("name") || "").trim().split(/\s+/);
        const { data, error: signUpError } = await supabase.auth.signUp({
          email, password,
          options: {
            data: { first_name: firstName || "", last_name: rest.join(" ") },
            emailRedirectTo: `${window.location.origin}/auth/callback${getInviteToken() ? `?next=${encodeURIComponent(`/invite?token=${getInviteToken()}`)}` : ""}`,
          },
        });
        if (signUpError) throw signUpError;
        if (!data.session) { setNotice("Check your email to confirm your account, then log in."); return; }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
      }
      const inviteToken = getInviteToken();
      if (inviteToken) window.sessionStorage.removeItem("flowbase:invite-token");
      router.push(inviteToken ? `/invite?token=${encodeURIComponent(inviteToken)}` : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    setError("");
    if (formRef.current?.elements?.business) rememberBusiness(formRef.current.elements.business.value);
    const supabase = createClient();
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback${getInviteToken() ? `?next=${encodeURIComponent(`/invite?token=${getInviteToken()}`)}` : ""}` },
    });
    if (oauthError) setError(oauthError.message);
  }

  return isSignup ? (
    <main className="auth-signup">
      <section className="signup-story" aria-label="Getting started with Flowbase">
        <Brand className="story-brand" />
        <div className="story-bottom"><div><h1>Get Started<br />with Us</h1></div><p>Complete these easy steps<br />to register your account</p></div>
        <ol className="signup-steps">
          <li className="current"><span>1</span><b>Sign up your<br />account</b></li>
          <li><span>2</span><b>Set up your<br />workspace</b></li>
          <li><span>3</span><b>Set up your<br />profile</b></li>
        </ol>
      </section>
      <section className="signup-form-wrap">
        <div className="signup-heading"><h2>Create your Account</h2><p>Get your pipeline moving with Flowbase</p></div>
        <form className="signup-form" ref={formRef} onSubmit={submit}>
          <button className="google-button" type="button" onClick={continueWithGoogle}><GoogleMark /><span>Sign up with Google</span></button>
          <a className="google-button auth-demo-button" href="/demo"><DemoMark /><span>Try the live demo first</span></a>
          <div className="auth-or"><span />or<span /></div>
          <label className="signup-field">Full name<input type="text" name="name" placeholder="Your name" autoComplete="name" /></label>
          <label className="signup-field">Work email<input type="email" name="email" placeholder="you@company.com" autoComplete="email" /></label>
          <label className="signup-field">Business name<input type="text" name="business" placeholder="Your business" autoComplete="organization" /></label>
          <label className="signup-field">Password<span className="password-input"><input type={showPassword ? "text" : "password"} name="password" placeholder="Create a password" autoComplete="new-password" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}><Eye hidden={!showPassword} /></button></span></label>
          <small className="password-hint">Must be at least 8 characters</small>
          <p className="signup-legal">By creating an account you agree to the <Link href="/terms">Terms of use</Link> and confirm you have read the <Link href="/privacy">Privacy policy</Link>.</p>
          {error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-notice" role="status">{notice}</p>}<button className="signup-submit" type="submit" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
        </form>
        <p className="auth-switch">Already have an account? <Link href="/login">Log In</Link></p>
      </section>
    </main>
  ) : (
    <main className="auth-signin">
      <div className="signin-left">
        <Brand className="signin-brand" />
        <div className="orbit-art" aria-hidden="true"><i className="orbit-line vertical"/><i className="orbit-line horizontal-left"/><i className="orbit-line horizontal-right"/><i className="orbit-line diagonal-one"/><i className="orbit-line diagonal-two"/><i className="orbit-line diagonal-three"/><i className="orbit-line diagonal-four"/><i className="orbit-center"/></div>
      </div>
      <section className="signin-card">
        <div className="signin-topline"><span>Welcome back to your workspace</span><Link href="/signup">Create an account</Link></div>
        <form className="signin-form" ref={formRef} onSubmit={submit}>
          <h1>Login</h1>
          <div className="signin-fields">
            <label>Email<input type="email" name="email" autoComplete="email" /></label>
            <label>Password<span className="password-input"><input type={showPassword ? "text" : "password"} name="password" autoComplete="current-password" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}><Eye hidden={!showPassword} /></button></span></label>
          </div>
          <div className="signin-options"><label><input type="checkbox" name="remember" />Remember me</label><Link href="/forgot-password">Forgot password?</Link></div>
          <div className="auth-or"><span />or<span /></div>
          <button className="google-button" type="button" onClick={continueWithGoogle}><GoogleMark /><span>Continue with Google</span></button>
          <a className="google-button auth-demo-button" href="/demo"><DemoMark /><span>Try the live demo</span></a>
          {error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-notice" role="status">{notice}</p>}<button className="signin-submit" type="submit" disabled={busy}>{busy ? "SIGNING IN…" : "SIGN IN"}</button>
        </form>
      </section>
    </main>
  );
}

function getInviteToken() {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("invite") || window.sessionStorage.getItem("flowbase:invite-token") || "";
}

export default function AuthPage({ mode }) {
  return <div className={`auth-page ${mode === "signup" ? "is-signup" : "is-signin"}`}><AuthForm mode={mode} /></div>;
}
