/**
 * «روز مرگ»: deadlines as a tree of tasks. Rules (from the user's own mockup):
 * - a sub-task's deadline is never later than its parent's (it is pulled in, never pushed out);
 * - a task with sub-tasks is done («دفن») exactly when all of them are; ticking a task ticks its whole branch.
 */
import type { DeathTask } from './types'
import { DAY, startOfDay, uid } from './format'

export type Mood = 'safe' | 'soon' | 'today' | 'dead' | 'done'
export type Found = { task: DeathTask; parent: DeathTask | null; list: DeathTask[]; index: number; path: string[] }

export function walk(list: DeathTask[], fn: (t: DeathTask, f: Found) => void, parent: DeathTask | null = null, path: string[] = []) {
  list.forEach((t, index) => {
    fn(t, { task: t, parent, list, index, path })
    if (t.children.length) walk(t.children, fn, t, [...path, t.title])
  })
}

export function find(list: DeathTask[], id: string): Found | null {
  let hit: Found | null = null
  walk(list, (t, f) => {
    if (t.id === id) hit = f
  })
  return hit
}

/** whole days from today to the deadline's day (negative: passed) */
export const dayDiff = (deadline: number, now = Date.now()) => Math.round((startOfDay(deadline) - startOfDay(now)) / DAY)

export function mood(t: DeathTask, now = Date.now()): Mood {
  if (t.done) return 'done'
  if (now > t.deadline) return 'dead'
  const d = dayDiff(t.deadline, now)
  if (d <= 0) return 'today'
  return d <= 3 ? 'soon' : 'safe'
}

/** the share of the time from creation to the deadline still left, 0–100 */
export function lifeLeft(t: DeathTask, now = Date.now()) {
  const span = t.deadline - t.createdAt
  if (span <= 0) return 0
  return Math.max(0, Math.min(100, Math.round(((t.deadline - now) / span) * 100)))
}

/** a parent becomes done when all its sub-tasks are, and alive again when one of them is */
function recomputeUp(list: DeathTask[], node: DeathTask | null) {
  let cur = node
  while (cur) {
    if (cur.children.length) {
      const all = cur.children.every((c) => c.done)
      cur.done = all
      cur.doneAt = all ? (cur.doneAt ?? Date.now()) : null
    }
    cur = find(list, cur.id)?.parent ?? null
  }
}

function clampDown(t: DeathTask): number {
  let n = 0
  for (const c of t.children) {
    if (c.deadline > t.deadline) {
      c.deadline = t.deadline
      n++
    }
    n += clampDown(c)
  }
  return n
}

/** adds a task (under `parentId`, or on top); `clamped`: its deadline was pulled in to the parent's */
export function addTask(list: DeathTask[], v: { title: string; note: string; deadline: number; parentId?: string | null }) {
  const parent = v.parentId ? (find(list, v.parentId)?.task ?? null) : null
  let deadline = v.deadline
  let clamped = false
  if (parent && deadline > parent.deadline) {
    deadline = parent.deadline
    clamped = true
  }
  const task: DeathTask = { id: uid(), title: v.title, note: v.note, deadline, done: false, doneAt: null, createdAt: Date.now(), children: [] }
  ;(parent ? parent.children : list).push(task)
  if (parent) recomputeUp(list, parent)
  return { task, clamped }
}

/** changes a task; returns how many sub-tasks had to be pulled in to stay before it */
export function updateTask(list: DeathTask[], id: string, v: { title: string; note: string; deadline: number }) {
  const f = find(list, id)
  if (!f) return 0
  let deadline = v.deadline
  if (f.parent && deadline > f.parent.deadline) deadline = f.parent.deadline
  Object.assign(f.task, { title: v.title, note: v.note, deadline })
  return clampDown(f.task)
}

function cascade(t: DeathTask, val: boolean) {
  t.done = val
  t.doneAt = val ? Date.now() : null
  t.children.forEach((c) => cascade(c, val))
}

/** ticks (or un-ticks) a task with its whole branch; returns the new state */
export function toggleTask(list: DeathTask[], id: string): boolean {
  const f = find(list, id)
  if (!f) return false
  const val = !f.task.done
  cascade(f.task, val)
  recomputeUp(list, f.parent)
  return val
}

export function removeTask(list: DeathTask[], id: string) {
  const f = find(list, id)
  if (!f) return
  f.list.splice(f.index, 1)
  recomputeUp(list, f.parent)
}

/** every task (sub-tasks too) in a branch, the task itself not counted */
export function countBelow(t: DeathTask) {
  let n = 0
  walk(t.children, () => n++)
  return n
}

/** tasks still alive, the nearest deadline first (a deeper sub-task first on the same day) */
export function pending(list: DeathTask[]) {
  const arr: { task: DeathTask; path: string[] }[] = []
  walk(list, (t, f) => {
    if (!t.done) arr.push({ task: t, path: f.path })
  })
  return arr.sort((a, b) => a.task.deadline - b.task.deadline || b.path.length - a.path.length || a.task.createdAt - b.task.createdAt)
}

/** tasks done («دفن‌شده»), the latest first */
export function buried(list: DeathTask[]) {
  const arr: { task: DeathTask; path: string[] }[] = []
  walk(list, (t, f) => {
    if (t.done) arr.push({ task: t, path: f.path })
  })
  return arr.sort((a, b) => (b.task.doneAt ?? 0) - (a.task.doneAt ?? 0))
}

/** removes every done task (and its branch) */
export const purgeDone = (list: DeathTask[]): DeathTask[] =>
  list.filter((t) => !t.done).map((t) => ({ ...t, children: purgeDone(t.children) }))

export function counts(list: DeathTask[], now = Date.now()) {
  const c = { alive: 0, near: 0, dead: 0, buried: 0 }
  walk(list, (t) => {
    const m = mood(t, now)
    if (m === 'done') c.buried++
    else if (m === 'dead') c.dead++
    else {
      c.alive++
      if (m !== 'safe') c.near++
    }
  })
  return c
}

export function breakdown(ms: number) {
  ms = Math.max(0, ms)
  return { d: Math.floor(ms / DAY), h: Math.floor((ms % DAY) / 3600000), m: Math.floor((ms % 3600000) / 60000), s: Math.floor((ms % 60000) / 1000) }
}

const faNum = new Intl.NumberFormat('fa-IR')
export function daysLabel(diff: number) {
  if (diff < 0) return `${faNum.format(-diff)} روز گذشته`
  if (diff === 0) return 'امروز!'
  if (diff === 1) return 'فردا'
  return `${faNum.format(diff)} روز مانده`
}
