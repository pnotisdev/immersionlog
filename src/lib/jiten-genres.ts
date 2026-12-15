/** Jiten's numeric genres (jiten_decks.genres). The API only sends ids; these are the site's labels. */
export const JITEN_GENRES: Record<number, string> = {
  1: "Action",
  2: "Adventure",
  3: "Comedy",
  4: "Drama",
  5: "Ecchi",
  6: "Fantasy",
  7: "Horror",
  8: "Mecha",
  9: "Music",
  10: "Mystery",
  11: "Psychological",
  12: "Romance",
  13: "Sci-Fi",
  14: "Slice of Life",
  15: "Sports",
  16: "Supernatural",
  17: "Thriller",
  18: "Adult Only",
};

/** Erotica (Rance, Muramasa, the Viper series). */
export const JITEN_ADULT_GENRE = 18;

const BY_NAME = new Map(Object.entries(JITEN_GENRES).map(([id, name]) => [name.toLowerCase(), Number(id)]));
export const jitenGenreId = (name: string): number | null => BY_NAME.get(name.trim().toLowerCase()) ?? null;
