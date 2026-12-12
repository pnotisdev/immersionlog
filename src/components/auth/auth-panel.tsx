import type { ReactNode } from "react";

/**
 * The heading and body of every auth screen (sign in, sign up, password reset). No card
 * around it: the form sits on the page, so the screen has one surface instead of a box
 * floating in a second one.
 */
export function AuthPanel({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.015em]">{title}</h1>
      {description != null && <p className="mt-2 text-[15px] leading-relaxed text-pretty text-muted-foreground">{description}</p>}
      <div className="mt-8">{children}</div>
    </div>
  );
}
