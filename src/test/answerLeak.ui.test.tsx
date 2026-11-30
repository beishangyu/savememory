// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { db } from '../db/db'
import { cardsRepo, conceptsRepo, settingsRepo } from '../db/repo'
import {
  DEFAULT_SETTINGS,
  type Concept,
  type QuestionType,
} from '../db/schema'
import { createNewCard } from '../fsrs/scheduler'
import { uid } from '../lib/id'
import { useSettings } from '../store/settings'
import { useStudy } from '../store/study'

/**
 * Issue #2: the study page used to print `concept.title` (and categories)
 * above the prompt before the answer was revealed. Imported word lists store
 * the English term as the concept title, so a reverse dictation card showed
 * its own answer at the top of the screen.
 *
 * These tests guard the whole pre-reveal surface, not just the answer box.
 */

interface SeedOptions {
  type: QuestionType
  prompt: string
  answer: string
  /** The concept title, which may itself be the answer. */
  title: string
  categories?: string[]
  options?: string[]
  correctIndex?: number
}

async function seedCard(options: SeedOptions) {
  const concept: Concept = {
    id: uid('con'),
    sourceId: uid('src'),
    index: 0,
    title: options.title,
    statement: `${options.prompt} → ${options.answer}`,
    tags: [],
    categories: options.categories ?? [],
    createdAt: Date.now(),
  }
  await conceptsRepo.bulkPut([concept])

  const card = await createNewCard(
    { desiredRetention: 0.9, maximumInterval: 36500 },
    uid('card'),
  )
  card.conceptId = concept.id
  card.type = options.type
  card.prompt = options.prompt
  card.answer = options.answer
  card.options = options.options
  card.correctIndex = options.correctIndex
  await cardsRepo.put(card)
}

async function openStudy() {
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('heading', { name: '导入' })
  await user.click(screen.getByRole('button', { name: /学习/ }))
  await user.click(await screen.findByRole('button', { name: '开始学习' }))
  await screen.findByRole('heading', { level: 2 })
  return user
}

/** The chip row above the prompt: type, difficulty, title, categories, AI. */
function cardMeta(): HTMLElement {
  const meta = document.querySelector('.card-meta')
  if (!meta) throw new Error('找不到卡片元信息区域')
  return meta as HTMLElement
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  const settings = { ...DEFAULT_SETTINGS, apiKey: '' }
  await settingsRepo.put(settings)
  useSettings.setState({ settings, loaded: true })
  useStudy.getState().reset()
})

afterEach(() => {
  cleanup()
})

