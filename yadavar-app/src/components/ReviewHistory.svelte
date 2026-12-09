<script lang="ts">
  import { DAY, fa, formatDate } from '../lib/format'
  import type { Forecast } from '../lib/learning'
  import type { Card, ReviewLogEntry } from '../lib/types'

  /**
   * The card's review history, always under the card: its start, one point per review (when, and the grade), and
   * after today the forecast: the grade it will most likely get now and the three reviews after it, at the best
   * intervals for this user (dashed).
   */
  type Props = {
    card: Card
    entries: ReviewLogEntry[]
    forecast?: Forecast | null
    /** the grade picked for the review now (the forecast's own guess until then) */
    chosen?: 1 | 2 | 3 | 4 | null
    /** the interval chosen for after the review now (the forecast's best one until then) */
    days?: number | null
    compact?: boolean
  }
  let { card, entries, forecast = null, chosen = null, days = null, compact = false }: Props = $props()

  type Rating = 1 | 2 | 3 | 4
  const ratings = [1, 2, 3, 4] as const
  const names = { 1: 'دوباره', 2: 'سخت', 3: 'خوب', 4: 'آسان' } as const
  const colors = { 1: 'var(--red)', 2: 'var(--amber)', 3: 'var(--green)', 4: '#38bdf8' } as const

  const H = $derived(compact ? 128 : 168)
  const PAD = { l: 44, r: 18, t: 16, b: 24 }

  let width = $state(320)

  type Pt = { at: number; day: number; rating: Rating | null; future?: boolean; gap?: number }

  /** the start of the card, one point per review, then (dashed) the review now and the three after it */
  const points = $derived.by<Pt[]>(() => {
    const sorted = [...entries].sort((a, b) => a.at - b.at)
    // a review can be older than the card itself (imported decks, a changed clock): start at the earliest moment
    const earliest = Math.min(card.createdAt || Infinity, sorted[0]?.at ?? Infinity)
    const start = Number.isFinite(earliest) ? earliest : Date.now()
    const dayOf = (at: number) => Math.max(0, Math.round((at - start) / DAY))
    const out: Pt[] = [{ at: start, day: 0, rating: null }, ...sorted.map((e) => ({ at: e.at, day: dayOf(e.at), rating: e.rating as Rating }))]
    if (forecast) {
      let at = Date.now()
      out.push({ at, day: dayOf(at), rating: chosen ?? forecast.rating, future: true })
      // the review now is followed by the chosen interval (or the best one), then the three predicted ones
      const steps = [days ?? forecast.days, ...forecast.next.map((s) => s.days)]
      for (let i = 0; i < 3; i++) {
        at += steps[i] * DAY
        out.push({ at, day: dayOf(at), rating: forecast.next[i].rating, future: true, gap: steps[i] })
      }
    }
    return out
  })

  const chart = $derived.by(() => {
    const n = points.length
    const minGap = compact ? 40 : 48
    const usableMin = Math.max(120, width - PAD.l - PAD.r)
    const lastDay = points[n - 1]?.day ?? 0
    const scale = lastDay > 0 ? usableMin / lastDay : 0
    // x follows real time; a minimum gap keeps several reviews of the same day readable
    const xs: number[] = []
    for (let i = 0; i < n; i++) {
      const x = PAD.l + points[i].day * scale
      xs.push(i ? Math.max(x, xs[i - 1] + minGap) : x)
    }
    const W = Math.max(width, (xs[n - 1] ?? PAD.l) + PAD.r)
    const top = PAD.t
    const bottom = H - PAD.b
    const yOf = (r: Rating) => bottom - ((r - 0.5) / 4) * (bottom - top)
    const dots = points.map((p, i) => ({ ...p, x: xs[i], y: p.rating ? yOf(p.rating) : bottom }))
    const segments = dots.slice(1).map((to, i) => {
      const from = dots[i]
      const rating = (to.rating ?? 1) as Rating
      return { from, to, color: colors[rating], gap: to.gap ?? Math.max(0, to.day - from.day), future: !!to.future }
    })
    const nowX = dots.find((d) => d.future)?.x ?? null
    return { W, top, bottom, yOf, dots, segments, nowX }
  })

  const gapLabel = (d: number) => (d === 0 ? 'همان روز' : `${fa(d)} روز`)

  /** the frame scrolls: it opens at today (the last reviews and the forecast) */
  let wrap = $state<HTMLDivElement | null>(null)
  $effect(() => {
    void chart.W
    if (!wrap) return
    const target = (chart.nowX ?? chart.W) - wrap.clientWidth * 0.45
    wrap.scrollLeft = Math.max(0, target)
  })
