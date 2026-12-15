import { ChapterShell, chapterMetadata } from "@/components/guide/chapter-shell";
import { Ext, GuideSection, In, List, Table } from "@/components/guide/guide-parts";

export const metadata = chapterMetadata("how-many-hours");

const FAQ = [
  {
    q: "How many hours does it take to learn Japanese?",
    a: "The US Foreign Service Institute estimates 2,200 classroom hours for professional working proficiency. Real-world learner data and JLPT surveys put conversational / N3 reading around 1,000–1,700 hours and N1 mastery around 3,000–4,800 hours without prior Chinese character knowledge.",
  },
  {
    q: "Can I understand anime and manga in 1,000 hours?",
    a: "Around 1,000 hours of real immersion (plus basic grammar and ~2,000+ mined words), slice-of-life anime with Japanese subtitles and easier manga like Yotsuba&! become enjoyable with a pop-up dictionary, though dense novels and fast unscripted TV still take more volume.",
  },
  {
    q: "Is 1 hour of Japanese immersion per day enough?",
    a: "Yes. At 1 hour a day you log 365 hours in a year — enough to finish kana, a starter Anki deck, Japanese-subbed slice-of-life anime, and your first easy manga or graded readers. Consistency over years beats weekend marathons.",
  },
  {
    q: "How do I measure reading speed in Japanese?",
    a: "Divide Japanese characters read (kana and kanji, excluding punctuation) by active reading time. Beginners often start under 5,000 characters per hour; comfortable novel readers average 10,000 to 20,000 characters per hour. Try the free reading speed test to measure yours.",
  },
];

export default function HowManyHoursPage() {
  return (
    <ChapterShell slug="how-many-hours" faq={FAQ}>
      <GuideSection id="summary" title="Quick answer">
        <p>
          For an English speaker with no prior Chinese-character background, expect roughly{" "}
          <strong>1,000 to 1,700 total hours</strong> to reach comfortable intermediate comprehension (around JLPT N3–N2,
          easy manga, slice-of-life anime with Japanese subtitles) and <strong>2,200 to 4,000+ hours</strong> to read
          adult novels, newspapers, and unscripted media comfortably (FSI Category IV / JLPT N1).
        </p>
        <p>
          The US Foreign Service Institute places Japanese at <strong>2,200 class hours</strong> (88 weeks of full-time
          intensive study, typically paired with equal self-study outside class). Because individual study varies widely,
          logging real immersion hours and reading volume gives a far clearer picture than calendar months alone.
        </p>
      </GuideSection>

      <GuideSection id="jlpt-hours" title="JLPT &amp; FSI hour benchmarks">
        <p>
          Survey data compiled from JLPT preparation studies (covering learners with and without kanji backgrounds) lines
          up closely with what immersion trackers observe across real media:
        </p>
        <Table
          head={["Level", "CEFR", "Hours (no prior kanji)", "Hours (kanji background)", "Typical native media milestone"]}
          rows={[
            ["JLPT N5", "A1", "325 – 600 h", "250 – 450 h", "Tadoku level 0–1 graded readers, NHK Easy with lookups"],
            ["JLPT N4", "A2", "575 – 1,000 h", "400 – 750 h", "Yotsuba&!, Shirokuma Cafe, beginner YouTube podcasts"],
            ["JLPT N3", "A2 / B1", "950 – 1,700 h", "700 – 1,200 h", "Slice-of-life anime (JP subs), Teasing Master Takagi-san, easy VNs"],
            ["JLPT N2", "B1 / B2", "1,600 – 2,800 h", "1,150 – 1,800 h", "Light novels, Frieren, dramatic anime, general news"],
            ["JLPT N1", "B2 / C1", "3,000 – 4,800 h", "1,700 – 2,600 h", "Dense novels, classic literature, podcasts, unsubbed TV"],
          ]}
        />
        <p>
          Notice how wide each band is. Spending those hours actively reading with{" "}
          <Ext href="https://yomitan.wiki/">Yomitan</Ext> and reviewing common vocabulary moves you faster than
          passive background audio while distracted.
        </p>
      </GuideSection>

      <GuideSection id="reading-speed" title="Reading speed &amp; character volume">
        <p>
          Hours alone hide an important shift: as your vocabulary grows, each hour contains two to four times as much
          Japanese. A learner reading at 12,000 characters per hour absorbs a full light novel in ten hours instead of
          thirty.
        </p>
        <Table
          head={["Reading pace", "Characters / hour", "Time per 100k-char novel", "Feel"]}
          rows={[
            ["Starting out", "< 5,000 / h", "20+ hours", "Frequent dictionary lookups; parsing grammar consciously"],
            ["Building up", "5,000 – 10,000 / h", "10 – 20 hours", "Following plot without checking every sentence"],
            ["Comfortable", "10,000 – 20,000 / h", "5 – 10 hours", "Reading light novels and visual novels for pleasure"],
            ["Fluent", "20,000+ / h", "Under 5 hours", "Near native leisure speed on familiar genres"],
          ]}
        />
        <p>
          Measure your baseline in three minutes with the <In href="/tools/reading-speed">Japanese reading speed test</In>,
          or browse exact character counts on public <In href="/titles">Japanese titles</In> powered by Jiten.moe.
        </p>
      </GuideSection>

      <GuideSection id="daily-pace" title="Calendar time by daily pace">
        <p>
          Because Japanese rewards daily exposure, your daily average predicts your timeline more accurately than intensity
          bursts:
        </p>
        <Table
          head={["Daily immersion", "6 months", "1 year", "2 years", "Where you typically land at 1 year"]}
          rows={[
            ["30 min / day", "90 h", "182 h", "365 h", "Kana solid, Kaishi deck done, first easy manga & graded readers"],
            ["1 hr / day", "182 h", "365 h", "730 h", "JP-subbed anime routine, finishing first easy books"],
            ["2 hrs / day", "365 h", "730 h", "1,460 h", "Multi-volume manga & VNs, pushing into intermediate N3–N2 territory"],
            ["3 hrs / day", "547 h", "1,095 h", "2,190 h", "Sustained reading fluency trajectory within two years"],
          ]}
        />
      </GuideSection>

      <GuideSection id="measuring" title="Measuring hours honestly">
        <p>To keep your immersion numbers meaningful over months and years:</p>
        <List>
          <li>
            <strong>Separate flashcards from input.</strong> Keep Anki, Wanikani, and SRS grammar/kanji drills in a
            separate study lane so 500 immersion hours means 500 hours of actual Japanese media.
          </li>
          <li>
            <strong>Automate the friction away.</strong> Use the <In href="/guide#tools">browser extension</In> for
            YouTube/Netflix/Ttsu Reader, the <code>mpv</code> plugin for anime, or the{" "}
            <In href="/texthooker">texthooker</In> for visual novels.
          </li>
          <li>
            <strong>Track both time and characters.</strong> Logging hours builds daily consistency; logging characters
            reveals your reading speed climbing from 4,000 to 12,000+ chars/hour. See{" "}
            <In href="/compare">how immersionlog compares to spreadsheets and Toggl</In>.
          </li>
        </List>
      </GuideSection>
    </ChapterShell>
  );
}
