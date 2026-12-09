<script lang="ts">
  /** One month of the Persian calendar; days after `max` cannot be picked (a sub-task stays before its parent). */
  import { J_MONTHS, J_WEEKDAYS, jalaliToTs, jalaliWeekday, monthLength, shiftMonth, toJalali } from '../lib/jalali'
  import Icon from './Icon.svelte'

  type Props = { value: number; max?: number | null; onpick: (t: number) => void }
  let { value, max = null, onpick }: Props = $props()

  const faD = new Intl.NumberFormat('fa-IR', { useGrouping: false })
  const fa = (n: number) => faD.format(n)

  const sel = $derived(toJalali(value))
  const today = toJalali()
  // the month shown: follows the picked day, and the arrows browse from there
  let view = $state(toJalali())
  $effect.pre(() => {
    view = toJalali(value)
  })

  const cells = $derived.by(() => {
    const first = jalaliToTs(view.jy, view.jm, 1, false)
    const pad = jalaliWeekday(first)
    const n = monthLength(view.jy, view.jm)
    return [...Array(pad).fill(0), ...Array.from({ length: n }, (_, i) => i + 1)] as number[]
  })
  const go = (d: number) => {
    const m = shiftMonth(view.jy, view.jm, d)
    view = { ...view, ...m }
  }
</script>

<div class="cal">
  <div class="head">
    <button type="button" class="nav" aria-label="ماه قبل" onclick={() => go(-1)}><Icon name="chevron" size={16} /></button>
    <b>{J_MONTHS[view.jm - 1]} {fa(view.jy)}</b>
    <button type="button" class="nav next" aria-label="ماه بعد" onclick={() => go(1)}><Icon name="chevron" size={16} /></button>
  </div>
  <div class="days">
    {#each J_WEEKDAYS as w}<span class="wd">{w}</span>{/each}
    {#each cells as d, i (i)}
      {#if d}
        {@const t = jalaliToTs(view.jy, view.jm, d)}
        {@const off = max != null && t > max}
        <button
          type="button"
          class="day"
          class:on={sel.jy === view.jy && sel.jm === view.jm && sel.jd === d}
          class:today={today.jy === view.jy && today.jm === view.jm && today.jd === d}
          disabled={off}
          onclick={() => onpick(t)}>{fa(d)}</button
        >
      {:else}
        <span></span>
      {/if}
    {/each}
  </div>
</div>

<style>
  .cal {
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 10px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    font-size: 13.5px;
  }
  .nav {
    width: 30px;
    height: 30px;
    border-radius: 10px;
    border: 0;
    background: var(--surface-3);
    color: var(--text-dim);
    display: grid;
    place-items: center;
    cursor: pointer;
    transform: rotate(180deg);
  }
  .nav.next {
    transform: none;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 3px;
    text-align: center;
  }
  .wd {
    font-size: 11px;
    color: var(--muted);
    padding: 2px 0 4px;
  }
  .day {
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    font-size: 13px;
    border-radius: 9px;
    aspect-ratio: 1;
    max-height: 38px;
    cursor: pointer;
  }
  .day:hover:not(:disabled) {
    background: var(--surface-3);
  }
  .day.today {
    box-shadow: inset 0 0 0 1.5px var(--death, #ff2e4d);
  }
  .day.on {
    background: var(--death, #ff2e4d);
    color: #fff;
    font-weight: 800;
  }
  .day:disabled {
    opacity: 0.25;
    cursor: not-allowed;
  }
</style>
