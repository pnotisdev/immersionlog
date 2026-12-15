import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { mediaItems } from "@/db/schema";
import { artForJiten } from "@/lib/guide-art";
import { A_YEAR_TO_LEARN_JAPANESE, MORG, REFOLD_ROADMAP } from "@/lib/guide";
import { finderMediaType, guideFinderItems } from "@/lib/guide-media";
import { getSession } from "@/lib/session";
import { mediaPath, titlePath } from "@/lib/title-path";
import { ChapterShell, chapterMetadata } from "@/components/guide/chapter-shell";
import { Ext, GuideSection, H3, In, List, Table } from "@/components/guide/guide-parts";
import { MediaFinder, type FinderLookupTarget, type FinderRowItem } from "@/components/guide/media-finder";

export const metadata = chapterMetadata("");

const FAQ = [
  {
    q: "What is Japanese immersion learning?",
    a: "Japanese immersion means spending the bulk of your study time watching, reading, and listening to real Japanese content — anime with Japanese subtitles, manga, graded readers, visual novels, light novels, and YouTube — supported by a pop-up dictionary like Yomitan and an Anki deck like Kaishi 1.5k.",
  },
  {
    q: "How many hours does it take to learn Japanese?",
    a: "The US Foreign Service Institute estimates roughly 2,200 classroom hours for English speakers to reach professional proficiency. Survey data for the JLPT puts N3 around 950 to 1,700 hours and N1 around 3,000 to 4,800 hours without a Chinese-character background. In calendar time, daily hours decide everything.",
  },
  {
    q: "What is the best anime for learning Japanese as a beginner?",
    a: "Slice-of-life series with everyday vocabulary and clear speech work best first, such as Shirokuma Cafe, Yotsuba&! (manga), Teasing Master Takagi-san, Kiki's Delivery Service, and Non Non Biyori. Pair them with Japanese subtitles using asbplayer or check exact Jiten.moe difficulty scores in the media finder below.",
  },
  {
    q: "Should grammar or kanji reviews count toward immersion hours?",
    a: "Keep them separate. Mixing flashcard or drill time into your immersion log makes your hours harder to interpret later. immersionlog keeps grammar and kanji SRS reviews separate from logged reading and listening hours.",
  },
  {
    q: "What is the JLPT CEFR scale?",
    a: "Starting with the December 2025 test, passing JLPT score reports include an official CEFR reference level for reading and listening: N5 is A1, N4 is A2, N3 is A2 (95 to 103) or B1 (104 to 180), N2 is B1 (90 to 111) or B2 (112 to 180), and N1 is B2 (100 to 141) or C1 (142 to 180).",
  },
];

