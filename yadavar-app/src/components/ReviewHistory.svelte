<script lang="ts">
  import { DAY, fa, formatDate } from '../lib/format'
  import type { Card, ReviewLogEntry } from '../lib/types'
  import Icon from './Icon.svelte'

  type Props = { card: Card; entries: ReviewLogEntry[]; onclose: () => void }
  let { card, entries, onclose }: Props = $props()

  type Rating = 1 | 2 | 3 | 4
  const ratings = [1, 2, 3, 4] as const
  const names = { 1: 'دوباره', 2: 'سخت', 3: 'خوب', 4: 'آسان' } as const
  const colors = { 1: 'var(--red)', 2: 'var(--amber)', 3: 'var(--green)', 4: '#38bdf8' } as const

  const H = 300
  const PAD = { l: 54, r: 24, t: 30, b: 54 }

  /** The start of the card (x = 0), then one point per review. */
  const points = $derived.by(() => {
    const sorted = [...entries].sort((a, b) => a.at - b.at)
    // a review can be older than the card itself (imported decks, a changed clock): start at the earliest moment
    const earliest = Math.min(card.createdAt || Infinity, sorted[0]?.at ?? Infinity)
    const start = Number.isFinite(earliest) ? earliest : Date.now()
    return [
      { at: start, day: 0, rating: null as Rating | null },
      ...sorted.map((e) => ({ at: e.at, day: Math.max(0, Math.round((e.at - start) / DAY)), rating: e.rating as Rating | null })),
    ]
  })

  const chart = $derived.by(() => {
    const n = points.length
    const minGap = 66
    const baseW = Math.max(340, (n - 1) * minGap + PAD.l + PAD.r)
    const usable = baseW - PAD.l - PAD.r
    const lastDay = points[n - 1]?.day ?? 0
    const scale = lastDay > 0 ? usable / lastDay : 0
    // x follows real time; a minimum gap keeps several reviews of the same day readable
    const xs: number[] = []
    for (let i = 0; i < n; i++) {
      const x = PAD.l + points[i].day * scale
      xs.push(i ? Math.max(x, xs[i - 1] + minGap) : x)
    }
    const W = Math.max(baseW, (xs[n - 1] ?? PAD.l) + PAD.r)
    const top = PAD.t
    const bottom = H - PAD.b
    const yOf = (r: Rating) => bottom - ((r - 0.5) / 4) * (bottom - top)
    const dots = points.map((p, i) => ({ ...p, x: xs[i], y: p.rating ? yOf(p.rating) : bottom }))
    const segments = dots.slice(1).map((to, i) => {
      const from = dots[i]
      const rating = (to.rating ?? 1) as Rating
      return { from, to, color: colors[rating], gap: Math.max(0, to.day - from.day) }
    })
    return { W, top, bottom, yOf, dots, segments }
  })

  const reviewCount = $derived(entries.length)
  const lastGap = $derived.by(() => {
    const n = chart.dots.length
    return n > 1 ? Math.max(0, chart.dots[n - 1].day - chart.dots[n - 2].day) : 0
  })
  const gapLabel = (days: number) => (days === 0 ? 'همان روز' : `${fa(days)} روز`)
  const dotLabel = (day: number, rating: Rating | null) => (rating === null ? 'شروع' : `روز ${fa(day)}`)

  /** the scrolling frame: a card with many reviews opens at the newest ones, not at its first day */
  let wrap = $state<HTMLDivElement | null>(null)
  $effect(() => {
    if (wrap && reviewCount) wrap.scrollLeft = wrap.scrollWidth
  })
</script>

