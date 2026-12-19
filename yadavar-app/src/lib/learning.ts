import { DAY } from './format'
import type { ReviewLogEntry } from './types'

/**
 * How this person learns, measured from their own review history.
 *
 * What a grade says about the gap before it (the user's own reading of the grades): «آسان» = normal, the gap was right
 * (or could have been longer); «خوب», «سخت» and «دوباره» = the gap was too long, more and more so. Every review so
 * gives a right gap for the card at that moment (`FIT`).
 *
 * Memory grows logarithmically: the best gap before the n-th review is  a + b · ln(n)  days. a and b are fitted to the
 * user's reviews, so the curve runs through their real data instead of above it. An easy review only says "at least
 * this long" and a bad one "at most this long": a review on the side that contradicts the curve counts fully, on the
 * other side less (`SLACK`).
 */

export type Rating = 1 | 2 | 3 | 4

/** the share of the gap that would have been right, by grade (again, hard, good, easy) */
const FIT: Record<Rating, number> = { 1: 0.25, 2: 0.5, 3: 0.8, 4: 1 }
/** how well the card was known, by grade: 0..1 (for the classes) */
const QUALITY: Record<Rating, number> = { 1: 0, 2: 0.15, 3: 0.4, 4: 1 }
/** the weight of a review that does not contradict the curve */
const SLACK = 0.4
/** a typical learner: what is assumed until there are reviews (counts as three reviews) */
const TYPICAL = { a: 2, b: 7 }
/** a review sooner than this after the one before (learning steps the same day) says nothing about memory in days */
const SAME_DAY = 0.5

export interface Observation {
  cardId: string
  /** which review it is, counted from the card's first one (or its last «دوباره»): 1, 2, 3… */
  stage: number
  days: number
  rating: Rating
}

export interface CardTrack {
  /** the number of the review that comes next (0 = never reviewed) */
  stage: number
  /** last review (ms); null = never */
  lastAt: number | null
  obs: Observation[]
}

/** One card's history read as numbered reviews. */
export function trackOf(entries: ReviewLogEntry[]): CardTrack {
  const sorted = [...entries].sort((a, b) => a.at - b.at)
  let stage = 0
  let lastAt: number | null = null
  const obs: Observation[] = []
  for (const e of sorted) {
    if (lastAt === null) {
      stage = 1
      lastAt = e.at
      continue
    }
    const days = (e.at - lastAt) / DAY
    lastAt = e.at
    if (days < SAME_DAY) {
      if (e.rating === 1) stage = 1
      continue
    }
    obs.push({ cardId: e.cardId, stage, days, rating: e.rating })
    stage = e.rating === 1 ? 1 : stage + 1
  }
  return { stage, lastAt, obs }
}

/** a + b·ln(n) through the reviews (weighted least squares; which side of the curve a review is on sets its weight) */
function fitCurve(obs: Observation[]): { a: number; b: number } {
  let { a, b } = TYPICAL
  const rows = obs.map((o) => ({ x: Math.log(o.stage), y: o.days * FIT[o.rating], easy: o.rating === 4 }))
  const prior = [1, 2, 4].map((n) => ({ x: Math.log(n), y: TYPICAL.a + TYPICAL.b * Math.log(n) }))
  for (let round = 0; round < 60; round++) {
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0
    const add = (x: number, y: number, w: number) => {
      const k = w / (1 + Math.max(0, a + b * x)) // long gaps scatter more
      sw += k
      sx += k * x
      sy += k * y
      sxx += k * x * x
      sxy += k * x * y
    }
    for (const r of rows) add(r.x, r.y, r.y > a + b * r.x === r.easy ? 1 : SLACK)
    for (const p of prior) add(p.x, p.y, 1)
    const det = sw * sxx - sx * sx
    let nb = det > 1e-9 ? (sw * sxy - sx * sy) / det : b
    nb = Math.max(0, nb) // a later review never comes sooner
    let na = (sy - nb * sx) / sw
    if (na < 0.5) {
      na = 0.5
      nb = Math.max(0, (sxy - na * sx) / Math.max(1e-9, sxx))
    }
    const moved = Math.abs(na - a) + Math.abs(nb - b)
    a = na
    b = nb
    if (moved < 1e-4) break
  }
  return { a, b }
}

/** one group of cards that behave alike */
export interface CardClass {
  /** 0..20: 0 = hard to keep, its gaps do not grow; 20 = always easy, its gaps keep growing */
  label: number
  /** the cards' own numbers in this class: from, to */
  from: number
  to: number
  cards: number
  /** share of its reviews graded «آسان» */
  easy: number
  /** how many times longer a gap is than the one before, on average (null: no card with two gaps yet) */
  growth: number | null
}

