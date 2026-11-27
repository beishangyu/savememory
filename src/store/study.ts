import { create } from 'zustand'
import { cardsRepo, reviewLogsRepo } from '../db/repo'
import type { Card, ErrorCause, ReviewGrade, ReviewLog } from '../db/schema'
import { reviewCard } from '../fsrs/scheduler'
import { judgeAnswer, type Judgement } from '../llm/judge'
import { providerFromSettings } from '../llm'
import type { LLMProvider } from '../llm/types'
import { checkLanguageAnswer, type LanguageCheckResult, type LocalVerdict } from '../services/answerCheck'
import { blobToBase64 } from '../lib/handwriting'
import { clozeBlanks, maskCloze } from '../lib/cloze'
import { uid } from '../lib/id'
import { useSettings } from './settings'

/** A card may be re-queued at most this many times inside one session. */
const MAX_REQUEUES = 3

/** The local verdict is a suggestion; the user still picks the final grade. */
function gradeFromLocalVerdict(verdict: LocalVerdict): ReviewGrade | null {
  switch (verdict) {
    case 'correct':
      return 'good'
    case 'partial':
      return 'hard'
    case 'incorrect':
      return 'again'
    case 'uncertain':
      return null
  }
}

export interface SessionResult {
  cardId: string
  grade: ReviewGrade
  dueAt: number
}

/** The error-cause question shown after a failed answer. */
export interface PendingAttribution {
  logId: string
  cardId: string
}

interface StudyState {
  /** The queue of cards for the current session. */
  queue: Card[]
  /** Index of the card currently being answered. */
  index: number
  /** Whether the reference answer has been revealed for the current card. */
  revealed: boolean
  /** Free-text answer typed by the user (optional). */
  userAnswer: string
  busy: boolean
  error: string | null
  results: SessionResult[]
  /** Timestamp the current card was shown, used to measure answer duration. */
  shownAt: number
  /** How many times each card has been re-queued this session. */
  requeues: Record<string, number>

  /** True while the AI is grading the user's answer. */
  judging: boolean
  /** The AI's judgement for the current card, if any. */
  judgement: Judgement | null
  /** The grade the AI suggests; highlighted in the UI but overridable. */
  suggestedGrade: ReviewGrade | null
  /** Why AI grading failed, if it did. */
  judgeError: string | null
  /** The local, offline judgement for a language card, if checked. */
  localCheck: LanguageCheckResult | null

  /** The option the user picked for a choice / true-false card. */
  selectedOption: number | null
  /** Set after a failed answer, while we ask why it was missed. */
  attribution: PendingAttribution | null

  start: (cards: Card[]) => void
  setUserAnswer: (text: string) => void
  /** Check a language card locally. Never calls a model. */
  checkLocally: () => void
  reveal: () => void
  /** Pick an option on a choice / true-false card (judged locally, no LLM). */
  selectOption: (optionIndex: number) => void
  /** Ask the AI to grade the typed answer. Falls back to manual grading. */
  judge: (providerOverride?: LLMProvider, image?: Blob | null) => Promise<void>
  /** Record why the answer was missed. */
  attributeCause: (cause: ErrorCause) => Promise<void>
  /** Skip the attribution question. */
  skipAttribution: () => void
  submit: (grade: ReviewGrade) => Promise<void>
  reset: () => void
}

