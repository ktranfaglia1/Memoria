/**
 * What someone typed in Search, taken apart. Every word has to match, each
 * in any way it can: "thalia december 2024" is Thalia's photos of that month.
 */
const MAX_TERMS = 5;
export const MAX_SEARCH = 80;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

export interface SearchTerm {
  /** In a file's name, or a person's, an album's or a comment's words. */
  text: string;
  /** 1–12, for a month's name or its usual short form. */
  month?: number;
  year?: number;
  kind?: "video" | "photo";
  favorite?: boolean;
}

/** What to look for, tidied; undefined when there's nothing to. */
export function parseSearch(value: string | null): string | undefined {
  return value?.trim().replace(/\s+/g, " ").slice(0, MAX_SEARCH) || undefined;
}

export function searchTerms(search: string): SearchTerm[] {
  return search
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, MAX_TERMS)
    .map((text) => {
      const term: SearchTerm = { text };
      const month =
        text.length >= 3
          ? MONTHS.findIndex(
              (name) => name === text || name.slice(0, 3) === text,
            )
          : -1;
      // "Sept" is the one month people shorten to four letters.
      if (month >= 0) term.month = month + 1;
      else if (text === "sept") term.month = 9;
      if (/^(1[89]|2\d)\d\d$/.test(text)) term.year = Number(text);
      if (/^videos?$/.test(text)) term.kind = "video";
      if (/^(photo|picture)s?$/.test(text)) term.kind = "photo";
      if (/^favou?rites?$/.test(text)) term.favorite = true;
      return term;
    });
}
