import { permanentRedirect } from "next/navigation";

export default function GuideImmersionRedirect() {
  permanentRedirect("/guide#tools");
}
