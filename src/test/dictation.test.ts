import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/db'
import { cardsRepo, reviewLogsRepo } from '../db/repo'
import { DEFAULT_SETTINGS, type Card } from '../db/schema'
import { createNewCard } from '../fsrs/scheduler'
import { uid } from '../lib/id'
import { useSettings } from '../store/settings'
import { useStudy } from '../store/study'
import { BrokenProvider, FakeProvider } from './fakeProvider'

const schedulerOptions = { desiredRetention: 0.9, maximumInterval: 36500 }

async function seedLanguageCard(prompt: string, answer: string): Promise<Card> {
  const card = await createNewCard(schedulerOptions, uid('card'))
  card.prompt = prompt
  card.answer = answer
  await cardsRepo.put(card)
  return card
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  useSettings.setState({
    settings: { ...DEFAULT_SETTINGS, apiKey: '' },
    loaded: true,
  })
  useStudy.getState().reset()
})

describe('听写卡片的本地检查', () => {
  it('检查前不显示答案，检查后给出建议档位', async () => {
    const card = await seedLanguageCard('apple', '苹果')
    useStudy.getState().start([card])

    expect(useStudy.getState().revealed).toBe(false)
    expect(useStudy.getState().localCheck).toBeNull()

    useStudy.getState().setUserAnswer('苹果')
    useStudy.getState().checkLocally()

    const state = useStudy.getState()
    expect(state.revealed).toBe(true)
    expect(state.localCheck?.verdict).toBe('correct')
    expect(state.suggestedGrade).toBe('good')
    // 本地检查绝不能被记成 AI 评判。
    expect(state.judgement).toBeNull()
    expect(await reviewLogsRepo.count()).toBe(0)

    await useStudy.getState().submit('good')

    const logs = await reviewLogsRepo.listRecent(1)
    expect(logs[0].mode).toBe('self')
    expect(logs[0].aiVerdict).toBeUndefined()
    expect(logs[0].rating).toBe(3)
  })

  it('部分正确建议「困难」，错误建议「重来」，不确定不强迫选档', async () => {
    const card = await seedLanguageCard('apple', '苹果')

    useStudy.getState().start([card])
    useStudy.getState().setUserAnswer('水果')
    useStudy.getState().checkLocally()
    expect(useStudy.getState().localCheck?.verdict).toBe('uncertain')
    expect(useStudy.getState().suggestedGrade).toBeNull()

    useStudy.getState().setUserAnswer('apple')
    useStudy.getState().checkLocally()
    expect(useStudy.getState().localCheck?.verdict).toBe('incorrect')
    expect(useStudy.getState().suggestedGrade).toBe('again')

    // 拼写接近只在作答语言正确时才可能是「部分正确」。
    const reverse = await seedLanguageCard('苹果', 'apple')
    useStudy.getState().start([reverse])
    useStudy.getState().setUserAnswer('appl')
    useStudy.getState().checkLocally()
    expect(useStudy.getState().localCheck?.verdict).toBe('partial')
    expect(useStudy.getState().suggestedGrade).toBe('hard')
  })

  it('修改答案会让旧的检查结果失效，可以重新检查', async () => {
    const card = await seedLanguageCard('apple', '苹果')
    useStudy.getState().start([card])

    useStudy.getState().setUserAnswer('apple')
    useStudy.getState().checkLocally()
    expect(useStudy.getState().localCheck?.verdict).toBe('incorrect')

    useStudy.getState().setUserAnswer('苹果')
    expect(useStudy.getState().localCheck).toBeNull()
    expect(useStudy.getState().suggestedGrade).toBeNull()
    expect(useStudy.getState().judgement).toBeNull()
    expect(useStudy.getState().judgeError).toBeNull()
    // 参考答案已经看过，重新检查时继续显示是合理的。
    expect(useStudy.getState().revealed).toBe(true)

    useStudy.getState().checkLocally()
    expect(useStudy.getState().localCheck?.verdict).toBe('correct')
    expect(useStudy.getState().suggestedGrade).toBe('good')
  })
})

describe('听写卡片上的可选 AI 评判', () => {
  it('AI 失败时保留本地建议，学习流程不中断', async () => {
    const card = await seedLanguageCard('apple', '苹果')
    useStudy.getState().start([card])
    useStudy.getState().setUserAnswer('苹果')
    useStudy.getState().checkLocally()

    await useStudy.getState().judge(new BrokenProvider())

    const state = useStudy.getState()
    expect(state.judgement).toBeNull()
    expect(state.judgeError).toContain('手动评分')
    expect(state.suggestedGrade).toBe('good')
    expect(state.revealed).toBe(true)

    // 手动评分仍然能正常写入 FSRS。
    await useStudy.getState().submit('good')
    const logs = await reviewLogsRepo.listRecent(1)
    expect(logs[0].mode).toBe('self')
  })

  it('AI 成功后只提供建议，最终档位仍由用户提交', async () => {
    const card = await seedLanguageCard('apple', '苹果')
    useStudy.getState().start([card])
    useStudy.getState().setUserAnswer('苹果')
    useStudy.getState().checkLocally()

    await useStudy.getState().judge(
      new FakeProvider({
        judgement: { verdict: 'correct', feedback: '翻译正确。', suggestedRating: 4 },
      }),
    )

    expect(useStudy.getState().judgement?.verdict).toBe('correct')
    expect(useStudy.getState().suggestedGrade).toBe('easy')
    expect(await reviewLogsRepo.count()).toBe(0)

    await useStudy.getState().submit('easy')
    const logs = await reviewLogsRepo.listRecent(1)
    expect(logs[0].mode).toBe('ai')
    expect(logs[0].aiVerdict).toBe('correct')
    expect(logs[0].aiSuggestedRating).toBe(4)
    expect(logs[0].rating).toBe(4)
  })

  it('AI 评判进行中不能提交档位', async () => {
    const card = await seedLanguageCard('apple', '苹果')
    useStudy.getState().start([card])
    useStudy.getState().setUserAnswer('苹果')
    useStudy.getState().checkLocally()

    useStudy.setState({ judging: true })
    await useStudy.getState().submit('good')

    expect(await reviewLogsRepo.count()).toBe(0)
  })
})