export interface Brain {
  /** the fitted curve: best gap before review n = a + b·ln(n) */
  a: number
  b: number
  /** the effect of the user's goal on the gaps (1 at 90 %) */
  scale: number
  /** 0..100: the cards' average class × 5; 60 = a typical learner (assumed while there is little data) */
  score: number
  /** reviews the model is built on (excluding same-day steps) */
  measured: number
  /** shares of the reviews: easy, forgotten */
  easyRate: number
  againRate: number
  points: Observation[]
  classes: CardClass[]
  /** index into `classes` of every measured card */
  classOf: Map<string, number>
}

/** the best gap (days, not rounded) before review n, for an average card of this user */
export const curveAt = (brain: Pick<Brain, 'a' | 'b' | 'scale'>, n: number) =>
  Math.max(1, (brain.a + brain.b * Math.log(Math.max(1, n))) * brain.scale)

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** log2 of how much each gap is longer than the one before, on average; null with fewer than two gaps */
function slopeOf(obs: Observation[]): number | null {
  if (obs.length < 2) return null
  return Math.log2(obs[obs.length - 1].days / obs[0].days) / (obs.length - 1)
}

/** one card's number, 0..20: how easy it is, whether its gaps grow, and how long it is kept against the curve */
function strengthOf(obs: Observation[], curve: { a: number; b: number }): number {
  // the latest reviews count most
  let q = 0
  let w = 0
  obs.forEach((o, i) => {
    const k = 0.8 ** (obs.length - 1 - i)
    q += k * QUALITY[o.rating]
    w += k
  })
  const ease = q / w
  const last = obs[obs.length - 1]
  const usual = Math.max(1, curve.a + curve.b * Math.log(last.stage))
  const reach = clamp(0.5 + 0.25 * Math.log2((last.days * FIT[last.rating]) / usual), 0, 1)
  const slope = slopeOf(obs)
  // gaps that stay the same: 0.2, doubling every time: 1
  const growth = slope === null ? null : clamp((slope + 0.25) / 1.25, 0, 1)
  const v = growth === null ? (0.5 * ease + 0.2 * reach) / 0.7 : 0.5 * ease + 0.3 * growth + 0.2 * reach
  return Math.round(20 * v)
}

/**
 * Splits the cards' numbers into natural groups (Jenks: the borders that leave the least spread inside the groups).
 * As few groups as explain 90 % of the spread, at most seven. Returns the ranges [from, to], lowest first.
 */
export function naturalClasses(values: number[]): [number, number][] {
  if (!values.length) return []
  const count = new Map<number, number>()
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1)
  const xs = [...count.keys()].sort((a, b) => a - b)
  const n = xs.length
  // spread (sum of squared distances to the mean) of the numbers i..j
  const spread = (i: number, j: number) => {
    let c = 0, s = 0, ss = 0
    for (let k = i; k <= j; k++) {
      const m = count.get(xs[k])!
      c += m
      s += m * xs[k]
      ss += m * xs[k] * xs[k]
    }
    return ss - (s * s) / c
  }
  const total = spread(0, n - 1)
  // cost[j]: the best split of 0..j into the groups so far; cut[k][j]: where its last group starts
  let cost = xs.map((_, j) => spread(0, j))
  const cut: number[][] = [xs.map(() => 0)]
  while (cost[n - 1] > 0.1 * total && cut.length < Math.min(7, n)) {
    const next = xs.map(() => Infinity)
    const starts = xs.map(() => 0)
    for (let j = cut.length; j < n; j++)
      for (let i = cut.length; i <= j; i++) {
        const v = cost[i - 1] + spread(i, j)
        if (v < next[j]) {
          next[j] = v
          starts[j] = i
        }
      }
    cost = next
    cut.push(starts)
  }
  const out: [number, number][] = []
  let j = n - 1
  for (let k = cut.length - 1; k >= 0; k--) {
    const i = cut[k][j]
    out.unshift([xs[i], xs[j]])
    j = i - 1
  }
  return out
}

