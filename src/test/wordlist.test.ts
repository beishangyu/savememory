import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { cardsRepo, conceptsRepo, reviewLogsRepo, sourcesRepo } from '../db/repo'
import { DEFAULT_SETTINGS } from '../db/schema'
import { reviewCard } from '../fsrs/scheduler'
import { importWordList, normalizeSourceTitle, parseWordList } from '../services/wordlist'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('解析词表', () => {
  it('识别减号分隔', () => {
    const result = parseWordList('apple - 苹果')
    expect(result.entries).toEqual([{ term: 'apple', definition: '苹果' }])
    expect(result.skipped).toHaveLength(0)
  })

  it('识别英文逗号与中文逗号', () => {
    expect(parseWordList('apple,苹果').entries).toEqual([
      { term: 'apple', definition: '苹果' },
    ])
    expect(parseWordList('apple，苹果').entries).toEqual([
      { term: 'apple', definition: '苹果' },
    ])
  })

  it('识别制表符分隔', () => {
    expect(parseWordList('apple\t苹果').entries).toEqual([
      { term: 'apple', definition: '苹果' },
    ])
  })

  it('识别冒号分隔', () => {
    expect(parseWordList('apple：苹果').entries).toEqual([
      { term: 'apple', definition: '苹果' },
    ])
    expect(parseWordList('apple: 苹果').entries).toEqual([
      { term: 'apple', definition: '苹果' },
    ])
  })

  it('释义里的逗号不会被误切', () => {
    // The dash is the strongest separator, so the comma inside the
    // definition stays where it is.
    const result = parseWordList('apple - 苹果，一种水果')
    expect(result.entries).toEqual([{ term: 'apple', definition: '苹果，一种水果' }])
  })

  it('连字符单词不会被当成分隔符', () => {
    const result = parseWordList('well-known - 众所周知的')
    expect(result.entries).toEqual([{ term: 'well-known', definition: '众所周知的' }])
  })

  it('忽略空行并统计无法识别的行', () => {
    const result = parseWordList('\napple - 苹果\n\n没有分隔符\n\n')
    expect(result.entries).toHaveLength(1)
    expect(result.skipped).toEqual(['没有分隔符'])
  })

  it('忽略重复词条并计数', () => {
    const result = parseWordList('apple - 苹果\napple - 苹果\nbanana - 香蕉')
    expect(result.entries).toHaveLength(2)
    expect(result.duplicates).toBe(1)
  })

  it('空文本解析出空结果', () => {
    const result = parseWordList('   \n  ')
    expect(result.entries).toHaveLength(0)
    expect(result.skipped).toHaveLength(0)
  })
})

