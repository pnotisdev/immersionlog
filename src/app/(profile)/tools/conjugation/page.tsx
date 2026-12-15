import type { Metadata } from "next";
import Link from "next/link";
import { FORMS, WORDS } from "@/lib/conjugation";
import { absoluteUrl, breadcrumbs, JsonLd } from "@/lib/seo";
import { MoreTools } from "@/components/tools/more-tools";
import { ConjugationDrill } from "@/components/tools/conjugation-drill";

const PATH = "/tools/conjugation";
const title = "Japanese Conjugation Practice: Te-Form, Past & Negative Drill";
const heading = "Japanese verb & adjective conjugation practice";
const description =
  "Free Japanese verb and adjective conjugation drill: te-form, negative, past, polite, potential, passive, causative, conditionals, volitional and imperative. Type in romaji or kana and see why when you miss.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: PATH },
  openGraph: { title: `${title} · immersionlog`, description, url: PATH },
};

const FAQ = [
  {
    q: "Do I need a Japanese keyboard?",
    a: "No. Type in romaji and it turns into hiragana as you go: tabemashita becomes たべました. A Japanese input method works too, and answers in kanji or kana are both accepted.",
  },
  {
    q: "Which answers count as right?",
    a: "The textbook form, plus the everyday alternatives: 食べないです as well as 食べません, じゃない as well as ではない, the short causative passive (飲まされる), and the contracted ている (食べてる).",
  },
  {
    q: "What's the difference between godan and ichidan verbs?",
    a: "Ichidan verbs drop る and add an ending (食べる → 食べない). Godan verbs change their last kana to another row of the kana chart (書く → 書かない, 書きます). Some godan verbs end in る and look like ichidan verbs, such as 帰る and 入る; the drill includes them for that reason.",
  },
  {
    q: "How much conjugation practice do I need?",
    a: "Enough that the common forms (negative, past, polite, て-form) come without thinking about the rules. After that, reading and listening do the rest: you'll see each form thousands of times in real Japanese.",
  },
];

export default function ConjugationPage() {
  return (
    <div className="mx-auto grid max-w-3xl gap-10">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: title,
            url: absoluteUrl(PATH),
            applicationCategory: "EducationalApplication",
            operatingSystem: "Any",
            inLanguage: ["en", "ja"],
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            description,
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
          breadcrumbs([
            { name: "immersionlog", path: "/" },
            { name: "Tools", path: "/tools" },
            { name: title, path: PATH },
          ]),
        ]}
      />
      <header>
        <h1 className="font-editorial text-3xl font-medium tracking-tight sm:text-4xl">{heading}</h1>
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
          {WORDS.length} common verbs and adjectives, {FORMS.length} forms including te-form, negative, past, potential, and passive.
          Type the conjugated form in romaji or kana and get the exact rule when you miss. No account needed. Read the{" "}
          <Link href="/grammar-guide/te-form" className="text-primary hover:underline">
            Japanese te-form guide
          </Link>{" "}
          or{" "}
          <Link href="/grammar-guide/verbs" className="text-primary hover:underline">
            verb basics lesson
          </Link>{" "}
          first if you&apos;re new to the patterns.
        </p>
      </header>

      <ConjugationDrill />

      <section className="grid gap-4 rounded-lg border border-border bg-surface p-5">
        <h2 className="font-editorial text-2xl font-medium">Japanese verb groups &amp; te-form quick reference</h2>
        <div className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-3">
          <div>
            <h3 className="font-medium text-foreground">Ichidan (ru-verbs)</h3>
            <p className="mt-1 leading-relaxed">
              Verbs ending in <code>-iru</code> / <code>-eru</code> drop <code>る</code> and attach endings directly: 食べる → 食べない, 食べて, 食べた.
            </p>
          </div>
          <div>
            <h3 className="font-medium text-foreground">Godan (u-verbs)</h3>
            <p className="mt-1 leading-relaxed">
              The final kana shifts sound row, and te-form changes by ending: <code>う/つ/る → って</code>, <code>む/ぶ/ぬ → んで</code>, <code>く → いて</code>, <code>ぐ → いで</code>, <code>す → して</code>.
            </p>
          </div>
          <div>
            <h3 className="font-medium text-foreground">Irregular exceptions</h3>
            <p className="mt-1 leading-relaxed">
              Only する (して) and 来る (きて) are irregular, plus 行く (行って) in te-form and いい (よくない) for adjectives.
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-5">
        <h2 className="font-editorial text-2xl font-medium">Frequently asked questions</h2>
        {FAQ.map((f) => (
          <div key={f.q}>
            <h3 className="font-medium">{f.q}</h3>
            <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">{f.a}</p>
          </div>
        ))}
      </section>

      <MoreTools current={PATH} />
    </div>
  );
}
