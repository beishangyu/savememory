import { describe, expect, it } from 'vitest'
import {
  checkLanguageAnswer,
  detectLanguageDirection,
  normalizeLanguageAnswer,
  type LanguageCheckInput,
} from '../services/answerCheck'

function check(overrides: Partial<LanguageCheckInput> = {}) {
  const result = checkLanguageAnswer({
    prompt: 'apple',
    reference: '苹果',
    userAnswer: '苹果',
    ...overrides,
  })
  if (!result) throw new Error('expected a language card')
  return result
}

describe('语言卡片识别', () => {
  it('只把跨语言的问答卡当作语言卡', () => {
    expect(detectLanguageDirection('apple', '苹果')).toBe('en-to-zh')
    expect(detectLanguageDirection('苹果', 'apple')).toBe('zh-to-en')
    expect(detectLanguageDirection('苹果', '苹果')).toBeNull()
    expect(detectLanguageDirection('apple', 'apple')).toBeNull()
    expect(detectLanguageDirection('TCP 是什么？', '传输控制协议')).toBeNull()
  })

  it('普通中文问答卡返回 null，不进入听写流程', () => {
    expect(
      checkLanguageAnswer({
        prompt: 'TCP 是什么？',
        reference: '传输控制协议',
        userAnswer: '传输控制协议',
      }),
    ).toBeNull()
  })
})

describe('本地答案归一化', () => {
  it('忽略大小写、全半角和首尾空白', () => {
    expect(normalizeLanguageAnswer('  ＡＰＰＬＥ  ')).toBe('apple')
  })

  it('忽略中英文标点与空格', () => {
    expect(check({ userAnswer: ' 苹果。 ' }).verdict).toBe('correct')
    expect(check({ prompt: '苹果', reference: 'apple', userAnswer: 'Apple!' }).verdict).toBe(
      'correct',
    )
    expect(
      check({ prompt: '苹果', reference: 'apple', userAnswer: 'a p p l e' }).verdict,
    ).toBe('correct')
  })

  it('接受完整释义中的任意一个义项', () => {
    expect(
      check({
        prompt: 'abandon',
        reference: '丢弃；放弃；抛弃',
        userAnswer: '放弃',
      }).verdict,
    ).toBe('correct')
  })

  it('接受英文冠词、不定式 to 和简单复数', () => {
    expect(check({ prompt: '苹果', reference: 'apple', userAnswer: 'an apple' }).verdict).toBe(
      'correct',
    )
    expect(check({ prompt: '去', reference: 'go', userAnswer: 'to go' }).verdict).toBe('correct')
    expect(check({ prompt: '苹果', reference: 'apple', userAnswer: 'apples' }).verdict).toBe(
      'correct',
    )
    expect(check({ prompt: '盒子', reference: 'box', userAnswer: 'boxes' }).verdict).toBe(
      'correct',
    )
  })

  it('忽略中文量词前缀和词尾「的」', () => {
    expect(
      check({ prompt: 'apple', reference: '苹果', userAnswer: '一种苹果' }).verdict,
    ).toBe('correct')
    expect(
      check({ prompt: 'able', reference: '有能力的', userAnswer: '有能力' }).verdict,
    ).toBe('correct')
  })

  it('接受显式维护的同义词', () => {
    expect(
      check({ prompt: '开始', reference: 'begin', userAnswer: 'start' }).verdict,
    ).toBe('correct')
    expect(
      check({ prompt: 'apple', reference: '高兴；开心', userAnswer: '快乐' }).verdict,
    ).toBe('correct')
  })
})

describe('本地判卷的档位', () => {
  it('拼写接近时给出「部分正确」，而不是直接判错', () => {
    const result = check({ prompt: '苹果', reference: 'apple', userAnswer: 'appl' })
    expect(result.verdict).toBe('partial')
  })

  it('中文只答出一部分时给出「部分正确」', () => {
    const result = check({ prompt: 'apple', reference: '苹果', userAnswer: '苹果树' })
    expect(result.verdict).toBe('partial')
  })

  it('无法证明等价时返回「无法确定」，不误判为错误', () => {
    expect(check({ userAnswer: '水果' }).verdict).toBe('uncertain')
    expect(
      check({ prompt: '苹果', reference: 'apple', userAnswer: 'fruit' }).verdict,
    ).toBe('uncertain')
  })

  it('只有确实能判断时才给出「错误」', () => {
    expect(check({ userAnswer: '' }).verdict).toBe('incorrect')
    expect(check({ userAnswer: 'apple' }).verdict).toBe('incorrect')
    expect(
      check({ prompt: '苹果', reference: 'apple', userAnswer: '苹果' }).verdict,
    ).toBe('incorrect')
  })

  it('检查结果附带参考答案和可接受的其它写法', () => {
    const result = check({ prompt: 'abandon', reference: '丢弃；放弃；抛弃', userAnswer: '放弃' })
    expect(result.reference).toBe('丢弃；放弃；抛弃')
    expect(result.accepted).toContain('丢弃')
    expect(result.accepted).toContain('抛弃')
  })
})
