import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

/** Ready-made questions an MCP client can offer in its menu. Each only tells the assistant which tools to reach for. */
export function registerPrompts(server: McpServer) {
  const say = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });

  server.registerPrompt(
    "what_next",
    { title: "What should I watch or read next?", description: "Picks at your level, based on what you've finished and liked.", argsSchema: { mood: z.string().max(200).optional().describe("Anything you're in the mood for") } },
    ({ mood }) =>
      say(
        `What should I immerse in next?${mood ? ` I'm in the mood for: ${mood}.` : ""} Look at my learner profile, get recommendations${mood ? " with matching tags (check list_tags for the real names)" : ""}, and suggest three to five titles. For each, say why it suits me, how hard it is for my level and how long it would take. Mention anything I've already started or planned that fits better.`,
      ),
  );
  server.registerPrompt(
    "make_a_list",
    { title: "Make a list for me", description: "Builds a list on immersionlog, at your level.", argsSchema: { about: z.string().min(1).max(200).describe('What it should be about, e.g. "cosy manga for beginners"') } },
    ({ about }) =>
      say(
        `Make me an immersionlog list: ${about}. Check my learner profile and find fitting titles (list_tags for real tag names), skipping what I've finished or dropped unless the list is about those. Show me the eight to twelve you'd put on it with a short reason each, then create it as a private list with those reasons as notes, easiest first, and give me the link.`,
      ),
  );
  server.registerPrompt(
    "weekly_plan",
    { title: "Plan my immersion this week", description: "A week of reading and listening that fits your pace and goals.", argsSchema: { hours: z.string().max(20).optional().describe("Hours you have this week") } },
    ({ hours }) =>
      say(
        `Plan my Japanese immersion for the next seven days${hours ? `; I have about ${hours} hours` : ""}. Use my learner profile, goals and recent stats. Start from what I'm in the middle of, balance reading and listening, add at most two new titles at my level, and keep each day close to what I really manage.`,
      ),
  );
  server.registerPrompt(
    "am_i_ready",
    { title: "Am I ready for this title?", description: "Checks a title against your level and suggests stepping stones.", argsSchema: { title: z.string().min(1).max(200) } },
    ({ title }) =>
      say(`Am I ready for ${title}? Compare its details with my learner profile: difficulty, vocabulary, kanji, speech speed and length. Give a straight answer, and if it's too hard, two or three easier titles that lead up to it.`),
  );
  server.registerPrompt(
    "level_check",
    { title: "What level am I really at?", description: "What your library says about your Japanese, and how to move up." },
    () => say("What level is my Japanese, going by my library, reading speed and study? Say how sure that is and what could skew it, compare my reading with my listening, then build me a ladder towards the next level in the medium I use most."),
  );
}
