<script lang="ts">
  import { fa as faGrouped } from '../lib/format'

  /** day counts and scores without a thousands separator */
  const plain = new Intl.NumberFormat('fa-IR', { useGrouping: false, maximumFractionDigits: 1 })
  const fa = (n: number) => (Number.isInteger(n) && n < 1e6 ? plain.format(n) : faGrouped(n))
  import { brainOf, intervalFor, STAGES } from '../lib/learning'
  import { app } from '../lib/store.svelte'
  import InfoButton from './InfoButton.svelte'

  /**
   * «نمودار یادگیری مغز من»: from the user's own reviews, how long a card is kept after each review that went well,
   * the best intervals for this user (the longest that still keep their goal) and a learning score.
   */
  const brain = $derived(brainOf(app.revlog, app.settings.retention))
  const goal = $derived(Math.round(app.settings.retention * 100))

  const info = {
    title: 'نمودار یادگیری مغز من',
    lines: [
      'از روی مرورهای خودت حساب می‌شود: بعد از هر مرور موفق، یک کارت چند روز در ذهنت می‌ماند. نقطه‌های سبز مرورهایی‌اند که یادت بود و قرمزها «دوباره»؛ هر ستون یک مرحله است (مرور اول بعد از یادگرفتن، مرور دوم و…).',
      'خط بنفش بهترین فاصله برای توست: طولانی‌ترین فاصله‌ای که کارت هنوز با احتمالِ هدفت (تنظیمات) یادت می‌ماند. خط‌چین خاکستری یک یادگیرنده‌ی معمولی است.',
      'نمره‌ی یادگیری نشان می‌دهد بعد از چهار مرور موفق، کارت چقدر بیشتر از یک یادگیرنده‌ی معمولی در ذهنت می‌ماند: ۶۰ یعنی معمولی، هر ۲۰ نمره یعنی دو برابر ماندگارتر. با مرورهای بیشتر دقیق‌تر می‌شود.',
    ],
  }

  let width = $state(600)
  const H = 230
  const PAD = { l: 46, r: 16, t: 18, b: 34 }

  const chart = $derived.by(() => {
    const w = Math.max(280, width)
    const xs = Array.from({ length: STAGES }, (_, i) => PAD.l + ((i + 0.5) / STAGES) * (w - PAD.l - PAD.r))
    const typical = Array.from({ length: STAGES }, (_, i) => Math.max(1, intervalFor(1.2 * 2.5 ** i, brain.goal)))
    // only the latest reviews (a long history would cover the chart)
    const pts = brain.points.slice(-700)
    const maxDays = Math.max(4, ...brain.stages.map((s) => s.interval), ...typical, ...pts.map((p) => p.days))
    const lo = Math.log(0.5)
    const hi = Math.log(maxDays * 1.15)
    const y = (d: number) => H - PAD.b - ((Math.log(Math.max(0.5, d)) - lo) / (hi - lo)) * (H - PAD.t - PAD.b)
    const col = (w - PAD.l - PAD.r) / STAGES
    // each review a dot in its stage's column, spread a little sideways (the same place every time)
    const dots = pts.map((p, i) => {
      const jitter = (((i * 2654435761) >>> 0) % 1000) / 1000 - 0.5
      return { x: xs[p.stage - 1] + jitter * col * 0.55, y: y(p.days), ok: p.ok }
    })
    const ticks = [1, 3, 7, 14, 30, 60, 120, 365, 730, 1825].filter((d) => d <= maxDays * 1.15)
    return {
      w,
      xs,
      y,
      dots,
      ticks,
      best: brain.stages.map((s, i) => ({ x: xs[i], y: y(s.interval), d: s.interval })),
      typical: typical.map((d, i) => ({ x: xs[i], y: y(d) })),
    }
  })
  const line = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('')
  const level = $derived(brain.score >= 75 ? 'سریع' : brain.score >= 50 ? 'معمولی' : brain.score >= 30 ? 'آرام' : 'خیلی آرام')
  const ordinal = ['اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم']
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
      <p>هر مرور موفق، کارت را حدود <b>{fa(Math.round(brain.growth * 10) / 10)}</b> برابر ماندگارتر می‌کند{brain.measured ? `؛ ${fa(Math.round(brain.okRate * 100))}٪ مرورها را یادت بود` : ''}.</p>
      <p>بهترین برنامه برای یک کارت تازه (با هدف {fa(goal)}٪): مرور در روزهای <b>{brain.plan.map((d) => fa(d)).join('، ')}</b></p>
      {#if brain.measured < 30}<p class="weak">هنوز مرورهای کمی ثبت شده؛ تا آن موقع بیشتر به یک یادگیرنده‌ی معمولی تکیه می‌کند.</p>{/if}
    </div>
  </div>

  <div class="plot" bind:clientWidth={width}>
    <svg viewBox="0 0 {chart.w} {H}" width={chart.w} height={H} role="img" aria-label="بهترین فاصله‌ی هر مرور و مرورهای واقعی">
      {#each chart.ticks as t (t)}
        <line x1={PAD.l} x2={chart.w - PAD.r} y1={chart.y(t)} y2={chart.y(t)} class="grid" />
        <text x={PAD.l - 6} y={chart.y(t) + 3.5} class="ylab">{fa(t)} روز</text>
      {/each}
      {#each chart.dots as d, i (i)}
        <circle cx={d.x} cy={d.y} r="2.6" class="pt" class:ok={d.ok} />
      {/each}
      <path d={line(chart.typical)} class="typical" />
      <path d={line(chart.best)} class="best" />
      {#each chart.best as b, i (i)}
        <circle cx={b.x} cy={b.y} r="5" class="bdot" />
        <text x={b.x} y={b.y - 10} class="blab">{fa(b.d)} روز</text>
        <text x={b.x} y={H - 12} class="xlab">{chart.w / STAGES > 78 ? `مرور ${ordinal[i]}` : `مرور ${fa(i + 1)}`}</text>
      {/each}
    </svg>
  </div>
  <div class="legend">
    <span><i class="l-best"></i>بهترین فاصله برای تو</span>
    <span><i class="l-typ"></i>یادگیرنده‌ی معمولی</span>
    <span><i class="l-ok"></i>یادت بود</span>
    <span><i class="l-no"></i>یادت رفت</span>
  </div>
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
  .plot {
    width: 100%;
    overflow: hidden;
  }
  svg {
    display: block;
  }
  .grid {
    stroke: var(--line);
    stroke-dasharray: 3 5;
  }
  .ylab {
    font-size: 9.5px;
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
    fill: var(--red);
    opacity: 0.4;
  }
  .pt.ok {
    fill: var(--green);
    opacity: 0.35;
  }
  .typical {
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.6;
    stroke-dasharray: 5 5;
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
    font-size: 10.5px;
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
  .legend i {
    width: 14px;
    height: 4px;
    border-radius: 3px;
  }
  .l-best {
    background: var(--primary);
  }
  .l-typ {
    background: repeating-linear-gradient(90deg, var(--muted) 0 4px, transparent 4px 7px);
  }
  .l-ok,
  .l-no {
    width: 8px !important;
    height: 8px !important;
    border-radius: 50% !important;
  }
  .l-ok {
    background: var(--green);
  }
  .l-no {
    background: var(--red);
  }
  @media (max-width: 520px) {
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
