import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_UMI_OCR_ENDPOINT } from '../db/schema'
import {
  normalizeUmiOcrEndpoint,
  recognizeWithUmiOcr,
  testUmiOcr,
  UmiOcrError,
} from '../services/umiOcr'

afterEach(() => {
  vi.unstubAllGlobals()
})

const image = { base64: 'Zm9v', mimeType: 'image/png' }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Umi-OCR 地址', () => {
  it('留空使用默认地址', () => {
    expect(normalizeUmiOcrEndpoint('')).toBe(DEFAULT_UMI_OCR_ENDPOINT)
    expect(normalizeUmiOcrEndpoint('   ')).toBe(DEFAULT_UMI_OCR_ENDPOINT)
  })

  it('接受不带协议的 host:port', () => {
    expect(normalizeUmiOcrEndpoint('127.0.0.1:1224')).toBe('http://127.0.0.1:1224')
  })

  it('去掉结尾斜杠与多余的 /api/ocr', () => {
    expect(normalizeUmiOcrEndpoint('http://127.0.0.1:1224/')).toBe(
      'http://127.0.0.1:1224',
    )
    expect(normalizeUmiOcrEndpoint('http://127.0.0.1:1224/api/ocr')).toBe(
      'http://127.0.0.1:1224',
    )
    expect(normalizeUmiOcrEndpoint('https://192.168.1.9:1224/api/ocr/')).toBe(
      'https://192.168.1.9:1224',
    )
  })

  it('保留局域网地址和协议', () => {
    expect(normalizeUmiOcrEndpoint('https://umi.lan:1224')).toBe('https://umi.lan:1224')
  })
})

describe('识别图片', () => {
  it('按 Umi-OCR 的协议发送 base64，并返回识别文字', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe('http://127.0.0.1:1224/api/ocr')
      const body = JSON.parse(String(init?.body)) as {
        base64: string
        options: Record<string, unknown>
      }
      expect(body.base64).toBe('Zm9v')
      expect(body.options['data.format']).toBe('text')
      return jsonResponse({
        code: 100,
        data: 'apple - 苹果\nbanana - 香蕉',
        time: 0.42,
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await recognizeWithUmiOcr(image, '127.0.0.1:1224')

    expect(result.text).toBe('apple - 苹果\nbanana - 香蕉')
    expect(result.elapsedMs).toBe(420)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('引擎返回详细文本块时也能拼成文字', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          code: 100,
          data: [
            { text: 'apple', end: '\n' },
            { text: 'banana', end: '' },
          ],
        }),
      ),
    )

    const result = await recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT)

    expect(result.text).toBe('apple\nbanana')
  })

  it('修复被 HTTP 库还原成真实换行的 JSON', async () => {
    // Umi-OCR escapes newlines as `\n` inside the JSON string; some stacks
    // turn them into real line breaks, which `JSON.parse` rejects.
    const raw = '{"code":100,"data":"line1\nline2"}'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(raw, { status: 200 })),
    )

    const result = await recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT)

    expect(result.text).toBe('line1\nline2')
  })

  it('code=101 给出「没有识别到文字」的说明', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ code: 101, data: '无文本' })),
    )

    await expect(
      recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT),
    ).rejects.toThrow(/没有识别到文字/)
  })

  it('其他错误码带上引擎给出的原因', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ code: 902, data: '识别器子进程已崩溃' }),
      ),
    )

    await expect(
      recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT),
    ).rejects.toThrow(/902.*识别器子进程已崩溃/)
  })

  it('HTTP 错误不会抛出原始异常', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('service unavailable', { status: 503 })),
    )

    await expect(
      recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT),
    ).rejects.toThrow(/HTTP 503/)
  })

  it('连不上时提示检查 Umi-OCR 的 HTTP 服务', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    await expect(
      recognizeWithUmiOcr(image, 'http://127.0.0.1:1224'),
    ).rejects.toBeInstanceOf(UmiOcrError)
    await expect(
      recognizeWithUmiOcr(image, 'http://127.0.0.1:1224'),
    ).rejects.toThrow(/无法连接 Umi-OCR.*HTTP 服务/)
  })

  it('超时会中止请求并给出可读提示', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          }),
      ),
    )

    await expect(
      recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT, { timeoutMs: 5 }),
    ).rejects.toThrow(/没有响应/)
  })

  it('无法解析的响应用 UmiOcrError 表示', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>not json</html>', { status: 200 })),
    )

    await expect(
      recognizeWithUmiOcr(image, DEFAULT_UMI_OCR_ENDPOINT),
    ).rejects.toBeInstanceOf(UmiOcrError)
  })
})

describe('测试连接', () => {
  it('调用 get_options 并解析可用模型', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toBe('http://127.0.0.1:1224/api/ocr/get_options')
      return jsonResponse({
        'ocr.language': {
          title: '语言/模型库',
          optionsList: [
            ['models/config_chinese.txt', '简体中文'],
            ['models/config_en.txt', 'English'],
          ],
        },
        'ocr.cls': { type: 'boolean', default: false },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const status = await testUmiOcr('127.0.0.1:1224/')

    expect(status.endpoint).toBe('http://127.0.0.1:1224')
    expect(status.languages).toEqual([
      { value: 'models/config_chinese.txt', label: '简体中文' },
      { value: 'models/config_en.txt', label: 'English' },
    ])
  })

  it('响应不是 Umi-OCR 的接口时报错', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(['not', 'an', 'object'])),
    )

    await expect(testUmiOcr(DEFAULT_UMI_OCR_ENDPOINT)).rejects.toThrow(
      /不是 Umi-OCR/,
    )
  })
})
