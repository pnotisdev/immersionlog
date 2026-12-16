import { core } from "./core";
import { discover } from "./discover";
import { library } from "./library";
import { messages } from "./messages";
import { reports } from "./reports";
import { settings } from "./settings";
import { social } from "./social";
import { study } from "./study";

/** Every Japanese phrase. Style and word list: ./core.ts. */
export const ja: Record<string, string> = { ...core, ...reports, ...library, ...discover, ...social, ...study, ...settings, ...messages };
