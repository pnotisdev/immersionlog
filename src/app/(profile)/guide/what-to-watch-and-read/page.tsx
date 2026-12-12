import { permanentRedirect } from "next/navigation";

export default function GuideMediaRedirect() {
  permanentRedirect("/guide#find");
}
