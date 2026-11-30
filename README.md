# SaveMemory · 个人记忆训练应用
测试重新部署
**纯开源、纯本地、无 AI 依赖**的极简背单词工具。

内置cet-4，cet-6的核心单词还有考研核心单词

粘贴一份词表，立刻得到可复习的闪卡；FSRS 负责安排复习节奏；数据只存在你自己的浏览器里。
**不需要注册、不需要联网、不需要 API Key。**

AI 相关能力（材料自动出题、图片读图、AI 评判）作为**实验性功能**完整保留在代码里，
但默认收起、不出现在主流程中 —— 不填任何密钥，应用照样完整可用。

## 核心原则

| 原则 | 实现方式 |
| --- | --- |
| **默认零 AI 依赖** | 主流程（导入词表 → 闪卡复习）完全本地，正则解析 + IndexedDB + FSRS，不发任何网络请求 |
| **内置双向查词** | 四级 / 六级 / 考研词库直接建英 ⇄ 中索引，词义原样取自词表；不调用模型，查不到就说没有 |
| **图片识别也不上云** | 词表照片交给本机 Umi-OCR 识别，文字可编辑后再导入；不需要 API Key，图片不发给第三方 |
| 调度用 FSRS，AI 不参与排期 | `ts-fsrs`（FSRS-7）；手动导入的卡片与模型生成的卡片走**同一套**初始化与调度逻辑 |
| 学习动作是"提取"而非"重读" | 默认只显示题面，先在脑中回忆，点「显示答案」才揭晓，四档自评；英中词条改成先听写、再本地判卷 |
| **听写判卷也纯本地** | 英⇄中卡片先写答案再检查，归一化 + 显式同义词表离线判卷；无法确定时交还用户自评，不硬判错 |
| 本地优先，无需登录 | IndexedDB（Dexie）存储全部数据，包括图片与词表原文 |
| AI 代码完整保留 | `src/llm/*` 一行未动，接口、提示词、校验全部在库内，随时可重新开启 |

---

## 一、项目目录结构

```
savememory/
├── index.html                  # 应用外壳
├── vite.config.ts              # Vite + Vitest 配置
├── tsconfig.app.json           # TS 严格配置（erasableSyntaxOnly）
├── public/
│   └── favicon.svg
└── src/
    ├── main.tsx                # 入口
    ├── App.tsx                 # 应用外壳 + 顶部导航 + 路由
    ├── styles.css              # 全局样式
    │
    ├── db/                     # ── 数据层（Dexie / IndexedDB）
    │   ├── schema.ts           #   实体类型定义 + 默认设置 + 难度配比常量
    │   ├── db.ts               #   Dexie 数据库与索引
    │   └── repo.ts             #   各实体的增删查（Repository 模式）
    │
    ├── fsrs/                   # ── 调度层（唯一决定"何时复习"的地方）
    │   └── scheduler.ts        #   ts-fsrs 封装：新卡、评分、预览、日期还原
    │
    ├── llm/                    # ── AI 层（实验性功能，完整保留但默认收起）
    │   ├── types.ts            #   LLMProvider 接口 + 错误类型 + 图片载荷解析
    │   ├── openai.ts           #   OpenAI 兼容端点实现（含 vision 格式）
    │   ├── gemini.ts           #   Gemini 端点实现（含 inlineData 格式）
    │   ├── index.ts            #   Provider 工厂（含独立的视觉模型）
    │   ├── schemas.ts          #   Zod schema（AI 输出的唯一契约）
    │   ├── prompts.ts          #   概念切分 / 出题 / 难度配平 / 读图 / 判卷
    │   ├── call.ts             #   callJson：解析失败自动重试
    │   ├── generate.ts         #   管道：概念切分 → 出题 → 难度配平
    │   ├── vision.ts           #   阶段 2：图片内容识别
    │   └── judge.ts            #   阶段 2：自由文本答案评级
    │
    ├── services/
    │   ├── wordlist.ts         #   ★ 纯本地词表解析 + 批量建卡（默认主流程）
    │   ├── dictionary.ts       #   ★ 内置词库英 ⇄ 中查词索引
    │   ├── answerCheck.ts      #   ★ 英中听写的本地判卷（归一化 / 义项 / 同义词 / 四档结论）
    │   ├── umiOcr.ts           #   ★ 本机 Umi-OCR HTTP 客户端（图片词表 → 文字）
    │   └── ingest.ts           #   端到端管道（AI，实验性）：材料 → 概念 → 题目 → 卡片
    │
    ├── store/                  # ── 状态层（Zustand）
    │   ├── settings.ts         #   设置（含 API Key、FSRS 参数、评判方式）
    │   ├── study.ts            #   学习会话（队列、揭示、四档评分、重排、本地听写判卷、AI 评判）
    │   ├── nav.ts              #   当前页面（卡片库可以跳转到学习页）
    │   └── scope.ts            #   学习范围（卡片库 → 学习页交接分类）
    │
    ├── pages/                  # ── 页面
    │   ├── IngestPage.tsx      #   导入：词表 / 图片识别 / 内置词典 / AI 材料生成（折叠）
    │   ├── StudyPage.tsx       #   学习会话：经典闪卡 / 英中听写 / AI 评判（需手动开启）
    │   ├── LibraryPage.tsx     #   卡片库 / 概念 / 复习历史
    │   ├── StatsPage.tsx       #   统计：热力图 / 概览 / 未来 7 天预测
    │   ├── MemoPage.tsx        #   备忘录
    │   └── SettingsPage.tsx    #   记忆调度 / Umi-OCR / AI 设置（折叠） / 备份 / 关于
    │
    ├── components/
    │   ├── GradeButtons.tsx    #   Again / Hard / Good / Easy 四档按钮
    │   ├── BuiltinListsPanel.tsx # ★ 内置词库面板
    │   ├── DictionaryLookup.tsx # ★ 内置词典：英 ⇄ 中双向查词
    │   ├── CategoryEditor.tsx  #   ★ 分类就地编辑
    │   ├── ClozeText.tsx       #   ★ 填空题题面（遮罩 / 高亮）
    │   ├── QrCodeView.tsx      #   ★ 二维码渲染（SVG）
    │   ├── SyncPanel.tsx       #   ★ 扫码同步面板
    │   ├── WebDavPanel.tsx     #   ★ WebDAV 云备份面板
    │   ├── ContributionHeatmap.tsx #  复习热力图（CSS 网格，无图表库）
    │   ├── ForecastChart.tsx   #   未来复习量柱状图（纯 div，无图表库）
    │   ├── ImageDropzone.tsx   #   图片拖拽 / 粘贴 / 选择 / 拍照上传区
    │   ├── TabBar.tsx          #   手机底部 Tab Bar（内联 SVG 图标）
    │   ├── AttributionPanel.tsx#   错因归因面板（遗忘 / 混淆 / 没理解）
    │   ├── HandwritingCanvas.tsx #  压感手写画布（页内作答）
    │   ├── GlobalInkLayer.tsx  #   全局手写覆盖层（任意页面）
    │   ├── InkStylePicker.tsx  #   墨色 + 压感强度（两处共用）
    │   └── BlobImage.tsx       #   Blob → 图片渲染
    │
    ├── hooks/
    │   ├── useDueCount.ts      #   到期卡片数轮询（导航徽标）
    │   ├── useMediaQuery.ts    #   响应式断点（顶栏 ↔ 底部 Tab 切换）
    │   ├── useReminders.ts     #   到期徽标 + 本地通知调度
    │   ├── useInkSurface.ts    #   画布核心逻辑（指针规则 / 压感 / 撤销）
    │   └── useStudyShortcuts.ts#   学习页快捷键（空格 / 1-4）与左右滑手势
    │
    ├── lib/                    # ── 通用工具
    │   ├── id.ts               #   uuid
    │   ├── cloze.ts            #   ★ 填空题标记：解析 / 遮罩 / 去除
    │   ├── qrcode.ts           #   ★ 二维码编码器（零依赖，字节模式）
    │   ├── binary.ts           #   ★ base64url + deflate 压缩
    │   ├── date.ts             #   日期格式化
    │   ├── json.ts             #   从模型回复中稳健提取 JSON
    │   ├── image.ts            #   图片降采样、base64 转换、Blob 读写
    │   └── handwriting.ts       #   笔迹：指针判定、压感宽度、导出
    │
    ├── services/
    │   ├── ingest.ts           # 端到端管道：材料 → 概念 → 题目 → 卡片
    │   ├── builtinLists.ts     #   ★ 内置词表（四级 / 六级 / 考研）
    │   ├── session.ts          #   会话队列排序（交错练习）
    │   ├── reminder.ts         #   徽标与到期通知
    │   ├── stats.ts            #   统计页数据（热力图 / 概览 / 预测）
    │   ├── categories.ts       #   ★ 分类：增删、统计、批量改
    │   ├── sync.ts             #   ★ 同步数据（打包 / 压缩 / 合并）
    │   ├── webdav.ts           #   ★ WebDAV 客户端（上传 / 下载 / 列目录）
    │   └── backup.ts           # 数据导出 / 导入（JSON，含图片）
    │
    ├── dev/                    # 仅开发环境（生产构建会被摇树移除）
    │   ├── index.ts            #   window.__memory 调试入口
    │   └── seed.ts             #   一键写入演示数据
    │
    └── test/
        ├── setup.ts            #   fake-indexeddb（+ jsdom 下的 Blob 兼容）
        ├── fakeProvider.ts     #   假模型（可解析我们的提示词）
        ├── pipeline.test.ts    #   阶段 1 管道与调度测试
        ├── ui.test.tsx         #   阶段 1 界面流程测试
        ├── stage2.test.ts      #   阶段 2 图片与 AI 评判测试
        ├── stage2.ui.test.tsx  #   阶段 2 界面流程测试
        ├── stage3.test.ts      #   阶段 3 交错 / 题型 / 归因 / 提醒测试
        ├── stage3.ui.test.tsx  #   阶段 3 单选题界面测试
        ├── wordlist.test.ts    #   ★ 本地词表解析与批量建卡测试
        ├── wordlistCompletion.test.ts # ★ 只写单词时从内置词典补全释义测试
        ├── wordlistAutofill.ui.test.tsx # ★ 不填翻译也能导入词表的界面测试
        ├── localFlow.ui.test.tsx # ★ 零 API Key 的端到端本地流程测试
        ├── answerCheck.test.ts #   ★ 英中听写归一化 / 义项 / 同义词 / 不确定结论测试
        ├── dictation.test.ts   #   ★ 听写本地检查、编辑重检与 AI 降级测试
        ├── dictation.ui.test.tsx # ★ 听写界面：不泄题 / 重检 / AI 门控测试
        ├── studyShortcuts.test.tsx # ★ 学习页快捷键与滑动手势测试
        ├── cloze.test.ts        #   ★ 填空题标记解析与导入测试
        ├── cloze.ui.test.tsx    #   ★ 填空题学习流程测试
        ├── clozeJudge.ui.test.tsx # ★ 填空题 AI 评判不泄题测试
        ├── answerLeak.ui.test.tsx # ★ 学习页揭晓前的标题 / 分类 / 选项不泄题测试
        ├── stats.test.ts       #   ★ 热力图分级与未来复习量预测测试
        ├── stats.ui.test.tsx   #   ★ 统计页界面测试
        ├── qrcode.test.ts      #   ★ 二维码编码器测试
        ├── sync.test.ts        #   ★ 同步数据打包 / 合并测试
        ├── sync.ui.test.tsx    #   ★ 扫码同步界面测试
        ├── webdav.test.ts      #   ★ WebDAV 客户端测试
        ├── builtinLists.test.ts #  ★ 内置词库解析与导入测试
        ├── builtinLists.ui.test.tsx # ★ 内置词库面板测试
        ├── categories.test.ts   #   ★ 分类增删与统计测试
        ├── library.ui.test.tsx  #   ★ 卡片库分类与筛选测试
        ├── studyCategory.ui.test.tsx # ★ 按分类学习测试
        ├── umiOcr.test.ts      #   ★ Umi-OCR 客户端与地址解析测试
        ├── umiOcr.ui.test.tsx  #   ★ 图片识别录入与 Umi-OCR 设置测试
        ├── dictionary.test.ts  #   ★ 内置词典索引 / 中英双向查询测试
        ├── dictionary.ui.test.tsx # ★ 内置词典查词与建卡界面测试
        └── backup.test.ts      #   导出 / 导入测试

scripts/
└── generate-icons.mjs         # 无依赖 PNG 生成器，产出 PWA 图标

.github/workflows/deploy.yml   # 推送到 main 时自动构建并发布到 GitHub Pages
```

