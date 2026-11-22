import { DEFAULT_UMI_OCR_ENDPOINT } from '../db/schema'

/**
 * Client for the HTTP API of Umi-OCR (github.com/hiroi-sora/Umi-OCR).
 *
 * Umi-OCR is a desktop OCR program that runs entirely offline and exposes a
 * local HTTP server (port 1224 by default). Nothing here calls the internet:
 * the picture goes from the browser to the local Umi-OCR process.
 *
 * API reference: POST `/api/ocr` with `{ base64, options }`; the response is
 * `{ code, data, time }`, where `code` is 100 on success and 101 when the
 * image contains no text.
 */

const OCR_TIMEOUT_MS = 60_000
const TEST_TIMEOUT_MS = 8_000

/** A friendlier error than a bare `TypeError: Failed to fetch`. */
export class UmiOcrError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UmiOcrError'
  }
}

export interface UmiOcrImage {
  /** Raw base64, without the `data:image/…;base64,` prefix. */
  base64: string
  mimeType?: string
}

export interface UmiOcrResult {
  text: string
  /** How long the OCR engine took, in milliseconds (null if unreported). */
  elapsedMs: number | null
}

export interface UmiOcrLanguage {
  /** The value to pass as `ocr.language` (e.g. `models/config_en.txt`). */
  value: string
  label: string
}

export interface UmiOcrStatus {
  endpoint: string
  /** Languages advertised by the installed OCR engine, if it reports any. */
  languages: UmiOcrLanguage[]
}

/**
 * Accepts `127.0.0.1:1224`, `http://127.0.0.1:1224/`, a URL that already ends
 * in `/api/ocr`, or an empty string (the default).
 */
export function normalizeUmiOcrEndpoint(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return DEFAULT_UMI_OCR_ENDPOINT

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  return withScheme
    .replace(/\/+$/, '')
    .replace(/\/api\/ocr$/i, '')
}

/**
 * Umi-OCR escapes newlines inside its JSON string. A few HTTP stacks turn the
 * escaped `\n` back into real line breaks, which makes `JSON.parse` fail — so
 * retry once with those breaks escaped again.
 */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    try {
      return JSON.parse(raw.replace(/\r?\n/g, '\\n'))
    } catch {
      throw new UmiOcrError('Umi-OCR 返回的内容无法解析，请确认服务地址指向的是 Umi-OCR。')
    }
  }
}

async function request(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let response: Response
  try {
    response = await fetch(url, { ...init, signal: controller.signal })
  } catch {
    if (controller.signal.aborted) {
      throw new UmiOcrError(
        `Umi-OCR 在 ${Math.round(timeoutMs / 1000)} 秒内没有响应。图片太大或 OCR 引擎忙时可以稍后重试。`,
      )
    }
    throw new UmiOcrError(
      `无法连接 Umi-OCR（${url}）。请确认 Umi-OCR 正在运行，并在「全局设置 → 高级」中开启 HTTP 服务。` +
        '如果本页面是以 HTTPS 打开的，浏览器可能会拦截对 http:// 本机地址的请求。',
    )
  } finally {
    clearTimeout(timer)
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new UmiOcrError(
      `Umi-OCR 返回 HTTP ${response.status}${detail.trim() ? `：${detail.trim().slice(0, 160)}` : ''}`,
    )
  }

  const raw = await response.text()
  return parseJson(raw)
}

/**
 * Reads one image with Umi-OCR.
 *
 * Umi-OCR is asked for `data.format: "text"`, but an engine that ignores the
 * option still returns its block list — both shapes are accepted.
 */
export async function recognizeWithUmiOcr(
  image: UmiOcrImage,
  endpoint: string = DEFAULT_UMI_OCR_ENDPOINT,
  options: { timeoutMs?: number } = {},
): Promise<UmiOcrResult> {
  const base = normalizeUmiOcrEndpoint(endpoint)
  const payload = await request(
    `${base}/api/ocr`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64: image.base64,
        options: { 'data.format': 'text' },
      }),
    },
    options.timeoutMs ?? OCR_TIMEOUT_MS,
  )

  if (!payload || typeof payload !== 'object') {
    throw new UmiOcrError('Umi-OCR 返回了无法识别的数据。')
  }

  const { code, data, time } = payload as {
    code?: unknown
    data?: unknown
    time?: unknown
  }

  if (code === 101) {
    throw new UmiOcrError('图片里没有识别到文字，换一张更清晰、文字更完整的图片试试。')
  }
  if (code !== 100) {
    const reason = typeof data === 'string' && data.trim() ? data.trim() : '未知错误'
    throw new UmiOcrError(`Umi-OCR 识别失败（${String(code)}）：${reason}`)
  }

  const text = ocrDataToText(data)
  if (!text) {
    throw new UmiOcrError('Umi-OCR 没有返回文字内容。')
  }

  return {
    text,
    elapsedMs: typeof time === 'number' ? Math.round(time * 1000) : null,
  }
}

/** Accepts both `data.format: "text"` and the detailed block list. */
function ocrDataToText(data: unknown): string {
  if (typeof data === 'string') return data.trim()
  if (!Array.isArray(data)) return ''

  return data
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      const { text, end } = block as { text?: unknown; end?: unknown }
      if (typeof text !== 'string') return ''
      return text + (typeof end === 'string' ? end : '')
    })
    .join('')
    .trim()
}

/**
 * Checks that Umi-OCR answers and reports the OCR models it offers.
 *
 * The options endpoint is a harmless GET, so it can be used by a "test
 * connection" button without sending a picture.
 */
export async function testUmiOcr(
  endpoint: string = DEFAULT_UMI_OCR_ENDPOINT,
  options: { timeoutMs?: number } = {},
): Promise<UmiOcrStatus> {
  const base = normalizeUmiOcrEndpoint(endpoint)
  const payload = await request(
    `${base}/api/ocr/get_options`,
    { method: 'GET' },
    options.timeoutMs ?? TEST_TIMEOUT_MS,
  )

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new UmiOcrError('该地址响应了，但看起来不是 Umi-OCR 的 HTTP 接口。')
  }

  return { endpoint: base, languages: readLanguages(payload as Record<string, unknown>) }
}

function readLanguages(options: Record<string, unknown>): UmiOcrLanguage[] {
  const language = options['ocr.language']
  if (!language || typeof language !== 'object') return []

  const list = (language as Record<string, unknown>).optionsList
  if (!Array.isArray(list)) return []

  return list.flatMap((item) => {
    if (!Array.isArray(item) || item.length === 0) return []
    const value = String(item[0])
    const label = item[1] === undefined ? value : String(item[1])
    return [{ value, label }]
  })
}
