<script lang="ts">
  import { tick, untrack } from 'svelte'
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { dueLabel, fa } from '../lib/format'
  import { app } from '../lib/store.svelte'
  import { onBack } from '../lib/back'
  import { hold } from '../lib/hold'
  import { phone } from '../lib/phone.svelte'
  import ImportDialog from './ImportDialog.svelte'
  import ItemMenu from './ItemMenu.svelte'
  import LimitDialog from './LimitDialog.svelte'
  import { unseenCount } from '../lib/parent'
  import { parseCards, readText, type ImportRow } from '../lib/importCards'
  import VirtualGrid from './VirtualGrid.svelte'
  import type { Items } from '../lib/store.svelte'
  import type { Card, TreeNode } from '../lib/types'

  type Props = {
    /** ids from the top folder down to the folder currently shown (empty = home) */
    path: string[]
    onpath: (p: string[]) => void
    onopencard: (id: string) => void
    onconfirm: (message: string, action: () => void) => void
  }
  let { path, onpath, onopencard, onconfirm }: Props = $props()

  /** id of the node or card whose name is being edited inline */
  let editingId = $state<string | null>(null)
  /** the same, read where Svelte would show the value from before (while the rename box is being removed) */
  let editingNow: string | null = null
  const setEditing = (id: string | null) => (editingId = editingNow = id)
  let inputEl = $state<HTMLInputElement>()
  let pathBar = $state<HTMLElement>()
  let grid = $state<{ reveal: (i: number) => void }>()
  /** a tap elsewhere ends a renaming: that same tap does not also open the item it landed on */
  let renameEndedAt = 0

  // the address is one scrollable line; keep the deepest (latest) part in view
  $effect(() => {
    void path.length
    tick().then(() => pathBar?.querySelector('.crumb.is-active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }))
  })
  /** phone: the "⋮" button of an item opens this small menu (rename / copy / cut / delete); on a selected item it acts on the whole selection */
  let menu = $state<{ keys: string[]; name: string } | null>(null)
  function openMenu(key: string, name: string) {
    const keys = selSet.has(key) ? [...selected] : [key]
    menu = { keys, name: keys.length > 1 ? `${fa(keys.length)} مورد انتخاب‌شده` : name }
  }

  // ---------- selection (phone): a long press starts it, further taps add / remove items ----------
  // keys are "n:<folder id>" or "c:<card id>": folders and cards are picked together
  let selected = $state<string[]>([])
  const selSet = $derived(new Set(selected))
  const selecting = $derived(phone.on && selected.length > 0)
  $effect(() => {
    void path // another folder: nothing stays selected
    selected = []
  })
  // items that went away (undo, a refresh) leave the selection
  $effect(() => {
    void app.nodes
    void app.cards
    const sel = untrack(() => selected)
    const keep = sel.filter((k) => (k.startsWith('n:') ? app.node(k.slice(2)) : app.card(k.slice(2))))
    if (keep.length !== sel.length) selected = keep
  })
  const toggle = (key: string) => (selected = selSet.has(key) ? selected.filter((x) => x !== key) : [...selected, key])
  const press = (key: string) => (phone.on && !editingId && !app.linking ? () => toggle(key) : null)
  const pick = (key: string, open: () => void) => {
    if (performance.now() - renameEndedAt < 500) return
    // linking: a tap on a card picks it (folders still open)
    if (app.linking && key.startsWith('c:')) return app.togglePick(key.slice(2))
    if (selecting) toggle(key)
    else open()
  }

  const itemsOf = (keys: string[]): Items => ({
    nodes: keys.filter((k) => k.startsWith('n:')).map((k) => k.slice(2)),
    cards: keys.filter((k) => k.startsWith('c:')).map((k) => k.slice(2)),
  })
  const nameOf = (key: string) => (key.startsWith('c:') ? app.card(key.slice(2))?.name : app.node(key.slice(2))?.name) ?? ''
  function doCopy(keys: string[]) {
    app.copy(itemsOf(keys))
    selected = []
    app.toast(keys.length > 1 ? `${fa(keys.length)} مورد کپی شد` : 'کپی شد')
  }
  function doCut(keys: string[]) {
    app.cut(itemsOf(keys))
    selected = []
    app.toast(keys.length > 1 ? `${fa(keys.length)} مورد کات شد` : 'کات شد')
  }
  function doDelete(keys: string[]) {
    const text = keys.length > 1 ? `${fa(keys.length)} مورد با همه‌ی محتوایشان حذف شود؟` : `«${nameOf(keys[0])}» حذف شود؟`
    onconfirm(text + ' (با دکمه‌ی برگشت می‌توانی برگردانی)', () => {
      selected = []
      app.deleteItems(itemsOf(keys))
    })
  }
  async function doPaste() {
    if (await app.paste(currentId)) selected = []
  }

  /** the folder shown; null = home (the top level) */
  const currentId = $derived(path.length ? path[path.length - 1] : null)
  const crumbs = $derived(path.map((id) => app.node(id)).filter((n) => !!n))

  // tile geometry (the virtual grid needs equally sized tiles)
  const minW = $derived(phone.on ? 100 : 158)
  const rowH = $derived(phone.on ? 124 : 196)
  const gap = $derived(phone.on ? 10 : 14)
  /** what the folder holds: its folders first, then its cards */
  type Entry = { kind: 'node'; n: TreeNode } | { kind: 'card'; c: Card }
  const entries = $derived<Entry[]>([
    ...app.children(currentId).map((n) => ({ kind: 'node' as const, n })),
    ...app.cardsOf(currentId).map((c) => ({ kind: 'card' as const, c })),
  ])

  /** put the new item into inline rename mode with its whole name selected */
  async function startEdit(id: string) {
    setEditing(id)
    await tick()
    // a tile far down a long list is only built once it is near the screen
    const i = entries.findIndex((e) => (e.kind === 'node' ? e.n.id : e.c.id) === id)
    if (i >= 0) grid?.reveal(i)
    await tick()
    inputEl?.focus()
    inputEl?.select()
    inputEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  async function newFolder() {
    const n = await app.createNode(currentId)
    if (n) await startEdit(n.id)
  }
  /** an empty folder asks which kind of card: a concept card or a question card (only possible there) */
  let choosing = $state(false)
  async function newCard() {
    if (app.isEmptyPlace(currentId)) {
      choosing = true
      return
    }
    await newConceptCard()
  }
  async function newConceptCard() {
    choosing = false
    const c = await app.createCard(currentId)
    if (c) await startEdit(c.id)
  }
  async function newQuestionCard() {
    choosing = false
    const c = await app.createParentCard(currentId)
    if (c) await startEdit(c.id) // its name first; then it is opened to add its questions
  }

  // ---------- «لینک»: picking the cards a question card needs ----------
  const linking = $derived(app.linking)
  const linkCard = $derived(app.card(linking?.cardId))
  const picked = $derived(new Set(linking?.picked ?? []))

  // ---------- cards from a file: they get a folder of their own with a daily limit of new cards ----------
  let fileInput = $state<HTMLInputElement>()
  let importing = $state<{ fileName: string; rows: ImportRow[]; skipped: number } | null>(null)
  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const { rows, skipped } = parseCards(await readText(file))
    importing = { fileName: file.name, rows, skipped }
  }
  async function doImport(name: string, perDay: number) {
    const job = importing
    importing = null
    if (!job) return
    const node = await app.importCards(currentId, name, job.rows, perDay)
    if (node) onpath([...path, node.id])
  }

  /** a folder's daily limit of new cards, from its ⋮ menu */
  let limitFor = $state<TreeNode | null>(null)

  function commit(kind: 'node' | 'card', value = inputEl?.value ?? '') {
    const id = editingNow
    if (!id) return
    setEditing(null)
    if (kind === 'node') app.renameNode(id, value)
    else app.renameCard(id, value)
  }

  function onKey(e: KeyboardEvent, kind: 'node' | 'card') {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit(kind)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setEditing(null)
    }
  }

  function enter(id: string) {
    if (editingId) return
    onpath([...path, id])
  }
  /** the rename box removed while still in use (its tile scrolled out of a long list, the tab left): what was typed is kept */
  function keepTyped(input: HTMLInputElement, kind: 'node' | 'card') {
    return { destroy: () => editingNow && commit(kind, input.value) }
  }
  function goUp() {
    onpath(path.slice(0, -1))
  }
  // the phone's back button: one folder up (at home it is left to the app)
  $effect(() => onBack(() => (path.length ? (goUp(), true) : app.linking ? (app.finishLinking(false), true) : false)))
  function remove(kind: 'node' | 'card', id: string, name: string) {
    const text =
      kind === 'card'
        ? `کارت «${name}» حذف شود؟`
        : `«${name}» با همه‌ی محتوایش حذف شود؟ این کار قابل بازگشت نیست.`
    onconfirm(text, () => app.deleteItems(kind === 'card' ? { nodes: [], cards: [id] } : { nodes: [id], cards: [] }))
  }
</script>

{#snippet renameField(kind: 'node' | 'card', value: string)}
  <!-- svelte-ignore a11y_autofocus -->
  <input
    class="rename-input"
    bind:this={inputEl}
    {value}
    spellcheck="false"
    autocomplete="off"
    onkeydown={(e) => onKey(e, kind)}
    onblur={() => {
      if (editingNow) renameEndedAt = performance.now() // a tap elsewhere (not Enter / Escape, which end it first)
      commit(kind)
    }}
    use:keepTyped={kind}
    onclick={(e) => e.stopPropagation()}
    aria-label="نام"
  />
{/snippet}

<section class="panel">
  <header class="page-head">
    <div>
      <h2>اطلاعات</h2>
    </div>
  </header>

  <!-- the path and the buttons stay at the top while the folders and cards scroll (phones scroll the whole page) -->
  <div class="pinned">
  <div class="path-bar" bind:this={pathBar}>
    {#if path.length}
      <button class="up" onclick={goUp} aria-label="یک سطح بالاتر" title="یک سطح بالاتر">
        <Icon name="up" size={16} />
      </button>
    {/if}
    <button class="crumb" class:is-active={!path.length} onclick={() => onpath([])}>
      <Icon name="home" size={13} stroke={2.2} /><span>خانه</span>
    </button>
    {#each crumbs as c, i (c.id)}
      <span class="crumb-sep"><Icon name="chevron" size={13} /></span>
      <button class="crumb" class:is-active={i === crumbs.length - 1} onclick={() => onpath(path.slice(0, i + 1))}>
        <span>{c.name}</span>
      </button>
    {/each}
  </div>

  {#if linking}
    <div class="link-bar" role="toolbar" aria-label="لینک کردن">
      <div class="lb-text">
        <b><Icon name="link" size={14} stroke={2.4} /> لینک «{linkCard?.name ?? ''}»</b>
        <small>{linking.picked.length ? `${fa(linking.picked.length)} کارت انتخاب شده` : 'بین پوشه‌ها برو و کارت‌های مفهوم یا سوال لازم را انتخاب کن'}</small>
      </div>
      <button class="btn btn-soft" onclick={() => app.finishLinking(false)}>انصراف</button>
      <button class="btn btn-primary" onclick={() => app.finishLinking(true)}><Icon name="check" size={16} stroke={2.6} />تایید</button>
    </div>
  {:else}
  <div class="toolbar">
    {#if !phone.on}
      <div class="toolbar-title">
        {currentId ? 'محتوای پوشه' : 'خانه'}
        <span class="pill">{fa(entries.length)} مورد</span>
      </div>
    {/if}
    <!-- rename / copy / cut / delete live in each item's ⋮ menu; paste shows up once something was cut or copied -->
    <div class="actions">
      <!-- while a long action runs (import, paste, undo) nothing else starts -->
      <button class="btn btn-soft" disabled={!!app.working} onclick={newFolder}>
        <Icon name="folderPlus" size={17} />
        <span class="long">ساخت پوشه</span><span class="short">پوشه</span>
      </button>
      <button class="btn btn-primary" disabled={!!app.working} onclick={newCard}>
        <Icon name="cardPlus" size={17} />
        <span class="long">ساخت کارت</span><span class="short">کارت</span>
      </button>
      <button class="btn btn-soft" disabled={!!app.working} onclick={() => fileInput?.click()} title="کارت‌ها از یک فایل متنی (هر خط: روی کارت، Tab، پشت کارت)">
        <Icon name="import" size={17} />
        <span class="long">وارد کردن</span><span class="short">ورود</span>
      </button>
      <input bind:this={fileInput} type="file" accept=".csv,.tsv,.txt,text/plain,text/csv" hidden onchange={onFile} />
      {#if app.clip}
        <button class="btn btn-soft paste" disabled={!!app.working} onclick={doPaste}>
          <Icon name="paste" size={17} />
          <span class="long">پیست اینجا</span><span class="short">پیست</span>
        </button>
      {/if}
      {#if phone.on}
        <button class="btn btn-soft sq" disabled={!app.histUndo || !!app.working} onclick={() => app.stepHistory(true)} aria-label="یک مرحله عقب"><Icon name="undo" size={18} /></button>
        <button class="btn btn-soft sq" disabled={!app.histRedo || !!app.working} onclick={() => app.stepHistory(false)} aria-label="یک مرحله جلو"><Icon name="redo" size={18} /></button>
      {/if}
    </div>
  </div>
  {/if}
  </div>

  <div class="scroll" class:linking={!!linking}>
    <!-- only the tiles near the visible area exist, so even 10 000 cards stay smooth -->
    {#if entries.length}
      <VirtualGrid bind:this={grid} items={entries} {minW} {rowH} {gap} tile={entryTile} />
    {:else}
      <div class="grid">
        <div class="empty">
          <b>{currentId ? 'این پوشه خالی است' : 'هنوز چیزی نساخته‌ای'}</b><br />
          با «ساخت پوشه» یا «ساخت کارت» شروع کن؛ کارت را هم داخل پوشه و هم بیرون آن می‌شود ساخت. کارت سوال فقط در پوشه‌ی خالی ساخته می‌شود.
        </div>
      </div>
    {/if}
  </div>
</section>

{#snippet entryTile(e: Entry)}
  {#if e.kind === 'node'}{@render nodeTile(e.n)}{:else}{@render cardTile(e.c)}{/if}
{/snippet}

{#snippet cardTile(c: Card)}
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="item-card"
  class:is-new={editingId === c.id}
  class:sel={selSet.has('c:' + c.id) || picked.has(c.id)}
  class:picked={picked.has(c.id)}
  class:self={linking?.cardId === c.id}
  role="button"
  tabindex="0"
  use:hold={press('c:' + c.id)}
  onclick={() => !editingId && pick('c:' + c.id, () => onopencard(c.id))}
  onkeydown={(e) => e.key === 'Enter' && e.target === e.currentTarget && !editingId && pick('c:' + c.id, () => onopencard(c.id))}
>
  {#if picked.has(c.id)}<span class="pick-tick"><Icon name="check" size={13} stroke={3} /></span>{/if}
  {#if c.parent && !linking && !selecting}
    <button class="q-link" aria-label="لینک «{c.name}» به مفهوم‌ها" title="لینک به مفهوم‌ها و سوال‌های لازم" onclick={(e) => { e.stopPropagation(); app.startLinking(c.id) }}>
      <Icon name="link" size={14} stroke={2.4} />
      {#if c.parent.links?.length}<i>{fa(c.parent.links.length)}</i>{/if}
    </button>
  {/if}
  {#if phone.on && !linking && (!selecting || selSet.has('c:' + c.id))}
    <button class="item-dots" aria-label="گزینه‌ها" onclick={(e) => { e.stopPropagation(); openMenu('c:' + c.id, c.name) }}>
      <Icon name="dots" size={18} />
    </button>
  {/if}
  {#if selSet.has('c:' + c.id)}<span class="tick"><Icon name="check" size={13} stroke={3} /></span>{/if}
  <div class="item-tools">
    <button class="mini-btn danger" aria-label="حذف کارت" onclick={(e) => { e.stopPropagation(); remove('card', c.id, c.name) }}>
      <Icon name="trash" size={14} />
    </button>
    <button class="mini-btn" aria-label="تغییر نام" onclick={(e) => { e.stopPropagation(); startEdit(c.id) }}>
      <Icon name="edit" size={14} />
    </button>
  </div>
  <div class="item-icon"><Art kind={c.parent ? 'question' : 'card'} /></div>
  {#if editingId === c.id}
    {@render renameField('card', c.name)}
  {:else}
    <div class="item-name">{c.name}</div>
  {/if}
  <div class="item-meta" class:is-due={app.isDue(c)}>
    {#if c.parent}
      {#if c.parent.cards.length}
        {fa(c.parent.cards.length)} سوال{unseenCount(c.parent) ? ` · ${fa(unseenCount(c.parent))} دیده‌نشده` : ''}
      {:else}
        کارت سوال — بازش کن
      {/if}
    {:else}
      {c.state === 'new' ? 'جدید' : app.isDue(c) ? 'برای امروز' : dueLabel(c.due)}
    {/if}
  </div>
</div>
{/snippet}

{#snippet nodeTile(n: TreeNode)}
  {@const counts = app.countsIn(n.id)}
  {@const info = app.dueInfo(n.id)}
  {@const today = info.due + info.fresh}
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="item-card"
  class:is-new={editingId === n.id}
  class:sel={selSet.has('n:' + n.id)}
  role="button"
  tabindex="0"
  use:hold={press('n:' + n.id)}
  onclick={() => pick('n:' + n.id, () => enter(n.id))}
  onkeydown={(e) => e.key === 'Enter' && e.target === e.currentTarget && pick('n:' + n.id, () => enter(n.id))}
>
  {#if phone.on && !linking && (!selecting || selSet.has('n:' + n.id))}
    <button class="item-dots" aria-label="گزینه‌ها" onclick={(e) => { e.stopPropagation(); openMenu('n:' + n.id, n.name) }}>
      <Icon name="dots" size={18} />
    </button>
  {/if}
  {#if selSet.has('n:' + n.id)}<span class="tick"><Icon name="check" size={13} stroke={3} /></span>{/if}
  <div class="item-tools">
    <button class="mini-btn danger" aria-label="حذف" onclick={(e) => { e.stopPropagation(); remove('node', n.id, n.name) }}>
      <Icon name="trash" size={14} />
    </button>
    <button class="mini-btn" aria-label="تغییر نام" onclick={(e) => { e.stopPropagation(); startEdit(n.id) }}>
      <Icon name="edit" size={14} />
    </button>
  </div>
  <div class="item-icon"><Art kind="folder" /></div>
  {#if editingId === n.id}
    {@render renameField('node', n.name)}
  {:else}
    <div class="item-name">{n.name}</div>
  {/if}
  <div class="item-meta" class:is-due={today > 0} class:is-empty={!counts.folders && !counts.cards}>
    {#if !counts.folders && !counts.cards}خالی
    {:else if today > 0}{fa(today)} کارت امروز
    {:else}{[counts.folders ? `${fa(counts.folders)} پوشه` : '', counts.cards ? `${fa(counts.cards)} کارت` : ''].filter(Boolean).join(' · ')}{/if}
  </div>
</div>
{/snippet}

{#if menu}
  {@const folder = menu.keys.length === 1 && menu.keys[0].startsWith('n:') ? app.node(menu.keys[0].slice(2)) : undefined}
  <ItemMenu
    name={menu.name}
    limitLabel={folder?.newLimit ? fa(folder.newLimit) : 'بدون سقف'}
    onlimit={folder
      ? () => {
          const f = folder // taken before the menu (and with it this value) goes
          menu = null
          limitFor = f
        }
      : undefined}
    onclose={() => (menu = null)}
    onrename={menu.keys.length === 1
      ? () => {
          const key = menu!.keys[0]
          menu = null
          selected = []
          startEdit(key.slice(2))
        }
      : undefined}
    oncopy={() => {
      const keys = menu!.keys
      menu = null
      doCopy(keys)
    }}
    oncut={() => {
      const keys = menu!.keys
      menu = null
      doCut(keys)
    }}
    ondelete={() => {
      const keys = menu!.keys
      menu = null
      doDelete(keys)
    }}
  />
{/if}

{#if choosing}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="kind-overlay" role="presentation" onclick={(e) => e.target === e.currentTarget && (choosing = false)}>
    <div class="kind-box" role="dialog" aria-modal="true" aria-label="نوع کارت">
      <h3>چه کارتی بسازم؟</h3>
      <button class="kind" onclick={newConceptCard}>
        <span class="k-art"><Art kind="card" /></span>
        <span class="k-text"><b>کارت مفهوم</b><small>یک مطلب، تعریف یا فرمول برای یادگرفتن؛ روی و پشت دارد.</small></span>
      </button>
      <button class="kind" onclick={newQuestionCard}>
        <span class="k-art"><Art kind="question" /></span>
        <span class="k-text"><b>کارت سوال</b><small>یک تیپ سوال با نمونه‌های مختلف؛ هر بار یکی پرسیده می‌شود و به مفهوم‌های لازمش لینک می‌شود. فقط در پوشه‌ی خالی.</small></span>
      </button>
      <button class="btn btn-soft" onclick={() => (choosing = false)}>انصراف</button>
    </div>
  </div>
{/if}

{#if importing}
  <ImportDialog
    fileName={importing.fileName}
    rows={importing.rows}
    skipped={importing.skipped}
    onconfirm={doImport}
    onclose={() => (importing = null)}
  />
{/if}

{#if limitFor}
  <LimitDialog
    name={limitFor.name}
    limit={limitFor.newLimit ?? null}
    onsave={(l) => {
      const id = limitFor!.id
      limitFor = null
      app.setNewLimit(id, l)
    }}
    onclose={() => (limitFor = null)}
  />
{/if}

<style>
  .link-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 16px;
    border: 1.5px solid var(--primary);
    background: color-mix(in srgb, var(--primary) 12%, var(--surface));
    box-shadow: 0 10px 24px -16px var(--primary);
    margin-bottom: 18px;
  }
  .lb-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .lb-text b {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 800;
    color: var(--primary-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lb-text small {
    font-size: 11px;
    color: var(--text-dim);
  }
  .link-bar .btn {
    flex: none;
    padding: 10px 14px;
    gap: 6px;
  }
  /* while linking: the tools of the tiles are out of the way */
  .linking :global(.item-tools) {
    display: none;
  }
  .linking :global(.item-card.self) {
    opacity: 0.45;
    pointer-events: none;
  }
  :global(.item-card.picked) {
    border-color: var(--primary) !important;
    background: color-mix(in srgb, var(--primary) 14%, var(--surface)) !important;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 45%, transparent) !important;
  }
  .pick-tick {
    position: absolute;
    top: 6px;
    inset-inline-end: 6px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--primary);
    color: #fff;
    z-index: 3;
  }
  .q-link {
    position: absolute;
    bottom: 12px;
    inset-inline-end: 10px;
    z-index: 3;
    min-width: 28px;
    height: 28px;
    padding: 0 6px;
    border-radius: 9px;
    border: 1px solid color-mix(in srgb, var(--primary) 45%, var(--line));
    background: color-mix(in srgb, var(--primary) 14%, var(--surface));
    color: var(--primary-text);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    cursor: pointer;
  }
  .q-link i {
    font-style: normal;
    font-size: 10.5px;
    font-weight: 800;
  }
  .kind-overlay {
    position: fixed;
    inset: 0;
    z-index: 500;
    background: var(--overlay);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 20px;
  }
  .kind-box {
    width: min(420px, 100%);
    background: var(--modal);
    border: 1px solid var(--line-2);
    border-radius: 22px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: var(--shadow-lg);
  }
  .kind-box h3 {
    font-size: 16px;
    font-weight: 800;
  }
  .kind {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px;
    border-radius: 16px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    transition: 0.2s;
  }
  .kind:hover {
    border-color: var(--primary);
    background: var(--surface-2);
  }
  .k-art {
    flex: none;
    width: 52px;
    height: 52px;
  }
  .k-art :global(svg) {
    width: 100%;
    height: 100%;
  }
  .k-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .k-text b {
    font-size: 14px;
    font-weight: 800;
  }
  .k-text small {
    font-size: 11.5px;
    color: var(--muted);
    line-height: 1.7;
  }
  @media (max-width: 860px) {
    .q-link {
      bottom: auto;
      top: 4px;
      inset-inline-end: 4px;
      min-width: 24px;
      height: 24px;
      padding: 0 4px;
      border-radius: 8px;
    }
    .link-bar .btn {
      padding: 10px 11px;
    }
  }
  @media (max-width: 860px) {
    .pinned {
      position: sticky;
      top: 0;
      z-index: 20;
      /* see-through: the app's gradient shows behind it, what scrolls underneath is blurred */
      background: color-mix(in srgb, var(--bg) 38%, transparent);
      backdrop-filter: blur(16px) saturate(1.15);
      -webkit-backdrop-filter: blur(16px) saturate(1.15);
      padding-bottom: 12px;
      margin-bottom: 4px;
    }
    .pinned :global(.toolbar) {
      margin-bottom: 0;
    }
  }
  .path-bar {
    background: var(--surface);
    border-radius: 16px;
    padding: 8px 10px;
    box-shadow: var(--shadow-sm);
    border: 1px solid var(--line);
    display: flex;
    align-items: center;
    gap: 2px;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    margin-bottom: 18px;
  }
  .path-bar::-webkit-scrollbar {
    display: none;
  }
  .path-bar > * {
    flex: none;
  }
  .crumb {
    border: 0;
    background: transparent;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-dim);
    padding: 7px 12px;
    border-radius: 10px;
    cursor: pointer;
    transition: 0.2s;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 220px;
    white-space: nowrap;
  }
  .crumb span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .crumb:hover {
    background: var(--surface-2);
    color: var(--text);
  }
  .crumb.is-active {
    background: var(--primary-soft);
    color: var(--primary-text);
  }
  .crumb-sep {
    color: var(--line-2);
    user-select: none;
  }
  .up {
    width: 32px;
    height: 32px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-dim);
    display: grid;
    place-items: center;
    cursor: pointer;
    margin-inline-end: 6px;
    transition: 0.2s;
  }
  .up:hover {
    color: var(--primary-text);
    border-color: var(--primary);
  }
</style>
