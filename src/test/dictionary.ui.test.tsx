// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { db } from '../db/db'
import { cardsRepo } from '../db/repo'
import { DEFAULT_SETTINGS } from '../db/schema'
import { useSettings } from '../store/settings'
import { useStudy } from '../store/study'

const WAIT = { timeout: 30000 }
const TIMEOUT = 60000

beforeEach(async () => {
  await db.delete()
  await db.open()
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, apiKey: '' }, loaded: true })
  useStudy.getState().reset()
})

afterEach(() => {
  cleanup()
})

/** The dictionary panel — scoped, because 「导入」 is also a nav tab. */
function panel() {
  const heading = screen.getByRole('heading', { name: '内置词典（英 ⇄ 中）' })
  const section = heading.closest('section')
  if (!section) throw new Error('找不到内置词典面板')
  return within(section as HTMLElement)
}

describe('内置词典面板', () => {
  it('英文查中文，并能直接生成双向学习卡片', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: '导入' })

    await user.type(panel().getByLabelText('查词'), 'abandon')

    expect(
      await panel().findByText('丢弃；放弃；抛弃', {}, WAIT),
    ).toBeTruthy()
    expect(panel().getByText(/英文 → 中文/)).toBeTruthy()
    expect(panel().getByText('四级')).toBeTruthy()

    await user.click(
      panel().getAllByRole('checkbox', { name: /选择 abandon/ })[0],
    )
    await user.click(panel().getByRole('button', { name: '生成学习卡片' }))

    expect(
      await panel().findByText(/已生成 2 张卡片（1 个词条），含双向卡片/, {}, WAIT),
    ).toBeTruthy()
    expect(await cardsRepo.count()).toBe(2)
    // 整条链路没有 API Key。
    expect(useSettings.getState().settings.apiKey).toBe('')
  }, TIMEOUT)

  it('中文释义反查英文单词', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: '导入' })

    await user.type(panel().getByLabelText('查词'), '苹果')

    expect(await panel().findByText('apple', {}, WAIT)).toBeTruthy()
    expect(panel().getByText(/中文 → 英文/)).toBeTruthy()
    expect(panel().getByText('苹果；苹果树')).toBeTruthy()
  }, TIMEOUT)

  it('查不到时明确说没有，不编造释义', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: '导入' })

    await user.type(panel().getByLabelText('查词'), 'zzzzzz')

    expect(
      await panel().findByText(/没有找到「zzzzzz」/, {}, WAIT),
    ).toBeTruthy()
    expect(panel().getByText(/不会生成或猜测释义/)).toBeTruthy()
    expect(await cardsRepo.count()).toBe(0)
  }, TIMEOUT)
})
