<script lang="ts">
  import { onBack } from '../lib/back'
  import { fa } from '../lib/format'
  import { childHasContent, childPreview, difficultyLabel, mastered, unseenCount } from '../lib/parent'
  import { app } from '../lib/store.svelte'
  import type { ChildCard } from '../lib/types'
  import CardEditor from './CardEditor.svelte'
  import Icon from './Icon.svelte'

  /** `onlink`: «لینک» was tapped; the editor closes and the info tab picks the linked cards */
  type Props = { cardId: string; onclose: () => void; onconfirm: (message: string, action: () => void) => void; onlink: () => void }
  let { cardId, onclose, onconfirm, onlink }: Props = $props()

  const card = $derived(app.card(cardId))
  const meta = $derived(card?.parent)
  const folder = $derived(app.node(card?.folderId))
  const cards = $derived(meta?.cards ?? [])
  const unseen = $derived(unseenCount(meta))
  const links = $derived(app.linksOf(cardId))
  const easy = $derived(cards.filter(mastered).length)
  const placeOf = (folderId: string | null) => (folderId ? app.pathOf(folderId).map((n) => n.name).join(' / ') : 'خانه')
  function unlink(id: string) {
    app.setLinks(cardId, links.map((c) => c.id).filter((x) => x !== id))
  }

  /** the child card open in the full editor */
  let editing = $state<string | null>(null)
  /** the child whose name is being typed */
  let renaming = $state<string | null>(null)
  let renameValue = $state('')

  // the lists carry only names and schedules: the child cards come with the full card
  $effect(() => {
    if (card?.light) void app.ensureCard(cardId).catch(() => undefined)
  })

  function add() {
    const child = app.addParentChild(cardId)
    if (child) editing = child.id
  }

  function startRename(child: ChildCard) {
    renaming = child.id
    renameValue = child.name
  }

  function commitRename() {
    if (renaming) app.renameParentChild(cardId, renaming, renameValue)
    renaming = null
  }

  function remove(child: ChildCard) {
    onconfirm(`سوال «${child.name}» از این کارت سوال حذف شود؟`, () => app.removeParentChild(cardId, child.id))
  }

  function close() {
    app.flush()
    onclose()
  }

  // the back button: the child editor, then the parent card
  $effect(() =>
    onBack(() => {
      if (editing) {
        editing = null
        return true
      }
      close()
      return true
    }),
  )

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !renaming) close()
  }
</script>

<svelte:window onkeydown={onKey} />

