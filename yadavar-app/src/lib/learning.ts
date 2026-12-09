import { DAY } from './format'
import type { ReviewLogEntry } from './types'

/**
 * How this person learns, measured from their own review history.
 *
 * A card's memory goes through stages: it is learned at its first review (stage 1), every review it passes moves it a
 * stage up, an «دوباره» puts it back to stage 1. Each stage has a stability S (days): after t days the chance of still
 * remembering is (1 + t / (9 S))^-1, the forgetting curve FSRS uses (90 % at t = S). S of every stage is fitted to the
 * reviews that were made at that stage (when they came, and whether they were remembered), pulled towards a typical
 * learner while there are few of them. The best interval of a stage is the longest one that still keeps the chance at
 * the user's goal; the growth from stage to stage is how fast this person learns.
 */

export type Rating = 1 | 2 | 3 | 4

/** what a typical learner looks like (used until there is enough data, and as the score's yardstick) */
const PRIOR_S1 = 1.2
const PRIOR_GROWTH = 2.5
/** how many reviews the typical learner counts as, at each stage */
const PRIOR_WEIGHT = 3
/** a review sooner than this after the one before (learning steps the same day) says nothing about memory in days */
const SAME_DAY = 0.5
export const STAGES = 6

export const recallAt = (t: number, s: number) => 1 / (1 + Math.max(0, t) / (9 * Math.max(0.01, s)))
/** the longest interval (days) that keeps the chance of remembering at `goal` */
export const intervalFor = (s: number, goal: number) => 9 * s * (1 / goal - 1)

export interface Observation {
  stage: number
  days: number
  ok: boolean
  rating: Rating
}

export interface CardTrack {
  /** the stage the card is at now (0 = never reviewed) */
  stage: number
  /** last review (ms); null = never */
  lastAt: number | null
  obs: Observation[]
  /** the grades it got when it was remembered */
  okRatings: Rating[]
}

/** One card's history read as stages. */
export function trackOf(entries: ReviewLogEntry[]): CardTrack {
  const sorted = [...entries].sort((a, b) => a.at - b.at)
  let stage = 0
  let lastAt: number | null = null
  const obs: Observation[] = []
  const okRatings: Rating[] = []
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
    const ok = e.rating > 1
    obs.push({ stage: Math.min(stage, STAGES), days, ok, rating: e.rating })
    if (ok) {
      okRatings.push(e.rating)
      stage++
    } else stage = 1
  }
  return { stage, lastAt, obs, okRatings }
}

type Bucket = { days: number; ok: number; no: number }
/** reviews grouped by (nearly) the same gap: a long history costs no more than a short one to fit */
function buckets(obs: { days: number; ok: boolean }[]): Bucket[] {
  const m = new Map<number, Bucket>()
  for (const o of obs) {
    const k = Math.round(Math.log(Math.max(0.01, o.days)) * 40)
    const b = m.get(k) ?? { days: Math.exp(k / 40), ok: 0, no: 0 }
    if (o.ok) b.ok++
    else b.no++
    m.set(k, b)
  }
  return [...m.values()]
}

/** log-likelihood of the grouped reviews under stability s */
function logLik(groups: Bucket[], s: number) {
  let sum = 0
  for (const g of groups) {
    const p = Math.min(0.999, Math.max(0.001, recallAt(g.days, s)))
    sum += g.ok * Math.log(p) + g.no * Math.log(1 - p)
  }
  return sum
}

/** the stability that best explains these reviews, starting from `prior` (which counts as PRIOR_WEIGHT reviews) */
function fitStability(obs: { days: number; ok: boolean }[], prior: number, weight = PRIOR_WEIGHT): number {
  const groups = buckets(obs)
  let best = prior
  let bestV = -Infinity
  // a fine grid on a log scale, from about an hour to ten years
  for (let i = 0; i <= 240; i++) {
    const s = Math.exp(Math.log(0.05) + (i / 240) * (Math.log(3650) - Math.log(0.05)))
    // the prior: `weight` reviews at the prior's own stability, remembered 90 % of the time
    const pPrior = recallAt(prior, s)
    const v = logLik(groups, s) + weight * (0.9 * Math.log(pPrior) + 0.1 * Math.log(Math.max(1e-6, 1 - pPrior)))
    if (v > bestV) {
      bestV = v
      best = s
    }
  }
  return best
}

export interface StageFit {
  stage: number
  /** stability (days) */
  s: number
  /** the best interval at the user's goal (days, at least 1) */
  interval: number
  /** reviews measured at this stage */
  n: number
  /** of those, remembered */
  ok: number
}

export interface Brain {
  stages: StageFit[]
  /** the stability gained per passed review (×) */
  growth: number
  /** 0..100: how fast this person learns, 60 = a typical learner */
  score: number
  /** reviews the model is built on (excluding same-day steps) */
  measured: number
  /** share of reviews remembered */
  okRate: number
  /** best intervals one after another: the days on which a new card is reviewed (counted from its first day) */
  plan: number[]
  /** every measured review (for the chart) */
  points: Observation[]
  goal: number
}

