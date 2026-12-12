import { permanentRedirect } from "next/navigation";

export default function SpeakingRedirectPage() {
  permanentRedirect("/guide");
}
