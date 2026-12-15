import { Footer } from "@/components/layout/footer";
import { PublicNavbar } from "@/components/layout/public-navbar";

/** Shared chrome for the public legal pages (terms, privacy) — no auth required. */
export default function LegalLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-svh flex-col">
      <PublicNavbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">{children}</main>
      <Footer variant="marketing" homeHref="/" />
    </div>
  );
}