---

## 二、数据模型

所有实体存放在 IndexedDB（数据库名 `savememory`）。

### `Source` —— 原材料

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 主键 |
| `kind` | `'text' \| 'image'` | 文字 / 图片 |
| `title` | `string` | 标题 |
| `text` | `string` | 提取出的纯文本；图片则是 Umi-OCR / 视觉模型的输出 |
| `image` | `Blob?` | **原始图片，以 Blob 形式存进 IndexedDB**（不存 base64，省 33% 体积） |
| `imageMimeType` | `string?` | 图片 MIME 类型 |
| `textExtractedFromImage` | `boolean?` | 文字是否来自读图。用于重试时跳过重复读图 |
| `createdAt` | `number` | epoch ms |
| `generationStatus` | `'pending' \| 'done' \| 'failed'` | 生成状态，用于"失败后重试而不必重贴材料" |
| `generationError` | `string?` | 失败原因 |

### `Concept` —— 原子概念

一个概念 = 一个可独立测试的事实/定义/关系。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 主键 |
| `sourceId` | `string` | 外键 → `Source.id` |
| `index` | `number` | 在材料中的序号 |
| `title` | `string` | 概念名（3–12 字） |
| `statement` | `string` | **原子陈述句**，可独立判断真伪 |
| `elaboration` | `string?` | 补充说明 |
| `tags` | `string[]` | 标签 |

### `Card` —— 卡片（题目 + FSRS 调度状态）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 主键，同时作为 FSRS 的 `cardId` |
| `conceptId` | `string` | 外键 → `Concept.id` |
| `sourceId` | `string` | 外键 → `Source.id` |
| `type` | `'qa' \| 'cloze' \| 'choice' \| 'truefalse' \| 'feynman'` | 题型（阶段 1 只产出 qa/cloze） |
| `prompt` | `string` | **题干**（≤20 字为佳） |
| `answer` | `string` | **参考答案**（≤50 字为佳），揭示前不展示 |
| `options` | `string[]?` | 选择题选项 |
| `correctIndex` | `number?` | 正确选项下标 |
| `questionDifficulty` | `'easy' \| 'medium' \| 'hard'` | **题目难度**（与 FSRS 难度无关） |
| `fsrsStability` | `number` | FSRS 稳定性 S |
| `fsrsStabilityFast` | `number` | FSRS-7 快速记忆轨迹稳定性（**运行时必需**） |
| `fsrsDifficulty` | `number` | FSRS 难度 D |
| `fsrsState` | `0\|1\|2\|3` | New / Learning / Review / Relearning |
| `fsrsScheduleStatus` | `'new' \| 'learning' \| 'review'` | FSRS 调度状态 |
| `dueAt` | `number` | **下次复习时间（epoch ms）**，IndexedDB 索引字段 |
| `lastReviewAt` | `number \| null` | 上次复习时间 |
| `reps` / `lapses` | `number` | 复习次数 / 遗忘次数 |
| `scheduledDays` | `number` | 本次间隔（天） |
| `learningStep` | `number` | 学习阶段步数 |
| `createdAt` | `number` | epoch ms |

### `ReviewLog` —— 复习记录

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 主键 |
| `cardId` / `conceptId` | `string` | 外键 |
| `rating` | `1\|2\|3\|4` | 1=Again 2=Hard 3=Good 4=Easy |
| `reviewedAt` | `number` | 复习时间 |
| `dueAt` | `number` | FSRS 给出的下次到期时间 |
| `state` | `number` | 复习后的 FSRS 状态 |
| `elapsedDays` / `scheduledDays` | `number` | 间隔统计 |
| `durationMs` | `number` | 作答耗时 |
| `mode` | `'self' \| 'ai'` | 自评 / AI 评判 |
| `aiVerdict` | `'correct'\|'partial'\|'incorrect'?` | AI 判定结果 |
| `aiFeedback` | `string?` | AI 给出的评分理由 |
| `aiSuggestedRating` | `number?` | AI 建议的评分（即使被用户改选也保留，便于统计一致率） |
| `errorCause` | `'forgotten'\|'confused'\|'not_understood'?` | 阶段 3：错因归因 |

### `Memo` —— 备忘录

随手记下的想法，与学习材料解耦（也可以一键转成学习材料）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 主键 |
| `title` | `string` | 标题（可空） |
| `content` | `string` | 正文 |
| `handwriting` | `Blob?` | 手写版本，存为 PNG |
| `createdAt` / `updatedAt` | `number` | epoch ms |
| `pinned` | `boolean` | 置顶，排在列表最前 |
| `sourceId` | `string?` | 转为学习材料后指向 `Source.id` |
| `cardCount` | `number?` | 那次转换生成的卡片数 |

### `Settings` —— 设置（单行，`id = 'settings'`）

| 字段 | 说明 |
| --- | --- |
| `provider` | `'openai' \| 'gemini'` |
| `baseUrl` / `model` / `apiKey` | 接口地址、主模型、密钥 |
| `visionModel` | **视觉模型名称**，留空则复用 `model` |
| `desiredRetention` / `maximumInterval` | FSRS 参数 |
| `questionsPerConcept` | 每个概念出几道题 |
| `gradingMode` | `'self' \| 'ai'` —— 手动自评 / AI 评判 |
| `umiOcrEndpoint` | **本机 Umi-OCR 服务地址**，默认 `http://127.0.0.1:1224` |
| `ocrEndpoint` | 实验性 AI 视觉失败后的自定义 OCR 接口；留空则禁用 |

### 索引

```
sources:     id, createdAt, generationStatus
concepts:    id, sourceId, [sourceId+index]
cards:       id, conceptId, sourceId, dueAt, [sourceId+createdAt]
reviewLogs:  id, cardId, conceptId, reviewedAt
settings:    id
memos:       id, updatedAt
```

> 数据库版本 v2 新增了 `memos` 表。这是一次**纯增量升级**：Dexie 只会新建这张表，
> 已有数据一行不动（已用「从 v1 升到 v2 不丢数据」的测试守住这条线）。

---

## 三、默认主流程：纯本地词表导入

这是应用的**默认且唯一必需**的流程。整条链路不联网、不需要 API Key、不调用任何模型。

### 用法

「导入」页第一屏就是「批量词表」。每行一个词条，用以下任一符号分隔英文和中文：

| 分隔符 | 示例 |
| --- | --- |
| 减号（两侧有空格） | `apple - 苹果` |
| 英文逗号 | `apple,苹果` |
| 中文逗号 | `apple，苹果` |
| 制表符 | `apple<Tab>苹果` |
| 冒号 | `apple：苹果` |

```
apple - 苹果
banana - 香蕉
orange,橙子
I [go] to school every day. - 我每天去上学。
```

勾选「生成双向卡片」后，每个词条会生成 **英→中** 与 **中→英** 两张卡；取消勾选则只生成一张。
输入框下方实时显示「已识别 N 条」，解析结果在写入前就能确认。

**不填翻译也能导入。** 每行只写一个英文或中文单词（例如 `abandon` 或 `苹果`），应用会用
内置的四级 / 六级 / 考研词典自动补全释义。补全只接受**精确匹配**：词典里没有的词会在导入时
明确列出来，请你补上翻译，而不会生成释义为空的卡片。`apple -` 这种只留下分隔符的写法也按
「只写单词」处理。

### 填空题（cloze）

用下面任意一种写法把内容包起来，这一行就会变成**填空题**而不是问答：

| 写法 | 示例 |
| --- | --- |
| 方括号 | `I [go] to school every day. - 我每天去上学。` |
| 双花括号（带序号） | `The {{c1::capital}} of France is Paris. - 法国首都是巴黎。` |
| 双花括号（不带序号） | `复习间隔越 {{短}} 越好。 - 保持率越高间隔越短。` |

学习时的表现：

```
I [...] to school every day.          ← 揭晓前，空缺被遮住
I go to school every day.             ← 揭晓后，空缺内容高亮显示
参考译文：我每天去上学。                ← 中文翻译作为附加提示
```

几条约定：

- **标记保留在卡片里**。`prompt` 存的就是用户写的那一行原样，遮罩只发生在显示时 ——
  所以卡片库、备份文件里看到的都是原文，不会被改写。
- **双向卡片照常生成**。含空缺的一行会得到两张卡：
  - 正向：**填空题**，题面是遮住的句子，答案是整句中文翻译；
  - 反向：普通问答，问「我每天去上学。」，答案是去掉标记的整句 `I go to school every day.`。
- **概念标题用去掉标记的句子**（`I go to school every day.`），卡片库里读起来更自然。
- **模型生成的填空题也走同一套渲染**。模型出题时用的是 `{{...}}` 写法，它们的 `answer`
  存的是被挖掉的内容本身 —— 之前这些卡片的题面是直接显示 `{{短}}` 的，等于把答案
  摆在用户眼前；现在同样会被遮住。
- **AI 评判不会泄题**。填空题发给模型的是遮住后的题面，参考答案是空缺处的内容本身，
  而不是整句翻译。

实现分散在三个地方：

| 文件 | 职责 |
| --- | --- |
| `src/lib/cloze.ts` | 标记的解析 / 遮罩 / 去除，以及「答案是否就是空缺内容」的判断 |
| `src/components/ClozeText.tsx` | 渲染遮罩或高亮后的题面 |
| `src/services/wordlist.ts` | 导入时识别含空缺的一行，把它建成 `type: 'cloze'` 的卡片 |

### 英中词条的听写与本地判卷

