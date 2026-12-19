import { uid } from './format'
import { DEFAULT_SIDE } from './sides'
import { emptySide, type CardLayout, type CardSide, type ChildCard, type ParentCardMeta } from './types'

/** Difficulty points of one answer (again / hard / good / easy), 0..100. */
const ANSWER_DIFFICULTY = [100, 66, 33, 0] as const

/** A child card as the parent editor makes it: empty pages and no history. */
export function newChildCard(name: string, layout?: CardLayout): ChildCard {
  return {
    id: uid(),
    name,
    front: emptySide(),
    back: emptySide(),
    ...(layout ? { layout } : {}),
    seen: 0,
    lastSeen: null,
    lastRating: null,
    difficulty: 0,
    ratings: [0, 0, 0, 0],
  }
}

export function newParentMeta(): ParentCardMeta {
  return { createdAt: Date.now(), cards: [], links: [] }
}

/**
 * How much sooner a question card's linked cards come after its grade: «آسان» leaves them as they are, «خوب» takes a
 * little off the time left, «سخت» more, «دوباره» brings them all back today. Returns the share of the days left to
 * keep (0 = today); null = no change.
 */
export function linkShare(rating: 1 | 2 | 3 | 4): number | null {
  return rating === 4 ? null : rating === 3 ? 0.75 : rating === 2 ? 0.4 : 0
}

/** The same questions as if none had ever been asked. */
export const forgetAnswers = (meta: ParentCardMeta): ParentCardMeta => ({
  ...meta,
  cards: meta.cards.map((c) => ({ ...c, seen: 0, lastSeen: null, lastRating: null, difficulty: 0, ratings: [0, 0, 0, 0] })),
})

/** How many child cards have never been asked. */
export function unseenCount(meta: ParentCardMeta | undefined | null): number {
  return meta?.cards.filter((c) => c.seen === 0).length ?? 0
}

/** a question that has reached «آسان» (its last answer was easy and it is not hard on the whole) */
export const mastered = (c: ChildCard) => c.lastRating === 4 && c.difficulty < 40

/**
 * The question to ask now:
 *  - every question once, in the order they were made, before any repeats;
 *  - then the hardest one that is not «آسان» yet (a tie: the one asked longest ago);
 *  - right after a question went badly (again / hard), an easier one comes in between, and the hard one comes back
 *    the time after that;
 *  - once they are all «آسان», the one asked longest ago.
 */
export function pickChild(meta: ParentCardMeta | undefined | null): ChildCard | null {
  if (!meta?.cards.length) return null
  const unseen = meta.cards.find((c) => c.seen === 0)
  if (unseen) return unseen
  if (meta.cards.length === 1) return meta.cards[0]
  const last = meta.cards.reduce((a, b) => ((b.lastSeen ?? 0) > (a.lastSeen ?? 0) ? b : a))
  const others = meta.cards.filter((c) => c !== last)
  const older = (a: ChildCard, b: ChildCard) => (a.lastSeen ?? 0) - (b.lastSeen ?? 0)
  if (last.lastRating !== null && last.lastRating <= 2) {
    // a breather: the easiest of the others
    return [...others].sort((a, b) => a.difficulty - b.difficulty || older(a, b))[0]
  }
  const open = others.filter((c) => !mastered(c))
  if (open.length) return [...open].sort((a, b) => b.difficulty - a.difficulty || older(a, b))[0]
  return [...others].sort(older)[0]
}

/** Records one answer on a child card; the parent's own Anki schedule is left alone. */
export function recordChildAnswer(meta: ParentCardMeta, childId: string, rating: 1 | 2 | 3 | 4): ParentCardMeta {
  // always later than every earlier answer (two answers in the same millisecond still keep their order)
  const now = Math.max(Date.now(), ...meta.cards.map((c) => (c.lastSeen ?? 0) + 1))
  return {
    ...meta,
    cards: meta.cards.map((c) => {
      if (c.id !== childId) return c
      const seen = c.seen + 1
      const score = ANSWER_DIFFICULTY[rating - 1]
      // the recent answers count most (half the weight on this one): a question that was hard can become easy
      const difficulty = c.seen === 0 ? score : Math.round((c.difficulty * 0.5 + score * 0.5) * 100) / 100
      const ratings = [...c.ratings] as [number, number, number, number]
      ratings[rating - 1]++
      return { ...c, seen, lastSeen: now, lastRating: rating, difficulty, ratings }
    }),
  }
}

/** A child card is drawn at the size it was made in the editor. */
export const childPaper = (c: ChildCard, which: 'front' | 'back') => {
  const r = c.layout?.v === 2 ? c.layout[which] : undefined
  return { w: r?.w ?? DEFAULT_SIDE.w, h: r?.h ?? DEFAULT_SIDE.h }
}

export const childCrop = (c: ChildCard, which: 'front' | 'back') => {
  const f = c.layout?.fixed
  if (f) return { l: 0, t: 0, r: f.w, b: f.h }
  return c.layout?.crops?.[which] ?? null
}

export const childLines = (c: ChildCard) => c.layout?.lines !== false

/** Is there anything to see on this page? (empty paper and no widgets = nothing) */
export function sideHasContent(side: CardSide | undefined): boolean {
  if (!side) return false
  if (side.widgets?.length) return true
  const d = document.createElement('div')
  d.innerHTML = side.html || ''
  return !!d.textContent?.trim()
}

export function childHasContent(c: ChildCard): boolean {
  return sideHasContent(c.front) || sideHasContent(c.back)
}

/** One line of the child card's front (or back) for its list row in the editor. */
export function childPreview(c: ChildCard): string {
  const text = [c.front, c.back]
    .map((side) => {
      const parts: string[] = []
      for (const w of side.widgets ?? []) {
        if (w.kind === 'text' && w.html) parts.push(w.html)
      }
      const d = document.createElement('div')
      d.innerHTML = [side.html || '', ...parts].join(' ')
      return d.textContent?.replace(/\s+/g, ' ').trim() ?? ''
    })
    .find(Boolean)
  return (text ?? '').slice(0, 90)
}

/** «آسان» / «متوسط» / «سخت» for a 0..100 difficulty. */
export function difficultyLabel(value: number): string {
  if (value >= 70) return 'سخت'
  if (value >= 40) return 'متوسط'
  return 'آسان'
}
