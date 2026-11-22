import { useEffect, useRef, useState } from 'react'
import { SyncPanel } from '../components/SyncPanel'
import { WebDavPanel } from '../components/WebDavPanel'
import {
  DEFAULT_UMI_OCR_ENDPOINT,
  type ProviderKind,
  type QuestionType,
  type Settings,
} from '../db/schema'
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_VISION_MODEL,
  providerFromSettings,
} from '../llm'
import { downloadBackup, importBackup } from '../services/backup'
import {
  getReminderPermission,
  requestReminderPermission,
} from '../services/reminder'
import { testUmiOcr } from '../services/umiOcr'
import { useSettings } from '../store/settings'
import { buildLabel } from '../version'

type Draft = Omit<Settings, 'id'>

const QUESTION_TYPE_OPTIONS: Array<{ key: QuestionType; label: string; hint: string }> = [
  { key: 'qa', label: '问答', hint: '直接提问，最基础的提取' },
  { key: 'cloze', label: '填空', hint: '挖掉原文中的关键词' },
  { key: 'choice', label: '单选', hint: '4 个选项，干扰项要像对的' },
  { key: 'truefalse', label: '判断', hint: '陈述句真假，错误陈述像对的' },
  { key: 'feynman', label: '费曼追问', hint: '用自己的话讲清 + 指出常见误解' },
]

const REMINDER_PERMISSION_LABEL: Record<string, string> = {
  default: '尚未询问',
  granted: '已允许',
  denied: '已拒绝',
  unsupported: '不支持',
}

