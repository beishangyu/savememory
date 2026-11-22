// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { db } from '../db/db'
import { cardsRepo } from '../db/repo'
import { DEFAULT_SETTINGS } from '../db/schema'
import { useSettings } from '../store/settings'
import { useStudy } from '../store/study'

beforeEach(async () => {
  await db.delete()
  await db.open()
  useSettings.setState({
    settings: { ...DEFAULT_SETTINGS, apiKey: '' },
    loaded: true,
  })
  useStudy.getState().reset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The OCR panel, found by its heading. */
function ocrPanel(): HTMLElement {
  const heading = screen.getByRole('heading', { name: '图片识别录入' })
  return heading.closest('section') as HTMLElement
}

/** Uploads a tiny PNG through the panel's file input. */
async function uploadImage(user: ReturnType<typeof userEvent.setup>) {
  const input = ocrPanel().querySelector('input[type="file"]') as HTMLInputElement
  await user.upload(
    input,
    new File([new Uint8Array([1, 2, 3, 4])], 'words.png', { type: 'image/png' }),
  )
  await screen.findByAltText('待识别的词表图片')
}

function stubOcrText(text: string) {
  const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url).endsWith('/api/ocr')) {
      return new Response(
        JSON.stringify({ code: 100, data: text, time: 0.3 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`unexpected request: ${String(url)}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('图片识别录入（Umi-OCR）', () => {
  it('提供 Umi-OCR 的下载链接', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: '导入' })

    const link = screen.getByRole('link', { name: '下载 Umi-OCR' })
    expect(link.getAttribute('href')).toBe(
      'https://github.com/hiroi-sora/Umi-OCR/releases/latest',
    )
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noreferrer')
  })

  it('识别图片后生成卡片，并把原图保存在材料里', async () => {
    const user = userEvent.setup()
    const fetchMock = stubOcrText('apple - 苹果\nbanana - 香蕉')

    render(<App />)
    await screen.findByRole('heading', { name: '导入' })
    await uploadImage(user)

    await user.click(screen.getByRole('button', { name: '识别文字' }))

    const textarea = (await screen.findByLabelText(
      '识别出的文字（可以修改）',
    )) as HTMLTextAreaElement
    expect(textarea.value).toBe('apple - 苹果\nbanana - 香蕉')
    expect(screen.getByText(/识别完成（0\.3 秒），共 2 行/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '用识别结果生成卡片' }))

    expect(
      await screen.findByText(/已生成 4 张卡片（2 个词条），含双向卡片/),
    ).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(await cardsRepo.count()).toBe(4)

    const sources = await db.sources.toArray()
    expect(sources).toHaveLength(1)
    expect(sources[0].kind).toBe('image')
    expect(sources[0].image?.size).toBe(4)
    expect(sources[0].imageMimeType).toBe('image/png')
    expect(sources[0].textExtractedFromImage).toBe(true)
    expect(sources[0].text).toBe('apple - 苹果\nbanana - 香蕉')
  })

  it('识别结果可以先修改再导入', async () => {
    const user = userEvent.setup()
    stubOcrText('appel - 苹果')

    render(<App />)
    await screen.findByRole('heading', { name: '导入' })
    await uploadImage(user)
    await user.click(screen.getByRole('button', { name: '识别文字' }))

    const textarea = await screen.findByLabelText('识别出的文字（可以修改）')
    await user.clear(textarea)
    await user.type(textarea, 'apple - 苹果')

    // 实时预览会用修正后的文字。
    expect(screen.getByText('已识别 1 条')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '用识别结果生成卡片' }))

    expect(
      await screen.findByText(/已生成 2 张卡片（1 个词条）/),
    ).toBeTruthy()
    const cards = await db.cards.toArray()
    expect(cards.map((card) => card.prompt).sort()).toEqual(['apple', '苹果'])
  })

  it('Umi-OCR 没启动时显示可读的错误，而不是崩溃', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    render(<App />)
    await screen.findByRole('heading', { name: '导入' })
    await uploadImage(user)
    await user.click(screen.getByRole('button', { name: '识别文字' }))

    expect(await screen.findByText(/无法连接 Umi-OCR/)).toBeTruthy()
    expect(await cardsRepo.count()).toBe(0)
    // 图片还在，方便用户改完地址再试。
    expect(screen.getByAltText('待识别的词表图片')).toBeTruthy()
  })

  it('没有 API Key 也能走完整条图片导入链路', async () => {
    const user = userEvent.setup()
    stubOcrText('hello - 你好')

    render(<App />)
    await screen.findByRole('heading', { name: '导入' })
    await uploadImage(user)
    await user.click(screen.getByRole('button', { name: '识别文字' }))
    await user.click(screen.getByRole('button', { name: '用识别结果生成卡片' }))

    await screen.findByText(/已生成 2 张卡片（1 个词条）/)
    expect(document.querySelector('.alert-error')).toBeNull()
    expect(useSettings.getState().settings.apiKey).toBe('')
  })
})

describe('Umi-OCR 设置', () => {
  it('可以测试连接并显示服务地址', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        expect(String(url)).toBe('http://127.0.0.1:1224/api/ocr/get_options')
        return new Response(
          JSON.stringify({
            'ocr.language': {
              optionsList: [
                ['models/config_chinese.txt', '简体中文'],
                ['models/config_en.txt', 'English'],
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    render(<App />)
    await screen.findByRole('heading', { name: '导入' })

    await user.click(screen.getByRole('button', { name: '设置' }))
    await screen.findByRole('heading', { name: '设置' })

    await user.click(screen.getByRole('button', { name: '测试 Umi-OCR' }))

    expect(
      await screen.findByText(/连接成功：http:\/\/127\.0\.0\.1:1224，可用模型 2 个/),
    ).toBeTruthy()
  })
})
