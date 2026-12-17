"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { safeRedirect } from "@/lib/safe-redirect";
import { Button } from "@/components/ui/button";
import { AuthPanel } from "@/components/auth/auth-panel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AuthForm({ mode, google = false }: { mode: "login" | "signup"; google?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  // Only ever redirect same-site: an unvalidated absolute/protocol-relative
  // `next` would let /login?next=https://evil.com be used for phishing.
  const rawNext = params.get("next");
  const next = safeRedirect(rawNext, "/dashboard");
  const switchQuery = rawNext ? `?next=${encodeURIComponent(next)}` : "";
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Set on signup when the server didn't hand back a session — i.e. email
  // verification is required (auth.ts: requireEmailVerification) — instead of
  // redirecting into a dashboard the user has no session for.
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  async function onGoogle() {
    setPending(true);
    // Capture browser timezone in a short-lived cookie so TimezoneSync can apply it on
    // first authenticated dashboard load (Google OAuth defaults new accounts to UTC).
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) document.cookie = `il-pending-tz=${encodeURIComponent(tz)}; path=/; max-age=600; SameSite=Lax`;
    const res = await authClient.signIn.social({ provider: "google", callbackURL: next, newUserCallbackURL: next });
    if (res?.error) {
      setPending(false);
      toast.error(res.error.message ?? "Could not start Google sign-in");
    }
  }

  async function onResend() {
    if (!submittedEmail || resending || resendCooldown > 0) return;
    setResending(true);
    const res = await authClient.sendVerificationEmail({ email: submittedEmail, callbackURL: next });
    setResending(false);
    if (res?.error) {
      toast.error(res.error.message ?? "Could not resend verification email");
      return;
    }
    toast.success("Verification email sent");
    setResendCooldown(30);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    setPending(true);

    const result =
      mode === "signup"
        ? await authClient.signUp.email({
            email,
            password,
            name,
            // Where the verification link lands, as for Google sign-up and the resend below.
            callbackURL: next,
            // Captured once so daily stats line up with the user's actual days.
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })
        : await authClient.signIn.email({ email, password });

    setPending(false);
    if (result.error) {
      toast.error(result.error.message ?? "Something went wrong");
      return;
    }
    if (mode === "signup" && !result.data.token) {
      setSubmittedEmail(email);
      setAwaitingVerification(true);
      return;
    }
    router.push(next);
    router.refresh();
  }

  if (awaitingVerification) {
    return (
      <AuthPanel title="Check your email" description={`We sent a verification link to ${submittedEmail || "your email"}.`}>
        <p className="text-sm text-muted-foreground">
          Click the link in that email to verify your address and sign in. Didn&apos;t get it? Check spam, or{" "}
          <Link href={`/login${switchQuery}`} className="font-medium text-primary underline-offset-4 hover:underline">
            try signing in
          </Link>{" "}
          once it arrives.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={onResend} disabled={resending || resendCooldown > 0}>
            {resending ? "Sending…" : resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend verification email"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setAwaitingVerification(false)}>
            Use a different email
          </Button>
        </div>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel
      title={mode === "signup" ? "Create your account" : "Sign in"}
      description={
        mode === "signup"
          ? "Free, with no ads. Export as JSON or CSV, or delete your account anytime."
          : "Sign in to pick up your log where you left it."
      }
    >
      {google && (
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={onGoogle} className="h-10 w-full">
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
              <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
              <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24Z" />
              <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.4a12 12 0 0 0 0 10.8l4-3.1Z" />
              <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" />
            </svg>
            Continue with Google
          </Button>
          <div className="my-5 flex items-center gap-3 text-xs text-dim">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {mode === "signup" && (
          <div className="grid gap-1.5">
            <Label htmlFor="name">Display name</Label>
            <Input
              className="h-10"
              id="name"
              name="name"
              autoComplete="name"
              placeholder="e.g. Kenji"
              required
              minLength={1}
              maxLength={80}
            />
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            className="h-10"
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
          />
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            {mode === "login" && (
              <Link href="/forgot-password" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Forgot password?
              </Link>
            )}
          </div>
          <div className="relative">
            <Input
              className="h-10 pr-10"
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
              required
              minLength={8}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          {mode === "signup" && <p className="text-xs text-dim">At least 8 characters.</p>}
        </div>
        <Button type="submit" disabled={pending} className="mt-2 h-10">
          {pending ? (mode === "signup" ? "Creating account…" : "Signing in…") : mode === "signup" ? "Create account" : "Sign in"}
        </Button>
      </form>
      {mode === "signup" && (
        <p className="mt-4 text-xs leading-relaxed text-dim">
          By creating an account you agree to our{" "}
          <Link href="/terms" className="font-medium text-primary underline-offset-4 hover:underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-medium text-primary underline-offset-4 hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
      )}
      <p className="mt-8 text-sm text-muted-foreground">
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <Link href={`/login${switchQuery}`} className="font-medium text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New here?{" "}
            <Link href={`/signup${switchQuery}`} className="font-medium text-primary underline-offset-4 hover:underline">
              Create an account
            </Link>
          </>
        )}
      </p>
    </AuthPanel>
  );
}