export default function SettingsPage() {
  const settings = useSettings((state) => state.settings)
  const save = useSettings((state) => state.save)
  const load = useSettings((state) => state.load)

  const [draft, setDraft] = useState<Draft>(() => ({
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    model: settings.model,
    visionModel: settings.visionModel,
    apiKey: settings.apiKey,
    desiredRetention: settings.desiredRetention,
    maximumInterval: settings.maximumInterval,
    questionsPerConcept: settings.questionsPerConcept,
    gradingMode: settings.gradingMode,
    questionTypes: settings.questionTypes,
    sessionOrder: settings.sessionOrder,
    remindersEnabled: settings.remindersEnabled,
    inkColor: settings.inkColor,
    inkPressure: settings.inkPressure,
    ocrEndpoint: settings.ocrEndpoint,
    umiOcrEndpoint: settings.umiOcrEndpoint,
    webdavUrl: settings.webdavUrl,
    webdavUsername: settings.webdavUsername,
    webdavPassword: settings.webdavPassword,
  }))
  const [status, setStatus] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [backupStatus, setBackupStatus] = useState<string | null>(null)
  const [backupBusy, setBackupBusy] = useState(false)
  const [reminderStatus, setReminderStatus] = useState<string | null>(null)
  const [ocrStatus, setOcrStatus] = useState<string | null>(null)
  const [ocrTesting, setOcrTesting] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setDraft({
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      visionModel: settings.visionModel,
      apiKey: settings.apiKey,
      desiredRetention: settings.desiredRetention,
      maximumInterval: settings.maximumInterval,
      questionsPerConcept: settings.questionsPerConcept,
      gradingMode: settings.gradingMode,
      questionTypes: settings.questionTypes,
      sessionOrder: settings.sessionOrder,
      remindersEnabled: settings.remindersEnabled,
      inkColor: settings.inkColor,
      inkPressure: settings.inkPressure,
      ocrEndpoint: settings.ocrEndpoint,
      umiOcrEndpoint: settings.umiOcrEndpoint,
      webdavUrl: settings.webdavUrl,
      webdavUsername: settings.webdavUsername,
      webdavPassword: settings.webdavPassword,
    })
  }, [settings])

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  const switchProvider = (provider: ProviderKind) => {
    setDraft((current) => ({
      ...current,
      provider,
      baseUrl: DEFAULT_BASE_URL[provider],
      model: DEFAULT_MODEL[provider],
      visionModel: current.visionModel,
    }))
  }

  const handleSave = async () => {
    await save(draft)
    setStatus('设置已保存（保存在本地）')
  }

  const handleTest = async () => {
    setTesting(true)
    setStatus(null)
    try {
      const provider = providerFromSettings({ ...draft, id: 'settings' })
      const reply = await provider.generate(
        [
          { role: 'system', text: '只回复一个 JSON 对象。' },
          { role: 'user', text: '回复 {"ok":true} 这个 JSON 对象即可。' },
        ],
        { json: true, temperature: 0, maxTokens: 64 },
      )
      setStatus(`连接成功。模型回复：${reply.slice(0, 120)}`)
    } catch (err) {
      setStatus(`连接失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setTesting(false)
    }
  }

  const handleTestOcr = async () => {
    setOcrTesting(true)
    setOcrStatus(null)
    try {
      const status = await testUmiOcr(draft.umiOcrEndpoint)
      const languages =
        status.languages.length > 0 ? `，可用模型 ${status.languages.length} 个` : ''
      setOcrStatus(`连接成功：${status.endpoint}${languages}`)
    } catch (err) {
      setOcrStatus(`连接失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setOcrTesting(false)
    }
  }

  const handleExport = async () => {
    setBackupBusy(true)
    setBackupStatus(null)
    try {
      const counts = await downloadBackup()
      setBackupStatus(
        `已导出 ${counts.sources} 份材料、${counts.concepts} 个概念、${counts.cards} 张卡片、${counts.reviewLogs} 条复习记录、${counts.memos} 条备忘录。`,
      )
    } catch (err) {
      setBackupStatus(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBackupBusy(false)
    }
  }

  const handleImport = async (file: File) => {
    setBackupBusy(true)
    setBackupStatus(null)
    try {
      const counts = await importBackup(file)
      // Pull the restored settings into the store so the UI reflects them.
      await load()
      setBackupStatus(
        `已恢复 ${counts.sources} 份材料、${counts.concepts} 个概念、${counts.cards} 张卡片、${counts.reviewLogs} 条复习记录、${counts.memos} 条备忘录。`,
      )
    } catch (err) {
      setBackupStatus(`导入失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBackupBusy(false)
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>设置</h1>
        <p className="muted">
          全部功能都在本机运行，不需要登录，也不需要 API Key。所有数据保存在浏览器本地。
        </p>
      </header>

      {/* ── 记忆调度（核心，放在最显眼处）────────────── */}
      <section className="panel">
        <h2>记忆调度</h2>
        <p className="muted small">
          复习间隔由 FSRS 算法自动安排。这里的参数决定它安排得有多紧。
        </p>

        <label className="field">
          <span className="field-label">
            目标记忆保持率（{draft.desiredRetention.toFixed(2)}）—— 越高，复习越频繁
          </span>
          <input
            type="range"
            min={0.7}
            max={0.97}
            step={0.01}
            value={draft.desiredRetention}
            onChange={(event) => update('desiredRetention', Number(event.target.value))}
          />
          <span className="field-help">
            0.90 是通用值：约 90% 的记忆在复习时仍然记得住。想要更扎实就调高。
          </span>
        </label>

        <label className="field">
          <span className="field-label">最大复习间隔（天）</span>
          <input
            type="number"
            min={1}
            max={36500}
            value={draft.maximumInterval}
            onChange={(event) => update('maximumInterval', Number(event.target.value))}
          />
          <span className="field-help">
            一张卡片最长隔多久再出现。熟练的卡片间隔会自然变长，但不会超过这个上限。
          </span>
        </label>

        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存设置
          </button>
        </div>
      </section>

      {/* ── 图片识别（本地 Umi-OCR）────────────────────── */}
      <section className="panel">
        <h2>图片识别（Umi-OCR）</h2>
        <p className="muted small">
          「导入 → 图片识别录入」会把词表照片交给本机的 Umi-OCR 识别成文字，再走纯本地的
          词表解析。Umi-OCR 开源、离线运行，图片不会离开这台电脑，也不需要 API Key。
        </p>

        <label className="field">
          <span className="field-label">Umi-OCR 服务地址</span>
          <input
            value={draft.umiOcrEndpoint}
            onChange={(event) => update('umiOcrEndpoint', event.target.value)}
            placeholder={DEFAULT_UMI_OCR_ENDPOINT}
            autoComplete="off"
          />
          <span className="field-help">
            默认 {DEFAULT_UMI_OCR_ENDPOINT}。在 Umi-OCR 的「全局设置 → 高级」里确认 HTTP
            服务已开启；留空则使用默认地址。手机或平板访问时，这里要填运行 Umi-OCR
            那台电脑的局域网地址，并把 Umi-OCR 的主机设为「任何可用地址」。
          </span>
        </label>

        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存设置
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleTestOcr}
            disabled={ocrTesting}
          >
            {ocrTesting ? '测试中…' : '测试 Umi-OCR'}
          </button>
        </div>

        {ocrStatus && (
          <div
            className={`alert ${
              ocrStatus.startsWith('连接成功') ? 'alert-ok' : 'alert-error'
            }`}
          >
            {ocrStatus}
          </div>
        )}
      </section>

      {/* ── AI 设置（实验性，默认收起）────────────────── */}
      <details className="panel experimental">
        <summary>
          <span>高级 / 实验性 AI 设置</span>
          <span className="chip chip-experimental">暂不维护</span>
        </summary>

        <p className="muted small">
          这些配置只影响「实验性：AI 材料生成」与「实验性：AI 评判」。
          不填任何一项，应用依然可以完整使用 —— 批量词表导入与闪卡复习都是纯本地的。
        </p>

        <div className="field">
          <span className="field-label">接口类型</span>
          <div className="segmented">
            <button
              type="button"
              className={draft.provider === 'openai' ? 'active' : ''}
              onClick={() => switchProvider('openai')}
            >
              OpenAI 兼容
            </button>
            <button
              type="button"
              className={draft.provider === 'gemini' ? 'active' : ''}
              onClick={() => switchProvider('gemini')}
            >
              Gemini
            </button>
          </div>
        </div>

        <label className="field">
          <span className="field-label">Base URL</span>
          <input
            value={draft.baseUrl}
            onChange={(event) => update('baseUrl', event.target.value)}
            placeholder={DEFAULT_BASE_URL[draft.provider]}
          />
        </label>

        <label className="field">
          <span className="field-label">主模型（出题、评判）</span>
          <input
            value={draft.model}
            onChange={(event) => update('model', event.target.value)}
            placeholder={DEFAULT_MODEL[draft.provider]}
          />
        </label>

        <label className="field">
          <span className="field-label">视觉模型（读取图片，可留空）</span>
          <input
            value={draft.visionModel}
            onChange={(event) => update('visionModel', event.target.value)}
            placeholder={`留空则使用主模型（建议：${DEFAULT_VISION_MODEL[draft.provider]}）`}
          />
          <span className="field-help">
            留空表示复用主模型。填一个不支持读图的模型时，上传图片会提示改用手动补录文字。
          </span>
        </label>

        <label className="field">
          <span className="field-label">API Key</span>
          <input
            type="password"
            value={draft.apiKey}
            onChange={(event) => update('apiKey', event.target.value)}
            placeholder="sk-…"
            autoComplete="off"
          />
        </label>

        <label className="field">
          <span className="field-label">自定义 OCR 接口（可选，留空即禁用）</span>
          <input
            value={draft.ocrEndpoint}
            onChange={(event) => update('ocrEndpoint', event.target.value)}
            placeholder="https://example.com/ocr"
          />
          <span className="field-help">
            视觉模型不可用时会调用它。约定：POST JSON{' '}
            <code>{'{"image":"data:image/png;base64,…"}'}</code>，期望返回{' '}
            <code>{'{"text":"识别出的文字"}'}</code> 或纯文本。
          </span>
        </label>

        <label className="field">
          <span className="field-label">每个概念出几道题</span>
          <input
            type="number"
            min={1}
            max={10}
            value={draft.questionsPerConcept}
            onChange={(event) => update('questionsPerConcept', Number(event.target.value))}
          />
          <span className="field-help">
            只影响「AI 材料生成」；本地词表导入每个词条固定生成 1~2 张卡。
          </span>
        </label>

        <div className="field">
          <span className="field-label">学习页的 AI 评判</span>
          <div className="segmented">
            <button
              type="button"
              className={draft.gradingMode === 'self' ? 'active' : ''}
              onClick={() => update('gradingMode', 'self')}
            >
              手动自评
            </button>
            <button
              type="button"
              className={draft.gradingMode === 'ai' ? 'active' : ''}
              onClick={() => update('gradingMode', 'ai')}
            >
              AI 评判
            </button>
          </div>
          <span className="field-help">
            只有在这里选了 AI 评判，学习页才会出现「实验性：用 AI 评判我的作答」按钮；
            即使如此，学习页默认仍是经典闪卡流程，需要手动点一次才会启用。
          </span>
        </div>

        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存设置
          </button>
          <button type="button" className="btn" onClick={handleTest} disabled={testing}>
            {testing ? '测试中…' : '测试连接'}
          </button>
        </div>

        {status && <div className="alert alert-ok">{status}</div>}
      </details>

      <section className="panel">
        <h2>出题与练习</h2>

        <div className="field">
          <span className="field-label">允许出哪些题型</span>
          <div className="type-grid">
            {QUESTION_TYPE_OPTIONS.map((option) => {
              const active = draft.questionTypes.includes(option.key)
              return (
                <button
                  key={option.key}
                  type="button"
                  className={`type-btn ${active ? 'active' : ''}`}
                  onClick={() => {
                    const next = active
                      ? draft.questionTypes.filter((key) => key !== option.key)
                      : [...draft.questionTypes, option.key]
                    // At least one format has to stay enabled.
                    if (next.length === 0) return
                    update('questionTypes', next)
                  }}
                  aria-pressed={active}
                >
                  <span className="type-label">{option.label}</span>
                  <span className="type-hint">{option.hint}</span>
                </button>
              )
            })}
          </div>
          <span className="field-help">
            单选与判断题由本地直接判定，不用调用模型；问答、填空与费曼追问走自由文本作答。
          </span>
        </div>

        <div className="field">
          <span className="field-label">一次会话内的卡片顺序</span>
          <div className="segmented">
            <button
              type="button"
              className={draft.sessionOrder === 'interleave' ? 'active' : ''}
              onClick={() => update('sessionOrder', 'interleave')}
            >
              交错练习
            </button>
            <button
              type="button"
              className={draft.sessionOrder === 'due' ? 'active' : ''}
              onClick={() => update('sessionOrder', 'due')}
            >
              按到期顺序
            </button>
          </div>
          <span className="field-help">
            交错练习会把不同主题的卡片交叉排列，避免把一个概念一口气刷到底。
          </span>
        </div>

        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存设置
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>到期提醒</h2>

        <div className="field">
          <span className="field-label">卡片到期时提醒我</span>
          <div className="segmented">
            <button
              type="button"
              className={draft.remindersEnabled ? 'active' : ''}
              onClick={() => update('remindersEnabled', true)}
            >
              开启
            </button>
            <button
              type="button"
              className={!draft.remindersEnabled ? 'active' : ''}
              onClick={() => update('remindersEnabled', false)}
            >
              关闭
            </button>
          </div>
          <span className="field-help">
            提醒只告诉你「有多少张卡片到期」，<strong>不会包含任何卡片内容</strong> ——
            看一眼通知不算复习，否则会悄悄污染复习计划。
          </span>
        </div>

        <div className="row-actions">
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const permission = await requestReminderPermission()
              setReminderStatus(
                permission === 'granted'
                  ? '已获得通知权限，到期时会提醒你。'
                  : permission === 'unsupported'
                    ? '当前浏览器不支持通知，请用应用图标上的徽标查看到期数量。'
                    : '没有获得通知权限，仍可用应用图标上的徽标查看到期数量。',
              )
            }}
          >
            授予通知权限
          </button>
          <span className="muted small">
            当前权限：{REMINDER_PERMISSION_LABEL[getReminderPermission()]}
          </span>
        </div>

        {reminderStatus && <div className="alert alert-ok">{reminderStatus}</div>}

        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存设置
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>数据备份与恢复</h2>
        <p className="muted">
          所有数据都存在这台设备的浏览器里。换手机、清理浏览器数据前，请先导出备份。
        </p>

        <div className="row-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleExport}
            disabled={backupBusy}
          >
            {backupBusy ? '处理中…' : '导出数据'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => importRef.current?.click()}
            disabled={backupBusy}
          >
            导入数据
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden-input"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void handleImport(file)
            }}
          />
        </div>

        <div className="alert alert-warn">
          <strong>导入会覆盖当前的全部本地数据</strong>（材料、概念、卡片、复习记录、备忘录）。
          导入前请先导出一份当前数据以防万一。
        </div>

        <p className="muted small">
          导出文件不包含 API Key —— 密钥不会离开你的设备，恢复后请在「高级 / 实验性 AI
          设置」里重新填写。其它所有内容（含图片）都会完整保存。
        </p>

        {backupStatus && <div className="alert alert-ok">{backupStatus}</div>}
      </section>

      <SyncPanel />

      <WebDavPanel />

      <section className="panel">
        <h2>关于</h2>
        <ul className="about-list">
          <li>
            <strong>调度</strong>：使用 ts-fsrs（FSRS-7）算法，AI 不参与排期。
          </li>
          <li>
            <strong>学习动作</strong>：默认只显示题面，先在脑中回忆，再显示答案。
          </li>
          <li>
            <strong>存储</strong>：IndexedDB（通过 Dexie），数据与图片都留在本机。
          </li>
          <li>
            <strong>多设备</strong>：二维码扫码同步，或通过 WebDAV 备份到自己的网盘。
          </li>
          <li>
            <strong>离线可用</strong>：批量词表导入与闪卡复习完全本地运行，不需要联网。
          </li>
          <li>
            <strong>版本</strong>：{buildLabel()} —— 用来确认设备上跑的是哪一份代码。
          </li>
        </ul>
      </section>
    </div>
  )
}