export const useStudy = create<StudyState>((set, get) => ({
  queue: [],
  index: 0,
  revealed: false,
  userAnswer: '',
  busy: false,
  error: null,
  results: [],
  shownAt: 0,
  requeues: {},
  judging: false,
  judgement: null,
  suggestedGrade: null,
  judgeError: null,
  localCheck: null,
  selectedOption: null,
  attribution: null,

  start: (cards) =>
    set({
      queue: cards,
      index: 0,
      revealed: false,
      userAnswer: '',
      busy: false,
      error: null,
      results: [],
      shownAt: Date.now(),
      requeues: {},
      judging: false,
      judgement: null,
      suggestedGrade: null,
      judgeError: null,
      localCheck: null,
      selectedOption: null,
      attribution: null,
    }),

  setUserAnswer: (text) =>
    set((state) => {
      if (text === state.userAnswer) return {}
      // Editing after a check invalidates the old verdict: the reference can
      // stay visible, but the user has to check again for a new judgement.
      return {
        userAnswer: text,
        localCheck: null,
        judgement: null,
        suggestedGrade: null,
        judgeError: null,
      }
    }),

  checkLocally: () => {
    const state = get()
    const card = state.queue[state.index]
    if (!card || card.type !== 'qa' || state.busy || state.judging) return

    const result = checkLanguageAnswer({
      prompt: card.prompt,
      reference: card.answer,
      userAnswer: state.userAnswer,
    })
    if (!result) return

    set({
      localCheck: result,
      revealed: true,
      judgement: null,
      suggestedGrade: gradeFromLocalVerdict(result.verdict),
      judgeError: null,
      error: null,
    })
  },

  reveal: () => set({ revealed: true }),

  reset: () =>
    set({
      queue: [],
      index: 0,
      revealed: false,
      userAnswer: '',
      busy: false,
      error: null,
      results: [],
      shownAt: 0,
      requeues: {},
      judging: false,
      judgement: null,
      suggestedGrade: null,
      judgeError: null,
      localCheck: null,
      selectedOption: null,
      attribution: null,
    }),

  selectOption: (optionIndex) => {
    const state = get()
    const card = state.queue[state.index]
    if (!card || state.revealed) return

    let correct = false
    if (card.type === 'choice') {
      correct = card.correctIndex === optionIndex
    } else if (card.type === 'truefalse') {
      // Option 0 = 正确, option 1 = 错误.
      const pickedCorrect = optionIndex === 0
      correct = pickedCorrect === (card.answer === '正确')
    } else {
      return
    }

    set({
      selectedOption: optionIndex,
      revealed: true,
      suggestedGrade: correct ? 'good' : 'again',
    })
  },

  judge: async (providerOverride?: LLMProvider, image?: Blob | null) => {
    const state = get()
    const card = state.queue[state.index]
    if (!card || state.judging || state.busy) return

    const answer = state.userAnswer.trim()
    const hasImage = !!image && image.size > 0

    if (!answer && !hasImage) {
      // Nothing to grade: show the reference answer and suggest "重来".
      set({
        revealed: true,
        judgement: null,
        suggestedGrade: 'again',
        judgeError: '你还没有作答，这张卡片将计为「重来」。',
      })
      return
    }

    set({ judging: true, judgeError: null })

    try {
      const settings = useSettings.getState().settings
      const provider = providerOverride ?? providerFromSettings(settings)

      const judgement = await judgeAnswer(provider, {
        // A cloze card must not leak its answer: the model sees the same
        // masked prompt the user does, and the blanked content as reference.
        prompt: card.type === 'cloze' ? maskCloze(card.prompt) : card.prompt,
        reference:
          card.type === 'cloze'
            ? clozeBlanks(card.prompt).join(' / ') || card.answer
            : card.answer,
        userAnswer: answer,
        image: hasImage ? await blobToBase64(image!) : undefined,
      })

      set({
        judging: false,
        revealed: true,
        judgement,
        suggestedGrade: judgement.grade,
        judgeError: null,
      })
    } catch (err) {
      // Never let a failed judgement apply a rating. Fall back to manual
      // grading; if the local layer already made a suggestion, keep it.
      const local = get().localCheck
      set({
        judging: false,
        revealed: true,
        judgement: null,
        suggestedGrade: local ? gradeFromLocalVerdict(local.verdict) : null,
        judgeError: `AI 评判失败，已切换为手动评分：${
          err instanceof Error ? err.message : String(err)
        }`,
      })
    }
  },

  attributeCause: async (cause) => {
    const state = get()
    const pending = state.attribution
    if (!pending) return

    const log = await reviewLogsRepo.get(pending.logId)
    if (log) {
      await reviewLogsRepo.put({ ...log, errorCause: cause })
    }

    set({
      attribution: null,
      index: state.index + 1,
      revealed: false,
      userAnswer: '',
      selectedOption: null,
      shownAt: Date.now(),
      judging: false,
      judgement: null,
      suggestedGrade: null,
      judgeError: null,
      localCheck: null,
    })
  },

  skipAttribution: () => {
    const state = get()
    set({
      attribution: null,
      index: state.index + 1,
      revealed: false,
      userAnswer: '',
      selectedOption: null,
      shownAt: Date.now(),
      judging: false,
      judgement: null,
      suggestedGrade: null,
      judgeError: null,
      localCheck: null,
    })
  },

  submit: async (grade) => {
    const state = get()
    const card = state.queue[state.index]
    if (!card || state.busy || state.judging) return

    set({ busy: true, error: null })

    try {
      const settings = useSettings.getState().settings
      const now = new Date()
      const outcome = await reviewCard(
        { desiredRetention: settings.desiredRetention, maximumInterval: settings.maximumInterval },
        card,
        grade,
        now,
      )

      const log: ReviewLog = {
        id: uid('log'),
        cardId: card.id,
        conceptId: card.conceptId,
        rating: outcome.revlog.rating,
        reviewedAt: now.getTime(),
        dueAt: outcome.revlog.dueAt.getTime(),
        state: outcome.revlog.state,
        elapsedDays: outcome.revlog.elapsedDays,
        scheduledDays: outcome.revlog.scheduledDays,
        durationMs: Math.max(0, now.getTime() - state.shownAt),
        mode: state.judgement ? 'ai' : 'self',
        aiVerdict: state.judgement?.verdict,
        aiFeedback: state.judgement?.feedback,
        aiSuggestedRating: state.judgement?.suggestedRating,
      }

      await cardsRepo.put(outcome.card)
      await reviewLogsRepo.put(log)

      const queue = [...state.queue]
      const results = [
        ...state.results,
        { cardId: card.id, grade, dueAt: outcome.revlog.dueAt.getTime() },
      ]

      // A card answered with "重来" comes back at the end of the session so it
      // can be attempted again — but it still goes through the full
      // recall-then-reveal flow, nothing is skipped.
      const nextRequeues = { ...state.requeues }
      if (grade === 'again') {
        const seen = nextRequeues[card.id] ?? 0
        if (seen < MAX_REQUEUES) {
          queue.push(outcome.card)
          nextRequeues[card.id] = seen + 1
        }
      }

      // A failed answer is worth understanding: ask why it was missed before
      // moving on. The answer is recorded on the review log.
      const failed = grade === 'again' || state.judgement?.verdict === 'incorrect'
      if (failed) {
        set({
          queue,
          results,
          requeues: nextRequeues,
          attribution: { logId: log.id, cardId: card.id },
          revealed: false,
          userAnswer: '',
          selectedOption: null,
          busy: false,
          localCheck: null,
        })
        return
      }

      set({
        queue,
        results,
        requeues: nextRequeues,
        index: state.index + 1,
        revealed: false,
        userAnswer: '',
        selectedOption: null,
        shownAt: Date.now(),
        busy: false,
        judging: false,
        judgement: null,
        suggestedGrade: null,
        judgeError: null,
        localCheck: null,
      })
    } catch (err) {
      set({
        busy: false,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  },
}))

/** The card currently being answered, if any. */
export function selectCurrentCard(state: StudyState): Card | undefined {
  return state.queue[state.index]
}

/** Whether the session has run out of cards. */
export function selectSessionFinished(state: StudyState): boolean {
  return state.queue.length > 0 && state.index >= state.queue.length
}
