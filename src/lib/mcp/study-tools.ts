/** Reference tools for the MCP server: the site's grammar decks, jōyō kanji and learning guide, with what this user has studied of each. Read-only. */
import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DECKS, deckPath, getPoint, pointPath } from "@/lib/grammar/decks";
import { stageLabel } from "@/lib/grammar/srs";
import { getGrammarProgress, weakRows } from "@/lib/grammar-queries";
import { LESSONS, lessonPath } from "@/lib/grammar-guide";
import { GUIDE_CHAPTERS, guidePath } from "@/lib/guide";
import { guideFinderItems } from "@/lib/guide-media";
import { getKanji } from "@/lib/kanji";
import { getKanjiProgress } from "@/lib/kanji-queries";
import type { McpPrincipal } from "@/lib/oauth";
import { compactTitle } from "@/lib/sources/jiten-deck";
import { TOOLS } from "@/lib/tools";
import { JLPT_LEVELS } from "./learner";
import { failure, READ_ONLY, titleResult } from "./shared";
import { site } from "./titles";

const plain = (s: string) => s.replace(/[{}]/g, "");

export function registerStudyTools(server: McpServer, user: McpPrincipal["user"]) {
  server.registerTool(
    "search_grammar",
    {
      title: "Grammar reference",
      description: "Look up N5–N1 grammar points: meaning, structure, explanation, example sentences, and whether the user has learned each one. Also lists what they haven't learned yet, or the points they keep getting wrong.",
      inputSchema: {
        query: z.string().trim().min(1).max(80).optional().describe('Japanese pattern or English meaning: "てください", "because".'),
        jlpt: z.enum(JLPT_LEVELS).optional(),
        status: z.enum(["learned", "not_learned", "weak"]).optional(),
        limit: z.number().int().min(1).max(30).optional().describe("Default 8. Over 5 results leaves out the explanations."),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const progress = await getGrammarProgress(user.id);
      const byId = new Map(progress.map((p) => [p.pointId, p]));
      const weak = weakRows(progress).map((r) => r.pointId);
      const q = a.query ? compactTitle(a.query) : null;
      const words = a.query?.toLowerCase();
      let points = DECKS.filter((d) => !a.jlpt || d.level === a.jlpt).flatMap((d) => d.points.map((p) => ({ p, level: d.level })));
      if (a.status === "weak") points = weak.flatMap((id) => points.find(({ p }) => p.id === id) ?? []);
      else if (a.status) points = points.filter(({ p }) => byId.has(p.id) === (a.status === "learned"));
      if (q && words) {
        const strength = (p: (typeof points)[number]["p"]) => {
          const title = compactTitle(p.title);
          if (title === q) return 4;
          if (title.includes(q)) return 3;
          return new RegExp(`\\b${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(p.meaning.toLowerCase()) ? 2 : p.structure.toLowerCase().includes(words) ? 1 : 0;
        };
        points = points.map((x) => ({ ...x, s: strength(x.p) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s);
      }
      if (!points.length) return failure(a.status === "weak" && !weak.length ? "The user has no grammar points they keep getting wrong." : "No grammar point matches.");
      const shown = points.slice(0, a.limit ?? 8);
      return titleResult({
        matching: points.length,
        points: shown.map(({ p, level }) => {
          const mine = byId.get(p.id);
          return {
            pattern: p.title,
            jlpt: level,
            meaning: p.meaning,
            structure: p.structure,
            register: p.register,
            explanation: shown.length <= 5 ? p.explanation.trim() : null,
            examples: p.sentences.slice(0, shown.length <= 5 ? 3 : 1).map((s) => ({ japanese: plain(s.japanese), reading: plain(s.reading), english: s.english })),
            related: p.related.flatMap((id) => getPoint(id)?.title ?? []),
            user: mine ? { stage: stageLabel(mine.stage), right: mine.timesCorrect, wrong: mine.timesWrong } : "not learned here",
            url: site(pointPath(p)),
          };
        }),
      });
    },
  );

  server.registerTool(
    "lookup_kanji",
    {
      title: "Kanji lookup",
      description: "Meanings, readings, school grade and old JLPT level for the kanji in a word, sentence or title, and which of them the user has studied on immersionlog.",
      inputSchema: { text: z.string().trim().min(1).max(300).describe("Any Japanese text; the kanji are picked out.") },
      annotations: READ_ONLY,
    },
    async ({ text }) => {
      const chars = [...new Set(text.match(/\p{Script=Han}/gu) ?? [])].filter((c) => c !== "々").slice(0, 60);
      if (!chars.length) return failure("No kanji in that text.");
      const studied = new Map((await getKanjiProgress(user.id)).map((k) => [k.kanji, k]));
      return titleResult({
        studied: `${chars.filter((c) => studied.has(c)).length} of ${chars.length}`,
        kanji: chars.map((c) => {
          const k = getKanji(c);
          const mine = studied.get(c);
          return { kanji: c, ...(k ? { meanings: k.m, on: k.on, kun: k.kun, strokes: k.s, grade: k.g === 8 ? "secondary" : k.g, old_jlpt: k.n ? `N${k.n}` : null } : { note: "Not a jōyō kanji" }), user: mine ? `studied, ${stageLabel(mine.stage)}` : "not studied here" };
        }),
      });
    },
  );

  server.registerTool(
    "get_learning_guide",
    {
      title: "Learning guide and hand-picked starters",
      description: "immersionlog's guide: hand-picked titles per level with a note on what makes each easy or hard, plus its chapters, grammar course and practice tools. Good for beginners and for general questions about how to learn through immersion.",
      inputSchema: {
        level: z.enum(["Beginner", "Intermediate", "Upper intermediate", "Advanced"]).optional(),
        medium: z.enum(["Anime", "Film", "Drama", "Manga", "Book", "Visual novel", "Game"]).optional(),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      titleResult({
        hand_picked: guideFinderItems()
          .filter((g) => (!a.level || g.level === a.level) && (!a.medium || g.medium === a.medium))
          .slice(0, 60)
          .map((g) => ({ key: `deck:${g.jiten}`, title: g.en, title_native: g.ja, medium: g.medium, level: g.level, difficulty: g.difficulty, characters: g.chars, note: g.note })),
        chapters: GUIDE_CHAPTERS.map((c) => ({ title: c.title, about: c.description, url: site(guidePath(c.slug)) })),
        grammar_course: { lessons: LESSONS.length, start: site(lessonPath(LESSONS[0])), decks: DECKS.map((d) => ({ jlpt: d.level, points: d.points.length, url: site(deckPath(d)) })) },
        practice_tools: TOOLS.map((t) => ({ title: t.title, about: t.description, url: site(t.href) })),
        rules_of_thumb: { reading_speed_chars_per_hour: { starting_out: 5000, comfortable: 10000, fluent: 20000 }, speech_mora_per_min: { relaxed: "under 300", natural: "300–360", fast: "over 360" } },
      }),
  );
}
