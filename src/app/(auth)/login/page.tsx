import { Suspense } from "react";
import { googleAuthEnabled } from "@/lib/auth";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata = { title: "Sign in", robots: { index: false, follow: true } };

export default function LoginPage() {
  return (
    <Suspense>
      <AuthForm google={googleAuthEnabled} mode="login" />
    </Suspense>
  );
}
