import { api, type FsrsStatus } from './data/api'
import { demoSnapshot } from './data/seed'
import { localRepository } from './data/repository'
import { DAY, fa as faNum, startOfDay } from './format'
import { sideFor, type ImportRow } from './importCards'
import { newCardLayout } from './sides'
import { forgetAnswers, linkShare, newChildCard, newParentMeta, recordChildAnswer, unseenCount } from './parent'
import {
  defaultSettings,
  emptySide,
  type Card,
  type CardLayout,
  type CardSide,
  type ChildCard,
  type ParentCardMeta,
  type ReviewLogEntry,
  type Settings,
  type Snapshot,
  type TreeNode,
} from './types'

export interface DueInfo {
  /** cards of the folder that Anki says are ready today (already studied, now due) */
  due: number
  /** cards that were never studied */
  fresh: number
}

const faInt = new Intl.NumberFormat('fa-IR')

type CardPatch = { name?: string; front?: CardSide; back?: CardSide; layout?: CardLayout; parent?: ParentCardMeta }

/** Folders and cards picked together (selection, cut / copy / paste, delete). */
export type Items = { nodes: string[]; cards: string[] }

class AppStore {
  // Big lists are replaced as a whole instead of being deeply reactive: cheap with tens of thousands of cards.
  nodes = $state.raw<TreeNode[]>([])
  cards = $state.raw<Card[]>([])
  revlog = $state.raw<ReviewLogEntry[]>([])
  /** how many tree actions (create, rename, cut/copy/paste, delete) can be undone / redone with Anki's undo */
  histUndo = $state(0)
  histRedo = $state(0)
  /** what was cut or copied; pasting clears it */
  clip = $state.raw<({ mode: 'copy' | 'cut' } & Items) | null>(null)
  settings = $state<Settings>(defaultSettings())
  ready = $state(false)
  /** set when the Anki server cannot be reached */
  offline = $state<string | null>(null)
  toastText = $state('')
  /** shown (and kept) while a long action such as pasting thousands of cards is running */
  working = $state('')
  /** state of the automatic FSRS switch-over (decided by the server from the review history) */
  fsrs = $state<FsrsStatus | null>(null)
  /**
   * «لینک»: a question card is being linked to the concepts (and other question cards) it needs; the info tab shows
   * «تایید» / «انصراف» on top and a tap on a card picks it
   */
  linking = $state<{ cardId: string; picked: string[] } | null>(null)
  /** start of Anki's current day (ms); Anki's day rolls over at its own hour, not at midnight */
  dayStart = $state(startOfDay())
  /** when the cards were last read from Anki (ms): their `ready` flags are true as of then */
  snapAt = Date.now()

  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private toastTimer: ReturnType<typeof setTimeout> | undefined
  private pending = new Map<string, CardPatch>()
  private settingsDirty = false
  /** the desired retention Anki has now (a change of it is an undo step in Anki) */
  private savedRetention = 0.9
  /** one Anki operation at a time, in the order the user did them (keeps Anki's undo stack in step with ours) */
  private tail: Promise<unknown> = Promise.resolve()

