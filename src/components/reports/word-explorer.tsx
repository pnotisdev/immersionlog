"use client";
import { useState } from "react";
import { toast } from "sonner";
import { saveWordLists } from "@/actions/vocabulary";
import { useT } from "@/lib/i18n/client";
import { AnkiConnectError, ANKI_PREFS_KEY, type AnkiPrefs } from "@/lib/ankiconnect";
import { ANKI_FIELDS_KEY, fetchAnkiNotes, noteTypes, wordsFromNotes, type AnkiNote, type FieldChoice, type NoteType } from "@/lib/anki-words";
import { parseWordList } from "@/lib/vocabulary";
import { Panel } from "@/components/layout/panel";
import { Button } from "@/components/ui/button";
import { ankiErrorText } from "@/components/anki/anki-error";

type Word = { word: string; count: number; titles: number; first: string; last: string };
export function WordExplorer({ lists, words }: { lists: { known: string[]; studying: string[] }; words: Word[] }) {
  const t = useT();
  const [query, search] = useState("");
  const [limit, show] = useState(50);
  const [known, setKnown] = useState(lists.known.join("\n"));
  const [studying, setStudying] = useState(lists.studying.join("\n"));
  // What was last saved, so the button can say the lists are saved until they change again.
  const [saved, setSaved] = useState({ known: lists.known.join("\n"), studying: lists.studying.join("\n") });
  const unchanged = known === saved.known && studying === saved.studying;
  const [busy, setBusy] = useState<"" | "import" | "save">("");
  // An Anki import: the notes read, their note types, each one's word field, and the
  // drafts as they were before, so picking another field redoes the import.
  const [anki, setAnki] = useState<{ notes: AnkiNote[]; types: NoteType[]; base: { known: string; studying: string } } | null>(null);
  const [choice, setChoice] = useState<FieldChoice>({});
  const matches = words.filter((w) => w.word.includes(query.normalize("NFKC").trim()));
  const confirmed = new Set(parseWordList(known));
  const targets = new Set(parseWordList(studying));
  function readJson<T>(key: string): T {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}") as T;
    } catch {
      return {} as T;
    }
  }
  /** Fills the drafts from the notes; returns how many words each list gained. */
  function applyAnki(notes: AnkiNote[], fields: FieldChoice, base: { known: string; studying: string }) {
    const words = wordsFromNotes(notes, fields);
    const before = new Set(parseWordList(base.known));
    const nextKnown = new Set([...before, ...words.known]);
    // Studying words that have matured in Anki move to Known.
    const kept = parseWordList(base.studying).filter((w) => !nextKnown.has(w));
    const keptSet = new Set(kept);
    const added = words.studying.filter((w) => !nextKnown.has(w) && !keptSet.has(w));
    setKnown([...nextKnown].join("\n"));
    setStudying([...kept, ...added].join("\n"));
    return { known: nextKnown.size - before.size, studying: added.length };
  }
  async function importAnki() {
    setBusy("import");
    try {
      const prefs = readJson<Partial<AnkiPrefs>>(ANKI_PREFS_KEY);
      const notes = await fetchAnkiNotes({ url: prefs.url, apiKey: prefs.apiKey, deck: prefs.deck });
      if (!notes.length) {
        toast.error(t("Anki has no reviewed cards in this deck yet."));
        return;
      }
      const saved = readJson<FieldChoice>(ANKI_FIELDS_KEY);
      const types = noteTypes(notes, saved);
      const fields = Object.fromEntries(types.map((nt) => [nt.model, nt.field]));
      localStorage.setItem(ANKI_FIELDS_KEY, JSON.stringify({ ...saved, ...fields }));
      const base = anki?.base ?? { known, studying };
      setAnki({ notes, types, base });
      setChoice(fields);
      const added = applyAnki(notes, fields, base);
      if (added.known || added.studying) toast.success(t("Added {known} Known and {studying} Studying words. Review them before saving.", added));
      else toast.message(t("No new words. Check the word field for each note type."));
    } catch (err) {
      toast.error(err instanceof AnkiConnectError ? ankiErrorText(err, t) : t("Couldn't read your Anki notes. Check AnkiConnect and your deck."));
    } finally {
      setBusy("");
    }
  }
  function pickField(model: string, field: string) {
    if (!anki) return;
    const fields = { ...choice, [model]: field };
    setChoice(fields);
    localStorage.setItem(ANKI_FIELDS_KEY, JSON.stringify({ ...readJson<FieldChoice>(ANKI_FIELDS_KEY), [model]: field }));
    applyAnki(anki.notes, fields, anki.base);
  }
  async function save() {
    setBusy("save");
    try {
      if (!(await saveWordLists(known, studying))) throw new Error();
      const next = { known: [...confirmed].join("\n"), studying: [...targets].filter((w) => !confirmed.has(w)).join("\n") };
      setKnown(next.known);
      setStudying(next.studying);
      setSaved(next);
      setAnki(null);
      toast.success(t("Saved"));
    } catch {
      toast.error(t("Use Japanese words and stay under 200,000 characters."));
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <Panel
        title={t("My vocabulary")}
        description={t(
          "Use Japanese word forms separated by spaces or new lines. Known words take precedence. Only saved lists affect recommendations.",
        )}
        bodyClassName="grid gap-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            {t("Known")} · {confirmed.size}
            <textarea
              value={known}
              onChange={(e) => setKnown(e.target.value)}
              className="mt-1 block h-32 w-full rounded border bg-background p-3"
              placeholder="日本語　映画　時間"
            />
          </label>
          <label className="text-sm">
            {t("Studying")} · {targets.size}
            <textarea
              value={studying}
              onChange={(e) => setStudying(e.target.value)}
              className="mt-1 block h-32 w-full rounded border bg-background p-3"
              placeholder="懐かしい　記憶"
            />
          </label>
        </div>
        {anki && (
          <div className="grid gap-2 text-sm">
            <p className="text-muted-foreground">{t("Word field for each note type")}</p>
            {anki.types.map((nt) => (
              <label key={nt.model} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {nt.model} <span className="text-muted-foreground">· {t("{n} note|{n} notes", { n: nt.notes })}</span>
                </span>
                <select
                  value={choice[nt.model] ?? ""}
                  disabled={!!busy}
                  onChange={(e) => pickField(nt.model, e.target.value)}
                  className="max-w-full rounded border bg-background p-2"
                >
                  <option value="">{t("anki::Skip")}</option>
                  {nt.fields.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" disabled={!!busy} onClick={importAnki}>
            {busy === "import" ? t("Importing…") : t("Import from Anki")}
          </Button>
          <Button className="ml-auto" disabled={!!busy || unchanged} onClick={save}>
            {busy === "save" ? t("Saving…") : unchanged ? t("Saved") : t("Save lists")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            "Import adds words from your Anki notes to the drafts: mature cards (21+ days) to Known, other reviewed cards to Studying. New and suspended cards are left out. Only the word lists are sent when you save.",
          )}
        </p>
      </Panel>
      <Panel
        title={t("Encounter history")}
        description={t(
          "Words in dictionary form from captioned playback and session transcripts. Repeated encounters do not mark a word as known.",
        )}
      >
        <input
          type="search"
          aria-label={t("Search words")}
          placeholder={t("Search words")}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            show(50);
          }}
          className="mb-3 w-full rounded border bg-background p-2"
        />
        <div className="overflow-auto">
          <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                {["Word", "Encounters", "Titles", "First seen", "Last seen", "My vocabulary"].map((h) => (
                  <th key={h} className="py-2 pr-4 text-xs font-medium">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matches.slice(0, limit).map((w) => (
                <tr key={w.word} className="border-t">
                  <td className="py-2 pr-4">{w.word}</td>
                  <td>{w.count}</td>
                  <td>{w.titles}</td>
                  <td className="pr-4">{w.first}</td>
                  <td className="pr-4">{w.last}</td>
                  <td>
                    {confirmed.has(w.word) ? (
                      t("Known")
                    ) : targets.has(w.word) ? (
                      t("Studying")
                    ) : (
                      <button type="button" className="text-primary hover:underline" onClick={() => setStudying((v) => v + "\n" + w.word)}>
                        + {t("Studying")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!matches.length && <p className="py-4 text-sm text-muted-foreground">{t("No matching encounters yet.")}</p>}
        {matches.length > limit && (
          <Button variant="outline" onClick={() => show(limit + 50)}>
            {t("Show more")}
          </Button>
        )}
      </Panel>
    </>
  );
}
