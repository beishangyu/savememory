import { useMemo, useRef, useState } from 'react'
import {
  loadBuiltinDictionary,
  searchDictionary,
  type DictionaryEntry,
  type DictionaryHit,
} from '../services/dictionary'
import { importWordList, type WordEntry } from '../services/wordlist'
import { useSettings } from '../store/settings'

interface DictionaryLookupProps {
  /** Called after cards were created, so the page can refresh its material list. */
  onImported?: () => void
}

function entryKey(entry: WordEntry): string {
  return `${entry.term}\u0000${entry.definition}`
}

/**
 * Built-in bilingual dictionary: English term → Chinese definition and
 * Chinese definition → English term.
 *
 * It only searches the pairs that ship with the app. There is no model and no
 * network request, so a result is always something that was actually in one
 * of the word lists — the lookup never invents a definition.
 */
export function DictionaryLookup({ onImported }: DictionaryLookupProps) {
  const settings = useSettings((state) => state.settings)

  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<DictionaryEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  /** Selected pairs, keyed by term + definition. */
  const [selected, setSelected] = useState<Record<string, WordEntry>>({})
  const [bidirectional, setBidirectional] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // A ref, not state: two events in the same tick (focus + first keystroke)
  // must not start two loads.
  const loadingRef = useRef(false)

  const load = async () => {
    if (entries || loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setLoadError(null)
    try {
      setEntries(await loadBuiltinDictionary())
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err))
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }

  const result = useMemo(
    () => (entries && query.trim() ? searchDictionary(entries, query) : null),
    [entries, query],
  )

  const selectedEntries = Object.values(selected)

  const toggle = (entry: DictionaryHit) => {
    const key = entryKey(entry)
    setSelected((current) => {
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = { term: entry.term, definition: entry.definition }
      return next
    })
    setNotice(null)
  }

  const createCards = async () => {
    if (selectedEntries.length === 0) return

    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await importWordList(selectedEntries, {
        bidirectional,
        settings,
        title: `查词 · ${selectedEntries.length} 条`,
        rawText: selectedEntries
          .map((entry) => `${entry.term} - ${entry.definition}`)
          .join('\n'),
      })

      const parts: string[] = []
      if (result.reusedSource) {
        if (result.cards.length > 0) {
          parts.push(
            `已追加到「${result.source.title}」：新增 ${result.cards.length} 张卡片（${result.concepts.length} 个词条）`,
          )
        } else {
          parts.push(`「${result.source.title}」里已经有这些词条，没有新增卡片`)
        }
      } else {
        parts.push(`已生成 ${result.cards.length} 张卡片（${result.concepts.length} 个词条）`)
      }
      if (result.cards.length > 0 && bidirectional) parts.push('含双向卡片')
      if (result.skippedExisting > 0) parts.push(`跳过 ${result.skippedExisting} 条已有词条`)
      const hint = result.cards.length > 0 ? '卡片已到期，去「学习」页就能复习。' : ''
      setNotice(`${parts.join('，')}。${hint}`)
      setSelected({})
      onImported?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <h2>内置词典（英 ⇄ 中）</h2>
      <p className="muted small">
        输入英文单词查中文释义，输入中文释义查英文单词。结果直接来自随应用内置的
        四级 / 六级 / 考研词库，不联网、不需要 API Key，也不会凭空编造释义。
      </p>
      <p className="muted small">
        这里只是<strong>词库查询</strong>，不是任意文本的机器翻译：查不到时会明确说没有，而不是猜一个意思。
      </p>

      <div className="dictionary-search">
        <input
          className="dictionary-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            if (event.target.value.trim()) void load()
          }}
          onFocus={() => void load()}
          placeholder="输入英文单词或中文释义，例如 abandon / 苹果"
          aria-label="查词"
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => setQuery('')}
          >
            清空
          </button>
        )}
      </div>

      {loading && <p className="muted small">正在载入内置词库（约 1.3 万词）…</p>}
      {loadError && (
        <div className="alert alert-error">内置词库载入失败：{loadError}</div>
      )}
      {entries && !loading && (
        <p className="muted small">已载入 {entries.length} 条去重后的内置词条。</p>
      )}

      {result && (
        <>
          <p className="muted small">
            {result.direction === 'en-zh' ? '英文 → 中文' : '中文 → 英文'}
            {result.total === 0
              ? ' · 没有找到'
              : ` · 找到 ${result.total} 条${
                  result.total > result.hits.length
                    ? `，显示前 ${result.hits.length} 条`
                    : ''
                }`}
          </p>

          {result.total === 0 ? (
            <div className="alert alert-warn">
              没有找到「{query.trim()}」。内置词典只查四级 / 六级 / 考研词库里已有的词条，
              不会生成或猜测释义。
            </div>
          ) : (
            <ul className="dictionary-results">
              {result.hits.map((hit) => {
                const key = entryKey(hit)
                const checked = key in selected
                // Present the side that was asked for first: a Chinese query
                // should lead with the English word, and vice versa.
                const primary =
                  result.direction === 'en-zh' ? hit.term : hit.definition
                const secondary =
                  result.direction === 'en-zh' ? hit.definition : hit.term

                return (
                  <li key={key} className="dictionary-row">
                    <label className="dictionary-select">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(hit)}
                        aria-label={`选择 ${hit.term}：${hit.definition}`}
                      />
                      <span className="dictionary-text">
                        <span className="dictionary-term">{primary}</span>
                        <span className="dictionary-definition">{secondary}</span>
                      </span>
                    </label>
                    <span className="dictionary-sources">
                      {hit.sources.map((source) => (
                        <span className="chip" key={source}>
                          {source}
                        </span>
                      ))}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {selectedEntries.length > 0 && (
        <div className="dictionary-actions">
          <span className="muted small">已选 {selectedEntries.length} 条</span>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={bidirectional}
              onChange={(event) => setBidirectional(event.target.checked)}
              disabled={busy}
            />
            <span>同时生成反向卡片（中 → 英）</span>
          </label>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void createCards()}
            disabled={busy}
          >
            {busy ? '生成中…' : '生成学习卡片'}
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => setSelected({})}
            disabled={busy}
          >
            清空选择
          </button>
        </div>
      )}

      {notice && <div className="alert alert-ok">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}
    </section>
  )
}
