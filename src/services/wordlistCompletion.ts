import {
  detectDirection,
  loadBuiltinDictionary,
  searchDictionary,
  type DictionaryEntry,
} from './dictionary'
import { parseWordList, type WordEntry } from './wordlist'

/**
 * A parsed word list where lines that only contain a term have been completed
 * from the built-in dictionary.
 *
 * The dictionary is deliberately exact-match only: it never guesses a
 * definition for a word it does not know. A line that still has no definition
 * is returned in `skipped`, so the import screen can ask the user to fill it
 * in instead of silently creating a useless card.
 */
export interface CompletedWordList {
  entries: WordEntry[]
  /** Lines that still have no definition. */
  skipped: string[]
  /** Duplicate entries ignored while merging the dictionary results. */
  duplicates: number
  /** Entries whose definition came from the built-in dictionary. */
  autoFilled: number
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** A line like `apple -` lost its empty translation; recover the term. */
function termOfLine(line: string): string {
  return line
    .trim()
    .replace(/\s*[-–—,，:：\t]\s*$/, '')
    .trim()
}

/** Split a definition into senses, matching the dictionary's own rules. */
function senses(definition: string): string[] {
  return definition
    .split(/[；;，,、/／]/)
    .map(normalize)
    .filter(Boolean)
}

/**
 * Find an exact dictionary hit for a term.
 *
 * `searchDictionary` also returns prefix and substring matches, which are
 * useful in the lookup panel but too loose for automatically filling in a
 * definition. Only an exact term (English query) or an exact sense (Chinese
 * query) is accepted here.
 */
function exactMatch(
  entries: readonly DictionaryEntry[],
  query: string,
): WordEntry | null {
  const direction = detectDirection(query)
  const normalized = normalize(query)
  const hit = searchDictionary(entries, query).hits[0]
  if (!hit) return null

  const matched =
    direction === 'en-zh'
      ? normalize(hit.term) === normalized
      : normalize(hit.definition) === normalized ||
        senses(hit.definition).includes(normalized)

  return matched ? { term: hit.term, definition: hit.definition } : null
}

function entryKey(entry: WordEntry): string {
  return `${entry.term.trim().toLowerCase()}\u0000${entry.definition.trim()}`
}

/**
 * Parse a pasted list and fill in missing translations from the built-in
 * dictionary.
 *
 * A line with a recognised separator (`apple - 苹果`) is used as written. A
 * line without one (`apple`) is treated as a term and looked up. The lookup is
 * local, offline and exact-match only; anything it cannot resolve stays in
 * `skipped`.
 */
export async function completeWordList(text: string): Promise<CompletedWordList> {
  const parsed = parseWordList(text)
  const termLines = parsed.skipped.map(termOfLine).filter(Boolean)

  if (termLines.length === 0) {
    return {
      entries: parsed.entries,
      skipped: parsed.skipped,
      duplicates: parsed.duplicates,
      autoFilled: 0,
    }
  }

  const dictionary = await loadBuiltinDictionary()
  const entries = [...parsed.entries]
  const seen = new Set(entries.map(entryKey))
  const skipped: string[] = []
  let duplicates = parsed.duplicates
  let autoFilled = 0

  for (const term of termLines) {
    const hit = exactMatch(dictionary, term)
    if (!hit) {
      skipped.push(term)
      continue
    }

    const key = entryKey(hit)
    if (seen.has(key)) {
      duplicates += 1
      continue
    }

    seen.add(key)
    entries.push(hit)
    autoFilled += 1
  }

  return { entries, skipped, duplicates, autoFilled }
}
