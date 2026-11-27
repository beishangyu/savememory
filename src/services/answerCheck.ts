/**
 * Local answer checking for language cards.
 *
 * The first judging layer is deliberately offline: it normalises the two
 * strings and compares them against the reference, the reference's senses and
 * a small, explicitly maintained list of high-confidence synonyms. It never
 * calls a model.
 *
 * A string mismatch is not proof of a wrong answer. When the local layer
 * cannot establish equivalence it returns `uncertain` instead of `incorrect`,
 * so the user can self-assess or ask the optional AI layer. `incorrect` is
 * reserved for cases the local layer can be sure about, such as an answer in
 * the wrong script.
 */

export type LanguageDirection = 'en-to-zh' | 'zh-to-en'

/**
 * The local verdict. `uncertain` is a first-class outcome, not an error:
 * the two strings may still be equivalent, the local layer just cannot prove
 * it.
 */
export type LocalVerdict = 'correct' | 'partial' | 'incorrect' | 'uncertain'

export interface LanguageCheckInput {
  /** The question shown to the user. */
  prompt: string
  /** The reference answer stored on the card. */
  reference: string
  /** What the user typed. */
  userAnswer: string
}

export interface LanguageCheckResult {
  direction: LanguageDirection
  verdict: LocalVerdict
  /** The reference answer, trimmed. */
  reference: string
  /** Normalised form of the user's answer, useful for diagnostics. */
  normalizedAnswer: string
  /** Normalised form of the reference. */
  normalizedReference: string
  /** Other answers that are explicitly accepted, for display after checking. */
  accepted: string[]
  /** A short, user-facing explanation of the verdict. */
  reason: string
}

const HAN = /\p{Script=Han}/u
const LATIN = /\p{Script=Latin}/u

/**
 * Normalise the visible differences that should never decide a language
 * answer: full-width forms, typographic punctuation, case and whitespace.
 *
 * This does not remove punctuation yet — `comparisonKey` does that, because
 * the display-oriented form is easier to reason about in tests and debugging.
 */
export function normalizeLanguageAnswer(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The string used for actual comparison. Punctuation, symbols and all
 * whitespace are removed, and accents are folded (`café` → `cafe`), so
 * `Apple`, `apple.` and `ａｐｐｌｅ` are the same answer.
 */
function comparisonKey(value: string): string {
  return normalizeLanguageAnswer(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s\p{P}\p{S}]/gu, '')
}