{#if card}
  <div class="overlay">
    <div class="modal" role="dialog" aria-modal="true" aria-label="کارت سوال">
      <header>
        <button class="icon-btn" onclick={close} aria-label="بستن"><Icon name="close" size={18} stroke={2.4} /></button>
        <div class="who">
          <b>{card.name}</b>
          <small>{folder?.name ?? 'خانه'}{#if meta} · {fa(cards.length)} سوال{/if}</small>
        </div>
        <button class="add link" onclick={onlink} title="لینک به مفهوم‌ها و سوال‌هایی که این سوال لازم دارد"><Icon name="link" size={16} stroke={2.4} /><span class="wide-only">لینک</span></button>
        <button class="add" onclick={add} aria-label="افزودن سوال"><Icon name="plus" size={17} stroke={2.6} /><span class="wide-only">افزودن سوال</span><span class="narrow-only">سوال</span></button>
        <button class="done" onclick={close} aria-label="تمام"><Icon name="check" size={15} stroke={2.6} /><span class="wide-only">تمام</span></button>
      </header>

      {#if meta}
        <div class="summary">
          <span class="chip">{fa(cards.length)} سوال</span>
          <span class="chip">{fa(unseen)} دیده‌نشده</span>
          {#if cards.length && !unseen}<span class="chip">{fa(easy)} آسان شده</span>{/if}
          {#if unseen}<p>سوال‌های دیده‌نشده در مرور بعدی همه یک‌بار پرسیده می‌شوند؛ بعد از آن سخت‌ترین سوال‌ها می‌آیند تا همه «آسان» شوند. بعد از سوالی که سخت بود، یک سوال آسان‌تر و بعد دوباره همان سوال سخت.</p>
          {:else if cards.length}<p>همه‌ی سوال‌ها یک‌بار پرسیده شده‌اند؛ حالا سخت‌ترین‌هایی که هنوز «آسان» نشده‌اند می‌آیند. بعد از سوالی که سخت بود، یک سوال آسان‌تر و بعد دوباره همان سوال سخت.</p>{/if}
        </div>

        <div class="summary links">
          <div class="links-head">
            <b><Icon name="link" size={14} stroke={2.4} /> لینک‌ها</b>
            <button class="mini-link" onclick={onlink}>{links.length ? 'تغییر' : 'لینک کردن'}</button>
          </div>
          {#if links.length}
            <div class="link-list">
              {#each links as l (l.id)}
                <span class="link-chip" class:q={!!l.parent} title={placeOf(l.folderId)}>
                  {#if l.parent}<Icon name="question" size={12} />{/if}{l.name}
                  <button onclick={() => unlink(l.id)} aria-label="برداشتن لینک {l.name}"><Icon name="close" size={11} stroke={2.6} /></button>
                </span>
              {/each}
            </div>
          {/if}
          <p>
            {links.length
              ? 'اگر این سوال «دوباره» بگیرد همه‌ی کارت‌های لینک‌شده همان روز برمی‌گردند؛ «سخت» زمانشان را خیلی و «خوب» کمی جلو می‌اندازد؛ «آسان» تغییری نمی‌دهد.'
              : 'کارت‌های مفهوم (و سوال‌های دیگری) را که برای جواب دادن به این سوال لازم است لینک کن؛ وقتی این سوال خوب پیش نرود، آن‌ها زودتر مرور می‌شوند.'}
          </p>
        </div>

        {#if cards.length}
          <ul class="list">
            {#each cards as child, i (child.id)}
              {@const preview = childPreview(child)}
              <li class="row" class:empty={!childHasContent(child)}>
                <span class="num">{fa(i + 1)}</span>
                <button class="open" onclick={() => (editing = child.id)} aria-label="ویرایش {child.name}">
                  {#if renaming === child.id}
                    <!-- svelte-ignore a11y_autofocus -->
                    <input
                      class="rename"
                      bind:value={renameValue}
                      autofocus
                      onclick={(e) => e.stopPropagation()}
                      onblur={commitRename}
                      onkeydown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          commitRename()
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          renaming = null
                        }
                      }}
                    />
                  {:else}
                    <b>{child.name}</b>
                    <small>{preview || (childHasContent(child) ? 'عکس یا صدا' : 'هنوز محتوایی ندارد — برای نوشتن بازش کن')}</small>
                  {/if}
                </button>
                <div class="stats">
                  {#if child.seen}
                    <span class="seen">{fa(child.seen)} بار</span>
                    <span class="diff" class:hard={child.difficulty >= 70} class:mid={child.difficulty >= 40 && child.difficulty < 70} class:ok={mastered(child)}>
                      {mastered(child) ? 'آسان شد' : difficultyLabel(child.difficulty)}
                    </span>
                  {:else}
                    <span class="seen new">دیده‌نشده</span>
                  {/if}
                </div>
                <button class="mini" onclick={() => startRename(child)} aria-label="تغییر نام"><Icon name="edit" size={14} /></button>
                <button class="mini danger" onclick={() => remove(child)} aria-label="حذف"><Icon name="trash" size={14} /></button>
              </li>
            {/each}
          </ul>
        {:else}
          <div class="blank">
            <div class="blank-icon"><Icon name="cardPlus" size={34} /></div>
            <h3>این کارت سوال هنوز سوالی ندارد</h3>
            <p>هر کارت سوال یک تیپ سوال است: با «افزودن سوال» نمونه‌های مختلف همین تیپ را اضافه کن تا هر بار یکی از آن‌ها پرسیده شود. هر سوال مثل بقیه‌ی کارت‌ها روی و پشت دارد و می‌تواند متن، عکس و صدا داشته باشد.</p>
            <button class="blank-add" onclick={add}><Icon name="plus" size={17} stroke={2.6} />ساخت اولین سوال</button>
          </div>
        {/if}
      {:else}
        <div class="blank"><div class="blank-icon"><Icon name="cardPlus" size={34} /></div><h3>در حال خواندن کارت…</h3></div>
      {/if}
    </div>
  </div>

  {#if editing}
    <CardEditor cardId={cardId} parentId={cardId} childId={editing} onclose={() => (editing = null)} />
  {/if}
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 190;
    background: var(--modal);
    animation: fade 0.2s ease;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  .modal {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: calc(16px + var(--safe-top)) max(14px, calc(50vw - 520px)) calc(16px + var(--safe-bottom));
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
  }
  .who {
    flex: 1;
    min-width: 0;
  }
  .who b {
    display: block;
    font-size: calc(18px * var(--font-scale));
    font-weight: 800;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .who small {
    display: block;
    color: var(--muted);
    font-size: 12px;
    margin-top: 3px;
  }
  .icon-btn {
    width: 38px;
    height: 38px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text);
    display: grid;
    place-items: center;
    cursor: pointer;
    flex: none;
  }
  .add,
  .done,
  .blank-add {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 38px;
    padding: 0 14px;
    border-radius: 12px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
  }
  .add,
  .blank-add {
    border: 1px solid var(--primary);
    background: var(--primary-soft);
    color: var(--primary-text);
  }
  .done {
    border: 1px solid #16a34a;
    background: #16a34a;
    color: #fff;
  }
  .summary {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 12px 14px;
    flex: none;
  }
  .summary p {
    margin-top: 8px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.7;
  }
  .chip {
    display: inline-block;
    margin-inline-end: 6px;
    padding: 4px 9px;
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--text-dim);
    font-size: 11.5px;
    font-weight: 700;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: auto;
    min-height: 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 8px 10px;
  }
  .row.empty {
    border-style: dashed;
  }
  .num {
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    background: var(--surface-2);
    color: var(--muted);
    font-size: 12px;
    font-weight: 800;
  }
  .open {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    display: flex;
    flex-direction: column;
    gap: 3px;
    cursor: pointer;
    padding: 3px 0;
  }
  .open b {
    font-size: 13px;
    font-weight: 800;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open small {
    color: var(--muted);
    font-size: 11.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rename {
    height: 30px;
    border: 1px solid var(--primary);
    border-radius: 9px;
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    padding: 0 8px;
    width: 100%;
  }
  .stats {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .seen,
  .diff {
    font-size: 10.5px;
    font-weight: 700;
    padding: 4px 7px;
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--muted);
    white-space: nowrap;
  }
  .seen.new {
    color: var(--primary-text);
    background: var(--primary-soft);
  }
  .diff.hard {
    color: #fecaca;
    background: color-mix(in srgb, #ef4444 26%, var(--surface));
  }
  .diff.mid {
    color: #fde68a;
    background: color-mix(in srgb, #f59e0b 22%, var(--surface));
  }
  .diff.ok {
    color: #bbf7d0;
    background: color-mix(in srgb, #22c55e 24%, var(--surface));
  }
  .links-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .links-head b {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 800;
    color: var(--primary-text);
  }
  .mini-link {
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-dim);
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: 9px;
    cursor: pointer;
  }
  .link-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .link-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 4px 3px 10px;
    border-radius: 999px;
    background: var(--primary-soft);
    color: var(--primary-text);
    font-size: 11.5px;
    font-weight: 700;
    max-width: 100%;
  }
  .link-chip.q {
    background: color-mix(in srgb, #f59e0b 18%, var(--surface));
    color: var(--amber);
  }
  .link-chip button {
    width: 18px;
    height: 18px;
    border: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, currentColor 18%, transparent);
    color: inherit;
    cursor: pointer;
    padding: 0;
  }
  .mini {
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 9px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-dim);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .mini.danger {
    color: #f87171;
  }
  .blank {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 10px;
    background: var(--surface);
    border: 1px dashed var(--line-2);
    border-radius: 20px;
    padding: 28px;
  }
  .blank-icon {
    width: 64px;
    height: 64px;
    border-radius: 18px;
    display: grid;
    place-items: center;
    background: var(--primary-soft);
    color: var(--primary-text);
  }
  .blank h3 {
    font-size: calc(16px * var(--font-scale));
    font-weight: 800;
  }
  .blank p {
    max-width: 46ch;
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.9;
  }
  @media (max-width: 860px) {
    .modal {
      padding: calc(10px + var(--safe-top)) 10px calc(10px + var(--safe-bottom));
    }
    .stats .diff {
      display: none;
    }
    .row {
      padding: 7px 8px;
    }
  }
  .narrow-only {
    display: none;
  }
  @media (max-width: 520px) {
    .wide-only {
      display: none;
    }
    .narrow-only {
      display: inline;
    }
    header {
      gap: 6px;
    }
    .add,
    .done {
      padding: 0 10px;
    }
  }
  @media (max-width: 430px) {
    .stats {
      display: none;
    }
  }
</style>
