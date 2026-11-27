// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { db } from '../db/db'
import { cardsRepo, conceptsRepo, reviewLogsRepo, settingsRepo } from '../db/repo'
import { DEFAULT_SETTINGS, type Concept } from '../db/schema'
import { createNewCard } from '../fsrs/scheduler'
import { uid } from '../lib/id'
import { useSettings } from '../store/settings'
import { useStudy } from '../store/study'
import { FakeProvider } from './fakeProvider'

/**
 * The UI builds its provider from the settings, so the optional AI review is
 * exercised with the fake model while every other part of the flow stays real.
 */
const mocks = vi.hoisted(() => ({
  provider: undefined as unknown,
}))

vi.mock('../llm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../llm')>()
  const { FakeProvider } = await import('./fakeProvider')
  mocks.provider = new FakeProvider({
    judgement: { verdict: 'correct', feedback: '翻译正确。', suggestedRating: 4 },
  })
  return {
    ...actual,
    providerFromSettings: () => mocks.provider,
  }
})

async function seedLanguageCard(prompt: string, answer: string) {
  const concept: Concept = {
    id: uid('con'),
    sourceId: uid('src'),
    index: 0,
    title: prompt === '苹果' ? 'apple' : '苹果',
    statement: `${prompt} 的意思是 ${answer}。`,
    tags: [],
    createdAt: Date.now(),
  }
  await conceptsRepo.bulkPut([concept])

  const card = await createNewCard(
    { desiredRetention: 0.9, maximumInterval: 36500 },
    uid('card'),
  )
  card.conceptId = concept.id
  card.prompt = prompt
  card.answer = answer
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

beforeEach(async () => {
  await db.delete()
  await db.open()

  // AI is configured but has no key: the local flow must stay complete and
  // the optional AI button must stay hidden.
  const settings = { ...DEFAULT_SETTINGS, gradingMode: 'ai' as const, apiKey: '' }
  await settingsRepo.put(settings)
  useSettings.setState({ settings, loaded: true })
  useStudy.getState().reset()
  mocks.provider = new FakeProvider({
    judgement: { verdict: 'correct', feedback: '翻译正确。', suggestedRating: 4 },
  })
})

afterEach(() => {
  cleanup()
})

describe('语言卡片的听写流程', () => {
  it('检查前不泄露答案，检查后显示本地结论和参考答案', async () => {
    await seedLanguageCard('苹果', 'apple')
    const user = await openStudy()

    // 反向卡的题干是中文，概念标题恰好是英文答案，检查前绝不能出现。
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('苹果')
    expect(screen.queryByText('apple')).toBeNull()
    expect(screen.queryByText('参考答案')).toBeNull()
    expect(screen.queryByRole('button', { name: '显示答案' })).toBeNull()
    expect(screen.queryByRole('button', { name: '跳过，直接看答案' })).toBeNull()

    await user.type(screen.getByRole('textbox', { name: '写出英文单词' }), 'apple')
    await user.click(screen.getByRole('button', { name: '检查答案' }))

    expect(await screen.findByText('参考答案')).toBeTruthy()
    expect(screen.getByText(/本地检查：正确/)).toBeTruthy()
    expect(screen.getByText('本地建议')).toBeTruthy()
  })

  it('空格不会绕过检查直接揭晓答案', async () => {
    await seedLanguageCard('apple', '苹果')
    await openStudy()

    fireEvent.keyDown(window, { key: ' ', code: 'Space' })

    expect(screen.queryByText('参考答案')).toBeNull()
    expect(screen.getByRole('button', { name: '检查答案' })).toBeTruthy()
  })

  it('本地无法确定时显示「无法确定」，仍可手动评分', async () => {
    await seedLanguageCard('apple', '苹果')
    const user = await openStudy()

    await user.type(screen.getByRole('textbox', { name: '写出中文释义' }), '水果')
    await user.click(screen.getByRole('button', { name: '检查答案' }))

    expect(await screen.findByText(/本地检查：无法确定/)).toBeTruthy()
    expect(screen.getByText('参考答案')).toBeTruthy()
    expect(screen.queryByText('本地建议')).toBeNull()

    await user.click(screen.getByRole('button', { name: /良好/ }))
    await waitFor(async () => {
      expect(await reviewLogsRepo.count()).toBe(1)
    })
    const logs = await reviewLogsRepo.listRecent(1)
    expect(logs[0].mode).toBe('self')
  })

  it('修改答案后可以重新检查，旧的结论立即失效', async () => {
    await seedLanguageCard('apple', '苹果')
    const user = await openStudy()

    const input = screen.getByRole('textbox', { name: '写出中文释义' })
    await user.type(input, 'apple')
    await user.click(screen.getByRole('button', { name: '检查答案' }))
    expect(await screen.findByText(/本地检查：错误/)).toBeTruthy()

    await user.clear(input)
    await user.type(input, '苹果')
    expect(screen.queryByText(/本地检查：/)).toBeNull()

    await user.click(screen.getByRole('button', { name: '检查答案' }))
    expect(await screen.findByText(/本地检查：正确/)).toBeTruthy()
  })

  it('没有 API Key 时不出现 AI 按钮', async () => {
    await seedLanguageCard('apple', '苹果')
    const user = await openStudy()

    await user.type(screen.getByRole('textbox', { name: '写出中文释义' }), '苹果')
    await user.click(screen.getByRole('button', { name: '检查答案' }))

    expect(await screen.findByText(/本地检查：正确/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /让 AI 判断/ })).toBeNull()
  })

  it('总开关关闭时即使有 Key 也不出现 AI 按钮', async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      gradingMode: 'self' as const,
      apiKey: 'test-key',
    }
    await settingsRepo.put(settings)
    useSettings.setState({ settings, loaded: true })

    await seedLanguageCard('apple', '苹果')
    const user = await openStudy()

    await user.type(screen.getByRole('textbox', { name: '写出中文释义' }), '苹果')
    await user.click(screen.getByRole('button', { name: '检查答案' }))

    expect(await screen.findByText(/本地检查：正确/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /让 AI 判断/ })).toBeNull()
  })

  it('配置了 Key 后可以请求 AI 二次判断，但最终档位仍由用户提交', async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      gradingMode: 'ai' as const,
      apiKey: 'test-key',
    }
    await settingsRepo.put(settings)
    useSettings.setState({ settings, loaded: true })

    await seedLanguageCard('apple', '苹果')
    const user = await openStudy()

    await user.type(screen.getByRole('textbox', { name: '写出中文释义' }), '苹果')
    await user.click(screen.getByRole('button', { name: '检查答案' }))

    const aiButton = await screen.findByRole('button', { name: '让 AI 判断（可选）' })
    await user.click(aiButton)

    expect(await screen.findByText('AI 判定：正确')).toBeTruthy()
    expect(screen.getByText('建议评分 4/4')).toBeTruthy()
    expect(await reviewLogsRepo.count()).toBe(0)

    await user.click(screen.getByRole('button', { name: /简单/ }))
    await waitFor(async () => {
      expect(await reviewLogsRepo.count()).toBe(1)
    })
    const logs = await reviewLogsRepo.listRecent(1)
    expect(logs[0].mode).toBe('ai')
    expect(logs[0].aiVerdict).toBe('correct')
    expect(logs[0].rating).toBe(4)
  })
})
