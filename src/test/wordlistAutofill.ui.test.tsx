// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { db } from '../db/db'
import { cardsRepo, settingsRepo } from '../db/repo'
import { DEFAULT_SETTINGS } from '../db/schema'
import { useSettings } from '../store/settings'
import { useStudy } from '../store/study'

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

async function pasteWordList(value: string) {
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('heading', { name: '导入' })
  fireEvent.change(screen.getByLabelText('词表内容'), { target: { value } })
  await user.click(screen.getByRole('button', { name: '解析并生成卡片' }))
  return user
}

describe('不填写翻译也能导入词表', () => {
  it('只写英文单词时用内置词典补全并生成卡片', async () => {
    await pasteWordList('abandon\nbanana')

    expect(
      await screen.findByText(/已从内置词典补全 2 条释义/, {}, { timeout: 15_000 }),
    ).toBeTruthy()
    expect(screen.getByText(/已生成 4 张卡片/)).toBeTruthy()

    const cards = await cardsRepo.listAll()
    expect(cards).toHaveLength(4)
    expect(cards.some((card) => card.answer === '丢弃；放弃；抛弃')).toBe(true)
    expect(cards.some((card) => card.answer === '香蕉；芭蕉属植物')).toBe(true)
  })

  it('词典里没有的词会明确列出来，不会生成空释义卡片', async () => {
    await pasteWordList('zzzzzz')

    const error = await screen.findByText(/找不到释义/, {}, { timeout: 15_000 })
    expect(error.textContent).toContain('zzzzzz')
    expect(await cardsRepo.count()).toBe(0)
  })
})