/** Remove optional qualifiers: `苹果（水果）` → `苹果`. */
function stripParenthetical(value: string): string {
  return value
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/[【[][^】\]]*[】\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Remove a leading part-of-speech marker such as `n.` or `adj.`. */
const POS_PREFIX = /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|aux|modal)\.\s*/i

function stripPos(value: string): string {
  return value.replace(POS_PREFIX, '').trim()
}

/**
 * English answers often differ only by an article or an infinitive marker:
 * `apple` / `an apple`, `go` / `to go`.
 */
function stripEnglishAffixes(value: string): string {
  let result = value.trim()
  for (let pass = 0; pass < 3; pass += 1) {
    const next = result.replace(/^(?:a|an|the|to)\s+/i, '')
    if (next === result) break
    result = next
  }
  return result
}

/** Accept a simple plural without turning this into a stemmer. */
function singularize(value: string): string {
  if (value.length < 4) return value
  if (/[^aeiou]ies$/i.test(value)) return `${value.slice(0, -3)}y`
  if (/(?:s|x|z|ch|sh)es$/i.test(value)) return value.slice(0, -2)
  if (/[^s]s$/i.test(value)) return value.slice(0, -1)
  return value
}

/**
 * Chinese definitions often add a measure word (`一种水果`) or a trailing
 * `的` (`有能力的`). Both are meaning-preserving for a vocabulary answer.
 */
const MEASURE_PREFIX =
  /^一(?:种|个|位|名|本|辆|座|所|家|台|部|份|颗|棵|片|群|次|场|件|条|只|支|张|块|把|双|对|套|批|类|层|段|节|门|首|幅|面|头|匹|则|些)/

function stripChineseAffixes(value: string): string {
  return value.replace(MEASURE_PREFIX, '').replace(/的$/, '').trim()
}

/**
 * A reference may contain several meanings: `丢弃；放弃；抛弃`. Any one of
 * them is a valid answer, so they are matched separately.
 */
function splitSenses(value: string): string[] {
  return value
    .split(/[;；,，、/／|｜\n\r]+/)
    .map((sense) => sense.trim())
    .filter(Boolean)
}

/** All comparison keys that should be treated as the same written answer. */
function variants(value: string, direction: LanguageDirection): string[] {
  const raw = new Set<string>()
  const add = (text: string) => {
    const trimmed = text.trim()
    if (trimmed) raw.add(trimmed)
  }

  add(value)
  add(stripParenthetical(value))
  add(stripPos(value))

  for (const sense of splitSenses(value)) {
    add(sense)
    add(stripParenthetical(sense))
    add(stripPos(sense))
  }

  if (direction === 'zh-to-en') {
    for (const form of [...raw]) {
      const base = stripEnglishAffixes(form)
      add(base)
      add(singularize(base))
    }
  } else {
    for (const form of [...raw]) {
      add(stripChineseAffixes(form))
    }
  }

  return [...new Set([...raw].map(comparisonKey).filter(Boolean))]
}

/**
 * High-confidence synonyms only.
 *
 * This list is intentionally small: a wrong synonym is worse than `uncertain`,
 * because the latter asks the user instead of silently accepting a mistake.
 * New entries should be added only when the two expressions are genuinely
 * interchangeable in a vocabulary answer.
 */
const ENGLISH_SYNONYMS: Record<string, string[]> = {
  begin: ['start'],
  start: ['begin'],
  big: ['large'],
  large: ['big'],
  small: ['little'],
  little: ['small'],
  quick: ['fast'],
  fast: ['quick'],
  happy: ['glad'],
  glad: ['happy'],
  sad: ['unhappy'],
  unhappy: ['sad'],
  buy: ['purchase'],
  purchase: ['buy'],
  help: ['assist'],
  assist: ['help'],
  show: ['display'],
  display: ['show'],
  answer: ['reply'],
  reply: ['answer'],
  keep: ['maintain'],
  maintain: ['keep'],
  get: ['obtain'],
  obtain: ['get'],
  use: ['utilize'],
  utilize: ['use'],
  choose: ['select'],
  select: ['choose'],
  important: ['significant'],
  significant: ['important'],
  difficult: ['hard'],
  hard: ['difficult'],
  easy: ['simple'],
  simple: ['easy'],
  often: ['frequently'],
  frequently: ['often'],
  almost: ['nearly'],
  nearly: ['almost'],
  because: ['since'],
  since: ['because'],
  but: ['however'],
  however: ['but'],
  also: ['too'],
  too: ['also'],
  'look after': ['take care of'],
  'take care of': ['look after'],
  'give up': ['quit'],
  quit: ['give up'],
  'carry out': ['implement'],
  implement: ['carry out'],
  'find out': ['discover'],
  discover: ['find out'],
  'go on': ['continue'],
  continue: ['go on'],
}

const CHINESE_SYNONYMS: Record<string, string[]> = {
  放弃: ['抛弃', '丢弃'],
  抛弃: ['放弃', '丢弃'],
  丢弃: ['放弃', '抛弃'],
  能力: ['本领', '能耐'],
  本领: ['能力', '能耐'],
  能耐: ['能力', '本领'],
  高兴: ['开心', '快乐'],
  开心: ['高兴', '快乐'],
  快乐: ['高兴', '开心'],
  漂亮: ['美丽', '好看'],
  美丽: ['漂亮', '好看'],
  好看: ['漂亮', '美丽'],
  立刻: ['马上', '立即'],
  马上: ['立刻', '立即'],
  立即: ['立刻', '马上'],
  经常: ['常常', '时常'],
  常常: ['经常', '时常'],
  许多: ['很多', '大量'],
  很多: ['许多', '大量'],
  困难: ['艰难'],
  艰难: ['困难'],
  容易: ['简单'],
  简单: ['容易'],
  帮助: ['协助'],
  协助: ['帮助'],
  购买: ['买'],
  买: ['购买'],
  开始: ['启动'],
  启动: ['开始'],
  理解: ['明白'],
  明白: ['理解'],
  使用: ['用'],
  用: ['使用'],
  选择: ['挑选'],
  挑选: ['选择'],
  回答: ['答复'],
  答复: ['回答'],
  保持: ['维持'],
  维持: ['保持'],
  获得: ['得到'],
  得到: ['获得'],
}

function indexSynonyms(source: Record<string, string[]>): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const [key, values] of Object.entries(source)) {
    const normalizedKey = comparisonKey(key)
    if (!normalizedKey) continue
    map.set(normalizedKey, values.map(comparisonKey).filter(Boolean))
  }
  return map
}