`qa` 卡片如果题面与答案分属中英文（例如 `apple → 苹果`、`苹果 → apple`），学习页会自动切换成
**听写**：给出一个输入框，先写答案，再点「检查答案」。

- **检查前不显示参考答案**，概念标题和分类也会隐藏 —— 否则反向卡的英文标题会直接泄露答案；
  这条规则适用于所有题型，揭晓后再正常显示；
- 检查是**纯本地、同步、不联网**的，实现在 `src/services/answerCheck.ts`；
- 结论分四档：`correct` / `partial` / `incorrect` / `uncertain`；
- `uncertain` 是一等结果：本地无法证明等价时**不会硬判错**，而是请用户对照参考答案自评；
- 检查后参考答案才出现；输入框保留，改完可以「重新检查」；
- 检查结果只影响档位建议（正确 → 良好、部分正确 → 困难、错误 → 重来、无法确定 → 不建议），
  最终仍由用户点四档按钮，FSRS 排期逻辑不变；
- 本地检查不写 `ReviewLog`，也不设置 `judgement`，所以提交后的 `mode` 仍是 `self`。

归一化覆盖：NFKC / NFKD、大小写、重音、全半角、中英文标点、空白、括号补充、词性前缀、
英文冠词 / 不定式 `to` / 简单复数、中文量词前缀 / 词尾「的」、参考答案里的多个义项
（`丢弃；放弃；抛弃`），以及一份**显式维护的**小型同义词表。不在表里的同义表达不会被猜测 ——
宁可返回 `uncertain`，也不把可能正确的答案判错。

可选 AI 二次判断：

- 只有「设置 → 学习页的 AI 评判」选了 AI，**并且**填了 API Key，检查后才会出现
  「让 AI 判断（可选）」；
- 点它才会把题目、参考答案和用户答案发给模型，复用阶段 2 的
  `judgeAnswer()` / `JUDGE_PROMPT` / Zod 校验，没有另建一套提示词；
- AI 结果只是建议，用户仍可改档；AI 失败会保留本地建议并提示已切换为手动评分；
- 没有 Key 时按钮不出现，本地流程完整可用。

| 文件 | 职责 |
| --- | --- |
| `src/services/answerCheck.ts` | 方向识别、归一化、义项 / 同义词匹配、四档本地结论 |
| `src/store/study.ts` | `checkLocally()`、编辑后清空旧结论、AI 失败保留本地建议 |
| `src/pages/StudyPage.tsx` | 听写输入、检查 / 重新检查、本地结论与可选 AI 按钮 |

### 分隔符优先级（为什么是这个顺序）

```
1. 两侧带空格的减号   →  apple - 苹果
2. 制表符             →  apple\t苹果
3. 逗号（中/英文）    →  apple,苹果
4. 冒号（中/英文）    →  apple：苹果
```

**最强的分隔符必须先匹配**，因为释义里常常本身含逗号（`苹果，一种水果`）。
减号要求两侧有空格，这样 `well-known - 众所周知的` 里的连字符词不会被误切。

### 落地流程

```
粘贴词表
  → parseWordList()  正则解析 + 去重 + 统计无法识别的行
  → importWordList() 每个词条 = 1 个 Concept + 1~2 张 Card
                     含 [答案] / {{c1::答案}} 的词条建成填空题
  → createNewCard()  与模型生成的卡片走同一个 FSRS 初始化
  → 写入 IndexedDB（Source / Concept / Card 同事务）
```

### 同名材料归入同一分组

材料标题决定它属于哪个分组。再次导入时，`importWordList()` 会先按**规范化后的标题**在卡片库里
查找同名材料（去掉首尾空白，并把连续空白压成一个空格），找到就复用那个 `Source`，把新词条追加进去：

- 旧 `Source` 的 `id` / `createdAt` 不变，已有 Concept、Card 和 ReviewLog **原样保留**；
- 只新增词条，不覆盖已有卡片；
- 去重看「词条 + 释义」：`apple - 苹果` 第二次导入不会产生新卡；`bank - 银行` 和
  `bank - 河岸` 是两条不同的词条，都会保留；
- 重复导入相同内容是**幂等**的：卡片、概念、复习记录的数量都不变；
- 整个导入（Source + Concept + Card）在**一个 IndexedDB 事务**里完成，失败会整体回滚，
  不会留下「有材料没卡片」或「有概念没卡片」的半成品。

换句话说：**标题相同 = 同一个分组**。想刻意保留两份独立材料时，给它们不同的标题即可。

### 与既有 Schema 的关系

**数据库 Schema 一行未改。** 本地导入完全复用既有实体：

| 实体 | 本地导入时的取值 |
| --- | --- |
| `Source` | 粘贴：`kind: 'text'`；图片：`kind: 'image'`，原图存进 `image`，`text` 保留词表原文 |
| `Concept` | 每个词条一个概念，`title` / `statement` 都是这个词 |
| `Card` | `type` 是 `'qa'`（普通词条）或 `'cloze'`（含空缺的词条），`prompt` / `answer` 就是词条的两端 |

因此**手动生成的卡片与模型生成的卡片在 FSRS 眼里没有任何区别** —— 同样的
`fsrsStability` / `fsrsDifficulty` / `fsrsState` / `dueAt` 初始化，同样的四档评分与重排逻辑。
「导入」页在写入前会用「已识别 N 条」给出反馈，解析不了的行会被跳过并计数，不会中断整批导入。

### 从图片导入（Umi-OCR，纯本地）

