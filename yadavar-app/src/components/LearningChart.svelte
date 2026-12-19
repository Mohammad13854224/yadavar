<script lang="ts">
  import { tick } from 'svelte'
  import { fa as faGrouped, formatDate } from '../lib/format'
  import { brainOf, curveAt } from '../lib/learning'
  import { app } from '../lib/store.svelte'
  import InfoButton from './InfoButton.svelte'

  /**
   * «نمودار یادگیری مغز من»: every review of the user (which review of its card, after how many days) coloured by the
   * class of its card, and the curve of the best gaps fitted to them. Both axes zoom on their own; a chart larger than
   * its frame scrolls both ways while its axes stay in place.
   */

  /** day counts and scores without a thousands separator */
  const plain = new Intl.NumberFormat('fa-IR', { useGrouping: false, maximumFractionDigits: 1 })
  const fa = (n: number) => (Math.abs(n) < 1e6 ? plain.format(n) : faGrouped(n))
  const pct = (v: number) => `${fa(Math.round(v * 100))}٪`

  const brain = $derived(brainOf(app.trustedLog, app.settings.retention))

  const info = {
    title: 'نمودار یادگیری مغز من',
    lines: [
      'هر نقطه یک مرور توست: محور افقی می‌گوید چندمین مرور آن کارت بوده و محور عمودی می‌گوید چند روز بعد از مرور قبلی آمده. نقطه‌ی توخالی یعنی «دوباره».',
      'خط بنفش بهترین فاصله برای توست. رشدش لگاریتمی است و از روی داده‌های خودت حساب می‌شود: «آسان» یعنی فاصله درست بوده؛ «خوب»، «سخت» و «دوباره» یعنی فاصله زیاد بوده و خط را پایین می‌آورند.',
      'رنگ‌ها دسته‌ی کارت‌اند: برنامه به هر کارت از روی نمره‌ها و رشد فاصله‌هایش عددی از ۰ تا ۲۰ می‌دهد و خودش تشخیص می‌دهد کارت‌ها به چند دسته‌ی طبیعی تقسیم می‌شوند. ۰ یعنی خیلی سخت که فاصله‌اش زیاد نمی‌شود، ۲۰ یعنی آسان که فاصله‌اش مدام زیاد می‌شود. با زدن روی هر دسته فقط همان را می‌بینی.',
      'نمره‌ی یادگیری میانگین همین عددهاست (ضرب در ۵)؛ یادگیرنده‌ی معمولی حدود ۶۰ است.',
    ],
  }

  // ---------- the drawing
  const VIEW_H = 340
  const AXIS_W = 30
  const AXIS_H = 24
  const TOP = 20
  const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8]
  let width = $state(360)
  let zx = $state(0)
  let zy = $state(0)
  let scrollX = $state(0)
  let scrollY = $state(0)
  let frame = $state<HTMLDivElement>()
  /** only this class is shown (a tap on its name) */
  let only = $state<number | null>(null)
  const shownOnly = $derived(only !== null && only < brain.classes.length ? only : null)

  /** from the hardest class to the easiest, spread so that any number of classes (at most seven) stays easy to tell apart */
  const RAMP = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#22d3ee', '#3b82f6', '#f472b6']
  const PICK = [[3], [0, 5], [0, 2, 5], [0, 2, 3, 5], [0, 1, 2, 3, 5], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]]
  const color = (k: number) => RAMP[PICK[brain.classes.length - 1][k]]

  const chart = $derived.by(() => {
    const pts = brain.points.slice(-2000) // the latest reviews
    const cols = Math.min(30, Math.max(6, ...pts.map((p) => p.stage)))
    const viewW = Math.max(200, width - AXIS_W)
    const w = viewW * ZOOMS[zx]
    const h = (VIEW_H - AXIS_H) * ZOOMS[zy]
    const maxDays = Math.max(30, curveAt(brain, cols), ...pts.map((p) => p.days))
    const perDay = (h - TOP - 4) / maxDays
    const col = w / cols
    const x = (n: number) => (n - 0.5) * col
    const y = (d: number) => h - d * perDay
    // equal steps of 10 days; other steps only when those would be too close together or too far apart
    const step = perDay * 10 >= 13 && (zy === 0 || perDay * 10 <= 130) ? 10 : ([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => s * perDay >= 20) ?? 2000)
    const dots = pts.map((p, i) => {
      // spread a little sideways (the same place every time)
      const jitter = (((i * 2654435761) >>> 0) % 1000) / 1000 - 0.5
      const k = brain.classOf.get(p.cardId) ?? 0
      return { x: x(p.stage) + jitter * col * 0.6, y: y(p.days), k, again: p.rating === 1 }
    })
    const ns = Array.from({ length: cols }, (_, i) => i + 1)
    return {
      w,
      h,
      col,
      dots,
      ticks: Array.from({ length: Math.floor(maxDays / step) + 1 }, (_, i) => ({ d: i * step, y: y(i * step) })),
      best: ns.map((n) => ({ n, x: x(n), y: y(curveAt(brain, n)), d: Math.round(curveAt(brain, n)) })),
      // the curve itself, drawn finely
      path: Array.from({ length: 121 }, (_, i) => {
        const n = 1 + (i / 120) * (cols - 1)
        return `${i ? 'L' : 'M'}${x(n).toFixed(1)},${y(curveAt(brain, n)).toFixed(1)}`
      }).join(''),
    }
  })

  /** zooms one axis and keeps what is in the middle of the frame there */
  async function zoom(axis: 'x' | 'y', dir: 1 | -1) {
    const el = frame
    if (!el) return
    const cx = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth
    // unzoomed, the short gaps at the bottom are where the reviews are
    const cy = zy === 0 ? 1 : (el.scrollTop + el.clientHeight / 2) / el.scrollHeight
    if (axis === 'x') zx = Math.min(ZOOMS.length - 1, Math.max(0, zx + dir))
    else zy = Math.min(ZOOMS.length - 1, Math.max(0, zy + dir))
    await tick()
    if (axis === 'x') el.scrollLeft = cx * el.scrollWidth - el.clientWidth / 2
    else el.scrollTop = cy * el.scrollHeight - el.clientHeight / 2
    onscroll()
  }
  function onscroll() {
    scrollX = frame?.scrollLeft ?? 0
    scrollY = frame?.scrollTop ?? 0
  }

  const level = $derived(brain.score >= 75 ? 'سریع' : brain.score >= 50 ? 'معمولی' : brain.score >= 30 ? 'آرام' : 'خیلی آرام')
  /** what the cards of a class have in common */
  const growthText = (g: number | null) =>
    g === null ? 'رشد فاصله هنوز معلوم نیست' : g >= 1.1 ? `فاصله هر بار ${fa(Math.round(g * 10) / 10)} برابر` : g > 0.9 ? 'فاصله ثابت می‌ماند' : 'فاصله کم می‌شود'
