/**
 * Japanese with its reading set above it. Sizing and colour of the reading live in
 * globals.css (`ruby`, `rt`), so every use looks the same.
 */
export function Furigana({ children, reading }: { children: string; reading: string }) {
  return (
    <ruby lang="ja">
      {children}
      <rt>{reading}</rt>
    </ruby>
  );
}
