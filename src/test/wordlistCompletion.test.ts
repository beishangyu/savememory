import { describe, expect, it } from 'vitest'
import { completeWordList } from '../services/wordlistCompletion'

/**
 * The built-in dictionary is the only translation source: it is local, exact
 * match only, and never invents a definition. These tests use the real lists
 * that ship with the app.
 */
describe('词表自动补全释义', () => {
  it('只写英文单词时从内置词典补全', async () => {
    const result = await completeWordList('abandon')

    expect(result.autoFilled).toBe(1)
    expect(result.skipped).toEqual([])
    expect(result.entries).toEqual([
      { term: 'abandon', definition: '丢弃；放弃；抛弃' },
    ])
  })

  it('中文也能反查英文', async () => {
    const result = await completeWordList('苹果')

    expect(result.autoFilled).toBe(1)
    expect(result.entries).toHaveLength(1)
    expect(result.entries[0].term).toBe('apple')
    expect(result.entries[0].definition).toContain('苹果')
  })

  it('显式写出的释义保持不变，缺失的才查词', async () => {
    const result = await completeWordList('apple - 自定义释义\nbanana')

    expect(result.entries).toEqual([
      { term: 'apple', definition: '自定义释义' },
      { term: 'banana', definition: '香蕉；芭蕉属植物' },
    ])
    expect(result.autoFilled).toBe(1)
  })

  it('结尾只有分隔符时也能把前面的词查出来', async () => {
    const dash = await completeWordList('apple -')
    expect(dash.entries).toEqual([{ term: 'apple', definition: '苹果；苹果树' }])
    expect(dash.autoFilled).toBe(1)

    const tab = await completeWordList('banana\t')
    expect(tab.entries).toEqual([{ term: 'banana', definition: '香蕉；芭蕉属植物' }])
    expect(tab.autoFilled).toBe(1)
  })

  it('词典里查不到时保留在 skipped 里，不猜测释义', async () => {
    const result = await completeWordList('zzzzzz')

    expect(result.entries).toEqual([])
    expect(result.skipped).toEqual(['zzzzzz'])
    expect(result.autoFilled).toBe(0)
  })

  it('自动补全出的重复词条只保留一条', async () => {
    const result = await completeWordList('apple\napple')

    expect(result.entries).toHaveLength(1)
    expect(result.autoFilled).toBe(1)
    expect(result.duplicates).toBe(1)
  })
})