</script>

<div class="hist" class:compact bind:clientWidth={width}>
  <div class="head">
    <b>تاریخچه و پیش‌بینی</b>
    {#if forecast}
      <span class="guess">
        حالا احتمالاً <i style="color:{colors[forecast.rating]}">{names[forecast.rating]}</i>
        {#if forecast.recallNow !== null}· یادآوری {fa(Math.round(forecast.recallNow * 100))}٪{/if}
        · بهترین فاصله <i>{gapLabel(forecast.days)}</i>
      </span>
    {/if}
  </div>
  <div class="chart-wrap" dir="ltr" bind:this={wrap}>
    <svg viewBox="0 0 {chart.W} {H}" style:width="{chart.W}px" style:height="{H}px" role="img" aria-label="نمودار تاریخچه و پیش‌بینی مرور">
      {#each ratings as r (r)}
        <line x1={PAD.l} x2={chart.W - PAD.r} y1={chart.yOf(r)} y2={chart.yOf(r)} class="grid" />
        <text x={PAD.l - 8} y={chart.yOf(r) + 4} class="y" style="fill:{colors[r]}">{names[r]}</text>
      {/each}
      <line x1={PAD.l} x2={chart.W - PAD.r} y1={chart.bottom} y2={chart.bottom} class="axis" />
      {#if chart.nowX !== null}
        <line x1={chart.nowX} x2={chart.nowX} y1={chart.top - 6} y2={chart.bottom} class="now" />
      {/if}

      {#each chart.segments as s, i (i)}
        <line x1={s.from.x} y1={s.from.y} x2={s.to.x} y2={s.to.y} style="stroke:{s.color}" class="seg" class:future={s.future} />
        <text x={(s.from.x + s.to.x) / 2} y={(s.from.y + s.to.y) / 2 - 7} class="gap">{gapLabel(s.gap)}</text>
      {/each}

      {#each chart.dots as p, i (i)}
        <g>
          <title>{p.rating === null ? 'شروع کارت' : `${p.future ? 'پیش‌بینی' : formatDate(p.at)} — ${names[p.rating]}`}</title>
          <circle
            cx={p.x}
            cy={p.y}
            r={p.rating === null ? 3.5 : 5}
            style="--tone:{p.rating === null ? 'var(--muted)' : colors[p.rating]}"
            class="dot"
            class:future={p.future}
          />
          <text x={p.x} y={H - 8} class="xlab">{p.rating === null ? 'شروع' : p.future && i === chart.dots.findIndex((d) => d.future) ? 'امروز' : `روز ${fa(p.day)}`}</text>
        </g>
      {/each}
    </svg>
  </div>
</div>

<style>
  .hist {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 11.5px;
  }
  .head b {
    font-weight: 800;
    color: var(--primary-text);
  }
  .guess {
    color: var(--text-dim);
    font-weight: 600;
  }
  .guess i {
    font-style: normal;
    font-weight: 800;
    color: var(--text);
  }
  .chart-wrap {
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
  }
  .chart-wrap::-webkit-scrollbar {
    display: none;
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
  .now {
    stroke: var(--primary);
    stroke-width: 1.2;
    stroke-dasharray: 2 3;
    opacity: 0.7;
  }
  .seg {
    stroke-width: 2.4;
    stroke-linecap: round;
  }
  .seg.future {
    stroke-dasharray: 5 5;
    opacity: 0.75;
  }
  .dot {
    fill: var(--tone);
    stroke: var(--surface);
    stroke-width: 2;
  }
  .dot.future {
    fill: var(--surface);
    stroke: var(--tone);
    stroke-width: 2;
  }
  .y {
    font-size: 9.5px;
    font-weight: 700;
    text-anchor: end;
  }
  .xlab {
    font-size: 9.5px;
    fill: var(--muted);
    text-anchor: middle;
    font-weight: 600;
  }
  .gap {
    font-size: 9.5px;
    fill: var(--text-dim);
    text-anchor: middle;
    font-weight: 700;
    paint-order: stroke;
    stroke: var(--surface);
    stroke-width: 3px;
  }
</style>