<div class="overlay" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="box" role="dialog" aria-modal="true" aria-label="تاریخچه مرور">
    <div class="head">
      <div class="title">
        <h3>تاریخچه مرور</h3>
        <p>{card.name}</p>
      </div>
      <button class="x" onclick={onclose} aria-label="بستن"><Icon name="close" size={16} stroke={2.4} /></button>
    </div>

    <div class="legend">
      <span class="chip start"><i></i>شروع</span>
      {#each ratings as r (r)}
        <span class="chip" style="--tone:{colors[r]}"><i></i>{names[r]}</span>
      {/each}
    </div>

    {#if !reviewCount}
      <p class="empty">هنوز مروری ثبت نشده؛ اولین مرور این کارت همین‌جا نشان داده می‌شود.</p>
    {/if}

    <div class="chart-wrap" dir="ltr" bind:this={wrap}>
      <svg viewBox="0 0 {chart.W} {H}" style:min-width="{chart.W}px" style:height="{H}px" role="img" aria-label="نمودار تاریخچه مرور">
        {#each ratings as r (r)}
          <line x1={PAD.l} x2={chart.W - PAD.r} y1={chart.yOf(r)} y2={chart.yOf(r)} class="grid" />
          <text x={PAD.l - 10} y={chart.yOf(r) + 4} class="y" style="fill:{colors[r]}">{names[r]}</text>
        {/each}
        <line x1={PAD.l} x2={chart.W - PAD.r} y1={chart.bottom} y2={chart.bottom} class="axis" />

        {#each chart.segments as s, i (i)}
          <line x1={s.from.x} y1={s.from.y} x2={s.to.x} y2={s.to.y} style="stroke:{s.color}" class="seg" />
          <text x={(s.from.x + s.to.x) / 2} y={(s.from.y + s.to.y) / 2 - 9} class="gap">{gapLabel(s.gap)}</text>
        {/each}

        {#each chart.dots as p, i (i)}
          <g>
            <title>{p.rating === null ? 'شروع کارت' : `${formatDate(p.at)} — ${names[p.rating]}`}</title>
            <circle cx={p.x} cy={p.y} r={p.rating === null ? 4 : 6} style="fill:{p.rating === null ? 'var(--muted)' : colors[p.rating]}" class="dot" />
            <text x={p.x} y={H - 28} class="xlab">{dotLabel(p.day, p.rating)}</text>
            {#if p.rating !== null}<text x={p.x} y={p.y - 12} class="val">{fa(p.rating)}</text>{/if}
          </g>
        {/each}
      </svg>
    </div>

    <div class="foot">
      <span>{fa(reviewCount)} مرور ثبت شده</span>
      {#if reviewCount}<span>آخرین فاصله: {gapLabel(lastGap)}</span>{/if}
    </div>
    <p class="hint">محور افقی: زمان از شروع کارت · محور عمودی: میزان سختی · عددهای روی خط: فاصله بین دو مرور</p>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 460;
    background: var(--overlay);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    display: grid;
    place-items: center;
    padding: 20px;
    animation: fade 0.2s ease;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  .box {
    background: var(--modal);
    border: 1px solid var(--line-2);
    border-radius: 24px;
    padding: 20px;
    width: min(760px, 100%);
    max-height: calc(100dvh - 40px);
    display: flex;
    flex-direction: column;
    gap: 14px;
    box-shadow: var(--shadow-lg);
    overflow: hidden;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }
  .title h3 {
    font-size: 17px;
    font-weight: 800;
  }
  .title p {
    margin-top: 5px;
    font-size: 12px;
    color: var(--muted);
    font-weight: 600;
  }
  .x {
    width: 36px;
    height: 36px;
    border-radius: 11px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    flex: none;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-dim);
  }
  .chip i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--tone);
  }
  .chip.start {
    --tone: var(--muted);
  }
  .empty {
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px dashed var(--line-2);
    background: var(--surface-2);
    text-align: center;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.8;
    color: var(--muted);
  }
  .chart-wrap {
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: thin;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--surface);
    min-height: 0;
  }
  svg {
    display: block;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
    stroke-dasharray: 3 5;
    opacity: 0.7;
  }
  .axis {
    stroke: var(--line-2);
    stroke-width: 1.5;
  }
  .seg {
    stroke-width: 2.6;
    stroke-linecap: round;
  }
  .dot {
    stroke: var(--surface);
    stroke-width: 2;
  }
  .y {
    font-size: 10.5px;
    font-weight: 700;
    text-anchor: end;
  }
  .xlab {
    font-size: 10px;
    fill: var(--muted);
    text-anchor: middle;
    font-weight: 600;
  }
  .val {
    font-size: 10px;
    fill: var(--text);
    text-anchor: middle;
    font-weight: 800;
    paint-order: stroke;
    stroke: var(--surface);
    stroke-width: 3px;
  }
  .gap {
    font-size: 10px;
    fill: var(--text-dim);
    text-anchor: middle;
    font-weight: 700;
    paint-order: stroke;
    stroke: var(--surface);
    stroke-width: 3px;
  }
  .foot {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--text-dim);
    font-weight: 600;
  }
  .hint {
    font-size: 11px;
    line-height: 1.7;
    color: var(--muted);
  }
  @media (max-width: 520px) {
    .overlay {
      padding: 10px;
    }
    .box {
      padding: 14px;
      border-radius: 20px;
      gap: 10px;
    }
  }
</style>