「导入 → 图片识别录入」可以把词表照片变成卡片，识别在本机完成，**不经过云端服务，也不需要 API Key**。
它用的是开源项目 [Umi-OCR](https://github.com/hiroi-sora/Umi-OCR) 的本地 HTTP 接口。

```
拍照 / 选图 / 粘贴截图
  → 降采样（长边 ≤2000px）后转 base64
  → 本机 Umi-OCR（默认 http://127.0.0.1:1224）识别
  → 识别文字进入可编辑文本框（先检查、可修改）
  → 与粘贴词表完全相同的 parseWordList() / importWordList()
```

准备 Umi-OCR：

1. 从 [Releases](https://github.com/hiroi-sora/Umi-OCR/releases) 下载并打开 Umi-OCR。
2. 在「全局设置 → 高级」确认「允许 HTTP 服务」已开启，端口默认 `1224`。
3. 应用里打开「设置 → 图片识别（Umi-OCR）」，填服务地址，点「测试 Umi-OCR」；
   成功时会显示可用识别模型的数量。
4. 回到「导入 → 图片识别录入」，选图 → 「识别文字」→ 检查 / 修改文字 →
   「用识别结果生成卡片」。

| 情况 | 行为 |
| --- | --- |
| 图片去了哪里 | 只发给本机（或你填的局域网地址）的 Umi-OCR；应用本身没有后端 |
| 原图是否保留 | 生成卡片时原图随材料存进 IndexedDB（`kind: 'image'`），以后还能对照检查 |
| 识别有错字 | 文字框可以直接改，改成 `apple - 苹果` 这样的格式即可；预览会实时更新 |
| 服务没启动 / 超时 | 显示可读的错误提示，图片和已识别的文字都不会丢 |
| 图片里没有文字 | Umi-OCR 返回 `code: 101`，提示换一张更清晰的图片 |

手机 / 平板使用时：

- 在 Umi-OCR 里把主机切到「任何可用地址」，并放行系统防火墙的 1224 端口；
- 应用里的地址填运行 Umi-OCR 那台电脑的**局域网 IP**，例如 `http://192.168.1.10:1224`；
- 如果应用本身是通过 **HTTPS** 打开的（例如 GitHub Pages），浏览器可能按混合内容 /
  Private Network Access 规则拦截对 `http://` 本机地址的请求 —— 这是浏览器安全策略，
  不是应用出错。可以改用局域网里的 `npm run dev` 地址，或给 Umi-OCR 套一层 HTTPS 反向代理。

接口细节：识别用 `POST /api/ocr`，请求体为
`{ base64, options: { "data.format": "text" } }`，返回 `{ code, data, time }`；
设置页的「测试 Umi-OCR」用 `GET /api/ocr/get_options`，不会上传图片。

### AI 面板（实验性，默认收起）

「导入」页下方是一个默认收起的 `<details>`：**「高级：AI 材料生成」**，带「实验性功能，暂不维护」标签。
里面是原有的文字/图片出题管道，代码一行未动，随时可以展开使用。

---

## 三之二、内置词库

「导入」页除了手动粘贴，还有一块**内置词库** —— 整理好的核心词表，点一下就能用：

| 词表 | 词数 | 说明 |
| --- | --- | --- |
| 大学英语四级核心词汇 | 4500 | 四级大纲高频词 |
| 大学英语六级核心词汇 | 4008 | 六级进阶词 |
| 考研英语核心词汇 | 5000 | 考研高频词 |

### 用户决定要不要生成卡片

面板上有一个「**导入后生成卡片**」的勾选框（默认开）：

| 状态 | 结果 |
| --- | --- |
| 勾选 | 完整导入：材料 + 概念 + 卡片，可以立刻开始背 |
| 取消 | **只把词表存进「卡片库」当材料**，不产生任何概念和卡片，也就没有复习任务 |

所以「先把词表收进来，之后再说」和「现在就开背」都由用户自己决定。

另外两个细节：

- **重复导入会并入同一份材料**：同一份词表再点一次不会新建分组，而是复用已有 `Source`；
  内容完全相同时不新增任何概念或卡片。
- **可以先预览**：点「预览」会读出词表并显示前 12 个词条，确认内容再决定要不要导入。

### 技术上怎么做到「内置」又不拖慢启动

三个词表用 Vite 的 `import.meta.glob(..., { query: '?raw' })` 引入，各自打成一个**独立的懒加载 chunk**：

```
dist/assets/cet4-DyPLuplr.js       140 kB (gzip  67 kB)
dist/assets/cet6-DSJSVeDR.js       129 kB (gzip  63 kB)
dist/assets/kaoyan-Dyve2_dU.js     225 kB (gzip 105 kB)
```

- 主包**不包含**词表（623 kB / gzip 195 kB，包含查词与同名归组逻辑但词表仍按需加载）；
- Service Worker 预缓存这三个 chunk，所以**装好后离线也能用**；
- 词表文本的来源见 [`data/README.md`](./data/README.md)，`npm run wordlists` 可以重新生成。

### 内置词典（英 ⇄ 中）

同一份词表还提供**双向查词**：输入英文查中文释义，输入中文反查英文单词。
它直接读取上表的 `term` / `definition`，不另存一份翻译数据，也不调用模型。

```
输入 abandon  → 丢弃；放弃；抛弃        （来源：四级 / 六级 / 考研）
输入 苹果     → apple                   （来源：四级 / 考研）
输入 放弃     → abandon / resign …      （按精确义项排序）
```

- **结果可变成卡片**：勾选词条 →「生成学习卡片」，默认同时生成英→中与中→英两张，
  走与「批量词表」完全相同的 `importWordList()` 和 FSRS 初始化。
- **不编造释义**：只返回词库里真实存在的词条；查不到时明确提示，不会猜一个意思。
  相同词条自动合并来源，所以 `abandon` 不会因为同时出现在三份词表里而重复三次。
- **不联网、不要 API Key**：索引在第一次查词时从懒加载 chunk 读入内存，主包不变大；
  之后查询和复习都在本地完成。
- **边界明确**：这是**内置词库查询**，不是任意文本的机器翻译。没有引入离线翻译模型，
  也没有接第三方翻译 API；需要通用翻译时应作为独立功能重新评估。

---

## 四、阶段 1 实现要点（AI 出题链路，实验性）

### 数据流

```
词表（本地，默认）                        文字材料（AI，实验性）
  → 正则解析                              → 概念切分（LLM + Zod 校验）
  → 每词条一个概念 + 1~2 张卡             → 出题（LLM + Zod 校验，按难度计划分配）
                                          → 难度配平（30% / 50% / 20%）
  ─────────────────────────────────────────
  → 写入 IndexedDB，同时用 FSRS 初始化调度状态（createNewCard，两条路径完全相同）
  → 学习页按 dueAt 取出到期卡片
  → 只显示题面 → 用户脑内回忆 → 点「显示答案」→ 四档自评
  → ts-fsrs 更新调度 → 写入 ReviewLog（mode: 'self'）
```

### 关键设计决策

**1. 难度配比是"构造"出来的，不是"祈祷"出来的。**
生成前先算出每个题目槽位的目标难度（`buildDifficultyPlan`），保证 30/50/20 精确成立；模型自报的难度若与配平不符，再跑一次"只改标签不改内容"的配平调用；配平失败则回退到预先算好的计划——两种路径下配比都精确成立。

**2. AI 输出全部经过 schema 校验后才入库。**
`callJson` 负责：解析模型回复 → Zod 校验 → 失败则带着具体错误信息重问 → 仍失败则抛出可读错误。管道层面捕获异常后把 `Source` 标记为 `failed` 并保留材料，用户可一键重试，不会崩溃。

**3. ts-fsrs 的两个坑已处理：**
- `card.dueAt` 在库内是 `Date` 对象。IndexedDB 读出来是字符串，直接喂回 `review()` 会抛 *"Expected valid Date fields"*。所有从数据库读出的卡片都必须经 `toSchedulerCard()` 还原为 `Date`。
- FSRS-7 **运行时必需** `stabilityFast`，但库导出的 `DefaultSchedulerCardInput` 类型里没有这个字段。直接照抄类型会导致编译通过、运行时抛 *"Expected FSRS7 memory state with finite stability, stabilityFast and difficulty"*。因此我们自行声明 `SchedulerCardInput` 类型，让 TypeScript 把住这个坑。

**4. 答错不跳过"先回忆"。**
选择「重来」的卡片会被追加到**本次会话队列末尾**，下次出现时 `revealed` 复位为 `false`——依然必须先回忆才能看答案。单张卡最多重排 3 次，避免死循环。

---

## 五、阶段 2：图片输入与 AI 评判（实验性）

> 本节描述的能力**代码完整保留**，但在当前定位下属于实验性功能：
> 「导入」页的 AI 面板默认收起；普通卡片的 AI 评判需要手动点「实验性：用 AI 评判我的作答」才会启用，
> 英中听写卡则在本地检查后才出现可选的「让 AI 判断」。
> 默认主流程不依赖下面任何一条链路。

> **图片词表请优先用「导入 → 图片识别录入」**：本机 Umi-OCR 识别后走纯本地词表管道，
> 不联网、不需要密钥。本节这条「视觉模型读图」链路是实验性替代方案，保留但不默认启用；
> 它失败时仍会尝试 `settings.ocrEndpoint`，再不行才弹出手动补录。

### 任务 1：图片是一等输入

```
图片 (Blob)
  → 降采样（长边 ≤2000px，PNG 保留无损 / 照片转 JPEG）
  → 视觉模型读图，返回结构化 JSON { text, title, language, hasFormula, semanticSummary }
  → Zod 校验
  → 拼成「材料文本」，写入 Source.text
  → 复用阶段 1 的概念切分 → 出题 → FSRS 管道（零改动）
```

- **本地存储**：图片以 `Blob` 存进 IndexedDB，只在发给模型时才转成 base64。
- **视觉模型独立配置**：`settings.visionModel` 留空则复用主模型，可让出题用便宜小模型、读图用多模态模型。
- **降级链路**：

  | 情况 | 行为 |
  | --- | --- |
  | 视觉模型正常 | 直接读图，继续管道 |
  | 视觉模型不支持图片（接口报错） | 识别为 `visionUnsupported` → 弹出兜底 UI |
  | 网络请求失败 / 模型输出不可用 | 同样弹出兜底 UI |
  | 配置了 `ocrEndpoint` | 先自动调用它，成功则继续管道 |
  | 兜底 UI | **展示原图 + 一个文本框**，用户对照图片输入文字，之后走「文字 → 概念 → 卡片」的原有管道 |

- **重试不重复读图**：读出的文字写回 `Source.text` 并标记 `textExtractedFromImage`，重试时直接复用。

### 任务 2：AI 评判自由文本答案

```
题干（不显示答案）
  → 用户在文本框写下答案
  → 点「提交答案」
  → LLM 按参考答案评级，返回 { verdict, feedback, suggestedRating }
  → Zod 严格校验（含 verdict 与 suggestedRating 的一致性检查）
  → 展示反馈 + 高亮建议档位（用户可改选其它档位）
  → 用户确认后写入 FSRS
```

- **一致性由 Zod 强制**：`correct → 3|4`、`partial → 2|3`、`incorrect → 1`。不自洽即视为校验失败 → 带着具体错误重问 → 仍失败则**降级为手动评分，绝不自动套用一个未经验证的分数**。
- **评判失败不丢分**：网络错误、JSON 不合法、重试用尽 → 提示「已切换为手动评分」，保留用户已输入的答案，直接展示参考答案与四档按钮，此时不会写入任何复习记录。
- **用户始终掌控**：AI 只给建议，高亮对应按钮，但最终写入的是用户点击的那一档；AI 的原始建议记录在 `aiSuggestedRating` 里，便于日后统计一致率。
- **英中听写卡先走本地判卷**：本地检查通过后才出现可选的「让 AI 判断」，复用同一条 `judgeAnswer()` 链路；本地结论不会被当成 AI 结论，AI 失败时保留本地建议。
- **未作答**直接判为「重来」，不调用模型。

### 阶段 2 的额外字段

| 位置 | 变更 |
| --- | --- |
| `Source` | `image` / `imageMimeType` / `textExtractedFromImage` |
| `ReviewLog` | `aiFeedback` / `aiSuggestedRating` |
| `Settings` | `visionModel` / `gradingMode` / `ocrEndpoint` |

数据库**无需升级版本**：Dexie 对非索引字段是 schemaless 的，新增字段对存量数据无损。

---

## 六、移动端与 PWA

### 响应式布局

| 断点 | 导航 | 说明 |
| --- | --- | --- |
| ≥ 768px | 顶部导航栏 | 桌面 / 平板 |
| < 768px | 底部固定 Tab Bar | 导入 / 学习 / 卡片库 / 统计 / 备忘 / 设置，内联 SVG 图标 + 到期徽标 |

两套导航**只会渲染其中一套**（`useMediaQuery` 驱动），避免出现重复的地标元素。

其它移动端适配：

- 所有 `input` / `textarea` / `select` / 按钮的字号 ≥ 16px —— iOS Safari 聚焦小于 16px 的输入框时会自动放大页面。
- 四档评分按钮在手机上变成 **2×2 网格**，按钮更大更好按。
- 卡片内容区在手机上加大上下内边距。
- 适配 iPhone 刘海与底部安全区（`viewport-fit=cover` + `env(safe-area-inset-bottom)`）。
- 图片上传区额外提供一个「📷 拍照」按钮（`capture="environment"`，直接开后置摄像头）。

> ⚠️ 关于 `capture`：在 iOS 上给 input 加 `capture` 会**取代**相册选择器，只剩相机。
> 所以这里用了两个 input —— 拖拽区点击走普通选择器（相册 + 文件），「拍照」按钮走摄像头。

### PWA

`vite-plugin-pwa`（`registerType: 'autoUpdate'`）生成：

- `manifest.webmanifest`：`name: 记忆训练`、`display: 'standalone'`、`theme_color: #0f1115`、192/512/maskable 图标。
- `sw.js` + Workbox：预缓存 22 个静态资源（≈555 KiB），SPA 导航回退到 `index.html`，断网可用。
- `apple-touch-icon.png`（180×180）、`viewport-fit=cover`、`apple-mobile-web-app-capable` 等 iOS 元信息。

图标由 `scripts/generate-icons.mjs` 生成 —— 一个**无依赖的 PNG 编码器**（手写 zlib/CRC32/IHDR/IDAT），因为 iOS 的 `apple-touch-icon` 必须是真实 PNG，而引入一个光栅化库不划算。`npm run icons` 可重新生成，`prebuild` 会自动跑一次。

**添加到主屏幕**：手机浏览器打开站点 → Safari「分享 → 添加到主屏幕」/ Chrome「安装应用」→ 之后从桌面图标启动即为全屏应用，无浏览器地址栏。

---

## 七、数据备份与恢复

「设置 → 数据备份与恢复」：

- **导出数据**：把 `sources` / `concepts` / `cards` / `reviewLogs` / `settings` 全部导出为一个 JSON 文件下载。图片以 data URL 内嵌，因此备份是**完整**的。
- **导入数据**：选择 JSON 文件校验后**覆盖**恢复本地数据。

两条安全约定：

1. **API Key 永不进入备份文件**（`apiKeyIncluded: false`，导出文件里 `apiKey` 被置空），界面上也明确提示。导入时**保留本机已有的 Key**，所以恢复后不用重新填写。WebDAV 密码同理。
2. 导入文件用 **Zod 严格校验**，格式不对会给出可读错误，不会写坏数据库。

---

## 七之二、多设备同步

除了「导出成一个 JSON 文件」，还有两条更适合多设备的路：**扫码同步**和 **WebDAV 云备份**。

### 扫码同步（二维码）

「设置 → 扫码同步」点「生成二维码」，把**词库和复习进度**压进一张二维码。

```
词库 + 进度
  → JSON → deflate 压缩（浏览器原生 CompressionStream）
  → base64url → 变成一段以 SM1: 开头的文本
  → 塞进二维码（版本 40，纠错等级 L，最多 2953 字节）
```

手机扫码 → 相机打开链接 → 应用直接跳到「扫码同步」页 → 点「合并到本机」。

几条约定：

| 约定 | 原因 |
| --- | --- |
| **二维码里不带图片** | 一张照片塞不进二维码；图片留给 WebDAV 备份 |
| **数据太大时自动降级** | 完整数据装不下时自动**只同步卡片、不含复习记录**，界面上会写明降级结果 |
| **连卡片都装不下就明说** | 提示「请改用 WebDAV 云备份」，而不是悄悄截断数据 |
| **合并而不是覆盖** | 本机独有的内容不会被删；相同卡片取**复习次数更多**的那一份，手机进度更靠前时不会把电脑倒回去 |

二维码里的内容是**当前应用的链接 + 数据**（`https://…/#sync=SM1:…`），所以扫描后能直接打开应用；
同时也提供「复制同步文本」，方便手动粘贴。

> **二维码是自己实现的**（`src/lib/qrcode.ts`，约 500 行，字节模式 + 四个纠错等级 + 版本 1–40）。
> 它逐模块对齐过一个成熟的开源实现（四个纠错等级 × 版本 1–40 × 1–2900 字节，
> 数据部分完全一致），所以扫得出来 —— 同时一个依赖都没加。

### WebDAV 云备份（进阶）

「设置 → WebDAV 云备份」填入网盘的 WebDAV 地址、账号和密码，就能把**整份数据**（材料、图片、卡片、复习记录）
传到坚果云 / Nextcloud 之类的网盘。

| 按钮 | 行为 |
| --- | --- |
| **测试连接** | 发一个 `PROPFIND`，确认地址和账号没问题 |
| **备份到云盘** | 生成完整备份 JSON，`PUT` 到 `savememory-backup.json` |
| **从云盘恢复** | `GET` 备份文件 → Zod 校验 → 覆盖恢复 |

实现是一个很小的 WebDAV 客户端（`src/services/webdav.ts`），只用四个方法：

- `PROPFIND` —— 测试连接、列出云端已有的备份文件（有多个时可以选）
- `MKCOL` —— 需要时创建目录（「已经存在」按成功处理）
- `PUT` / `GET` —— 上传 / 下载备份

认证用 HTTP Basic（坚果云、Nextcloud 都支持）。坚果云建议在「安全选项」里生成
**应用密码**，而不是用主密码。

安全约定：地址、账号、密码都只存在本机；**密码和 API Key 一样不会进入备份文件**，恢复后保留本机已有的那一份。

---

## 八、部署

这个项目是**纯静态 SPA**：`npm run build` 产出的 `dist/` 全是 JS / CSS / 图标 / manifest / Service Worker，
没有后端、没有数据库服务器。所有学习数据都保存在**每个访客自己浏览器的 IndexedDB** 里，
部署只是把 `dist/` 放到一个能通过 HTTPS 访问的地方。

### 0. 先构建、再本地预览

```bash
npm ci
npm run build      # 需要 Node 24（ts-fsrs 声明 engines.node >= 24）
npm run preview    # http://localhost:4173，跑的就是 dist/
```

`dist/` 里这些文件就是全部要上传的东西：

```
dist/
├── index.html
├── assets/              # 主 bundle + 词库懒加载 chunk
├── manifest.webmanifest
├── sw.js                # Service Worker（离线 / PWA 安装）
├── workbox-*.js
└── icon-*.png, favicon.svg, apple-touch-icon.png
```

### 1. GitHub Pages（推荐，仓库里已经带了工作流）

`.github/workflows/deploy.yml` 会在每次推送到 `main` 时自动构建并发布：

1. 推送到 GitHub 的 `main` 分支。
2. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**（只需设置一次）。
3. 等 Actions 里的 *Deploy to GitHub Pages* 跑完，地址是：

```
https://<用户名>.github.io/savememory/
```

工作流会自动算好子路径：项目仓库用 `BASE=/<仓库名>/`，`<用户名>.github.io` 仓库用根路径 `/`。
它还会检查 `index.html` 里的资源确实带上了这个前缀，避免发布出一个整页空白。

想手动构建一份放到 Pages 上：

```bash
# bash / macOS / Linux / GitHub Actions
BASE=/savememory/ npm run build
```

```powershell
# Windows PowerShell
$env:BASE="/savememory/"
npm run build
Remove-Item Env:BASE
```

### 2. Netlify / Vercel / Cloudflare Pages

这些平台都把站点放在**域名根**，不需要设置 `BASE`。

| 平台 | 构建命令 | 输出目录 | Node |
| --- | --- | --- | --- |
| **Vercel** | `npm run build` | `dist` | 24（Project → Settings → Node.js Version） |
| **Netlify** | `npm run build` | `dist` | 24（环境变量 `NODE_VERSION=24`，或提交 `.nvmrc`） |
| **Cloudflare Pages** | `npm run build` | `dist` | 24（环境变量 `NODE_VERSION=24`） |

Vercel CLI 也可以直接传：

```bash
npm i -g vercel
vercel            # 首次会引导登录
vercel --prod     # 生产部署
```

不需要配置 SPA 重写规则：页面切换是应用内部状态（`useNav`），`index.html` 之外的路径只有二维码同步用的
`#sync=` 片段 —— 它属于同一个 URL，不会被服务器看到。

### 3. 部署到子路径时：`BASE`

`vite.config.ts` 顶部读环境变量 `BASE`（默认 `/`）。它不只影响 `index.html` 里的资源地址，还会同步到：

- manifest 的 `start_url` / `scope` / `id`
- Service Worker 的 `navigateFallback`（离线时回退到 `/<base>/index.html`）
- 预缓存清单里的所有 URL

所以**子路径部署只需要设置一个环境变量**，不用手改 manifest。反过来，部署在域名根时不要设置 `BASE`。

### 4. 部署之后要注意的三件事

**① 数据不会跟着域名走。** IndexedDB 是按「源」隔离的，`localhost:5173` 里的卡片不会出现在新域名下。
迁移方法：旧站点 **设置 → 数据备份与恢复 → 导出备份**，在新站点导入；或者用「扫码同步」/ WebDAV 云备份。

**② Service Worker 需要 HTTPS。** 除了 `localhost`，HTTP 下浏览器不给注册 Service Worker ——
PWA 安装、离线打开都会失效。上面这些平台默认就是 HTTPS，没问题；
自己用 `npm run preview -- --host` 在局域网里跑则**没有**离线能力（见下一节）。

**③ 更新是自动的。** 配置是 `registerType: 'autoUpdate'` + `skipWaiting` / `clientsClaim`，
重新部署后用户下次打开页面就会拿到新版，旧缓存由 `cleanupOutdatedCaches` 清理。
如果某台设备仍停在旧版，关掉页面重开一次（或强制刷新）即可。

### 5. 只在自己局域网用（不发布到公网）

```bash
npm run build
npm run preview -- --host     # http://<局域网 IP>:4173，手机/平板同 Wi-Fi 可访问
```

能用，但如前所述**没有 Service Worker**：不能「添加到主屏幕」离线使用，每次打开都要连到这台电脑。
想长期在平板上用，两个办法：

- 部署到上面的静态托管（最省事，手机随时能打开）；
- 或者用 Cloudflare Tunnel / Tailscale 之类的 HTTPS 隧道把这台电脑的服务暴露成一个 HTTPS 地址。

### 6. 隐私说明

站点本身是公开的静态文件，但**没有后端**：每个访客的数据只写在他自己的浏览器里，互相看不见，
更不会上传到服务器。如果连「别人能打开这个页面」都不想要，可以在托管平台加访问控制
（例如 Cloudflare Access），或者只在局域网 / 隧道里运行。

图片识别调用的是**你自己电脑上的 Umi-OCR**（默认 `127.0.0.1:1224`），图片不会经过托管平台；
如果填的是局域网地址，图片也只在你自己的网络里传输。

### 贡献者：本地开发

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # 单元 + 界面测试
npm run typecheck
npm run lint
```

> **测试为什么能并行跑**：`fake-indexeddb` 的内存数据库是**按进程共享**的，所以并行的测试文件
> 会用同一个库名，互相 `delete()`。`src/test/setup-db.ts` 因此给每个测试文件发一个独立的库名
> （`savememory-test-xxxx`），它必须排在 `setup.ts` 的**第一个 import** —— 在 `db.ts` 被求值之前
> 就要把名字定下来。应用本身始终用 `savememory`。

**调试设备相关行为**（手写、手势等在不同品牌平板上差异极大）：

```bash
npm run dev
# 平板打开 http://<局域网 IP>:5173/#diag
```

诊断页会把原始指针/滚动事件回传到开发机（写入 `diag/telemetry.jsonl`），用来定位只有真机才复现的问题。
详见 [KNOWN_ISSUES.md](./KNOWN_ISSUES.md)。

---

## 九、运行

```bash
npm install
npm run dev        # 开发服务器（监听 0.0.0.0，手机可用局域网 IP 访问）
npm run build      # 类型检查 + 生产构建（产物在 dist/）
npm run test       # 358 项测试（本地词表 / 同名归组 + 内置词典 + Umi-OCR + 内置词库 + 分类 + 按分类学习 + 填空题 + 英中听写 + 同步 + 二维码 + 界面流程 + 备份 + 阶段 3 + 备忘录 + 手写 + 统计）
npm run typecheck
npm run lint
npm run icons      # 重新生成 PWA 图标
```

### 局域网调试

`vite.config.ts` 里 `server.host = '0.0.0.0'`，所以同一 Wi-Fi 下的手机可以直接访问：

```
http://<你的局域网 IP>:5173
```

用 `ipconfig`（Windows）查 WLAN 的 IPv4 地址即可。

> ⚠️ 手机与电脑必须在同一网络；某些公司/学校 Wi-Fi 开启了「AP 隔离」，会导致手机访问不到电脑。
> 实在不行就改用 `npm run preview`（同样监听 0.0.0.0，端口 4173），或者用隧道工具把端口暴露出去。
>
> dev server 强制 `Cache-Control: no-store` —— 设备上不会缓存旧包；
> 工具栏里的版本号（`v1.0.0 · 时间`）可以确认跑的是哪一份代码。

### 验证步骤（默认路径，全程无需 API Key）

1. `npm run dev` 后打开页面，停在「导入」页。
2. 不想自己找词表？直接用「**内置词库**」：点「四级词汇 → 导入」，卡片就生成好了。
   - 不想背、只想留着备查 → 取消「导入后生成卡片」的勾选，词表会作为材料存进卡片库。
3. 想用自己的词表：在「批量词表」里粘贴几行 `apple - 苹果`，确认下方显示「已识别 N 条」。
4. 点「解析并生成卡片」→ 提示「已生成 N 张卡片」，下方「材料与卡片」列表出现刚导入的词表。
5. 进入「学习」→ 卡片立即到期 → **只显示题面**。
   - **英中词条**：在输入框写下中文释义 / 英文单词，点「检查答案」后才显示参考答案；
     结论是「正确 / 部分正确 / 错误 / 无法确定」，可以改答案重新检查，最后仍用四档按钮自评。
   - **普通词条**：脑中回忆 → 点「显示答案」→ 四档自评。
   - 桌面端可以直接按 **空格** 显示答案，按 **1/2/3/4** 打分；英中听写卡不会用空格绕过检查。
   - 手机端在卡片上**左滑 = 重来、右滑 = 良好**（需要先看到答案）。
6. 刷新页面：数据仍在，卡片按 FSRS 给出的日期到期。
7. （可选）图片词表：本机打开 Umi-OCR 并允许 HTTP 服务 →
   「导入 → 图片识别录入」选一张词表照片 → 「识别文字」→ 检查文字 → 「用识别结果生成卡片」。
   全程不需要 API Key；识别出的文字可以手动修改。
8. 查词：在「导入 → 内置词典」输入 `abandon`（英→中）或 `苹果`（中→英），
   勾选结果后「生成学习卡片」，默认生成双向卡片；查不到时会明确提示，不会编造释义。
9. 同名归组：给词表填一个标题导入，再填**同样的标题**导入几个新词 →
   「卡片库」里仍然只有一份材料，新词追加在里面；重复导入同一批词不会新增卡片。
   标题首尾多打了空格也没关系，会被规范化。

### 验证步骤（可选的 AI 路径）

1. 「设置 → 高级 / 实验性 AI 设置」里展开面板，填写 API Key（OpenAI 兼容或 Gemini），点「测试连接」确认连通。
   - 想用图片：填一个**视觉模型**名称（如 `gpt-4o-mini` / `gemini-2.0-flash`），留空则复用主模型。
   - 想用 AI 评判：把「学习页的 AI 评判」切到 **AI 评判**。
2. 「导入 → 高级：AI 材料生成」里展开面板：
   - **文字**页签粘贴笔记 → 点「生成概念与卡片」。
   - **图片**页签拖拽/粘贴/选择图片 → 点「识别图片并生成卡片」。
3. 学习页默认仍是经典闪卡流程；只有上面打开了「学习页的 AI 评判」总开关，学习页才会出现
   「实验性：用 AI 评判我的作答」按钮，点它才会切换成打字/手写作答 + AI 评级。
   英中听写卡不受这个按钮影响：检查后如果配置了 Key，会额外出现「让 AI 判断（可选）」，
   点了才把答案发给模型；AI 失败仍退回本地建议 + 手动评分。

**没有 API Key 也能先看界面**：开发模式下在浏览器控制台执行

```js
await __memory.seedDemo()   // 写入演示材料与 7 张卡片
location.reload()
```

`__memory.clear()` 可清空本地数据库。

---

## 十、阶段 3：学习体验增强

### 新题型

出题时不再只有问答/填空，设置页可以勾选允许的题型：

| 题型 | 说明 | 判定方式 |
| --- | --- | --- |
| `qa` 问答 | 直接提问 | 英中卡片：本地听写判卷 → 可选 AI 二次判断 / 自评；其它卡片：AI 评判 / 自评 |
| `cloze` 填空 | 挖掉原文关键词（`{{...}}`） | 自由文本 → AI 评判 / 自评 |
| `choice` 单选 | 4 个选项，1 个正确 | **本地直接判定**，不调用模型 |
| `truefalse` 判断 | 陈述句真假 | **本地直接判定**，不调用模型 |
| `feynman` 费曼追问 | 用自己的话讲清 + 指出常见误解 | 自由文本 → AI 评判 / 自评 |

几个实现细节：

- **难度配比 30/50/20 不受影响**：出题前先算好每个槽位的难度与题型（`buildQuestionPlan`），所以配比是**构造**出来的，不是碰运气。
- **单选题的干扰项**在提示词里被明确要求「像对的」：取自相邻概念、常见误解、错误数值或颠倒的因果，禁止「以上都对」这类废话选项，禁止一眼假的选项，并要求正确项位置随机。
- **判断题的错句**同样要求「像对的」：把材料里的真实信息做小幅改动（交换两个概念、改掉数值、颠倒因果），而不是写一句胡说。
- **类型以内容为准，不信模型自报的 `type`**：模型如果把答案写成了「正确/错误」但标成 `qa`，我们会识别出它其实是判断题；选项不全、选项重复、答案不是「正确/错误」则降级回问答题，绝不产出半成品。
- 单选/判断题**在本地判定**：选对 → 建议「良好」，选错 → 建议「重来」，全程不请求模型，因此离线也能用、也不消耗额度。用户仍然可以改选其它档位。

### 交错练习

一次会话里的卡片不再是一个主题刷到底。`buildSessionQueue` 两层轮转：

```
卡片 → 按材料（主题）分组 → 组内再按概念分组 → 两层 round-robin
```

结果是**相邻两张卡片必定来自不同主题**；同一主题下的不同概念也会交叉出现。设置页可切换回「按到期顺序」（纯 FSRS 顺序）。会话结束时会显示本次覆盖了多少个主题。

> 为什么值得做：集中练习（blocking）短期感觉更轻松，长期保留效果反而更差。交错练习是低成本版本的做法。

### 错因归因

答错（选「重来」——包括本地检查建议「重来」——或 AI 判定为 incorrect）后会先问一句「这道题为什么没记住？」，三个选项：

| 归因 | 含义 | 后续策略 |
| --- | --- | --- |
| 忘记了 | 学过，但想不起来 | 交给 FSRS 拉长间隔，间隔本身会自然变长 |
| 混淆了 | 和别的概念搞混了 | 在卡片库标为「易混淆」，提示需要对比相邻概念 |
| 没理解 | 当初就没搞懂 | 在卡片库标为「需要重学」——这种情况不该按「遗忘」算遗忘，应重新学 |

选择结果写入 `ReviewLog.errorCause`，跳过则不记录。卡片库会按概念汇总并打出「需要重学 / 易混淆 / 易遗忘」标签，复习历史里也能看到每次的错因。

### 快捷键与手势

学习页的两套输入方式：**桌面端用键盘，手机端用手指**。两者都在 `src/hooks/useStudyShortcuts.ts` 里实现。

#### 键盘（桌面端）

| 按键 | 作用 |
| --- | --- |
| `空格` | 显示答案（未显示时） |
| `1` | 重来（Again） |
| `2` | 困难（Hard） |
| `3` | 良好（Good） |
| `4` | 简单（Easy） |

几条重要约定：

- **只在卡片页生效**。开始页、会话结束页、以及「这道题为什么没记住？」的归因面板上，快捷键全部不响应。
- **打字时不抢按键**。焦点在 `input` / `textarea` / `select` / 可编辑元素里时直接放行 —— 在 AI 评判的答案框里敲 `1234` 不会误评分。
- **评分必须先看到答案**。`1`–`4` 在答案揭晓前按下不会有任何反应。
- **英中听写卡不能用空格绕过检查**。这类卡片的空格不会揭晓答案，必须先写答案并点「检查答案」。
- **不劫持系统快捷键**。按住 `Ctrl` / `Cmd` / `Alt` 时一律放行，浏览器的复制、刷新等照常工作。
- **长按不连发**。`event.repeat` 的重复 keydown 会被忽略，按住 `3` 不会连着提交好几次。
- **空格不滚动页面**。处理空格时调用了 `preventDefault()`，页面不会跟着往下滚。
- **焦点在按钮上时，空格交还给按钮**。此时按空格等于点那个按钮，保持标准的键盘可达性。

每个评分按钮下方会用浅色小字标出对应的快捷键（`1 - Again` …），同时按钮上带 `aria-keyshortcuts` 属性。
手机宽度（≤ 767px）下这些提示自动隐藏 —— 那里没有键盘。

#### 手势（手机端）

用 **Touch Events**（`touchstart` / `touchmove` / `touchend`）实现在**卡片区域**的水平滑动：

| 手势 | 作用 |
| --- | --- |
| 向左滑 | 重来（Again） |
| 向右滑 | 良好（Good） |

判定规则：

- **阈值**：水平位移 ≥ 60px 才算一次滑动。
- **方向**：水平位移必须大于垂直位移的 1.5 倍，否则视为在滚动页面，不予响应。
- **时机**：和键盘一样，**必须先显示答案**才能滑动评分 —— 没看到答案就评分违背「先回忆、后核对」这条底线。
- **全局手写层开着时不响应**：覆盖层打开期间整块屏幕归它管，滑动写字不会被误判成评分。
- **滑动中给出方向提示**：手指移动超过 32px 后，卡片顶部出现「← 重来」/「良好 →」的浮层，滑完即消失。

因为用的是 React 的合成触摸事件，**没有调用 `preventDefault()`**，页面纵向滚动完全不受影响。

> 提示文案按设备区分：宽屏显示快捷键提示、隐藏滑动提示；窄屏反过来。

### 到期提醒

- **徽标**：应用图标与页面标题显示到期数量（`(3) 记忆训练`）。Chrome/Edge 上还能用 PWA Badge API 直接在图标上显示数字。
- **本地通知**：到期时弹出通知。
- **只提醒「有多少张到期」，绝不包含卡片内容** —— 看一眼通知不算复习，否则会悄悄污染复习计划。通知正文固定为「有 N 张卡片到期了，打开应用开始复习。」
- 提醒在设置页开关，并可单独授予通知权限；没有权限时仍可用徽标查看到期数量。

---

## 十一、统计页

「统计」页（桌面端顶部导航 / 手机底部 Tab）回答三个问题：**我今天背了多少、过去一年有没有断、明天大概要背多少。**

数据全部来自本地 IndexedDB，**不联网、不上传、没有任何图表库**。

### 1. 复习热力图

GitHub 贡献图的样式：一年 53 周 × 7 天，一列一周、一行一天（周日起），颜色深浅代表当天复习了多少张。

```
┌─────────────────────────────────────┐
│ 1月    3月    5月    7月    9月  11月│  ← 月份标签
│ ▢▢▢▢ ▓▓▓▓ ▓▓▓▓ ▓▓▓▓ ░░░░ ▓▓▓▓ │  ← 周一/三/五
│ ▢▢▢▢ ▓▓▓▓ ▓▓▓▓ ▓▓▓▓ ░░░░ ▓▓▓▓ │     五行
│ ...                                  │
└─────────────────────────────────────┘
```

| 实现要点 | 说明 |
| --- | --- |
| 数据来源 | `ReviewLog.reviewedAt`，按本地日历日分桶 |
| 分级规则 | **固定阈值**（0 / ≤2 / ≤5 / ≤10 / 更多），而不是按最大值等比缩放 —— 今天和明年看同一张图颜色必须一致，只背了三张的人也要看得见颜色 |
| 布局 | 纯 CSS Grid（`grid-auto-flow: column`），格子按「列 = 周」存储，和网格的填充顺序正好一致 |
| 未来格子 | 本周还没到的日子标成 `heat-future`，淡显 |
| 窄屏 | 单元格从 12px 缩到 10px，网格横向滚动，月份标签跟着一起滚动 |

### 2. 核心概览

四个数字，一眼看完：

| 指标 | 口径 |
| --- | --- |
| **今日待复习** | `dueAt` 在今天结束之前的卡片数（复习过的卡片 dueAt 已推到未来，自然不计入） |
| **今日已复习** | `reviewedAt` 落在今天 00:00 – 24:00 之间的 `ReviewLog` 条数 |
| **总卡片数** | `Card` 表行数 |
| **总复习次数** | `ReviewLog` 表行数 |

### 3. 未来 7 天预测

「明天大概要背多少张，心里有数。」

预测用的是**应用自己的调度器**，不是估算公式：

```
每张到期日在窗口内的卡片
  → scheduler.review(card, grade = Good, now = 该卡的到期时刻)
  → 得到下一次到期日
  → 落在窗口内就记到那一天，继续往下模拟
  → 走出窗口就停
```

也就是说：**预测用的就是复习时真正跑的 ts-fsrs**，所以数字和你实际会被要求复习的量对得上。

几个刻意的取舍：

- **一律按「良好」档模拟** —— 每个人都按 Good 记不太现实，但 Good 是最接近平均的情况。
- **一张卡可能在多天被计入** —— 学得差的卡会被反复排进来，这正是「它还会再来」的真实反映。
- **只模拟窗口内的卡** —— 下个月才到期的卡与这 7 天无关。
- **模拟有步数上限**（60 步）且要求到期日严格前进，防止异常卡片造成死循环。

柱状图同样是纯 `div` + 高度百分比，没有 SVG、没有 canvas、没有依赖。

### 包体积

整个统计页**没有引入任何新依赖**：

| 东西 | 实现 |
| --- | --- |
| 热力图 | CSS Grid |
| 柱状图 | flex + 高度百分比 |
| 数据读取 | Dexie（已有） |
| 预测 | ts-fsrs（已有） |

生产构建的 JS 体积几乎没变（统计页的代码本身只有几 KB）。

---

## 十二、备忘录

底部 Tab Bar 新增「备忘」页（手机上 6 个标签：导入 / 学习 / 卡片库 / 统计 / 备忘 / 设置）。

| 能力 | 说明 |
| --- | --- |
| 快速记录 | 一个「＋ 写一条」按钮，标题可选，写完保存 |
| 编辑 / 删除 | 行内编辑，随时改；删除后不留残留 |
| 置顶 | 置顶的备忘永远排在列表最前 |
| 搜索 | 按标题或正文过滤 |
| **一键转为学习材料** | 备忘内容 → 走完整的「概念切分 → 出题 → FSRS」管道 |

「转为学习材料」是备忘录和主线功能的连接点：随手记下的东西不用重抄一遍，
点一下就变成可复习的卡片。转换完成后备忘上会显示「已生成 N 张卡片」，
原始备忘保留，随时可以改写后重新生成。

备份 / 恢复同样包含备忘录。

---

## 十三、手写（Apple Pencil）适配

iPad 上用手写笔直接作答或记事。三个入口：**学习页的作答区**、**备忘录页**、**全局覆盖层**。

### 全局手写覆盖层

任何页面右下角一个 `✍` 按钮（宽屏时顶部导航栏也有「✍ 手写」），点开即在**整个应用之上**铺一层透明画布，可以直接写在当前看到的任何内容上。

| 控件 | 作用 |
| --- | --- |
| 仅手写笔 / 手指也能写 | 切换指针模式（**仅页内画布有**；全局覆盖层固定为仅手写笔） |
| 撤销 / 清空 | 笔画级操作 |
| 保存 | 把当前笔迹导出为 PNG 下载（**不是必须**——不保存也能用） |
| 关闭 | 退出覆盖层 |
| 指针类型：xxx | **诊断信息**：显示设备实际上报的 `pointerType` |
| 画布：W×H | **诊断信息**：画布的实际尺寸（应等于视口尺寸） |
| 事件 ↓n →n ↑n ✕n ｜ 笔画 n（点 n） | **诊断信息**：实时事件与采样点计数 |

**核心行为（手写笔模式）**：只有手写笔能落笔，**手指完全不参与绘制**——手指只是正常地滑动页面，不会在屏幕上留下一道墨迹。这正是平板上的真实场景：手掌搭在屏幕边缘、另一只手拿笔写字。

> **笔只能写，手指只能滑。**
>
> - 覆盖层打开期间，页面被**整体锁定**（`documentElement` 的 `touch-action: none`）。
>   锁必须**在笔落下之前**就生效 —— 浏览器是在手势**开始那一刻**计算 `touch-action` 的，
>   如果等到 `pointerdown` 里再锁，这一次笔迹照样能拖动页面。
> - 因此**手写笔无法拖动页面**，**手指的滚动由应用自己驱动**（并补了一点惯性），
>   而手指的点击、选择等能力完全不受影响。
> - 覆盖层画布是 `position: fixed`，**始终固定在视口**，页面滚动时它不跟着移动，
>   笔迹也就始终贴着笔尖。
>
> 工具栏上的模式切换按钮已被移除——它曾让「手指也能写」被误开，这正是手指画出墨迹的原因。
>
> 若某台设备把笔**误报成 `mouse`**（部分安卓/鸿蒙浏览器会这样），全局手写将无法识别它；
> 这种设备请用**页内画布**（学习页/备忘录）的「自动」模式，它同时接受 `pen` 与 `mouse`。

### 跨品牌兼容（这一节是踩过坑之后写的）

各家平板/浏览器对笔的**上报方式并不统一**，最初的实现只认 `pointerType === 'pen'`，在华为平板上完全画不出来。现在按下面几层处理：

1. **画布不拦截指针事件**（`pointer-events: none`），指针监听挂在 **window** 上。
   这样页面保留**原生滚动**与**原生焦点**行为，不依赖各家对 `touch-action` 的不同实现。
2. **手写笔模式只拒绝 `touch`**，不强制要求 `pointerType === 'pen'`。
   鼠标永远不会是搭在屏幕上的手掌，所以接受它是安全的；而很多安卓/鸿蒙浏览器**把笔报成 `mouse`**，只认 `pen` 的话这些设备就完全不能用。
3. **`pointerdown` 不调用 `preventDefault()`**。
   这一条很关键：取消 pointerdown 会连带取消浏览器默认的**聚焦**行为，导致覆盖层打开时**整个应用的输入框都点不进去**（焦点永远留在 `autoFocus` 的那个元素上）。滚动与选中问题改由 `pointermove` 阶段取消，并配合 `user-select: none`。
4. **只有正在画的那根指针才会被取消**（`pointermove` 阶段 `preventDefault`）——手指在笔模式下压根不会被接受，因此页面照常滚动。
5. **不支持 Pointer Events 的浏览器自动降级**到 Touch Events + 鼠标事件；Touch 路径下用 `force`（真实压感）粗略区分笔与手指。
6. **手指模式下**才把 `document.documentElement` 的 `touch-action` 设为 `none`（手指要画，就不能让页面滚）；笔模式不设，手指才能滚动。
7. **画布必须在挂载时立刻定尺寸**。全局覆盖层的 canvas 是「打开时才渲染」的，如果尺寸逻辑只在组件挂载时跑一次，那会儿元素还不存在，画布会停留在默认的 **300×150** —— 写在屏幕中部的笔迹全部落在画布之外，**看起来就是完全不出墨**（但笔确实被检测到了）。因此用的是 **callback ref**：元素一挂载就立刻按视口尺寸分配后备存储。
8. **笔的 `pointerdown` 必须被取消，鼠标的不能。**
   - 取消笔的 pointerdown：浏览器就不能在这时候启动滚动手势。安卓上**手掌落到屏幕上就足以触发一次手势识别**，随之而来的是 `pointercancel` —— 笔画会被**从中断掉**，表现就是「落笔前一秒有墨、后面没有了」。
   - 鼠标**不取消**：取消 pointerdown 会连带取消浏览器默认的**聚焦**行为，导致覆盖层打开时整个应用的输入框都点不进去。
   - 同时对笔调用 `setPointerCapture`，保证事件持续送达。
9. **笔尖落下期间锁定页面手势**（`documentElement` 临时 `touch-action: none`），笔尖抬起即恢复。这样手掌再落到屏幕上也不会打断正在写的笔画，而手指平时照常滚动页面。
10. **被浏览器掐断的笔画会被接续**。`pointercancel` 之后保留墨迹与笔画状态（后续 move 仍能继续延伸），并记住这一笔；下一次落笔**接着画**而不是另起一笔，用户不会看到断成两截的笔画。
11. **绘制由「移动」驱动，而不是「按下」。**
    浏览器随时可能因为手掌手势而取消 `pointerdown`；如果笔画只在 `pointerdown` 时建立，
    那一次落笔就白费了。因此当某个指针移动过来却**没有活动笔画**时，就地建立一笔。
    再配合「悬停不画」（`buttons === 0`）与「被掐断的笔画下一笔接续」，
    无论浏览器怎么取消，笔迹都不会丢。
12. **绘制过程中绝不调用 `preventDefault()`**（`pointermove` 尤其不能）。
    Chrome 在 `pointermove` 被取消后会**停止投递该指针的原始数位板采样**，笔画会在两三个点后"枯竭" —— 表现正是「一次落笔只换来 3 个移动事件、笔迹写不完」。防选中改用 CSS（`user-select: none` / `-webkit-touch-callout: none`），防滚动改用 `touch-action`，两者都不影响事件流。

13. **优先使用 `pointerrawupdate`（原始数位板采样流）。**
    这是关键的一条。某些平板/浏览器（尤其是安卓与鸿蒙）**每次落笔只投递两三个 `pointermove`
    就把指针取消了** —— 实测华为平板上是 `↓28 →54 ✕22`，即每次落笔平均只有 2 个采样点，
    于是笔迹成了「两点之间的直线」。
    `pointerrawupdate` 是 Chrome 为此提供的接口：**数位板的每一个原始采样都会触发一次**，
    **不受帧率合并影响，也不会因为手势/防误触而取消**。它不冒泡，所以监听必须注册在**捕获阶段**。
    浏览器不支持时（Safari）自动退回 `pointermove`。
    工具栏里的 `⟂` 就是原始采样的计数。
14. **手势锁定跟随覆盖层的整个生命周期**，而不是「笔按下期间」。
    `touch-action` 由浏览器在**手势开始那一刻**评估，若在 `pointerdown` 处理器里才锁定，
    这一笔照样能拖动页面。所以锁在覆盖层打开时就设上，直到关闭才解除。
    代价是浏览器原生滚动被禁用，因此**手指的滚动由应用自己驱动**（含惯性）。

15. **墨迹用「偏移补偿」钉在屏幕上，而不是依赖 `position: fixed`。**
    `position: fixed` 在部分安卓/鸿蒙浏览器上并不可靠 —— 页面滚动时覆盖层会跟着一起滚，
    笔迹就被抬走了。因此每次滚动/缩放/挂载时都测量画布相对视口原点的漂移量，
    绘制时把这个位移抵消掉。笔迹坐标因此恒等于**屏幕坐标**，
    无论 `fixed` 是否生效，墨迹都稳稳停在原地。
    另外覆盖层画布被 **portal 到 `<body>`**，这样任何祖先元素上的 `transform` / `filter`
    都不会把 `fixed` 变成「相对某个容器定位」。
16. **绘制路径上绝不取消任何指针事件。**
    Chrome 一旦取消 `pointerdown` / `pointermove`，就**停止投递该指针的原始数位板采样**。
    实测平板（Chrome 116 / Android）：诊断页不做任何取消 → 笔的原始采样是 `pointermove` 的
    **14 倍**（184 vs 13）；而应用取消 pointerdown 之后，原始采样只剩 19 个、移动事件却有
    918 个 —— 笔画因此只剩「两点之间的直线」。
    手势改由 `touch-action: none` 阻止（覆盖层打开期间一直生效），不再依赖取消事件。
17. **笔画存在 React 树之外，组件重挂载也不会丢。**
    开发模式下 React 的 `<StrictMode>` 会故意挂载→卸载→再挂载一次，用来暴露副作用问题。
    笔画原本放在 `useRef` 里，第二次挂载时 ref 被重置 → **墨迹整片消失**，
    只剩最新那一笔 —— 看起来就像「墨迹在页面滑动时乱跳」。
    现在笔画存放在模块级注册表里（按画布区分），重挂载后可以原样重绘；
    覆盖层关闭时再显式清空（它是临时批注层，不是要保留的画作）。
    工具栏里的「挂载 N」就是用来盯这件事的。
18. **版本标识常驻可见。** 工具栏与「设置 → 关于」里都显示 `v1.0.0 · 构建时间`，
    dev server 也强制 `Cache-Control: no-store`。
    设备上偶尔会跑到缓存的旧包，版本号能一眼确认跑的是哪份代码 —— 这在调试手写这类
    强依赖浏览器行为的特性时是刚需。

### 设备诊断（`#diag`）

手写这类特性在不同品牌平板上行为差异极大，桌面上无法复现。因此 dev server 内置了一个
采集端点：平板把原始事件直接回传到开发机。

平板打开 `http://<lan-ip>:5173/#diag`：

1. 点「打开全局手写」—— 诊断的是**真实覆盖层**，测出来的就是它的行为
2. 点「开始采集」
3. 用笔写字，用手指滑动页面
4. 点「上报数据」

数据写入 `diag/telemetry.jsonl`（已 gitignore），包含：全部原始指针事件、每条事件时刻的画布位置
与 `scrollY`、真实覆盖层墨迹的屏幕坐标（用来算漂移）、UA / 视口 / 设备能力、以及构建号。

### 真实浏览器验证

用真实 Chrome 派发合成笔事件验证：

```
事件 ↓4 →0 ⟂8 ↑1 ✕3 ｜ 笔画 1（点 12）
```

- **原始流正常**：`⟂8` 个采样，而 `pointermove` 为 `→0`
- **跨取消自动接续**：4 次落笔、其中 3 次被 `pointercancel` 掐断，最终仍是**一笔连贯的线**（笔画 1，12 个点）
- 手指与鼠标**不产生任何墨迹**
- 覆盖层开启时，输入框仍能正常聚焦与输入
- **笔拖不动页面**（实测位移 0px），**手指能滑动页面**（由应用驱动）
- **墨迹恒定钉在屏幕上**：画完时、画布被带着上移 150px（模拟 `fixed` 失效）时、
  页面真实滚动 250px 时、之后再用手指滚动时 —— 四种情况下墨迹的屏幕坐标均为 **297.33**，纹丝不动

> **华为平板自查**：如果笔仍然不落笔，打开「设置 → 无障碍 → 手写笔（Stylus）」，确认系统已识别笔，并关闭「不允许触发系统手势」一类选项——华为系统默认会让笔在屏幕边缘触发返回导航，这会吃掉笔的输入。
>
> 排查时先看工具栏的两个诊断值：**「指针类型」**告诉你设备把笔报成了什么（`pen` / `mouse` / `touch`），**「画布：W×H」**告诉你画布是否被正确铺满（应等于屏幕尺寸）。这两个值能直接把问题定位到「输入识别」还是「渲染」环节。

### 墨色与压感强度

**全局覆盖层**和**页内画布**共用同一套样式设置（`InkStylePicker`），一处改、两处生效。

| 控件 | 说明 |
| --- | --- |
| 墨色 | 8 个预设色（白 / 蓝 / 青 / 绿 / 黄 / 橙 / 红 / 粉）+ 一个自定义取色器 |
| 压感强度 | 0% – 100% 的滑杆 |

**压感强度的含义**：它控制「笔压对线宽的影响幅度」。

- **0%** → 所有笔画粗细完全一致，笔压被忽略（适合压感不稳定的设备，或想要钢笔般的匀速效果）。
- **100%** → 使用完整线宽范围（页内画布 2.2px → 6.5px，全局覆盖层 2.4px → 7px），下笔轻收笔重。

实现上不是简单地缩放笔压，而是**收缩线宽区间**：`applyPressureStrength(base, max, strength)` 把 `max` 拉向 `base`，所以 0% 时上下限相等 → 恒定粗细。

笔画是以**向量**保存的（点序列），不是像素缓冲。因此换颜色或调压感之后，**已有的笔迹会立刻按新样式重绘**，不用清空重写。

选择结果存在 `Settings`（`inkColor` / `inkPressure`），因此**刷新后保留，并且会随备份文件一起导出**。

### 画布行为

| 特性 | 实现 |
| --- | --- |
| **压感笔迹** | 笔压映射到线宽（2.4px → 7px），下笔轻、收笔重，笔迹有粗细变化 |
| **防误触（防手掌）** | 一旦检测到笔（`pointerType === 'pen'`），自动屏蔽手指输入 |
| **采样保真** | 使用 Pointer Events 的 `getCoalescedEvents()`，取回数位板每一帧的真实采样点。**全局覆盖层同样使用**——只用每帧一个点的话，快速书写时相邻采样点间距超过笔宽，线条就会变成**点状虚线**，而且看起来只剩「一笔的开头」是连续的 |
| **pointerId 容错** | 某些浏览器在 `pointerdown` 与 `pointermove` 之间会换一个 `pointerId`。此时事件会按「同类型指针、且当前只有一条活动笔画」匹配上，笔画不会在第一个点就断掉 |
| **渲染成本** | 笔画以**向量**保存，渲染时按「逐段描边 + 圆角端点」画，代价随采样点数线性增长——而不是每个采样点画一个圆（那样每次移动都要重画 N 个圆，笔一快就掉帧） |
| **HiDPI** | 画布按 `devicePixelRatio`（上限 3x）分配后备存储，Retina 屏上笔迹不糊 |
| **不抢手势** | 画布 `pointer-events: none` + 页面保留原生滚动 |
| **多点同时书写** | 按 `pointerId` 分别追踪，笔和手指可以同时画（手指模式下） |
| 撤销 / 清空 | 撤销删除最后一笔；清空整块画布 |

用 Pointer Events 而非 Touch Events，是为了用同一套代码同时支持**手写笔、鼠标、手指**——桌面上也能用鼠标写字调试。

`useInkSurface` 把指针规则抽成唯一的实现，学习页画布和全局覆盖层共用同一套逻辑（防误触、合并采样、多点笔迹），避免两处各写一遍却在细节上跑偏。

### 手写内容怎么用

- **学习页（AI 评判模式）**：切到「手写笔」作答 → 点「提交答案」，画布导出成 PNG，**交给视觉模型识别手写内容后再评级**，判定与打字作答走完全同一条路径（同样的 Zod 校验、同样的一致性检查、同样失败降级为手动评分）。
- **备忘录**：切到「手写笔」写备忘 → 手写图像以 PNG Blob 存在本地 → 点「转为学习材料」时走**图片管道**（视觉模型读图 → 概念切分 → 出题 → FSRS），和上传一张笔记截图是同一条路径。
- **全局覆盖层**：只做标注，**不落盘**；需要保留时用「保存」导出 PNG。

### 已知边界

- 手写识别由视觉模型完成，**字迹潦草时识别率有限**——识别错了会直接体现为评分偏差，这是模型能力边界，不是调度问题。
- 编辑一条已有手写备忘时，画布**不会回填**旧笔迹（不写新内容则保留原手写图）。
- 手写答案**不会留在本地**：评判完即用于一次请求，不落盘（只有你的文字输入、手写备忘和手动导出的 PNG 会保存）。

---

## 十三之二、卡片库分类

「卡片库」页除了按材料浏览，还提供**分类**：自己给词条起名字（分类），就能按分类筛选。

### 分类存在哪里

分类挂在**词条（concept）**上，不是卡片上：

```ts
Concept {
  ...
  tags: string[]        // 模型自动生成的语义标签（网络、操作系统…）
  categories?: string[] // 用户自己定的分类（四级、口语、易错…）
}
```

`tags` 和 `categories` 分开是有意的：`tags` 是模型给的客观标注，`categories` 是用户自己的组织方式，
两者不混在一起。加分类**不需要数据库升级** —— Dexie 对非索引字段本来就是 schemaless 的。

### 怎么用

| 操作 | 位置 |
| --- | --- |
| **筛选** | 页面上方的分类栏，点一下只看该分类；再点一次取消 |
| **搜索** | 分类栏下方的搜索框，按单词或释义过滤（跨材料） |
| **加分类** | 词条后面的 `+` 按钮，输入名字回车；再点一次 chip 上的 `×` 移除 |
| **整份材料加分类** | 展开材料后顶部的「给这份材料的全部词条加分类」，一次给几千个词条打标 |

分类名会去掉首尾空白、合并中间空格、限制在 20 个字以内；一个词条最多 8 个分类；
输入框还会提示已经用过的分类名。

### 导入时就能定分类

- 「导入 → 批量词表」有一个「分类（可选）」输入框，导入的词条都会带上这个分类。
- 「导入 → 内置词库」默认用词表自己的名字（`四级` / `六级` / `考研`），也可以自己改。

### 学习页也会显示

复习时，卡片顶部的元信息栏会带上这个词条的分类 —— 知道一个词属于哪一类，回忆时更有情境。

### 按分类学习

「学习」页的开始界面有一个**分类选择器**：

```
              12
        张卡片已到期

        按分类学习
   [全部 12] [四级 8/20] [口语 4/15]

         [ 开始学习 ]
```

- 分类列表**来自卡片库** —— 卡片库里有几个分类，这里就有几个，两边永远一致。
- 括号里的数字是「**到期 / 总数**」：`8/20` 表示这个分类一共 20 张卡片，现在有 8 张到期。
  选它之后你会复习的就是这 8 张。
- 选中分类后，大数字会变成该分类的到期数量，「开始学习」只复习这个分类的卡片。
- 再点一次同一个分类就取消筛选，回到「全部」。
- **已经在卡片库里分类，但暂时没有到期卡片**的分类也会列出来（显示 `0/20`），
  这样你不会以为分类丢了；点它只会看到「这个分类暂时没有到期的卡片」。
- 分类只在**到期**的卡片里选 —— FSRS 决定什么时候该复习，这里只是把复习范围缩小到某一类，
  不会提前考你还没到期的词。
- 会话结束时会写明「本次只复习了「X」分类」。

没有到期卡片时不显示这个选择器；某个分类暂时没有到期卡片时，会提示「换一个分类试试」。

### 从卡片库直接开始学某一类

在「卡片库」选中一个分类后，搜索框旁边会出现：

```
[ 按「口语」分类学习 ]
```

点它就跳到学习页，并且**已经选好这个分类** —— 不用再去学习页找一遍。分类是通过一个共享的
`useScope` store 交接的，学习页读到后高亮对应的 chip。

想取消这个预设，在学习页点「全部」或再点一次该分类即可。

---

## 十四、阶段 4 待办

- 错因归因的**自动策略**：把「混淆」的概念自动补一道对比题
- 间隔重复的每日目标 / 连续天数等轻量激励
- 卡片编辑与手写补充（不改 AI 生成结果的措辞）
