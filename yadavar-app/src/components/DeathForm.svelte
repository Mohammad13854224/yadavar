<script lang="ts">
  /** The form of a «روز مرگ» task: name, note and the day (−/+ a day, quick picks, a Persian month to pick from). */
  import { untrack } from 'svelte'
  import { daysLabel, dayDiff } from '../lib/deaths'
  import { DAY, endOfDay } from '../lib/format'
  import Icon from './Icon.svelte'
  import JalaliMonth from './JalaliMonth.svelte'

  type Value = { title: string; note: string; deadline: number }
  type Props = {
    value?: Partial<Value>
    /** the parent's deadline: a sub-task cannot die later */
    max?: number | null
    parentTitle?: string
    submit: string
    onsubmit: (v: Value) => void
    oncancel?: () => void
    /** in a dialog: the calendar starts open and the name box has the focus */
    calendarOpen?: boolean
  }
  let { value = {}, max = null, parentTitle, submit, onsubmit, oncancel, calendarOpen = false }: Props = $props()
  $effect(() => {
    if (untrack(() => calendarOpen)) setTimeout(() => titleEl?.focus(), 60)
  })

  const clamp = (t: number) => (max != null && t > max ? max : t)
  // the form starts from the given values and is the user's from then on
  const start = untrack(() => ({ ...value, open: calendarOpen }))
  let title = $state(start.title ?? '')
  let note = $state(start.note ?? '')
  let deadline = $state(untrack(() => clamp(start.deadline ?? endOfDay(Date.now() + 3 * DAY))))
  let showCal = $state(start.open)
  let missing = $state(false)
  let shake = $state(false)
  let titleEl = $state<HTMLInputElement>()

  const full = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const short = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' })
  const diff = $derived(dayDiff(deadline))
  const mood = $derived(diff < 0 ? 'dead' : diff === 0 ? 'today' : diff <= 3 ? 'soon' : 'safe')

  function pick(t: number) {
    const c = clamp(t)
    if (c !== t) bump()
    deadline = c
  }
  function bump() {
    shake = false
    requestAnimationFrame(() => (shake = true))
  }
  function send(e: Event) {
    e.preventDefault()
    const t = title.trim()
    if (!t) {
      missing = true
      titleEl?.focus()
      return
    }
    onsubmit({ title: t, note: note.trim(), deadline })
    title = ''
    note = ''
    missing = false
  }
</script>

<form class="dform" onsubmit={send} novalidate>
  {#if parentTitle}<div class="parent"><Icon name="dir" size={13} /> زیرکارِ «{parentTitle}»</div>{/if}
  <input
    class="field"
    bind:this={titleEl}
    bind:value={title}
    oninput={() => (missing = false)}
    maxlength="80"
    placeholder="اسم کار؛ مثلاً: نوشتن گزارش نهایی"
    aria-label="عنوان کار"
  />
  {#if missing}<div class="err">عنوان را بنویس؛ هر مرگی نامی دارد.</div>{/if}
  <textarea class="field note" bind:value={note} rows="1" maxlength="200" placeholder="یادداشت (اختیاری)" aria-label="یادداشت"></textarea>

  {#if max != null}<div class="limit">باید پیش از کارِ بالادست باشد: تا {short.format(max)}</div>{/if}
  <div class="date-row" class:shake>
    <button type="button" class="step" aria-label="یک روز زودتر" onclick={() => pick(endOfDay(deadline - DAY))}>−</button>
    <button type="button" class="date" aria-expanded={showCal} onclick={() => (showCal = !showCal)}>
      <Icon name="clock" size={15} />
      <b>{full.format(deadline)}</b>
      <span class="badge b-{mood}">{daysLabel(diff)}</span>
    </button>
    <button type="button" class="step" aria-label="یک روز دیرتر" onclick={() => pick(endOfDay(deadline + DAY))}>+</button>
  </div>
  <div class="quick">
    {#each [[1, 'فردا'], [3, '۳ روز'], [7, '۱ هفته'], [14, '۲ هفته'], [30, '۱ ماه']] as [n, l]}
      <button type="button" class="qchip" onclick={() => pick(endOfDay(Date.now() + Number(n) * DAY))}>{l}</button>
    {/each}
  </div>
  {#if showCal}<JalaliMonth value={deadline} {max} onpick={pick} />{/if}

  <div class="acts">
    {#if oncancel}<button type="button" class="btn btn-soft" onclick={oncancel}>انصراف</button>{/if}
    <button type="submit" class="btn btn-primary death-btn">{submit}</button>
  </div>
</form>

<style>
  .dform {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .parent {
    align-self: flex-start;
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    color: var(--text-dim);
    background: var(--surface-2);
    border: 1px solid var(--line);
    padding: 4px 10px;
    border-radius: 99px;
  }
  .field {
    width: 100%;
    font: inherit;
    font-size: 14px;
    color: var(--text);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 11px 13px;
    outline: none;
    resize: none;
  }
  .field:focus {
    border-color: var(--death);
  }
  .note {
    font-size: 13px;
    min-height: 42px;
    field-sizing: content;
  }
  .err {
    font-size: 12px;
    color: var(--death);
    margin-top: -4px;
  }
  .limit {
    font-size: 12px;
    color: var(--amber);
  }
  .date-row {
    display: flex;
    gap: 6px;
    align-items: stretch;
  }
  .date-row.shake {
    animation: shake 0.4s;
  }
  .step {
    flex: none;
    width: 40px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text);
    font-size: 18px;
    cursor: pointer;
  }
  .date {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    padding: 8px 10px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .date :global(svg) {
    color: var(--death);
  }
  .quick {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .qchip {
    font: inherit;
    font-size: 12px;
    padding: 5px 12px;
    border-radius: 99px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-dim);
    cursor: pointer;
  }
  .qchip:hover {
    color: var(--text);
    border-color: var(--death);
  }
  .acts {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 4px;
  }
  @keyframes shake {
    20%,
    60% {
      transform: translateX(-6px);
    }
    40%,
    80% {
      transform: translateX(6px);
    }
  }
</style>