</script>

<div class="card learn">
  <div class="head">
    <h4>نمودار یادگیری مغز من<InfoButton {...info} /></h4>
    <span class="chip">بر پایه‌ی {fa(brain.measured)} مرور</span>
  </div>

  <div class="top">
    <div class="score" style="--p:{brain.score}">
      <b>{fa(brain.score)}</b>
      <small>از ۱۰۰</small>
    </div>
    <div class="facts">
      <p><b>نمره‌ی یادگیری: {level}</b></p>
      {#if brain.measured}
        <p><b>{pct(brain.easyRate)}</b> مرورها «آسان» بود و <b>{pct(brain.againRate)}</b> «دوباره».</p>
        <p>با دو برابر شدن شماره‌ی مرور، بهترین فاصله حدود <b>{fa(Math.round(brain.b * brain.scale * Math.LN2 * 10) / 10)}</b> روز بیشتر می‌شود.</p>
      {/if}
      {#if app.settings.distrustAt}
        <p class="weak">کارت‌های ساخته‌شده تا {formatDate(app.settings.distrustAt)} («بی‌اعتمادی به گذشته») حساب نمی‌شوند.</p>
      {/if}
      {#if brain.measured < 30}<p class="weak">هنوز مرورهای کمی ثبت شده؛ تا آن موقع بیشتر به یک یادگیرنده‌ی معمولی تکیه می‌کند.</p>{/if}
    </div>
  </div>

  <div class="zooms">
    {#each [['x', 'محور مرور', zx], ['y', 'محور روز', zy]] as [axis, name, z] (axis)}
      <div class="zoom" role="group" aria-label="بزرگ‌نمایی {name}">
        <button aria-label="کوچک‌تر: {name}" disabled={z === 0} onclick={() => zoom(axis as 'x' | 'y', -1)}>−</button>
        <span>{name}</span>
        <button aria-label="بزرگ‌تر: {name}" disabled={z === ZOOMS.length - 1} onclick={() => zoom(axis as 'x' | 'y', 1)}>+</button>
      </div>
    {/each}
  </div>

  <div class="plot" dir="ltr" bind:clientWidth={width}>
    <svg class="yaxis" width={AXIS_W} height={VIEW_H - AXIS_H} aria-hidden="true">
      {#each chart.ticks as t (t.d)}
        <text x={AXIS_W - 5} y={Math.min(chart.h - 3, t.y + 3.5) - scrollY} class="ylab">{fa(t.d)}</text>
      {/each}
    </svg>
    <div class="frame" style:height="{VIEW_H - AXIS_H}px" bind:this={frame} {onscroll}>
      <svg width={chart.w} height={chart.h} role="img" aria-label="فاصله‌ی مرورها و بهترین فاصله">
        {#each chart.ticks as t (t.d)}
          <line x1="0" x2={chart.w} y1={t.y} y2={t.y} class="grid" />
        {/each}
        {#each chart.dots as d, i (i)}
          {#if shownOnly === null || shownOnly === d.k}
            <circle cx={d.x} cy={d.y} r="3" class="pt" class:again={d.again} style="--c:{color(d.k)}" />
          {/if}
        {/each}
        <path d={chart.path} class="best" />
        {#each chart.best as b (b.n)}
          <circle cx={b.x} cy={b.y} r="4.5" class="bdot" />
          {#if chart.col >= 24 || b.n % 2}<text x={b.x} y={b.y - 9} class="blab">{fa(b.d)}</text>{/if}
        {/each}
      </svg>
    </div>
    <svg class="xaxis" width={Math.max(0, width - AXIS_W)} height={AXIS_H} style:margin-left="{AXIS_W}px" aria-hidden="true">
      {#each chart.best as b (b.n)}
        <text x={b.x - scrollX} y="16" class="xlab">{chart.col > 46 ? `مرور ${fa(b.n)}` : fa(b.n)}</text>
      {/each}
    </svg>
  </div>

  <div class="legend">
    <span><i class="l-best"></i>بهترین فاصله برای تو (روز)</span>
    <span><i class="l-again"></i>«دوباره»</span>
  </div>

  {#if brain.classes.length}
    <div class="classes" role="group" aria-label="دسته‌های کارت‌ها">
      <p>کارت‌هایت به {fa(brain.classes.length)} دسته تقسیم شدند (۰ سخت‌ترین، ۲۰ آسان‌ترین):</p>
      {#each brain.classes as c, k (k)}
        <button class="class" aria-pressed={shownOnly === k} class:off={shownOnly !== null && shownOnly !== k} onclick={() => (only = shownOnly === k ? null : k)}>
          <i style="background:{color(k)}"></i>
          <b>دسته‌ی {fa(c.label)}</b>
          <span class="n">{fa(c.cards)} کارت</span>
          <span class="what">{pct(c.easy)} آسان؛ {growthText(c.growth)}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  /* the status tab's card look (its styles are its own) */
  .card {
    grid-column: 1 / -1;
    border: 1px solid var(--line);
    border-radius: 20px;
    padding: 18px;
    box-shadow: var(--shadow-sm);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  h4 {
    font-size: calc(14px * var(--font-scale));
    font-weight: 700;
  }
  .chip {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 20px;
    padding: 4px 10px;
  }
  .learn {
    background:
      radial-gradient(600px 200px at 100% 0%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 70%),
      var(--surface);
  }
  .top {
    display: flex;
    gap: 16px;
    align-items: center;
  }
  .score {
    flex: none;
    width: 92px;
    height: 92px;
    border-radius: 50%;
    display: grid;
    place-content: center;
    text-align: center;
    background:
      radial-gradient(closest-side, var(--surface) 78%, transparent 80% 100%),
      conic-gradient(var(--primary) calc(var(--p) * 1%), var(--surface-3) 0);
  }
  .score b {
    font-size: 28px;
    font-weight: 900;
    line-height: 1;
    color: var(--primary-text);
  }
  .score small {
    font-size: 10.5px;
    color: var(--muted);
  }
  .facts {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;
    line-height: 1.8;
    color: var(--text-dim);
    min-width: 0;
  }
  .facts b {
    color: var(--text);
  }
  .weak {
    color: var(--amber);
    font-size: 11.5px;
  }
  .zooms {
    display: flex;
    gap: 8px;
    justify-content: center;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-dim);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 3px;
  }
  .zoom button {
    width: 34px;
    height: 32px;
    border: 0;
    border-radius: 9px;
    background: var(--surface-3);
    color: var(--text);
    font: inherit;
    font-size: 17px;
    cursor: pointer;
  }
  .zoom button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .plot {
    min-width: 0;
    position: relative;
  }
  .yaxis {
    position: absolute;
    left: 0;
    top: 0;
  }
  .frame {
    margin-left: 30px; /* the axis of the days */
    overflow: auto;
    scrollbar-width: none;
    border-left: 1px solid var(--line-2);
    border-bottom: 1px solid var(--line-2);
  }
  .frame::-webkit-scrollbar {
    display: none;
  }
  svg {
    display: block;
    overflow: hidden;
  }
  .grid {
    stroke: var(--line);
    stroke-dasharray: 3 5;
  }
  .ylab {
    font-size: 10px;
    fill: var(--muted);
    text-anchor: end;
  }
  .xlab {
    font-size: 10.5px;
    fill: var(--text-dim);
    text-anchor: middle;
    font-weight: 700;
  }
  .pt {
    fill: var(--c);
    opacity: 0.6;
  }
  .pt.again {
    fill: none;
    stroke: var(--c);
    stroke-width: 2;
    opacity: 1;
  }
  .best {
    fill: none;
    stroke: var(--primary);
    stroke-width: 3;
    stroke-linejoin: round;
  }
  .bdot {
    fill: var(--primary);
    stroke: var(--surface);
    stroke-width: 2;
  }
  .blab {
    font-size: 11px;
    font-weight: 800;
    fill: var(--primary-text);
    text-anchor: middle;
    paint-order: stroke;
    stroke: var(--surface);
    stroke-width: 3px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    font-size: 11.5px;
    color: var(--text-dim);
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .l-best {
    width: 14px;
    height: 4px;
    border-radius: 3px;
    background: var(--primary);
  }
  .l-again {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: 2px solid var(--text-dim);
  }
  .classes {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
    color: var(--text-dim);
  }
  .class {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 9px;
    text-align: start;
    font: inherit;
    font-size: 12px;
    color: var(--text-dim);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 8px 11px;
    cursor: pointer;
  }
  .class[aria-pressed='true'] {
    border-color: var(--primary);
  }
  .class.off {
    opacity: 0.5;
  }
  .class i {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
  .class b {
    color: var(--text);
  }
  .what {
    margin-inline-start: auto;
    color: var(--muted);
  }
  @media (max-width: 520px) {
    /* the chart gets (nearly) the whole width of the phone */
    .card {
      padding: 14px 12px;
    }
    .plot {
      margin-inline: -8px -6px;
    }
    .top {
      align-items: flex-start;
    }
    .score {
      width: 76px;
      height: 76px;
    }
    .score b {
      font-size: 23px;
    }
  }
</style>