describe('导入词表', () => {
  const settings = { ...DEFAULT_SETTINGS, apiKey: '' }

  it('单向下生成与词条数量相同的卡片', async () => {
    const parsed = parseWordList('apple - 苹果\nbanana - 香蕉')

    const result = await importWordList(parsed.entries, {
      bidirectional: false,
      settings,
      rawText: 'apple - 苹果\nbanana - 香蕉',
    })

    expect(result.cards).toHaveLength(2)
    expect(result.concepts).toHaveLength(2)
    expect(result.cards.map((card) => card.prompt)).toEqual(['apple', 'banana'])
    expect(result.cards.map((card) => card.answer)).toEqual(['苹果', '香蕉'])
  })

  it('双向生成英→中与中→英两张卡', async () => {
    const parsed = parseWordList('apple - 苹果')

    const result = await importWordList(parsed.entries, {
      bidirectional: true,
      settings,
      rawText: 'apple - 苹果',
    })

    expect(result.cards).toHaveLength(2)
    const prompts = result.cards.map((card) => card.prompt).sort()
    expect(prompts).toEqual(['apple', '苹果'])
    expect(result.cards.every((card) => card.type === 'qa')).toBe(true)
  })

  it('写入 IndexedDB：来源、概念、卡片', async () => {
    const parsed = parseWordList('apple - 苹果')
    const result = await importWordList(parsed.entries, {
      bidirectional: true,
      settings,
      title: '四级词汇',
      rawText: 'apple - 苹果',
    })

    const source = await sourcesRepo.get(result.source.id)
    expect(source?.title).toBe('四级词汇')
    expect(source?.generationStatus).toBe('done')

    const concepts = await conceptsRepo.listBySource(result.source.id)
    expect(concepts).toHaveLength(1)
    expect(concepts[0].title).toBe('apple')

    const cards = await cardsRepo.listBySource(result.source.id)
    expect(cards).toHaveLength(2)
    expect(cards.every((card) => card.conceptId === concepts[0].id)).toBe(true)
  })

  it('卡片带有 FSRS 初始状态，可以直接参与调度', async () => {
    const parsed = parseWordList('apple - 苹果')
    const result = await importWordList(parsed.entries, {
      bidirectional: false,
      settings,
      rawText: 'apple - 苹果',
    })

    const card = result.cards[0]
    expect(card.fsrsState).toBe(0)
    expect(card.fsrsScheduleStatus).toBe('new')
    expect(card.reps).toBe(0)
    expect(card.lapses).toBe(0)
    expect(card.lastReviewAt).toBeNull()
    // A brand new card has no stability/difficulty yet — exactly like the
    // model-generated ones, because both go through `createNewCard`.
    expect(card.fsrsStability).toBe(0)
    expect(card.fsrsDifficulty).toBe(0)
    expect(card.dueAt).toBeGreaterThan(0)

    // New cards are immediately due, so the study page can pick them up.
    expect(await cardsRepo.countDue(Date.now() + 60_000)).toBe(1)
  })

  it('生成的卡片可以直接被 FSRS 调度', async () => {
    const parsed = parseWordList('apple - 苹果')
    const result = await importWordList(parsed.entries, {
      bidirectional: false,
      settings,
      rawText: 'apple - 苹果',
    })

    const outcome = await reviewCard(
      { desiredRetention: settings.desiredRetention, maximumInterval: settings.maximumInterval },
      result.cards[0],
      'good',
    )

    expect(outcome.card.fsrsState).toBe(2) // Review
    expect(outcome.card.reps).toBe(1)
    expect(outcome.card.fsrsStability).toBeGreaterThan(0)
    expect(outcome.card.dueAt).toBeGreaterThan(Date.now())
  })

  it('没有 API Key 也能完成导入', async () => {
    const parsed = parseWordList('apple - 苹果')
    const result = await importWordList(parsed.entries, {
      bidirectional: true,
      settings: { ...settings, apiKey: '' },
      rawText: 'apple - 苹果',
    })

    expect(result.cards).toHaveLength(2)
    expect(await reviewLogsRepo.count()).toBe(0)
  })

  it('来自照片的词表把原图保存在材料里', async () => {
    const parsed = parseWordList('apple - 苹果')
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })

    const result = await importWordList(parsed.entries, {
      bidirectional: false,
      settings,
      title: '单词书第 3 页',
      rawText: 'apple - 苹果',
      image: { blob, mimeType: 'image/png' },
    })

    const source = await sourcesRepo.get(result.source.id)
    expect(source?.kind).toBe('image')
    expect(source?.image).toBeInstanceOf(Blob)
    expect(source?.image?.size).toBe(3)
    expect(source?.imageMimeType).toBe('image/png')
    expect(source?.textExtractedFromImage).toBe(true)
    expect(source?.text).toBe('apple - 苹果')
  })

  it('不传图片时仍然是普通文字材料', async () => {
    const parsed = parseWordList('apple - 苹果')
    const result = await importWordList(parsed.entries, {
      bidirectional: false,
      settings,
      rawText: 'apple - 苹果',
    })

    expect(result.source.kind).toBe('text')
    expect(result.source.image).toBeUndefined()
    expect(result.source.textExtractedFromImage).toBeUndefined()
  })
})

