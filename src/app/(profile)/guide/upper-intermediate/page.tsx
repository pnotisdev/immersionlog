import { permanentRedirect } from "next/navigation";

export default function UpperIntermediateRedirectPage() {
  permanentRedirect("/guide");
}