/** The learning model of the whole collection. */
export function brainOf(revlog: ReviewLogEntry[], goal: number): Brain {
  const byCard = new Map<string, ReviewLogEntry[]>()
  for (const r of revlog) {
    const list = byCard.get(r.cardId)
    if (list) list.push(r)
    else byCard.set(r.cardId, [r])
  }
  const all: Observation[] = []
  for (const list of byCard.values()) all.push(...trackOf(list).obs)

  const stages: StageFit[] = []
  let prev = 0
  const growths: { g: number; w: number }[] = []
  for (let k = 1; k <= STAGES; k++) {
    const obs = all.filter((o) => o.stage === k)
    const prior = k === 1 ? PRIOR_S1 : prev * PRIOR_GROWTH
    // reviews that were (nearly) all remembered only say "at least": never more than three times the longest gap
    // that was really tested (or the prior, when that is longer); a later stage never holds less than the one before
    const tested = obs.reduce((m, o) => Math.max(m, o.days), 0)
    const s = Math.max(prev * 1.05, Math.min(fitStability(obs, prior), Math.max(prior, 3 * tested)))
    if (k > 1 && obs.length) growths.push({ g: s / prev, w: obs.length })
    stages.push({ stage: k, s, interval: Math.max(1, Math.round(intervalFor(s, goal))), n: obs.length, ok: obs.filter((o) => o.ok).length })
    prev = s
  }
  // the growth: weighted by how much each stage was measured, pulled to the typical one while little is known
  const w = growths.reduce((a, x) => a + x.w, 0)
  const logG = (growths.reduce((a, x) => a + Math.log(x.g) * x.w, 0) + PRIOR_WEIGHT * Math.log(PRIOR_GROWTH)) / (w + PRIOR_WEIGHT)
  const growth = Math.exp(logG)

  // the score: how long a card is kept after four passed reviews, against a typical learner (60); twice as long = 80
  const s4 = stages[3].s
  const ref = PRIOR_S1 * PRIOR_GROWTH ** 3
  // until about 100 reviews are measured the score stays close to the typical learner's: a few lucky reviews prove little
  const sure = Math.min(1, all.length / 100)
  const score = Math.round(Math.min(99, Math.max(1, 60 + sure * 20 * Math.log2(s4 / ref))))

  const plan: number[] = []
  let day = 0
  for (const st of stages) {
    day += st.interval
    plan.push(day)
  }
  const okRate = all.length ? all.filter((o) => o.ok).length / all.length : 0
  return { stages, growth, score, measured: all.length, okRate, plan, points: all, goal }
}

/** the stability of any stage, the measured ones and beyond them with the measured growth */
export function stageS(brain: Brain, stage: number): number {
  const k = Math.max(1, stage)
  if (k <= brain.stages.length) return brain.stages[k - 1].s
  const last = brain.stages[brain.stages.length - 1]
  return last.s * brain.growth ** (k - last.stage)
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
  /** the card's own factor: above 1 it is easier than the user's average card, below 1 harder */
  factor: number
  stage: number
}

/**
 * What comes next for one card: the grade it will most likely get now, the best interval after it (from the user's
 * own learning model and the card's own history), and the three reviews after that. `chosen`: the grade the user
 * picked (the interval and what follows are then worked out for that grade).
 */
export function forecastCard(brain: Brain, entries: ReviewLogEntry[], now = Date.now(), chosen?: Rating): Forecast {
  const t = trackOf(entries)
  // the card's own factor on the stability: fitted to its reviews, pulled to 1 (an average card)
  let factor = 1
  if (t.obs.length) {
    const scaled = t.obs.map((o) => ({ days: o.days / stageS(brain, o.stage), ok: o.ok }))
    const tested = scaled.reduce((m, o) => Math.max(m, o.days), 0)
    factor = Math.min(3, Math.max(1 / 3, Math.min(fitStability(scaled, 1, 5), Math.max(1, 2 * tested))))
  }
  // the grade it usually gets when it is remembered (its last few)
  const recent = t.okRatings.slice(-4)
  const usual: Rating = recent.length
    ? (Math.min(4, Math.max(2, Math.round(recent.reduce((a, b) => a + b, 0) / recent.length))) as Rating)
    : 3

  let recallNow: number | null = null
  let rating: Rating = 3
  if (t.lastAt !== null && t.stage > 0) {
    recallNow = recallAt((now - t.lastAt) / DAY, factor * stageS(brain, t.stage))
    if (recallNow < 0.5) rating = 1
    else if (recallNow < brain.goal - 0.12) rating = 2
    else rating = recallNow > 0.97 && usual === 4 ? 4 : usual
  }
  const r = chosen ?? rating
  // after this review: «دوباره» starts again at stage 1, anything else moves one stage up
  const stage = r === 1 || t.stage === 0 ? 1 : t.stage + 1
  const best = (k: number, g: Rating) => {
    const base = intervalFor(factor * stageS(brain, k), brain.goal)
    return Math.max(1, Math.round(g === 2 ? base * 0.6 : g === 4 ? base * 1.3 : base))
  }
  const days = best(stage, r === 1 ? 3 : r)
  // reviewed at the best interval each time, the card is expected to keep its usual grade
  const next: Step[] = [1, 2, 3].map((i) => ({ days: best(stage + i, usual), rating: usual }))
  return { recallNow, rating, days, next, factor, stage }
}
