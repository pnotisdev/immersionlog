import "server-only";
import { cache } from "react";
import { getSession } from "@/lib/session";
import { createTranslator, localeOf } from "./index";
import { ja } from "./ja";

const translators = { en: createTranslator("en"), ja: createTranslator("ja", ja) };

/**
 * `t` in the signed-in member's language; English for everyone else. Reads the session, so
 * it must stay out of the static pages (the landing page), which are the same for everyone.
 */
export const getT = cache(async () => translators[localeOf((await getSession())?.user)]);
