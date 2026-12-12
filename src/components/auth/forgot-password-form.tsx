"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { AuthPanel } from "@/components/auth/auth-panel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setPending(true);
    // Always show the "check your email" state, regardless of the result,
    // so this endpoint can't be used to enumerate registered emails.
    await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    setSent(true);
  }

  if (sent) {
    return (
      <AuthPanel title="Check your email" description={<>If an account exists for that address, we&apos;ve sent a link to reset your password.</>}>
        <Link href="/login" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel title="Forgot your password?" description={<>Enter your email and we&apos;ll send you a reset link.</>}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input className="h-10" id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <Button type="submit" disabled={pending} className="mt-2 h-10">
          {pending ? "…" : "Send reset link"}
        </Button>
      </form>
      <p className="mt-8 text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthPanel>
  );
}