  private nodeIndex = $derived.by(() => new Map(this.nodes.map((n) => [n.id, n])))
  /** subfolders in the order they were made */
  private childIndex = $derived.by(() => {
    const m = new Map<string | null, TreeNode[]>()
    for (const n of this.nodes) {
      const list = m.get(n.parentId)
      if (list) list.push(n)
      else m.set(n.parentId, [n])
    }
    for (const list of m.values()) list.sort((a, b) => a.createdAt - b.createdAt)
    return m
  })
  private cardIndex = $derived.by(() => new Map(this.cards.map((c) => [c.id, c])))
  /** the cards that sit directly in each folder (key null = the top level) */
  private folderIndex = $derived.by(() => {
    const m = new Map<string | null, Card[]>()
    for (const c of this.cards) {
      const list = m.get(c.folderId)
      if (list) list.push(c)
      else m.set(c.folderId, [c])
    }
    for (const list of m.values()) list.sort((a, b) => a.createdAt - b.createdAt)
    return m
  })

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn)
    this.tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
  private recorded() {
    this.histUndo = Math.min(30, this.histUndo + 1)
    this.histRedo = 0
  }
  /** something else (a card edit, a review answer) went onto Anki's undo stack: tree undo would hit that instead */
  private resetHistory() {
    this.histUndo = 0
    this.histRedo = 0
  }

  // ---------- lifecycle & persistence ----------

  async init() {
    try {
      let snap = await api.snapshot()
      if (!snap.nodes.length && !snap.cards.length) {
        // an empty collection: bring over what the old in-browser version had (if anything). New installs start empty;
        // sample data can be loaded from Settings.
        let old: Snapshot | null = null
        try {
          old = await localRepository.load()
        } catch {
          /* no local data */
        }
        if (old && old.nodes.length) {
          await this.importSnapshot(old, true)
          snap = await api.snapshot()
        }
      }
      this.apply(snap)
      this.offline = null
    } catch (e) {
      this.offline = e instanceof Error ? e.message : 'خطا'
    }
    this.ready = true
    this.checkFsrs()
    await this.dailyPulls()
  }

  /** Lets the server decide (at most once a day) whether FSRS has proven better for this history. */
  async checkFsrs() {
    try {
      const before = await api.fsrs()
      this.fsrs = before
      if (before.enabled) return
      const after = await api.fsrsCheck()
      this.fsrs = after
      // a check that trained (or switched on) changed Anki's options, which sit on Anki's undo stack now
      if (JSON.stringify(after.last) !== JSON.stringify(before.last)) this.resetHistory()
      if (after.enabled) {
        this.toast('FSRS فعال شد: زمان‌بندی حالا با مدل حافظه‌ی خودت انجام می‌شود')
        await this.refresh() // every card's chance of remembering is measured by FSRS now (the risk bar)
      }
    } catch {
      /* the next launch tries again */
    }
  }

  /** Re-read everything from Anki (e.g. when the window gets focus on a new day). */
  async refresh() {
    try {
      await this.flush()
      // in line with the changes still on their way: a snapshot read halfway through one would drop its result
      this.apply(await this.serial(() => api.snapshot()))
      this.offline = null
    } catch (e) {
      this.offline = e instanceof Error ? e.message : 'خطا'
      return
    }
    await this.dailyPulls()
  }

  private apply(snap: { nodes: TreeNode[]; cards: Card[]; revlog: ReviewLogEntry[]; settings: Partial<Settings>; dayStart?: number }) {
    this.nodes = snap.nodes
    this.cards = snap.cards
    this.revlog = snap.revlog
    this.settings = { ...defaultSettings(), ...snap.settings }
    this.savedRetention = this.settings.retention
    if (snap.dayStart) this.dayStart = snap.dayStart
    this.snapAt = Date.now()
  }

  /** Copies folders and cards (not their old schedule: Anki starts them as new cards) into Anki. Old data's review files become folders. */
  private async importSnapshot(snap: Snapshot, withMedia: boolean) {
    const ids = new Map<string, string>()
    const media = new Map<string, string>()
    const mapMedia = async (side: CardSide): Promise<CardSide> => {
      const widgets = []
      for (const w of side.widgets) {
        if (w.kind === 'text') {
          widgets.push(w) // text has no file to copy
          continue
        }
        if (!withMedia) continue
        let name = media.get(w.mediaId)
        if (!name) {
          const blob = await localRepository.getMedia(w.mediaId)
          if (!blob) continue
          name = await api.uploadMedia(blob)
          media.set(w.mediaId, name)
        }
        widgets.push({ ...w, mediaId: name })
      }
      return { html: side.html, widgets }
    }
    const walk = async (parentId: string | null) => {
      for (const n of snap.nodes.filter((x) => x.parentId === parentId)) {
        const made = await api.createNode(parentId ? ids.get(parentId)! : null, n.name)
        ids.set(n.id, made.id)
        await walk(n.id)
      }
    }
    await walk(null)
    for (const c of [...snap.cards].sort((a, b) => a.createdAt - b.createdAt)) {
      const from = c.folderId ?? (c as { fileId?: string }).fileId ?? null // older data called it fileId
      const folderId = from ? ids.get(from) : null
      if (folderId === undefined) continue
      const parent = c.parent
        ? {
            ...c.parent,
            cards: await Promise.all(
              c.parent.cards.map(async (child) => ({ ...child, front: await mapMedia(child.front), back: await mapMedia(child.back) })),
            ),
          }
        : undefined
      const made = await api.createCard(folderId, c.name, await mapMedia(c.front), await mapMedia(c.back), c.layout, parent)
      if (c.layout) await api.updateCard(made.id, { layout: c.layout })
    }
    if (withMedia) await api.saveSettings({ ...defaultSettings(), ...snap.settings })
  }

  /** Call after a local-only change (settings, card sides); the server is updated a moment later. */
  touch() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.flush(), 400)
  }

  async flush() {
    clearTimeout(this.saveTimer)
    const batch = [...this.pending]
    this.pending.clear()
    try {
      if (batch.length) await this.serial(async () => { for (const [id, patch] of batch) await api.updateCard(id, patch) })
      if (this.settingsDirty) {
        this.settingsDirty = false
        const retention = this.settings.retention
        await api.saveSettings($state.snapshot(this.settings) as Settings)
        // desired retention is an Anki option: its change is on Anki's undo stack now (theme or text size are not)
        if (retention !== this.savedRetention) this.resetHistory()
        this.savedRetention = retention
      }
    } catch {
      this.toast('ذخیره‌سازی انجام نشد')
    }
  }

  private queue(id: string, patch: CardPatch) {
    this.pending.set(id, { ...this.pending.get(id), ...patch })
    this.resetHistory()
    this.touch()
  }

  /** Settings screen: persists the new values. */
  saveSettings() {
    this.settingsDirty = true
    this.touch()
  }

  /** Saves everything (cards, pictures, sounds, schedule, history) as one .colpkg file the user picks a place for. */
  async exportBackup() {
    await this.flush()
    try {
      const r = await api.exportBackup()
      this.toast(r.ok ? 'پشتیبان ذخیره شد' : 'ذخیره‌ی پشتیبان لغو شد')
    } catch {
      this.toast('پشتیبان‌گیری انجام نشد')
    }
  }

  /** Replaces everything with the content of a .colpkg file (the previous data is kept as a safety copy). */
  async importBackup() {
    await this.flush()
    try {
      const r = await api.importBackup()
      if (!r.ok) return this.toast('وارد کردن لغو شد')
      this.resetHistory()
      this.clip = null
      await this.refresh()
      await this.checkFsrs()
      this.toast('اطلاعات وارد شد')
    } catch (e) {
      // the reason is shown too (and stays longer): «the file is broken» is not the only way this can fail
      const why = String((e as { message?: string })?.message ?? e).slice(0, 160)
      this.toast(`وارد کردن انجام نشد. علت: ${why}`, 15000)
    }
  }

  async resetAll(withDemo: boolean) {
    await this.flush()
    try {
      await api.reset()
      this.resetHistory()
      this.clip = null
      if (withDemo) await this.importSnapshot(demoSnapshot(), false)
      this.apply(await api.snapshot())
    } catch {
      this.toast('پاک‌کردن انجام نشد؛ ارتباط با انکی برقرار نیست')
      await this.refresh() // whatever Anki holds now
    }
  }

  /**
   * «بی‌اعتمادی به گذشته»: the whole review history goes (grades, schedules, the questions' own statistics), every card
   * comes up again as a new one, and the cards made until now stay out of the learning model. No card is deleted.
   */
  async distrustPast() {
    await this.flush()
    this.working = 'در حال پاک کردن گذشته…'
    try {
      await this.serial(async () => {
        await api.forgetPast()
        for (const c of this.cards) {
          if (c.parent?.cards.some((x) => x.seen)) await api.updateCard(c.id, { parent: forgetAnswers($state.snapshot(c.parent) as ParentCardMeta) })
        }
      })
      // cards made together in one go carry creation times a little ahead of the clock
      this.settings.distrustAt = this.cards.reduce((m, c) => Math.max(m, c.createdAt + 1), Date.now())
      this.settings.recheck = null
      this.settingsDirty = true
      await this.flush()
      this.toast('گذشته پاک شد؛ همه‌ی کارت‌ها برای مرور از اول آماده‌اند')
    } catch {
      this.toast('پاک کردن گذشته انجام نشد')
    } finally {
      this.working = ''
    }
    this.resetHistory()
    await this.refresh()
    void api.fsrs().then((f) => (this.fsrs = f), () => {})
  }

  /** the reviews the learning model is built on: none of the cards made before «بی‌اعتمادی به گذشته» */
  get trustedLog(): ReviewLogEntry[] {
    const since = this.settings.distrustAt
    if (!since) return this.revlog
    return this.revlog.filter((r) => (this.card(r.cardId)?.createdAt ?? 0) >= since)
  }

  toast(text: string, ms = 2600) {
    this.toastText = text
    clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => (this.toastText = ''), ms)
  }

  // ---------- media ----------

  /** Stores a picture or sound in Anki's media folder; the returned name is what a widget refers to. */
  addMedia(blob: Blob): Promise<string> {
    return api.uploadMedia(blob)
  }

  /** pictures / sounds just added: shown from memory at once, before (and after) they are stored */
  private localMedia = new Map<string, string>()
  showLocal(id: string, url: string) {
    this.localMedia.set(id, url)
  }

  async mediaUrl(id: string): Promise<string | null> {
    return this.localMedia.get(id) ?? api.mediaUrl(id)
  }

  // ---------- tree ----------

  node(id: string | null | undefined) {
    return id ? this.nodeIndex.get(id) : undefined
  }

  children(parentId: string | null): TreeNode[] {
    return this.childIndex.get(parentId) ?? []
  }

  /** Nodes from the root down to (and including) the given node. */
  pathOf(id: string): TreeNode[] {
    const out: TreeNode[] = []
    let cur = this.node(id)
    while (cur) {
      out.unshift(cur)
      cur = this.node(cur.parentId)
    }
    return out
  }

  /** base, or "base ۲", "base ۳" … : the first one no sibling has (upper / lower case ignored, as Anki does for folders) */
  private uniqueName(base: string, siblings: string[]) {
    const taken = new Set(siblings.map((n) => n.toLowerCase()))
    if (!taken.has(base.toLowerCase())) return base
    for (let i = 2; ; i++) {
      const candidate = `${base} ${faInt.format(i)}`
      if (!taken.has(candidate.toLowerCase())) return candidate
    }
  }
  private nameTaken(siblings: { id: string; name: string }[], id: string, name: string) {
    return siblings.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())
  }

  async createNode(parentId: string | null): Promise<TreeNode | null> {
    try {
      // names must be unique among sibling folders: Anki identifies decks by their full name. Picked and added in turn
      // (two quick taps: the second one sees the first folder)
      const node = await this.serial(async () => {
        const n = await api.createNode(parentId, this.uniqueName('پوشه جدید', this.children(parentId).map((c) => c.name)))
        this.nodes = [...this.nodes, n]
        return n
      })
      this.recorded()
      return node
    } catch {
      this.toast('ساخت پوشه انجام نشد')
      return null
    }
  }

  renameNode(id: string, name: string) {
    const n = this.node(id)
    const trimmed = name.replace(/::/g, ':').trim() // "::" separates folders in Anki's deck names
    if (!n || !trimmed || n.name === trimmed) return
    if (this.nameTaken(this.children(n.parentId), id, trimmed)) return this.toast('این نام قبلاً در همین جا استفاده شده')
    const old = n.name
    this.nodes = this.nodes.map((x) => (x.id === id ? { ...x, name: trimmed } : x))
    this.serial(() => api.renameNode(id, trimmed)).then(
      (r) => {
        // Anki may keep another name (e.g. a top-level folder called like its "Default" deck)
        if (r?.name && r.name !== trimmed) this.nodes = this.nodes.map((x) => (x.id === id ? { ...x, name: r.name! } : x))
        this.recorded()
      },
      () => {
        this.nodes = this.nodes.map((x) => (x.id === id ? { ...x, name: old } : x))
        this.toast('تغییر نام انجام نشد')
      },
    )
  }

  /** The node and everything below it. */
  private subtree(id: string): Set<string> {
    const out = new Set<string>()
    const walk = (nid: string) => {
      out.add(nid)
      for (const c of this.children(nid)) walk(c.id)
    }
    walk(id)
    return out
  }

  /** Deletes folders (with everything inside) and cards as one step. */
  deleteItems({ nodes, cards }: Items) {
    const doomed = new Set<string>()
    for (const id of nodes) for (const d of this.subtree(id)) doomed.add(d)
    const gone = new Set(cards)
    for (const c of this.cards) if (c.folderId && doomed.has(c.folderId)) gone.add(c.id)
    this.nodes = this.nodes.filter((n) => !doomed.has(n.id))
    this.cards = this.cards.filter((c) => !gone.has(c.id))
    this.revlog = this.revlog.filter((r) => !gone.has(r.cardId))
    for (const id of gone) this.pending.delete(id)
    // what was cut or copied and is now gone cannot be pasted
    if (this.clip) {
      const clip = { ...this.clip, nodes: this.clip.nodes.filter((id) => !doomed.has(id)), cards: this.clip.cards.filter((id) => !gone.has(id)) }
      this.clip = clip.nodes.length || clip.cards.length ? clip : null
    }
    this.serial(() => api.deleteItems(nodes, cards)).then(
      () => this.recorded(),
      () => {
        this.toast('حذف انجام نشد')
        this.refresh() // the items are still there: show them again
      },
    )
  }

  /** What sits directly in a folder (null = the top level). */
  countsIn(id: string | null): { folders: number; cards: number } {
    return { folders: this.children(id).length, cards: this.cardsOf(id).length }
  }

  // ---------- cards ----------

  /** The cards directly in a folder (null = the top level), oldest first. */
  cardsOf(folderId: string | null): Card[] {
    return this.folderIndex.get(folderId) ?? []
  }

  card(id: string | null | undefined) {
    return id ? this.cardIndex.get(id) : undefined
  }

  async createCard(folderId: string | null): Promise<Card | null> {
    try {
      // card names are unique within a folder, as folder names are; picked and added in turn, as for folders
      const card = await this.serial(async () => {
        // fixed or unruled, as the settings say right now (cards made earlier keep theirs)
        const layout = newCardLayout(this.settings)
        const c = await api.createCard(folderId, this.uniqueName('کارت جدید', this.cardsOf(folderId).map((x) => x.name)), emptySide(), emptySide(), layout)
        this.cards = [...this.cards, c]
        return c
      })
      this.recorded()
      return card
    } catch {
      this.toast('ساخت کارت انجام نشد')
      return null
    }
  }

  /** A folder (or the top level) with nothing in it: the only place a question card can be made. */
  isEmptyPlace(folderId: string | null) {
    return !this.children(folderId).length && !this.cardsOf(folderId).length
  }

  /**
   * A question card («کارت سوال»): a container whose questions (each a full two-sided card) are asked one at a time.
   * Its own pages stay empty; Anki schedules the question card. Only made in an empty folder.
   */
  async createParentCard(folderId: string | null): Promise<Card | null> {
    if (!this.isEmptyPlace(folderId)) {
      this.toast('کارت سوال فقط داخل پوشه‌ی خالی ساخته می‌شود')
      return null
    }
    try {
      const card = await this.serial(async () => {
        const name = this.uniqueName('کارت سوال جدید', this.cardsOf(folderId).map((x) => x.name))
        const c = await api.createCard(folderId, name, emptySide(), emptySide(), undefined, newParentMeta())
        this.cards = [...this.cards, c]
        return c
      })
      this.recorded()
      return card
    } catch {
      this.toast('ساخت کارت سوال انجام نشد')
      return null
    }
  }

  /** A child card seen as a card, so the normal card editor can edit it. */
  parentChild(parentId: string, childId: string): Card | undefined {
    const p = this.card(parentId)
    const child = p?.parent?.cards.find((c) => c.id === childId)
    if (!p || !child) return undefined
    return {
      id: child.id,
      folderId: p.folderId,
      name: child.name,
      front: child.front,
      back: child.back,
      state: p.state,
      ready: p.ready,
      due: p.due,
      interval: p.interval,
      reps: 0,
      lapses: 0,
      createdAt: p.createdAt,
      layout: child.layout,
    }
  }

  /** Changes a parent card's contents in the app only (the review keeps them in memory until the card is graded). */
  private setParentLocal(parentId: string, meta: ParentCardMeta): ParentCardMeta | undefined {
    const p = this.card(parentId)
    if (!p?.parent) return undefined
    this.cards = this.cards.map((c) => (c.id === parentId ? { ...c, parent: meta } : c))
    return meta
  }

  /** Replaces a parent card's contents in the editor and saves them with the card (one change in Anki's undo stack). */
  private setParent(parentId: string, meta: ParentCardMeta) {
    const saved = this.setParentLocal(parentId, meta)
    if (saved) this.queue(parentId, { parent: $state.snapshot(saved) as ParentCardMeta })
  }

  /** Saves what the review changed in memory (used when a review is closed before the parent card was graded). */
  saveParentMeta(parentId: string) {
    const meta = this.card(parentId)?.parent
    if (meta) this.queue(parentId, { parent: $state.snapshot(meta) as ParentCardMeta })
  }

  /** «افزودن سوال» in a parent card: a new empty child card. */
  addParentChild(parentId: string): ChildCard | null {
    const p = this.card(parentId)
    if (!p?.parent) return null
    const names = p.parent.cards.map((c) => c.name)
    const child = newChildCard(this.uniqueName('سوال جدید', names), newCardLayout(this.settings))
    this.setParent(parentId, { ...p.parent, cards: [...p.parent.cards, child] })
    return child
  }

  removeParentChild(parentId: string, childId: string) {
    const p = this.card(parentId)
    if (!p?.parent) return
    this.setParent(parentId, { ...p.parent, cards: p.parent.cards.filter((c) => c.id !== childId) })
  }

  renameParentChild(parentId: string, childId: string, name: string) {
    const p = this.card(parentId)
    const trimmed = name.trim()
    if (!p?.parent || !trimmed) return
    if (p.parent.cards.some((c) => c.id !== childId && c.name === trimmed)) return this.toast('این نام قبلاً در همین کارت استفاده شده')
    this.setParent(parentId, { ...p.parent, cards: p.parent.cards.map((c) => (c.id === childId ? { ...c, name: trimmed } : c)) })
  }

  setParentChildSide(parentId: string, childId: string, which: 'front' | 'back', side: CardSide) {
    const p = this.card(parentId)
    if (!p?.parent) return
    this.setParent(parentId, {
      ...p.parent,
      cards: p.parent.cards.map((c) => (c.id === childId ? { ...c, [which]: side } : c)),
    })
  }

  setParentChildLayout(parentId: string, childId: string, layout: CardLayout) {
    const p = this.card(parentId)
    if (!p?.parent) return
    this.setParent(parentId, { ...p.parent, cards: p.parent.cards.map((c) => (c.id === childId ? { ...c, layout } : c)) })
  }

  /**
   * One answer on one child card: its own difficulty and history grow; the parent's Anki schedule is untouched.
   * The change stays in memory until the parent itself is graded (it is saved with that answer, as one undo step)
   * or the review is closed: writing it to Anki earlier would clear the undo stack and take back the wrong grade.
   * Returns the new child cards, ready to send with the parent's answer.
   */
  recordParentChildAnswer(parentId: string, childId: string, rating: 1 | 2 | 3 | 4): ParentCardMeta | undefined {
    const p = this.card(parentId)
    if (!p?.parent) return undefined
    return this.setParentLocal(parentId, recordChildAnswer(p.parent, childId, rating))
  }

  /** Puts a parent's child cards back (undo of an answer); stays in memory like `recordParentChildAnswer`. */
  restoreParentMeta(parentId: string, meta: ParentCardMeta) {
    this.setParentLocal(parentId, meta)
  }

  /** The cards a question card needs (concepts and other question cards), saved at once. */
  setLinks(cardId: string, links: string[]) {
    const p = this.card(cardId)
    if (!p?.parent) return
    this.setParent(cardId, { ...p.parent, links: [...new Set(links)].filter((id) => id !== cardId) })
    this.flush()
  }

  startLinking(cardId: string) {
    const c = this.card(cardId)
    if (!c?.parent) return
    this.linking = { cardId, picked: this.linksOf(cardId).map((x) => x.id) }
  }
  togglePick(id: string) {
    const l = this.linking
    if (!l || id === l.cardId) return
    this.linking = { ...l, picked: l.picked.includes(id) ? l.picked.filter((x) => x !== id) : [...l.picked, id] }
  }
  finishLinking(save: boolean) {
    const l = this.linking
    this.linking = null
    if (!l || !save) return
    this.setLinks(l.cardId, l.picked)
    this.toast(l.picked.length ? `${faNum(l.picked.length)} کارت به این سوال لینک شد` : 'لینک‌های این سوال برداشته شد')
  }

  /** a question card's links that still exist */
  linksOf(cardId: string): Card[] {
    return (this.card(cardId)?.parent?.links ?? []).map((id) => this.card(id)).filter((c): c is Card => !!c)
  }

  /**
   * After a question card's grade: when its linked cards are next due. «آسان» leaves them, «خوب» takes a quarter of
   * the days left off, «سخت» more than half, «دوباره» brings them all back today. Only review cards that are not due
   * yet move (never later than they were).
   */
  linkPulls(cardId: string, rating: 1 | 2 | 3 | 4): { id: string; days: number }[] {
    const share = linkShare(rating)
    if (share === null) return []
    const out: { id: string; days: number }[] = []
    for (const c of this.linksOf(cardId)) {
      if (c.id === cardId || c.state !== 'review' || c.parked) continue
      const left = Math.round((c.due - this.dayStart) / DAY)
      if (left <= 0) continue
      const days = Math.min(left - 1, Math.floor(left * share))
      out.push({ id: c.id, days: Math.max(0, days) })
    }
    return out
  }

  // ---------- the algorithm, and cards brought to today ----------

  /**
   * «دستی»: every card's next interval is set by hand. `recheck`: the cards the algorithm scheduled before come back
   * (at most 20 a day on top of the day's own reviews) until each was reviewed by hand once.
   */
  async setAlgorithm(mode: 'anki' | 'manual', recheck = false) {
    this.settings.algorithm = mode
    this.settings.recheck = mode === 'manual' && recheck ? { since: Date.now(), perDay: 20, pulled: [] } : null
    this.saveSettings()
    await this.flush()
    await this.dailyPulls()
  }

  /** the old cards still waiting to be reviewed by hand once (after switching to manual with re-review) */
  get recheckLeft(): number {
    const re = this.settings.recheck
    if (this.settings.algorithm !== 'manual' || !re) return 0
    const last = this.lastReviewAt()
    return this.cards.filter((c) => c.state === 'review' && (last.get(c.id) ?? 0) < re.since).length
  }

  private lastReviewAt(): Map<string, number> {
    const m = new Map<string, number>()
    for (const r of this.revlog) if (r.at > (m.get(r.cardId) ?? 0)) m.set(r.cardId, r.at)
    return m
  }

  private pulling = false
  /**
   * Run when the cards are read (start, a new day): brings cards to today that the day needs on top of Anki's own
   *  - re-review after switching to manual: up to 20 old cards a day (counting those brought earlier and still waiting);
   *  - question cards: when today's questions (done + waiting) are fewer than the daily minimum, more question cards
   *    come (the ones with the hardest questions first).
   * Anki's "set due date" moves them to today and keeps their interval.
   */
  async dailyPulls() {
    if (this.pulling || this.offline) return
    this.pulling = true
    try {
      const ids = new Set<string>()
      const day = this.dayStart
      let settingsChanged = false

      const re = this.settings.recheck
      if (this.settings.algorithm === 'manual' && re) {
        const last = this.lastReviewAt()
        const old = (c: Card) => c.state === 'review' && (last.get(c.id) ?? 0) < re.since
        // forget the ones reviewed since (or gone); today's stay, they count towards today's 20
        const kept = re.pulled.filter((p) => p.day === day || (this.card(p.id) && old(this.card(p.id)!)))
        const pulled = new Set(kept.map((p) => p.id))
        const today = kept.filter((p) => p.day === day).length
        const waiting = kept.filter((p) => p.day !== day && this.card(p.id)?.ready).length
        const room = Math.max(0, re.perDay - today - waiting)
        const waitingOld = this.cards.filter(old)
        if (!waitingOld.length) {
          this.settings.recheck = null
          settingsChanged = true
          this.toast('همه‌ی کارت‌های قبلی یک بار به‌صورت دستی مرور شدند')
        } else {
          const candidates = waitingOld
            .filter((c) => !c.ready && !c.parked && !pulled.has(c.id))
            // the ones the algorithm sent furthest away first
            .sort((a, b) => b.interval - a.interval || (last.get(a.id) ?? 0) - (last.get(b.id) ?? 0))
            .slice(0, room)
          for (const c of candidates) ids.add(c.id)
          const next = [...kept, ...candidates.map((c) => ({ id: c.id, day }))]
          if (JSON.stringify(next) !== JSON.stringify(re.pulled)) {
            this.settings.recheck = { ...re, pulled: next }
            settingsChanged = true
          }
        }
      }

      const min = this.settings.minQuestions ?? 5
      const questions = this.cards.filter((c) => c.parent?.cards.length)
      if (min > 0 && questions.length) {
        const done = questions.reduce((a, c) => a + c.parent!.cards.filter((x) => (x.lastSeen ?? 0) >= day).length, 0)
        const waiting = questions.filter((c) => c.ready).reduce((a, c) => a + Math.max(1, unseenCount(c.parent)), 0)
        const need = min - done - waiting
        if (need > 0) {
          const answered = new Set(this.revlog.filter((r) => r.at >= day).map((r) => r.cardId))
          const hardest = (c: Card) => Math.max(0, ...c.parent!.cards.map((x) => x.difficulty))
          const more = questions
            .filter((c) => !c.ready && !c.parked && c.state === 'review' && !answered.has(c.id) && !ids.has(c.id))
            .sort((a, b) => hardest(b) - hardest(a) || a.due - b.due)
            .slice(0, need)
          for (const c of more) ids.add(c.id)
        }
      }

      if (settingsChanged) {
        this.saveSettings()
        await this.flush()
      }
      if (ids.size) {
        await this.serial(() => api.pullToToday([...ids]))
        this.resetHistory()
        this.apply(await this.serial(() => api.snapshot()))
      }
    } catch {
      /* tried again with the next refresh */
    } finally {
      this.pulling = false
    }
  }

  /**
   * Cards from a file go into a new folder of their own (inside parentId) with Anki's daily limit of new cards, so a
   * long word list is learned a few a day; folders filled by hand keep no limit. One undo step.
   */
  async importCards(parentId: string | null, name: string, rows: ImportRow[], perDay: number | null): Promise<TreeNode | null> {
    if (this.working) return null
    this.working = 'در حال وارد کردن…'
    try {
      await this.flush()
      const layout = newCardLayout(this.settings)
      const page = layout?.fixed ?? null
      const cards: { name: string; front: CardSide; back: CardSide; layout?: CardLayout }[] = []
      const names: string[] = [] // the same word twice in a file: "word", "word ۲" (names are unique within a folder)
      for (const r of rows) {
        const cardName = this.uniqueName(r.front.replace(/\s+/g, ' ').slice(0, 80), names)
        names.push(cardName)
        cards.push({ name: cardName, front: await sideFor(r.front, page), back: await sideFor(r.back, page), ...(layout ? { layout } : {}) })
      }
      const node = await this.serial(() => api.importCards(parentId, name, cards, perDay))
      this.apply(await api.snapshot())
      this.recorded()
      this.toast(`${faNum(cards.length)} کارت وارد شد`)
      return node
    } catch {
      this.toast('وارد کردن انجام نشد')
      return null
    } finally {
      this.working = ''
    }
  }

  /** A folder's own daily limit of new cards (null = no limit). */
  async setNewLimit(id: string, limit: number | null) {
    try {
      await this.serial(() => api.setNewLimit(id, limit))
      this.apply(await api.snapshot())
      this.recorded()
    } catch {
      this.toast('تغییر انجام نشد')
    }
  }

  renameCard(id: string, name: string) {
    const c = this.card(id)
    const trimmed = name.trim()
    if (!c || !trimmed || c.name === trimmed) return
    if (this.nameTaken(this.cardsOf(c.folderId), id, trimmed)) return this.toast('این نام قبلاً در همین پوشه استفاده شده')
    this.cards = this.cards.map((x) => (x.id === id ? { ...x, name: trimmed } : x))
    this.queue(id, { name: trimmed })
    this.flush() // a rename is one finished action: saved now, not with the next batch of editor changes
  }

  setLayout(cardId: string, layout: CardLayout) {
    const c = this.card(cardId)
    if (!c) return
    c.layout = layout // edited in place: the lists do not show it, so nothing needs to re-render
    this.queue(cardId, { layout: $state.snapshot(layout) as CardLayout })
  }

  setSide(cardId: string, which: 'front' | 'back', side: CardSide) {
    const c = this.card(cardId)
    if (!c) return
    c[which] = side
    this.queue(cardId, { [which]: $state.snapshot(side) as CardSide })
  }

  // ---------- cut / copy / paste, one step back / forward ----------

  cut(items: Items) {
    this.clip = { mode: 'cut', nodes: [...items.nodes], cards: [...items.cards] }
  }
  copy(items: Items) {
    this.clip = { mode: 'copy', nodes: [...items.nodes], cards: [...items.cards] }
  }

  /** Pastes what was cut / copied (folders and cards alike) into a folder, or the top level when null. */
  async paste(destId: string | null): Promise<boolean> {
    const clip = this.clip
    if (!clip || this.working) return false
    if (clip.mode === 'cut' && destId && clip.nodes.some((id) => this.subtree(id).has(destId))) {
      this.toast('پوشه را داخل خودش نمی‌شود گذاشت')
      return false
    }
    // cut and pasted back where it already is: nothing to do
    if (
      clip.mode === 'cut' &&
      clip.nodes.every((id) => (this.node(id)?.parentId ?? null) === destId) &&
      clip.cards.every((id) => (this.card(id)?.folderId ?? null) === destId)
    ) {
      this.clip = null
      return true
    }
    this.working = 'در حال چسباندن…'
    try {
      await this.flush()
      await this.serial(() =>
        clip.mode === 'copy' ? api.copyItems(clip.nodes, clip.cards, destId) : api.moveItems(clip.nodes, clip.cards, destId),
      )
      this.apply(await api.snapshot())
      this.recorded()
      this.clip = null
      this.toast('انجام شد')
      return true
    } catch {
      this.toast('چسباندن انجام نشد')
      return false
    } finally {
      this.working = ''
    }
  }

  /** One step back / forward on Anki's own undo stack (only the tree actions made since the last card edit or review). */
  async stepHistory(back: boolean) {
    if (this.working) return
    await this.flush() // a pending card edit would be the next thing on the stack
    if (!(back ? this.histUndo : this.histRedo)) return
    this.working = back ? 'در حال برگرداندن…' : 'در حال انجام دوباره…'
    try {
      await this.serial(() => (back ? api.undo() : api.redo()))
      if (back) {
        this.histUndo--
        this.histRedo++
      } else {
        this.histRedo--
        this.histUndo++
      }
      this.apply(await api.snapshot())
      this.clip = null
    } catch {
      this.toast(back ? 'برگرداندن انجام نشد' : 'انجام دوباره ممکن نشد')
    } finally {
      this.working = ''
    }
  }

  // ---------- today's reviews (the schedule itself is Anki's) ----------

  /** Anki's verdict: an already-studied card that is due today. */
  isDue(c: Card) {
    return c.state !== 'new' && c.ready
  }

  private put(card: Card) {
    const i = this.cards.findIndex((c) => c.id === card.id)
    this.cards = i >= 0 ? this.cards.map((c, k) => (k === i ? card : c)) : [...this.cards, card]
  }

  /** Anki's next card among the cards directly in a folder (null = the top level), with the interval each answer button would give. */
  async nextCard(folderId: string | null) {
    const r = await api.next(folderId)
    if (r.card) this.put(r.card)
    return r
  }

  /** Makes sure the card's pages are loaded (lists only carry names and schedules). */
  async ensureCard(id: string): Promise<Card | undefined> {
    const c = this.card(id)
    if (!c || !c.light) return c
    const full = await api.cardFull(id)
    this.put(full)
    return full
  }

  /** Scheduling info for one particular card (used after undo). */
  async cardInfo(id: string) {
    const r = await api.cardInfo(id)
    if (r.card) this.put(r.card)
    return r
  }

  /**
   * Give Anki the grade (1 again, 2 hard, 3 good, 4 easy); it schedules the card.
   * `days` (manual interval): after grading, the next review is moved to exactly this many days from today.
   * `parent`: a parent card's child statistics, saved in the same undo step as the grade.
   */
  async answerCard(cardId: string, rating: 1 | 2 | 3 | 4, millis = 0, days?: number | null, parent?: ParentCardMeta) {
    await this.flush()
    // a question card: its linked cards come sooner when it went badly (same undo step as the grade)
    const pulls = this.card(cardId)?.parent ? this.linkPulls(cardId, rating) : []
    // in line with the tree actions (a paste still running): Anki's undo stack keeps them in the order they were done
    const r = await this.serial(() => api.answer(cardId, rating, millis, days, parent, pulls))
    this.put(r.card)
    if (r.practice) return { card: r.card, practice: true } // nothing changed in Anki
    for (const p of pulls) await this.cardInfo(p.id).catch(() => undefined)
    this.revlog = [...this.revlog, ...r.revlog]
    this.resetHistory()
    return { card: r.card, practice: false }
  }

  /** Undo the last answer with Anki's own undo. */
  async undoAnswer(cardId: string) {
    const r = await this.serial(() => api.undo())
    if (!r.ok) throw new Error('nothing to undo') // Anki keeps the last 30 steps only
    this.resetHistory()
    const last = this.revlog[this.revlog.length - 1]
    if (last?.cardId === cardId) this.revlog = this.revlog.slice(0, -1)
    // a question card's linked cards went back to their dates too
    for (const c of this.linksOf(cardId)) await this.cardInfo(c.id).catch(() => undefined)
    return this.cardInfo(cardId)
  }

  /** Cards directly in a folder (null = the top level) that are due or new. */
  dueInfo(folderId: string | null): DueInfo {
    const cards = this.cardsOf(folderId)
    // new cards Anki shows today (a folder with a daily limit shows only that many)
    return { due: cards.filter((c) => this.isDue(c)).length, fresh: cards.filter((c) => c.state === 'new' && c.ready).length }
  }

  /** Places (folders, and the top level as id null) with cards of their own to study today (due or new). */
  get duePlaces(): ({ id: string | null; name: string } & DueInfo)[] {
    const ids: (string | null)[] = [null, ...this.nodes.map((n) => n.id)]
    return ids
      .map((id) => ({ id, name: id ? (this.node(id)?.name ?? '') : 'خانه', ...this.dueInfo(id) }))
      .filter((f) => f.due + f.fresh > 0)
      .sort((a, b) => b.due - a.due || b.fresh - a.fresh)
  }

  /**
   * How much today's reviews matter (0..100): how dangerous it is to leave them. Each card due today has a chance of
   * being forgotten now; measured against its goal (FSRS: the desired retention, classic: 90 %), a card exactly on time
   * is a third of the way, three times the forgetting the goal allows (or more) is all the way. The bar adds up the
   * cards still waiting, over all of today's cards (the ones already reviewed today count as safe): it starts at the
   * day's whole risk and goes down with every card reviewed, to 0 when they are all done. New cards (nothing to forget
   * yet) do not count, nor do cards first studied today.
   */
  get todayRisk(): { percent: number; cards: number } {
    let sum = 0
    let n = 0
    for (const c of this.cards) {
      if (!c.ready || c.state === 'new') continue
      n++
      const allowed = Math.max(0.01, 1 - (c.fsrs ? this.settings.retention : 0.9)) // the forgetting the goal accepts
      sum += c.recall === undefined ? 1 / 3 : Math.min(1, Math.max(0, (1 - c.recall) / (3 * allowed)))
    }
    // done for today: answered today, not waiting again, and the answer was not the card's very first one (a new card's
    // first answer: it was never among the cards above)
    const since = this.dayStart
    const seen = new Set<string>()
    const today = new Set<string>()
    for (const r of this.revlog) {
      if (r.at >= since && seen.has(r.cardId)) today.add(r.cardId)
      seen.add(r.cardId)
    }
    let done = 0
    for (const id of today) {
      const c = this.card(id)
      if (c && !c.ready) done++
    }
    const total = n + done
    return { percent: total ? Math.round((sum / total) * 100) : 0, cards: n }
  }

  /** Cards to study today everywhere (ready for review + new). */
  get todayCards() {
    return this.duePlaces.reduce((sum, f) => sum + f.due + f.fresh, 0)
  }

  /**
   * Cards reviewed today (done: the same cards as the "reviewed today" list, also one answered "again" and ready again)
   * out of every card of today (total: those and the cards still waiting, each counted once).
   */
  get todayProgress() {
    const since = this.dayStart
    const reviewed = new Set(this.revlog.filter((r) => r.at >= since && this.card(r.cardId)).map((r) => r.cardId))
    const waiting = this.cards.filter((c) => c.ready && !reviewed.has(c.id)).length
    return { done: reviewed.size, total: reviewed.size + waiting }
  }

  get totals() {
    return {
      due: this.cards.filter((c) => this.isDue(c)).length,
      fresh: this.cards.filter((c) => c.state === 'new').length,
      all: this.cards.length,
    }
  }

  get doneToday() {
    return this.revlog.filter((r) => r.at >= this.dayStart).length
  }
}

export const app = new AppStore()
