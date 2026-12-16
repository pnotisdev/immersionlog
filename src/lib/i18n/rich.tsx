import { Fragment, type ReactNode } from "react";

/**
 * Links and styling inside a translated sentence, so each language can place them where
 * its grammar wants: rich(t("Press <k>N</k> to track"), { k: (c) => <kbd>{c}</kbd> }).
 */
export function rich(text: string, tags: Record<string, (children: string) => ReactNode>): ReactNode {
  return text.split(/(<(\w+)>.*?<\/\2>)/g).reduce<ReactNode[]>((out, part, i) => {
    // split() also returns the inner group (the tag's name) after each match.
    if (i % 3 === 2) return out;
    const m = i % 3 === 1 ? part.match(/^<(\w+)>(.*)<\/\1>$/) : null;
    out.push(<Fragment key={i}>{m && tags[m[1]] ? tags[m[1]](m[2]) : part}</Fragment>);
    return out;
  }, []);
}