describe('学习页面不会提前泄露答案', () => {
  it('反向默写卡片在检查前隐藏标题和分类，检查后正常显示', async () => {
    await seedCard({
      type: 'qa',
      prompt: '苹果',
      answer: 'apple',
      // An imported word list stores the English term as the concept title and
      // the category can repeat it as well.
      title: 'apple',
      categories: ['apple'],
    })
    const user = await openStudy()

    // The question itself is visible; the answer is nowhere on the page.
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('苹果')
    expect(screen.queryByText('apple')).toBeNull()
    expect(within(cardMeta()).queryByText('apple')).toBeNull()
    expect(cardMeta().querySelector('.chip-category')).toBeNull()
    expect(screen.queryByText('参考答案')).toBeNull()

    await user.type(screen.getByRole('textbox', { name: '写出英文单词' }), 'apple')

    // Typing alone must not reveal the title either.
    expect(within(cardMeta()).queryByText('apple')).toBeNull()

    await user.click(screen.getByRole('button', { name: '检查答案' }))

    expect(await screen.findByText('参考答案')).toBeTruthy()
    expect(document.querySelector('.answer-text')?.textContent).toBe('apple')
    expect(
      within(cardMeta()).getByText('apple', { selector: '.chip:not(.chip-category)' }),
    ).toBeTruthy()
    expect(
      within(cardMeta()).getByText('apple', { selector: '.chip-category' }),
    ).toBeTruthy()
  })

  it('经典问答卡在显示答案前也不会把标题当作答案露出来', async () => {
    // Mirrors the reported screenshot: the card uses the classic reveal flow
    // (the answer contains Chinese, so it is not a dictation card) and the
    // concept title is the English term itself.
    await seedCard({
      type: 'qa',
      prompt: '苹果',
      answer: 'apple（苹果）',
      title: 'apple',
      categories: ['apple'],
    })
    const user = await openStudy()

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('苹果')
    expect(screen.getByRole('button', { name: '显示答案' })).toBeTruthy()
    expect(screen.queryByText('apple')).toBeNull()
    expect(within(cardMeta()).queryByText('apple')).toBeNull()
    expect(cardMeta().querySelector('.chip-category')).toBeNull()

    await user.click(screen.getByRole('button', { name: '显示答案' }))

    expect(await screen.findByText('参考答案')).toBeTruthy()
    expect(document.querySelector('.answer-text')?.textContent).toBe('apple（苹果）')
    expect(
      within(cardMeta()).getByText('apple', { selector: '.chip:not(.chip-category)' }),
    ).toBeTruthy()
    expect(
      within(cardMeta()).getByText('apple', { selector: '.chip-category' }),
    ).toBeTruthy()
  })

  it('填空题在揭晓前隐藏未挖空的标题和分类，遮罩保持有效', async () => {
    await seedCard({
      type: 'cloze',
      prompt: 'I [go] to school every day.',
      answer: '我每天去上学。',
      // The cloze concept title is the un-blanked sentence, so it contains the
      // hidden word. The category repeats the word.
      title: 'I go to school every day.',
      categories: ['go'],
    })
    const user = await openStudy()

    const prompt = screen.getByRole('heading', { level: 2 })
    expect(prompt.textContent).toBe('I [...] to school every day.')
    expect(prompt.textContent).not.toContain('go')

    expect(within(cardMeta()).queryByText('I go to school every day.')).toBeNull()
    expect(within(cardMeta()).queryByText('go')).toBeNull()
    expect(cardMeta().querySelector('.chip-category')).toBeNull()
    expect(screen.queryByText('我每天去上学。')).toBeNull()

    await user.click(screen.getByRole('button', { name: '显示答案' }))

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'I go to school every day.',
    )
    expect(document.querySelector('.cloze-blank.cloze-filled')?.textContent).toBe('go')
    expect(within(cardMeta()).getByText('I go to school every day.')).toBeTruthy()
    expect(within(cardMeta()).getByText('go', { selector: '.chip-category' })).toBeTruthy()
    expect(screen.getByText('参考译文')).toBeTruthy()
    expect(screen.getByText('我每天去上学。')).toBeTruthy()
  })

  it('选择题在作答前不标记正确选项，选择后才揭晓', async () => {
    await seedCard({
      type: 'choice',
      prompt: 'TCP 建立连接需要几次握手？',
      answer: '三次',
      title: '三次握手',
      categories: ['网络'],
      options: ['一次', '两次', '三次', '四次'],
      correctIndex: 2,
    })
    const user = await openStudy()

    expect(within(cardMeta()).queryByText('三次握手')).toBeNull()
    expect(within(cardMeta()).queryByText('网络')).toBeNull()
    expect(screen.queryByText('参考答案')).toBeNull()

    // No option is highlighted as correct (or wrong) before an answer.
    expect(document.querySelector('.option-btn.correct')).toBeNull()
    expect(document.querySelector('.option-btn.wrong')).toBeNull()
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('.option-btn'))
    expect(options).toHaveLength(4)
    expect(options.every((option) => !option.className.includes('correct'))).toBe(true)

    await user.click(options[2])

    expect(await screen.findByText('参考答案')).toBeTruthy()
    expect(document.querySelector('.option-btn.correct')?.textContent).toContain('三次')
    expect(within(cardMeta()).getByText('三次握手')).toBeTruthy()
    expect(within(cardMeta()).getByText('网络')).toBeTruthy()
  })

  it('普通问答题的标题和分类同样等到揭晓后才出现', async () => {
    await seedCard({
      type: 'qa',
      prompt: 'TCP 建立连接需要几次握手？',
      answer: '三次',
      title: '三次握手',
      categories: ['网络'],
    })
    const user = await openStudy()

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'TCP 建立连接需要几次握手？',
    )
    expect(within(cardMeta()).queryByText('三次握手')).toBeNull()
    expect(within(cardMeta()).queryByText('网络')).toBeNull()
    expect(screen.queryByText('三次')).toBeNull()

    await user.click(screen.getByRole('button', { name: '显示答案' }))

    expect(await screen.findByText('参考答案')).toBeTruthy()
    expect(document.querySelector('.answer-text')?.textContent).toBe('三次')
    expect(within(cardMeta()).getByText('三次握手')).toBeTruthy()
    expect(within(cardMeta()).getByText('网络')).toBeTruthy()
  })
})