async function loadFinderItems(): Promise<FinderRowItem[]> {
  const rawItems = guideFinderItems();
  const [session] = await Promise.all([getSession()]);
  const signedIn = Boolean(session?.user);

  const targets = rawItems.map((m): FinderLookupTarget => {
    const a = artForJiten(m.jiten);
    if (a) {
      return {
        source: "anilist",
        sourceId: String(a.id),
        mediaType: a.kind === "anime" ? "anime" : finderMediaType(m.medium),
      };
    }
    if (m.vndb) {
      return {
        source: "vndb",
        sourceId: m.vndb,
        mediaType: "visual_novel",
      };
    }
    return {
      source: "jiten",
      sourceId: String(m.jiten),
      mediaType: finderMediaType(m.medium),
    };
  });

  const anilistIds = Array.from(new Set(targets.filter((t) => t.source === "anilist").map((t) => t.sourceId)));
  const vndbIds = Array.from(new Set(targets.filter((t) => t.source === "vndb").map((t) => t.sourceId)));
  const jitenIds = Array.from(new Set(rawItems.map((m) => String(m.jiten))));

  const conds = [
    ...(anilistIds.length > 0 ? [and(eq(mediaItems.source, "anilist"), inArray(mediaItems.sourceId, anilistIds))] : []),
    ...(vndbIds.length > 0 ? [and(eq(mediaItems.source, "vndb"), inArray(mediaItems.sourceId, vndbIds))] : []),
    ...(jitenIds.length > 0
      ? [
          and(eq(mediaItems.source, "jiten"), inArray(mediaItems.sourceId, jitenIds)),
          inArray(sql`${mediaItems.metadata}->'jiten'->>'deckId'`, jitenIds),
        ]
      : []),
  ];

  const rows =
    conds.length > 0
      ? await db
          .select({
            id: mediaItems.id,
            slug: mediaItems.slug,
            title: mediaItems.title,
            metadata: mediaItems.metadata,
            source: mediaItems.source,
            sourceId: mediaItems.sourceId,
            jitenDeckId: sql<string | null>`${mediaItems.metadata}->'jiten'->>'deckId'`,
          })
          .from(mediaItems)
          .where(or(...conds))
      : [];

  const bySource = new Map<string, (typeof rows)[number]>();
  const byJiten = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    if (row.source && row.sourceId) bySource.set(`${row.source}:${row.sourceId}`, row);
    if (row.jitenDeckId) byJiten.set(row.jitenDeckId, row);
    if (row.source === "jiten" && row.sourceId) byJiten.set(row.sourceId, row);
  }

  return rawItems.map((m, i) => {
    const target = targets[i];
    const match = bySource.get(`${target.source}:${target.sourceId}`) ?? byJiten.get(String(m.jiten));
    return {
      ...m,
      internalHref: match ? (signedIn ? mediaPath(match) : titlePath(match)) : null,
      lookup: match ? null : signedIn ? target : null,
    };
  });
}

