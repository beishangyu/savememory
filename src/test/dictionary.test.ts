import { describe, expect, it } from 'vitest'
import {
  buildDictionaryIndex,
  detectDirection,
  loadBuiltinDictionary,
  searchDictionary,
} from '../services/dictionary'

const index = buildDictionaryIndex([
  {
    source: '四级',
    entries: [
      { term: 'apple', definition: '苹果；苹果树' },
      { term: 'application', definition: '应用；申请' },
      { term: 'resign', definition: '放弃；辞职' },
    ],
  },
  {
    source: '六级',
    entries: [
      // The same pair exists in two lists: one result, two badges.
      { term: 'apple', definition: '苹果；苹果树' },
      { term: 'resignation', definition: '放弃；辞职；反抗' },
    ],
  },
])

describe('内置词典索引', () => {
  it('合并重复词条并保留所有来源', () => {
    expect(index).toHaveLength(4)
    const apple = index.find((entry) => entry.term === 'apple')
    expect(apple?.sources).toEqual(['四级', '六级'])
  })

  it('按查询的字符类型判断方向', () => {
    expect(detectDirection('apple')).toBe('en-zh')
    expect(detectDirection('苹果')).toBe('zh-en')
  })
})

describe('查词', () => {
  it('英文查中文：精确匹配优先于前缀匹配', () => {
    const result = searchDictionary(index, 'apple')

    expect(result.direction).toBe('en-zh')
    expect(result.hits[0]).toMatchObject({
      term: 'apple',
      definition: '苹果；苹果树',
      sources: ['四级', '六级'],
    })
  })

  it('英文前缀查询会返回同一前缀的词', () => {
    const result = searchDictionary(index, 'app')

    expect(result.hits.map((hit) => hit.term)).toEqual(['apple', 'application'])
  })

  it('大写和多余空格不影响查询', () => {
    const result = searchDictionary(index, '  APPLE  ')
    expect(result.hits[0]?.term).toBe('apple')
  })

  it('中文查英文：释义里的单个义项也能命中', () => {
    const result = searchDictionary(index, '苹果')

    expect(result.direction).toBe('zh-en')
    expect(result.hits[0]).toMatchObject({
      term: 'apple',
      definition: '苹果；苹果树',
    })
  })

  it('中文义项按精确程度排序', () => {
    const result = searchDictionary(index, '放弃')

    expect(result.hits.map((hit) => hit.term)).toEqual(['resign', 'resignation'])
  })

  it('没有命中时返回空结果，而不是猜测', () => {
    const result = searchDictionary(index, 'zzzzz')

    expect(result.total).toBe(0)
    expect(result.hits).toEqual([])
  })

  it('空查询不返回任何结果', () => {
    expect(searchDictionary(index, '   ').hits).toEqual([])
  })

  it('限制显示数量，但保留完整命中数', () => {
    const result = searchDictionary(index, 'app', 1)

    expect(result.total).toBe(2)
    expect(result.hits).toHaveLength(1)
  })
})

describe('真实内置词库', () => {
  it('能查出四级词条，也能从中文反查', async () => {
    const entries = await loadBuiltinDictionary()
    expect(entries.length).toBeGreaterThan(12000)

    const forward = searchDictionary(entries, 'abandon', 5)
    expect(forward.direction).toBe('en-zh')
    expect(forward.hits[0]?.term).toBe('abandon')
    expect(forward.hits[0]?.sources).toContain('四级')

    const reverse = searchDictionary(entries, '苹果', 10)
    expect(reverse.direction).toBe('zh-en')
    expect(reverse.hits.some((hit) => hit.term === 'apple')).toBe(true)
  })
})
