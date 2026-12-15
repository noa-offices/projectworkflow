function pictureIdentity(reference: string | null | undefined): string | undefined {
  return reference?.trim().split(/[?#]/, 1)[0] || undefined;
}

/** The first pictured entry in display order supplies the cover. */
export function groupPictures<T>(
  entries: readonly T[],
  pictureRef: (entry: T) => string | null | undefined,
) {
  const pictures = new Map<string, T>();
  for (const entry of entries) {
    const key = pictureIdentity(pictureRef(entry));
    if (key && !pictures.has(key)) pictures.set(key, entry);
  }
  const distinct = [...pictures.entries()];
  return {
    cover: distinct[0]?.[1] ?? entries[0],
    extras: distinct.slice(1, 4).map(([key, entry]) => ({ key, entry })),
    remaining: Math.max(0, distinct.length - 4),
  };
}

function sharedLeadingWords(words: string[], sibling: string[]): number {
  let count = 0;
  while (count < words.length && count < sibling.length && words[count] === sibling[count]) count++;
  return count;
}

/** Start each text where the closest distinct sibling diverges. */
export function configurationTextDifferences(values: readonly string[]) {
  const texts = values.map((value) => value.replace(/\s+/g, " ").trim());
  const distinct = [...new Set(texts)].filter(Boolean).sort()
    .map((text) => ({ text, words: text.split(" ") }));
  // In sorted order, a closest match for any shared prefix is an immediate neighbor.
  const differences = new Map(distinct.map(({ text, words }, index) => {
    const prefix = Math.max(
      sharedLeadingWords(words, distinct[index - 1]?.words ?? []),
      sharedLeadingWords(words, distinct[index + 1]?.words ?? []),
    );
    return [text, words.slice(prefix).join(" ")];
  }));
  return texts.map((text) => ({ text, difference: differences.get(text) ?? "" }));
}

/** An extra line is useful only when it adds a distinct, shorter version of the displayed name. */
export function pickerNameDifferences(names: readonly string[]): string[] {
  const lines = configurationTextDifferences(names)
    .map(({ text, difference }) => difference === text ? "" : difference);
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return lines.map((line) => counts.get(line) === 1 ? line : "");
}