export default async function GuideOverviewPage() {
  const finderItems = await loadFinderItems();
  return (
    <ChapterShell slug="" faq={FAQ}>
      <GuideSection id="start" title="How to start Japanese immersion (week one)">
        <p>
          If you are starting from zero, keep the setup simple and start reading and listening to real Japanese within your first week.
        </p>
        <List ordered>
          <li>
            <strong>Learn hiragana and katakana for reading.</strong> Use{" "}
            <Ext href="https://www.tofugu.com/japanese/learn-hiragana/">Tofugu&apos;s mnemonics</Ext> and drill recognition with our{" "}
            <In href="/tools/kana">kana quiz</In> for a few days each. Drop romaji as soon as you can sound out kana.
          </li>
          <li>
            <strong>Start a starter Anki deck.</strong> Install <Ext href="https://apps.ankiweb.net/">Anki</Ext>, enable{" "}
            <strong>FSRS</strong> in Deck Options, keep learning steps under a day (like <code>10m</code>), and import{" "}
            <Ext href="https://github.com/donkuri/Kaishi/releases">Kaishi 1.5k</Ext> at 10 to 20 new cards a day.
          </li>
          <li>
            <strong>Skim one grammar guide.</strong> Pick one free guide like <Ext href="https://yoku.bi/">Yokubi</Ext> or{" "}
            <Ext href="https://guidetojapanese.org/learn/grammar">Tae Kim</Ext> (or our{" "}
            <In href="/grammar-guide">grammar course</In>) and read a short point or two a day to recognize patterns, not memorize rules upfront.
          </li>
          <li>
            <strong>Install a pop-up dictionary.</strong> Add <Ext href="https://yomitan.wiki/">Yomitan</Ext> with{" "}
            <Ext href="https://jitendex.org/">Jitendex</Ext> to your browser so you can hover over Japanese text and check meanings instantly.
          </li>
          <li>
            <strong>Immerse daily and mine later.</strong> Watch shows with Japanese subtitles and read easy manga or graded readers from week one. Once Kaishi finishes, start making Anki cards from words you keep meeting.
          </li>
        </List>
      </GuideSection>

      <GuideSection id="guides" title="Best Japanese learning guides from the community">
        <p>
          Dedicated community guides go much deeper into setup, pitch accent, grammar, and intermediate plateaus than a tracker needs to. Start with one of these:
        </p>
        <Table
          head={["Guide", "Best for"]}
          rows={[
            [<Ext key="tmw" href="https://learnjapanese.moe/guide/">TheMoeWay</Ext>, "Complete 30-day starter routine, immersion milestones, and media setup."],
            [<Ext key="dk" href="https://donkuri.github.io/learn-japanese/">Donkuri&apos;s guide</Ext>, "Clean Anki, FSRS, Kaishi 1.5k, and Lapis sentence-mining setup."],
            [<Ext key="yk" href="https://yoku.bi/">Yokubi</Ext>, "Modern, 63-lesson free grammar guide designed to get you reading quickly."],
            [<Ext key="tk" href="https://guidetojapanese.org/learn/grammar">Tae Kim&apos;s Guide</Ext>, "Classic free grammar reference covering both polite and casual forms."],
            [<Ext key="vn" href="https://vnclub.org/guide/">VN Club</Ext>, "Reading visual novels in Japanese, including texthooker and OCR walkthroughs."],
            [<Ext key="tf" href="https://www.tofugu.com/learn-japanese/">Tofugu</Ext>, "Hiragana/katakana mnemonics, pronunciation fundamentals, and structured beginner articles."],
            [<Ext key="morg" href={MORG}>morg.systems</Ext>, "Essays on tolerating ambiguity, narrow reading, output, and common study traps."],
            [<Ext key="rf" href={REFOLD_ROADMAP}>Refold</Ext>, "Stage-by-stage immersion roadmap applicable from beginner through fluency."],
            [<Ext key="yr" href={A_YEAR_TO_LEARN_JAPANESE}>A Year to Learn Japanese</Ext>, "Long-form writeup on study thresholds, graded ladders, and expectations."],
          ]}
        />
      </GuideSection>

      <GuideSection id="tools" title="Essential tools for Japanese immersion">
        <p>Only install what you need for the medium you are using right now.</p>
        <Table
          head={["Goal", "Recommended tools"]}
          rows={[
            [
              "Browser lookups",
              <>
                <Ext key="ym" href="https://yomitan.wiki/">Yomitan</Ext> with <Ext key="jx" href="https://jitendex.org/">Jitendex</Ext> on Chrome, Firefox, or Edge. On iOS Safari, use{" "}
                <Ext key="10" href="https://github.com/birchill/10ten-ja-reader">10ten Japanese Reader</Ext> or <strong>Yomikiri</strong>.
              </>,
            ],
            [
              "Anime & video",
              <>
                <Ext key="asb" href="https://github.com/killergerbah/asbplayer">asbplayer</Ext> for Japanese subtitles over Netflix or YouTube, with subtitle files from{" "}
                <Ext key="jm" href="https://jimaku.cc/">Jimaku</Ext>.
              </>,
            ],
            [
              "Manga",
              <>
                <Ext key="mk" href="https://github.com/kha-white/mokuro">mokuro</Ext> + <Ext key="mkr" href="https://reader.mokuro.app/">reader.mokuro.app</Ext> on desktop;{" "}
                <Ext key="mh" href="https://mihon.app/">Mihon</Ext> on Android.
              </>,
            ],
            [
              "Novels & EPUBs",
              <>
                <Ext key="tt" href="https://reader.ttsu.app/">ッツ Ebook Reader</Ext> in desktop or Android Firefox with Yomitan, or Kindle/Kobo built-in dictionaries.
              </>,
            ],
            [
              "Visual novels & games",
              <>
                <Ext key="gsm" href="https://github.com/bpwhelan/GameSentenceMiner">GameSentenceMiner (GSM)</Ext> with{" "}
                <Ext key="ag" href="https://github.com/0xDC00/agent">Agent</Ext> or{" "}
                <Ext key="lt" href="https://github.com/HIllya51/LunaTranslator">LunaTranslator</Ext>, plus immersionlog&apos;s{" "}
                <In href="/texthooker">texthooker</In>.
              </>,
            ],
            [
              "Mobile Anki",
              <>
                AnkiDroid + <Ext key="aca" href="https://github.com/KamWithK/AnkiconnectAndroid">AnkiConnectAndroid</Ext> on Android; AnkiMobile on iOS.
              </>,
            ],
          ]}
        />
      </GuideSection>

      <GuideSection id="find" title="Best anime, manga, and Japanese graded readers for learners">
        <H3>Free Japanese graded readers &amp; beginner listening</H3>
        <p>
          For your first weeks, start with <Ext href="https://tadoku.org/japanese/en/free-books-en/">Tadoku graded readers</Ext>,{" "}
          <Ext href="https://news.web.nhk/news/easy/">NHK NEWS WEB EASY</Ext> (or{" "}
          <Ext href="https://nhkeasier.com/">NHK Easier</Ext>),{" "}
          <Ext href="https://www.youtube.com/@nihongo-no-jikan">にほんごのじかん (Nihongo no Jikan)</Ext>,{" "}
          <Ext href="https://www.youtube.com/@nijapanese">Natural Japanese</Ext>, and{" "}
          <Ext href="https://nihongoconteppei.com/">Nihongo con Teppei</Ext>.
        </p>
        <H3>Anime, manga &amp; visual novels ranked by Jiten.moe difficulty</H3>
        <p>
          Once you are ready for native media, the finder below filters beginner through advanced titles scored by{" "}
          <Ext href="https://jiten.moe/">Jiten.moe</Ext> difficulty (0 to 5) and character count, or browse the full{" "}
          <In href="/titles">Japanese titles catalog</In>. Every visual novel listed has an official all-ages or teen-rated Japanese edition verified on VNDB.
        </p>
        <MediaFinder items={finderItems} />
      </GuideSection>

      <GuideSection id="realistic-goals" title="How many hours does Japanese take? Goal sizing">
        <p>
          Set goals around hours logged or characters read rather than vague fluency targets. Read our{" "}
          <In href="/guide/how-many-hours">full breakdown on how many hours it takes to learn Japanese</In> or benchmark your pace with the{" "}
          <In href="/tools/reading-speed">Japanese reading speed test</In>. Here is what steady daily paces add up to:
        </p>
        <Table
          head={["Horizon", "30 min/day", "1 hr/day", "2 hrs/day"]}
          rows={[
            ["Weekly", "3.5 hrs (7 to 10 anime eps)", "7 hrs (~1 manga vol)", "14 hrs (2 to 3 manga vols)"],
            ["Monthly", "15 hrs (~100k chars)", "30 hrs (1 short novel or ~250k chars)", "60 hrs (2 novels or ~600k chars)"],
            ["Quarter (90 days)", "45 hrs", "90 hrs (~750k chars)", "180 hrs (1 medium VN or ~1.8M chars)"],
            ["1 year", "180 hrs (easy manga + podcasts)", "365 hrs (JP-subbed anime + first novel)", "730 hrs (novels, dramas, solid intermediate)"],
          ]}
        />
        <H3>Typical lengths</H3>
        <List>
          <li>
            <strong>24-minute anime episode:</strong> roughly 3,000 to 5,000 spoken characters.
          </li>
          <li>
            <strong>Manga volume:</strong> roughly 8,000 to 15,000 characters.
          </li>
          <li>
            <strong>Light novel or short paperback:</strong> roughly 90,000 to 130,000 characters.
          </li>
          <li>
            <strong>Medium visual novel:</strong> roughly 400,000 to 700,000 characters.
          </li>
        </List>
        <p>
          For reference, classroom survey data puts JLPT N3 (A2/B1) around 950 to 1,700 hours and N1 (B2/C1) around 3,000 to 4,800 hours without prior kanji knowledge. You can turn any of these into a tracked target on{" "}
          <In href="/goals">Goals</In>.
        </p>
      </GuideSection>

      <GuideSection id="how-it-fits" title="Tracking immersion hours &amp; reading speed">
        <p>
          Log reading, watching, and listening sessions manually or with the timer, browser extension, or texthooker. Grammar and kanji SRS reviews live in their own section and never inflate your immersion hours.
        </p>
        <p>
          All of your history can be downloaded anytime from <In href="/settings#data">Settings</In> as portable JSON or CSV, and restored back into an account whenever needed.
        </p>
      </GuideSection>
    </ChapterShell>
  );
}
