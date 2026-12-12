import { permanentRedirect } from "next/navigation";

export default function IntermediateRedirectPage() {
  permanentRedirect("/guide");
}