const EN_SYNONYMS = indexSynonyms(ENGLISH_SYNONYMS)
const ZH_SYNONYMS = indexSynonyms(CHINESE_SYNONYMS)

/** Expand a set with synonyms, following two links so `a → b → c` works. */
function withSynonyms(keys: Set<string>, map: Map<string, string[]>): Set<string> {
  const expanded = new Set(keys)
  for (let pass = 0; pass < 2; pass += 1) {
    for (const key of [...expanded]) {
      for (const synonym of map.get(key) ?? []) expanded.add(synonym)
    }
  }
  return expanded
}

/**
 * Alternatives worth showing after checking. Only reference senses and
 * explicitly maintained synonyms are listed — never a model guess.
 */
function acceptedAlternatives(
  reference: string,
  direction: LanguageDirection,
): string[] {
  const rawMap = direction === 'zh-to-en' ? ENGLISH_SYNONYMS : CHINESE_SYNONYMS
  const referenceKey = comparisonKey(reference)
  const seen = new Set<string>()
  const result: string[] = []

  const add = (text: string) => {
    const trimmed = text.trim()
    const key = comparisonKey(trimmed)
    if (!trimmed || !key || key === referenceKey || seen.has(key)) return
    seen.add(key)
    result.push(trimmed)
  }

  const addSynonyms = (text: string) => {
    const key = comparisonKey(text)
    for (const [rawKey, values] of Object.entries(rawMap)) {
      if (comparisonKey(rawKey) !== key) continue
      for (const value of values) add(value)
    }
  }

  for (const sense of splitSenses(reference)) {
    add(sense)
    add(stripParenthetical(sense))
    addSynonyms(sense)
  }
  add(stripParenthetical(reference))
  addSynonyms(reference)

  return result.slice(0, 6)
}

function hasExpectedScript(answer: string, direction: LanguageDirection): boolean {
  return direction === 'en-to-zh' ? HAN.test(answer) : LATIN.test(answer)
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a) return b.length
  if (!b) return a.length

  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  let current = new Array<number>(b.length + 1)

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      )
    }
    const swap = previous
    previous = current
    current = swap
  }

  return previous[b.length]
}

interface ClosestDistance {
  distance: number
  maxLength: number
}

function closestDistance(left: string[], right: string[]): ClosestDistance | null {
  let best: ClosestDistance | null = null
  for (const a of left) {
    for (const b of right) {
      const distance = levenshtein(a, b)
      const maxLength = Math.max(a.length, b.length)
      if (!best || distance < best.distance) best = { distance, maxLength }
    }
  }
  return best
}

/**
 * A small edit distance is a hint, not a verdict. The result is `partial`, so
 * the user still sees the reference and decides whether it was a typo or a
 * genuinely different word.
 */
function isNear(distance: number, maxLength: number): boolean {
  if (maxLength < 3) return false
  if (maxLength <= 5) return distance === 1
  if (maxLength <= 9) return distance <= 2
  return distance <= Math.min(3, Math.max(2, Math.floor(maxLength * 0.2)))
}

function hasChineseContainment(referenceKeys: string[], answerKeys: string[]): boolean {
  for (const reference of referenceKeys) {
    for (const answer of answerKeys) {
      if (reference.length >= 2 && answer.length > reference.length && answer.includes(reference)) {
        return true
      }
      if (answer.length >= 2 && reference.length > answer.length && reference.includes(answer)) {
        return true
      }
    }
  }
  return false
}