/** The learning model of the whole collection. */
export function brainOf(revlog: ReviewLogEntry[], goal: number): Brain {
  const byCard = new Map<string, ReviewLogEntry[]>()
  for (const r of revlog) {
    const list = byCard.get(r.cardId)
    if (list) list.push(r)
    else byCard.set(r.cardId, [r])
  }
  const tracks = new Map<string, Observation[]>()
  const points: Observation[] = []
  for (const [id, list] of byCard) {
    const { obs } = trackOf(list)
    if (!obs.length) continue
    tracks.set(id, obs)
    points.push(...obs)
  }

  const curve = fitCurve(points)
  const strength = new Map([...tracks].map(([id, obs]) => [id, strengthOf(obs, curve)]))
  const ranges = naturalClasses([...strength.values()])
  const classOf = new Map([...strength].map(([id, v]) => [id, ranges.findIndex(([lo, hi]) => v >= lo && v <= hi)]))
  const classes = ranges.map(([from, to], k): CardClass => {
    const ids = [...strength.keys()].filter((id) => classOf.get(id) === k)
    const obs = ids.flatMap((id) => tracks.get(id)!)
    const slopes = ids.map((id) => slopeOf(tracks.get(id)!)).filter((s) => s !== null)
    return {
      label: Math.round(ids.reduce((a, id) => a + strength.get(id)!, 0) / ids.length),
      from,
      to,
      cards: ids.length,
      easy: obs.filter((o) => o.rating === 4).length / obs.length,
      growth: slopes.length ? 2 ** (slopes.reduce((a, s) => a + s, 0) / slopes.length) : null,
    }
  })

  // five typical cards (12 of 20) are counted in: a few lucky reviews prove little
  const sum = [...strength.values()].reduce((a, v) => a + v, 0)
  const score = Math.round((5 * (sum + 5 * 12)) / (strength.size + 5))
  const share = (r: Rating) => (points.length ? points.filter((o) => o.rating === r).length / points.length : 0)
  return {
    ...curve,
    scale: clamp((1 / goal - 1) * 9, 0.4, 2),
    score,
    measured: points.length,
    easyRate: share(4),
    againRate: share(1),
    points,
    classes,
    classOf,
  }
}

export interface Step {
  /** days after the review before it */
  days: number
  /** the grade it is expected to get */
  rating: Rating
}

export interface Forecast {
  /** the chance of remembering the card right now */
  recallNow: number | null
  /** the grade it will most likely get now */
  rating: Rating
  /** the best interval after this review (days) */
  days: number
  /** the three reviews after that */
  next: Step[]
  /** the card's own factor: above 1 it is kept longer than the user's average card, below 1 shorter */
  factor: number
  stage: number
}

/** how this card compares with the user's average one, from its own reviews (pulled to 1 while there are few) */
function factorOf(brain: Brain, obs: Observation[]): number {
  let sum = 0
  let w = 2
  obs.forEach((o, i) => {
    const k = 0.8 ** (obs.length - 1 - i)
    const ratio = (o.days * FIT[o.rating]) / curveAt(brain, o.stage)
    // easy: at least this long; anything else: at most this long
    sum += k * Math.log(o.rating === 4 ? Math.max(1, ratio) : Math.min(1, ratio))
    w += k
  })
  return clamp(Math.exp(sum / w), 0.2, 4)
}

/**
 * What comes next for one card: the grade it will most likely get now, the best interval after it (from the user's
 * own learning model and the card's own history), and the three reviews after that. `chosen`: the grade the user
 * picked (the interval and what follows are then worked out for that grade).
 */
export function forecastCard(brain: Brain, entries: ReviewLogEntry[], now = Date.now(), chosen?: Rating): Forecast {
  const t = trackOf(entries)
  const factor = factorOf(brain, t.obs)
  const best = (n: number) => factor * curveAt(brain, n)

  // the grade it usually gets (its last few); a card without any: on track
  const recent = t.obs.slice(-4).map((o) => o.rating)
  const usual: Rating = recent.length ? (clamp(Math.round(recent.reduce((a, b) => a + b, 0) / recent.length), 2, 4) as Rating) : 4

  let recallNow: number | null = null
  let rating: Rating = 3
  const gap = t.lastAt === null ? 0 : (now - t.lastAt) / DAY
  if (t.stage > 0) {
    // the forgetting curve (90 % at the best gap of an average goal)
    recallNow = 1 / (1 + Math.max(0, gap) / (9 * (best(t.stage) / brain.scale)))
    const late = gap / best(t.stage)
    rating = late > 4 ? 1 : late > 2.5 ? 2 : late > 1.5 ? (Math.min(3, usual) as Rating) : usual
  }

  /** the gap after a review graded g that came `before` days after the one before it; n = the number of the next one */
  const after = (n: number, g: Rating, before: number) => {
    const days = best(n) * FIT[g]
    // easy: the path is right, the next gap is never shorter than the one that just went well
    return Math.max(1, Math.round(g === 4 ? Math.max(days, before) : days))
  }
  const r = chosen ?? rating
  const stage = r === 1 ? 1 : t.stage + 1
  const days = after(stage, r, gap)
  const next: Step[] = []
  let before = days
  for (let i = 1; i <= 3; i++) {
    before = after(stage + i, usual, before)
    next.push({ days: before, rating: usual })
  }
  return { recallNow, rating, days, next, factor, stage }
}
