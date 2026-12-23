/** Compares the name a visitor typed with the name on their photo ID. */

export type IdCheck = "none" | "match" | "mismatch" | "unreadable" | "verified" | "rejected";

/** "Zoë O'Brien-Smith" becomes ["ZOE", "OBRIEN", "SMITH"]. */
export function nameParts(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`.]/g, "")
    .toUpperCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
}

/** Number of single-letter edits between two words. */
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

/** Longer words may be one letter off, for typos and camera misreads. Short ones must be exact. */
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= 1);

/**
 * True when the visitor's first and last names both appear among the words on
 * the ID. Middle names, name order and accents don't matter.
 */
export function nameAppearsIn(typed: string, idWords: string[]): boolean {
  const parts = nameParts(typed);
  if (parts.length < 2) return false; // one name is too little to compare
  const left = [...idWords];
  return [parts[0]!, parts[parts.length - 1]!].every((p) => {
    const i = left.findIndex((w) => sameWord(p, w));
    if (i < 0) return false;
    left.splice(i, 1); // "John John" needs two words on the ID
    return true;
  });
}

/** What was read from an ID. Only names are kept, never licence numbers or birth dates. */
export interface IdReading {
  /** Exact name from a driver's licence barcode, if one was scanned. */
  barcodeName: string | null;
  /** Words seen in the photo of the ID. */
  words: string[];
}

/**
 * A barcode gives the exact name, so it can say "mismatch". Reading a photo is
 * less certain, so it only ever says "match" or "unreadable", and reception looks.
 */
export function compareId(typed: string, id: IdReading | null): { check: IdCheck; name: string } {
  if (!id) return { check: "unreadable", name: "" };
  if (id.barcodeName) {
    return { check: nameAppearsIn(typed, nameParts(id.barcodeName)) ? "match" : "mismatch", name: id.barcodeName };
  }
  return { check: nameAppearsIn(typed, id.words) ? "match" : "unreadable", name: "" };
}

/** Pulls just the name out of the barcode on the back of a Canadian or US driver's licence. */
export function licenceName(barcode: string): string | null {
  if (!/ANSI |AAMVA/.test(barcode)) return null;
  const field = (code: string) => {
    // The first field follows its "DL"/"ID" section marker on the same line.
    const m = barcode.match(new RegExp(`(?:^|[\\n\\r\\x1e]|DL|ID)${code}([^\\n\\r\\x1e]*)`));
    const v = m?.[1]?.trim() ?? "";
    return /^(NONE|UNAVL?)$/i.test(v) ? "" : v;
  };
  const tidy = (s: string) => s.replace(/[,$@]+/g, " ").replace(/\s+/g, " ").trim();
  const last = field("DCS") || field("DAB");
  const first = field("DAC") || field("DCT");
  if (last && first) return tidy(`${first} ${field("DAD")} ${last}`);
  const [l, ...rest] = field("DAA").split(/[,$@]/);
  return l && rest.length ? tidy(`${rest.join(" ")} ${l}`) : null;
}
