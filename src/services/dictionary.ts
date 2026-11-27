import { BUILTIN_LISTS } from './builtinLists'
import { parseWordList, type WordEntry } from './wordlist'

/**
 * A bilingual lookup that only answers from pairs that are already stored in
 * the built-in word lists.
 *
 * This is deliberately **not** a general translator: no model, no network and
 * no generated definitions. If a word is not in one of the lists, the lookup
 * returns nothing instead of guessing.
 */

export type LookupDirection = 'en-zh' | 'zh-en'

/** One term/definition pair, tagged with the built-in lists it came from. */
export interface DictionaryEntry extends WordEntry {
  /** Short names, e.g. `['四级', '六级']`. */
  sources: string[]
}

export interface DictionaryHit extends DictionaryEntry {
  /** Which side of the pair matched the query. */
  direction: LookupDirection
}

export interface DictionarySearch {
  direction: LookupDirection
  hits: DictionaryHit[]
  /** How many pairs matched, before the display limit. */
  total: number
}

/** Chinese characters in the CJK unified ideographs blocks. */
const CJK = /[\u3400-\u9fff]/

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function entryKey(entry: WordEntry): string {
  return `${entry.term.toLowerCase()}\u0000${entry.definition}`
}

/**
 * Merge several lists into one index, removing identical pairs. The same
 * pair may be in both CET-4 and CET-6; it should appear once, with both
 * source badges.
 */
export function buildDictionaryIndex(
  lists: Array<{ source: string; entries: WordEntry[] }>,
): DictionaryEntry[] {
  const merged = new Map<string, DictionaryEntry>()

  for (const list of lists) {
    for (const entry of list.entries) {
      const key = entryKey(entry)
      const existing = merged.get(key)
      if (existing) {
        if (!existing.sources.includes(list.source)) {
          existing.sources.push(list.source)
        }
        continue
      }
      merged.set(key, {
        term: entry.term,
        definition: entry.definition,
        sources: [list.source],
      })
    }
  }

  return [...merged.values()]
}

/**
 * Whether the query should be treated as Chinese (definition → term) or
 * English (term → definition). This is enough for a bilingual dictionary:
 * the two sides use different scripts.
 */
export function detectDirection(query: string): LookupDirection {
  return CJK.test(query) ? 'zh-en' : 'en-zh'
}

function scoreTerm(term: string, query: string): number | null {
  const value = normalize(term)
  if (value === query) return 0
  if (value.startsWith(query)) return 1
  // The query starts a later word, e.g. "board" in "above board".
  if (value.includes(` ${query}`)) return 2
  if (value.includes(query)) return 3
  return null
}

/** Split a definition into individual senses, so "苹果；苹果树" can match either. */
function senses(definition: string): string[] {
  return definition
    .split(/[；;，,、/／]/)
    .map((sense) => normalize(sense))
    .filter(Boolean)
}

function scoreDefinition(definition: string, query: string): number | null {
  const value = normalize(definition)
  if (value === query) return 0
  const parts = senses(definition)
  if (parts.includes(query)) return 0
  if (parts.some((sense) => sense.startsWith(query))) return 1
  if (value.startsWith(query)) return 1
  if (parts.some((sense) => sense.includes(query))) return 2
  if (value.includes(query)) return 2
  return null
}

/**
 * Search the index. English queries match terms; Chinese queries match
 * definitions. Exact matches come first, then prefixes, then substrings.
 */
export function searchDictionary(
  entries: readonly DictionaryEntry[],
  rawQuery: string,
  limit = 30,
): DictionarySearch {
  const direction = detectDirection(rawQuery)
  const query = normalize(rawQuery)
  if (!query) return { direction, hits: [], total: 0 }

  const matches: Array<{ entry: DictionaryEntry; score: number; order: number }> = []

  entries.forEach((entry, order) => {
    const score =
      direction === 'en-zh'
        ? scoreTerm(entry.term, query)
        : scoreDefinition(entry.definition, query)
    if (score !== null) matches.push({ entry, score, order })
  })

  matches.sort((a, b) => a.score - b.score || a.order - b.order)

  return {
    direction,
    total: matches.length,
    hits: matches.slice(0, Math.max(0, limit)).map(({ entry }) => ({
      ...entry,
      sources: [...entry.sources],
      direction,
    })),
  }
}

/* ------------------------------------------------------------------ *
 * Built-in index
 * ------------------------------------------------------------------ */

let builtinIndex: Promise<DictionaryEntry[]> | null = null

/**
 * Reads the three built-in lists on demand and keeps the result in memory.
 * The underlying chunks are already lazy-loaded by `builtinLists.ts`, so a
 * user who never opens the lookup never downloads them for this feature.
 */
export function loadBuiltinDictionary(): Promise<DictionaryEntry[]> {
  if (!builtinIndex) {
    builtinIndex = Promise.all(
      BUILTIN_LISTS.map(async (list) => ({
        source: list.shortName,
        entries: parseWordList(await list.load()).entries,
      })),
    )
      .then(buildDictionaryIndex)
      .catch((error: unknown) => {
        // A failed load should not poison the cache forever.
        builtinIndex = null
        throw error
      })
  }
  return builtinIndex
}