describe('同名材料归组', () => {
  const settings = { ...DEFAULT_SETTINGS, apiKey: '' }

  it('标题规范化只处理空白，不改变大小写', () => {
    expect(normalizeSourceTitle('  四级   核心词汇  ')).toBe('四级 核心词汇')
    expect(normalizeSourceTitle('CET-4')).toBe('CET-4')
    expect(normalizeSourceTitle('cet-4')).toBe('cet-4')
  })

  it('首尾空格不会创建第二个分组，新词追加到已有材料', async () => {
    const first = await importWordList([{ term: 'apple', definition: '苹果' }], {
      bidirectional: false,
      settings,
      title: '  四级   核心词汇  ',
      rawText: 'apple - 苹果',
    })
    expect(first.reusedSource).toBe(false)
    expect(first.source.title).toBe('四级 核心词汇')

    const second = await importWordList([{ term: 'banana', definition: '香蕉' }], {
      bidirectional: false,
      settings,
      title: '四级 核心词汇',
      rawText: 'banana - 香蕉',
    })

    expect(second.reusedSource).toBe(true)
    expect(second.source.id).toBe(first.source.id)
    expect(second.textAppended).toBe(true)
    // Existing concepts keep their ids; only the new word is added.
    expect(second.concepts).toHaveLength(1)
    expect(second.concepts[0].index).toBe(1)
    expect(await sourcesRepo.list()).toHaveLength(1)
    expect(await conceptsRepo.listBySource(first.source.id)).toHaveLength(2)
    expect(await cardsRepo.listBySource(first.source.id)).toHaveLength(2)
  })

  it('重复导入相同内容幂等，已有卡片和复习记录原样保留', async () => {
    const entries = [
      { term: 'apple', definition: '苹果' },
      { term: 'banana', definition: '香蕉' },
    ]
    const first = await importWordList(entries, {
      bidirectional: true,
      settings,
      title: '水果',
      rawText: 'apple - 苹果\nbanana - 香蕉',
    })

    const reviewed = first.cards[0]
    const outcome = await reviewCard(
      {
        desiredRetention: settings.desiredRetention,
        maximumInterval: settings.maximumInterval,
      },
      reviewed,
      'good',
    )
    await cardsRepo.put(outcome.card)
    await reviewLogsRepo.put({
      id: 'log-1',
      cardId: reviewed.id,
      conceptId: reviewed.conceptId,
      rating: 3,
      reviewedAt: Date.now(),
      dueAt: outcome.card.dueAt,
      state: outcome.card.fsrsState,
      elapsedDays: 0,
      scheduledDays: outcome.card.scheduledDays,
      durationMs: 1200,
      mode: 'self',
    })

    const second = await importWordList(entries, {
      bidirectional: true,
      settings,
      title: '水果',
      rawText: 'apple - 苹果\nbanana - 香蕉',
    })

    expect(second.reusedSource).toBe(true)
    expect(second.concepts).toHaveLength(0)
    expect(second.cards).toHaveLength(0)
    expect(second.skippedExisting).toBe(2)
    expect(second.textAppended).toBe(false)
    expect(await db.sources.count()).toBe(1)
    expect(await db.concepts.count()).toBe(2)
    expect(await db.cards.count()).toBe(4)
    expect(await reviewLogsRepo.count()).toBe(1)

    // The reviewed card was not recreated or reset.
    const after = await cardsRepo.get(reviewed.id)
    expect(after?.reps).toBe(1)
    expect(after?.dueAt).toBe(outcome.card.dueAt)
  })

  it('同一个词条的不同释义会各自保留', async () => {
    const first = await importWordList([{ term: 'bank', definition: '银行' }], {
      bidirectional: true,
      settings,
      title: '多义词',
      rawText: 'bank - 银行',
    })
    const second = await importWordList([{ term: 'bank', definition: '河岸' }], {
      bidirectional: true,
      settings,
      title: '多义词',
      rawText: 'bank - 河岸',
    })

    expect(second.reusedSource).toBe(true)
    expect(second.concepts).toHaveLength(1)
    expect(second.cards).toHaveLength(2)

    const concepts = await conceptsRepo.listBySource(first.source.id)
    expect(concepts.map((concept) => concept.title)).toEqual(['bank', 'bank'])
    expect(await cardsRepo.listBySource(first.source.id)).toHaveLength(4)

    // The exact pair is still de-duplicated, even when typed in another case.
    const third = await importWordList([{ term: 'BANK', definition: '银行' }], {
      bidirectional: true,
      settings,
      title: '多义词',
      rawText: 'bank - 银行',
    })
    expect(third.cards).toHaveLength(0)
    expect(third.skippedExisting).toBe(1)
    expect(await cardsRepo.listBySource(first.source.id)).toHaveLength(4)
  })

  it('只保存材料时也复用同名 Source 并追加文本', async () => {
    const first = await importWordList([{ term: 'apple', definition: '苹果' }], {
      bidirectional: false,
      settings,
      title: '资料',
      rawText: 'apple - 苹果',
      materialOnly: true,
    })
    expect(first.reusedSource).toBe(false)
    expect(first.cards).toHaveLength(0)
    expect(await db.concepts.count()).toBe(0)

    const second = await importWordList([{ term: 'banana', definition: '香蕉' }], {
      bidirectional: false,
      settings,
      title: '资料',
      rawText: 'banana - 香蕉',
      materialOnly: true,
    })
    expect(second.reusedSource).toBe(true)
    expect(second.textAppended).toBe(true)

    const source = await sourcesRepo.get(first.source.id)
    expect(source?.text).toContain('apple - 苹果')
    expect(source?.text).toContain('banana - 香蕉')
    expect(await sourcesRepo.list()).toHaveLength(1)
    expect(await db.concepts.count()).toBe(0)
    expect(await db.cards.count()).toBe(0)

    // Importing the same material again changes nothing.
    const third = await importWordList([{ term: 'banana', definition: '香蕉' }], {
      bidirectional: false,
      settings,
      title: '资料',
      rawText: 'banana - 香蕉',
      materialOnly: true,
    })
    expect(third.textAppended).toBe(false)
  })

  it('写入失败时整个导入回滚，不留下半个分组', async () => {
    const spy = vi
      .spyOn(db.cards, 'bulkPut')
      .mockRejectedValueOnce(new Error('模拟卡片写入失败'))

    await expect(
      importWordList([{ term: 'apple', definition: '苹果' }], {
        bidirectional: true,
        settings,
        title: '会失败的材料',
        rawText: 'apple - 苹果',
      }),
    ).rejects.toThrow('模拟卡片写入失败')

    spy.mockRestore()
    expect(await db.sources.count()).toBe(0)
    expect(await db.concepts.count()).toBe(0)
    expect(await db.cards.count()).toBe(0)
  })
})