/** Whole-word containment, so `apple` does not match `pineapple`. */
function hasEnglishContainment(reference: string, answer: string): boolean {
  const ref = normalizeLanguageAnswer(reference)
  const ans = normalizeLanguageAnswer(answer)
  if (ref.length < 3 || ans.length < 3 || ref === ans) return false

  const refWords = ref.split(/[^\p{L}\p{N}']+/gu).filter(Boolean)
  const ansWords = ans.split(/[^\p{L}\p{N}']+/gu).filter(Boolean)
  if (refWords.length === 0 || ansWords.length === 0) return false

  const refText = ` ${refWords.join(' ')} `
  const ansText = ` ${ansWords.join(' ')} `
  return refText.includes(ansText) || ansText.includes(refText)
}

/**
 * Which way the card is asking the user to translate.
 *
 * Only a card whose two sides use different scripts is treated as a language
 * card. General question/answer cards are left to the classic flashcard flow.
 */
export function detectLanguageDirection(
  prompt: string,
  reference: string,
): LanguageDirection | null {
  const promptHasHan = HAN.test(prompt)
  const referenceHasHan = HAN.test(reference)

  if (referenceHasHan && !promptHasHan && LATIN.test(prompt)) return 'en-to-zh'
  if (promptHasHan && !referenceHasHan && LATIN.test(reference)) return 'zh-to-en'
  return null
}

/**
 * Judge a language answer locally.
 *
 * Returns `null` when the card is not a cross-script language card.
 */
export function checkLanguageAnswer(
  input: LanguageCheckInput,
): LanguageCheckResult | null {
  const direction = detectLanguageDirection(input.prompt, input.reference)
  if (!direction) return null

  const reference = input.reference.trim()
  const userAnswer = input.userAnswer.trim()
  const base = {
    direction,
    reference,
    normalizedAnswer: normalizeLanguageAnswer(userAnswer),
    normalizedReference: normalizeLanguageAnswer(reference),
    accepted: acceptedAlternatives(reference, direction),
  }

  if (!userAnswer) {
    return { ...base, verdict: 'incorrect', reason: '还没有作答。' }
  }

  if (!hasExpectedScript(userAnswer, direction)) {
    return {
      ...base,
      verdict: 'incorrect',
      reason:
        direction === 'en-to-zh'
          ? '这道题要求写中文释义，但作答里没有中文。'
          : '这道题要求写英文，但作答里没有英文。',
    }
  }

  const referenceKeys = variants(reference, direction)
  const answerKeys = variants(userAnswer, direction)
  const referenceSet = new Set(referenceKeys)
  const answerSet = new Set(answerKeys)

  if (answerKeys.some((key) => referenceSet.has(key))) {
    const exact = answerSet.has(comparisonKey(reference))
    const sameVisibleText =
      normalizeLanguageAnswer(userAnswer) === normalizeLanguageAnswer(reference)
    return {
      ...base,
      verdict: 'correct',
      reason: exact
        ? sameVisibleText
          ? '和参考答案一致。'
          : '忽略大小写、标点与空格后一致。'
        : '匹配到参考答案中的一种释义或写法。',
    }
  }

  const synonymMap = direction === 'zh-to-en' ? EN_SYNONYMS : ZH_SYNONYMS
  const expandedReference = withSynonyms(referenceSet, synonymMap)
  const expandedAnswer = withSynonyms(answerSet, synonymMap)
  if ([...expandedAnswer].some((key) => expandedReference.has(key))) {
    return { ...base, verdict: 'correct', reason: '匹配到可接受的同义表达。' }
  }

  const best = closestDistance(referenceKeys, answerKeys)
  if (best && isNear(best.distance, best.maxLength)) {
    return {
      ...base,
      verdict: 'partial',
      reason: '和参考答案很接近，可能有拼写或措辞差异，请对照参考答案确认。',
    }
  }

  if (direction === 'en-to-zh' && hasChineseContainment(referenceKeys, answerKeys)) {
    return {
      ...base,
      verdict: 'partial',
      reason: '只答出了参考答案的一部分，请确认是否完整。',
    }
  }

  if (direction === 'zh-to-en' && hasEnglishContainment(reference, userAnswer)) {
    return {
      ...base,
      verdict: 'partial',
      reason: '和参考答案很接近，但多出或缺少了部分内容。',
    }
  }

  return {
    ...base,
    verdict: 'uncertain',
    reason: '本地判卷无法确认是否等价，请对照参考答案自评，或让 AI 判断。',
  }
}
