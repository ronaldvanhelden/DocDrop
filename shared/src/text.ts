/** Normalize a title for wikilink resolution: trim, lowercase, collapse whitespace. */
export function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Matches #tags: letters, numbers, _, -, / (nested tags), unicode-aware. */
export const TAG_REGEX = /(^|\s)#([\p{L}\p{N}_/-]+)/gu;

export function extractTags(content: string): string[] {
  const tags = new Set<string>();
  for (const match of content.matchAll(TAG_REGEX)) {
    tags.add(match[2].toLowerCase());
  }
  return [...tags].sort();
}
