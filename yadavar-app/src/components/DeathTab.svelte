<script lang="ts">
  /**
   * «روز مرگ»: the user's deadlines (from their own mockup), dashboard and adding on one page:
   * the nearest death counting down, the counts, a form for a new task, the queue (nearest first) and the graveyard.
   * A tap on a task edits it; «+» adds a sub-task (never later than its parent); the tick buries it.
   * Stored with the app's settings in the Anki collection, so the backup carries them too.
   */
  import { onMount } from 'svelte'
  import { onBack } from '../lib/back'
  import {
    addTask,
    breakdown,
    buried as buriedOf,
    counts as countsOf,
    countBelow,
    dayDiff,
    daysLabel,
    find,
    lifeLeft,
    mood,
    pending as pendingOf,
    purgeDone,
    removeTask,
    toggleTask,
    updateTask,
  } from '../lib/deaths'
  import { app } from '../lib/store.svelte'
  import type { DeathTask } from '../lib/types'
  import ConfirmDialog from './ConfirmDialog.svelte'
  import DeathForm from './DeathForm.svelte'
  import Icon from './Icon.svelte'
  import Skull, { moodColor } from './Skull.svelte'

  const faN = new Intl.NumberFormat('fa-IR')
  const fa = (n: number) => faN.format(n)
  const pad = (n: number) => faN.format(n).padStart(2, '۰')
  const full = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const short = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' })

  let now = $state(Date.now())
  /** changes once a minute: the lists need no more than that */
  const minute = $derived(Math.floor(now / 60000))

  function list(): DeathTask[] {
    if (!app.settings.deaths) app.settings.deaths = []
    return app.settings.deaths
  }
  const tasks = $derived(app.settings.deaths ?? [])
  const queue = $derived((void minute, pendingOf(tasks)))
  const graves = $derived(buriedOf(tasks))
  const c = $derived((void minute, countsOf(tasks)))
  const first = $derived(queue[0]?.task)
  const heroMood = $derived(first ? mood(first, now) : 'done')
  const over = $derived(!!first && now > first.deadline)
  const left = $derived(first ? breakdown(Math.abs(first.deadline - now)) : null)

  let graveOpen = $state(false)
  /** the dialog: a task being edited, or a sub-task being added under a task */
  let editing = $state<{ mode: 'edit' | 'child'; id: string } | null>(null)
  let asking = $state<{ message: string; yes: string; run: () => void } | null>(null)

  const save = () => app.saveSettings()

  function add(v: { title: string; note: string; deadline: number }, parentId: string | null = null) {
    const r = addTask(list(), { ...v, parentId })
    save()
    app.toast(r.clamped ? 'روز مرگ ثبت شد؛ تاریخ به روز مرگِ کارِ بالادست محدود شد' : 'روز مرگ ثبت شد')
  }
  function edit(id: string, v: { title: string; note: string; deadline: number }) {
    const n = updateTask(list(), id, v)
    save()
    app.toast(n ? `تغییرات ثبت شد؛ ${fa(n)} زیرکار هم جلو کشیده شد` : 'تغییرات ثبت شد')
  }
  function tick(id: string) {
    const t = find(list(), id)?.task
    if (!t) return
    const done = toggleTask(list(), id)
    save()
    app.toast(done ? `«${t.title}» دفن شد` : `«${t.title}» زنده شد`)
    navigator.vibrate?.(done ? 20 : 10)
  }
  function askDelete(id: string) {
    const t = find(list(), id)?.task
    if (!t) return
    const n = countBelow(t)
    asking = {
      message: `«${t.title}»${n ? ` و ${fa(n)} زیرکارش` : ''} برای همیشه پاک شوند؟`,
      yes: 'پاک کن',
      run: () => {
        removeTask(list(), id)
        editing = null
        save()
        app.toast(`«${t.title}» پاک شد`)
      },
    }
  }
  function askPurge() {
    asking = {
      message: `${fa(graves.length)} کارِ دفن‌شده برای همیشه پاک شوند؟`,
      yes: 'خالی کن',
      run: () => {
        app.settings.deaths = purgeDone(list())
        save()
        app.toast('آرامستان خالی شد')
      },
    }
  }

  const target = $derived(editing ? find(tasks, editing.id) : null)

  $effect(() => {
    if (!editing) return
    return onBack(() => ((editing = null), true))
  })

  onMount(() => {
    // a task that dies while the page is open says so
    let dead = new Set(queue.filter((p) => Date.now() > p.task.deadline).map((p) => p.task.id))
    const timer = setInterval(() => {
      now = Date.now()
      const nowDead = new Set(queue.filter((p) => now > p.task.deadline).map((p) => p.task.id))
      for (const id of nowDead) {
        if (!dead.has(id)) {
          const t = find(tasks, id)?.task
          if (t) app.toast(`«${t.title}» مُرد!`, 5000)
          navigator.vibrate?.([40, 80, 40])
        }
      }
      dead = nowDead
    }, 1000)
    return () => clearInterval(timer)
  })
</script>

<section class="panel death">
  <header class="page-head">
    <div>
      <h2>روز مرگ</h2>
      <p>برای هر کار «روز مرگ» بگذار و پیش از رسیدنش دفنش کن.</p>
    </div>
  </header>

  <div class="scroll">
    <div class="top">
      {#if first && left}
        <section class="hero mood-{heroMood}">
          <div class="eyebrow"><Icon name="flame" size={14} /> نزدیک‌ترین روز مرگ</div>
          <Skull mood={heroMood} size={96} />
          <h3 class="hero-title">{first.title}</h3>
          {#if queue[0].path.length}<div class="hero-path">{queue[0].path.join(' ‹ ')}</div>{/if}
          <div class="cd">
            <div><b>{pad(left.d)}</b><span>روز</span></div>
            <div><b>{pad(left.h)}</b><span>ساعت</span></div>
            <div><b>{pad(left.m)}</b><span>دقیقه</span></div>
            <div><b>{pad(left.s)}</b><span>ثانیه</span></div>
          </div>
          <div class="cd-caption">{over ? '☠ از مرگِ این کار گذشته' : 'تا مرگِ این کار باقی مانده'}</div>
          <div class="life">
            <div class="life-track"><div class="life-fill" style="width:{lifeLeft(first, now)}%"></div></div>
            <div class="life-label"><span>عمرِ باقی‌مانده</span><b>{fa(lifeLeft(first, now))}٪</b></div>
          </div>
          <div class="hero-date">{full.format(first.deadline)}؛ پایان روز</div>
          <button class="btn btn-primary death-btn" onclick={() => tick(first.id)}><Icon name="check" size={17} /> تمامش کردم، دفنش کن</button>
        </section>
      {:else}
        <section class="hero mood-done">
          <Skull mood={tasks.length ? 'done' : 'none'} size={92} />
          <h3 class="hero-title">{tasks.length ? 'آرامستان آرام است' : 'هنوز مرگی ثبت نشده'}</h3>
          <p class="hero-path">
            {tasks.length
              ? 'همه‌ی کارها دفن شده‌اند. تا مرگِ بعدی نفس بکش…'
              : 'کارهایت را بنویس، برایشان «روز مرگ» بگذار و قبل از رسیدنش تمامشان کن. کارهای بزرگ را با «+» به زیرکارهای کوچک بشکن.'}
          </p>
        </section>
      {/if}

      <div class="side">
        <section class="stats" aria-label="شمار کارها">
          <div class="stat"><b style="color:#4ee38b">{fa(c.alive)}</b><span>زنده</span></div>
          <div class="stat"><b style="color:#ffb02e">{fa(c.near)}</b><span>نزدیک</span></div>
          <div class="stat"><b style="color:var(--death)">{fa(c.dead)}</b><span>مرده</span></div>
          <div class="stat"><b style="color:var(--muted)">{fa(c.buried)}</b><span>دفن‌شده</span></div>
        </section>

        <section class="box add" aria-label="کار تازه">
          <h3><Icon name="plus" size={16} /> کارِ تازه</h3>
          <DeathForm submit="ثبت روز مرگ" onsubmit={(v) => add(v)} />
        </section>
      </div>
    </div>

    {#if queue.length}
      <section class="sec">
        <header class="sec-h">
          <span class="sec-ic"><Skull mini size={17} /></span>
          <h3>صفِ مرگ</h3>
          <span class="count">{fa(queue.length)}</span>
          <span class="sub">نزدیک‌ترین‌ها اول</span>
        </header>
        <div class="qlist">
          {#each queue as p (p.task.id)}
            {@const m = mood(p.task, now)}
            {@const kids = p.task.children.length}
            <article class="qrow mood-{m}">
              <span class="qsk" style="color:{moodColor[m]}"><Skull mini size={21} /></span>
              <button class="qbody" onclick={() => (editing = { mode: 'edit', id: p.task.id })}>
                <span class="qtitle">{p.task.title}</span>
                {#if p.path.length}<span class="qpath">{p.path.join(' ‹ ')}</span>{/if}
                <span class="qdate">
                  {short.format(p.task.deadline)}
                  {#if kids}؛ {fa(p.task.children.filter((k) => k.done).length)} از {fa(kids)} زیرکار{/if}
                </span>
              </button>
              <span class="badge b-{m}">{daysLabel(dayDiff(p.task.deadline, now))}</span>
              <button class="dbtn" aria-label="زیرکار تازه" title="زیرکار تازه" onclick={() => (editing = { mode: 'child', id: p.task.id })}
                ><Icon name="plus" size={15} /></button
              >
              <button class="bury" aria-label="تمام شد" title="تمام شد؛ دفنش کن" onclick={() => tick(p.task.id)}><Icon name="check" size={15} /></button>
            </article>
          {/each}
        </div>
      </section>
    {/if}

    {#if graves.length}
      <section class="sec">
        <header class="sec-h">
          <button class="gh" aria-expanded={graveOpen} onclick={() => (graveOpen = !graveOpen)}>
            <span class="sec-ic dim"><Icon name="trash" size={16} /></span>
            <h3>آرامستان</h3>
            <span class="count dim">{fa(graves.length)}</span>
            <span class="caret" class:open={graveOpen}><Icon name="chevron" size={15} /></span>
          </button>
          <button class="dbtn" aria-label="خالی کردن آرامستان" title="خالی کردن آرامستان" onclick={askPurge}><Icon name="trash" size={15} /></button>
        </header>
        {#if graveOpen}
          <div class="qlist">
            {#each graves as p (p.task.id)}
              <article class="qrow grave">
                <span class="qsk" style="color:var(--muted)"><Skull mini size={21} /></span>
                <button class="qbody" onclick={() => (editing = { mode: 'edit', id: p.task.id })}>
                  <span class="qtitle">{p.task.title}</span>
                  <span class="qdate">دفن شد: {p.task.doneAt ? short.format(p.task.doneAt) : '—'}</span>
                </button>
                <span class="badge b-done">دفن‌شده</span>
                <button class="bury on" aria-label="زنده کردن" title="زنده کن" onclick={() => tick(p.task.id)}><Icon name="check" size={15} /></button>
              </article>
            {/each}
          </div>
        {/if}
      </section>
    {/if}
  </div>

  {#if editing && target}
    {@const t = target.task}
    <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
    <div class="overlay" role="presentation" onclick={(e) => e.target === e.currentTarget && (editing = null)}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={editing.mode === 'edit' ? 'ویرایش کار' : 'زیرکار تازه'}>
        <header class="sh-head">
          <span class="sec-ic"><Skull mini size={20} /></span>
          <h3>{editing.mode === 'edit' ? 'ویرایش کار' : 'زیرکارِ تازه'}</h3>
          {#if editing.mode === 'edit'}
            <button class="dbtn danger" aria-label="پاک کردن کار" title="پاک کردن" onclick={() => askDelete(t.id)}><Icon name="trash" size={15} /></button>
          {/if}
          <button class="dbtn" aria-label="بستن" onclick={() => (editing = null)}><Icon name="close" size={15} /></button>
        </header>
        {#if editing.mode === 'edit'}
          {#key t.id}
            <DeathForm
              value={t}
              max={target.parent?.deadline ?? null}
              parentTitle={target.parent?.title}
              submit="ذخیره‌ی تغییرات"
              calendarOpen
              oncancel={() => (editing = null)}
              onsubmit={(v) => {
                edit(t.id, v)
                editing = null
              }}
            />
          {/key}
        {:else}
          <DeathForm
            max={t.deadline}
            parentTitle={t.title}
            submit="ثبت روز مرگ"
            calendarOpen
            oncancel={() => (editing = null)}
            onsubmit={(v) => {
              add(v, t.id)
              editing = null
            }}
          />
        {/if}
      </div>
    </div>
  {/if}

  {#if asking}
    <ConfirmDialog
      message={asking.message}
      yes={asking.yes}
      onno={() => (asking = null)}
      onyes={() => {
        asking?.run()
        asking = null
      }}
    />
  {/if}
</section>

<style>
  .death {
    --death: #ff2e4d;
    --skull-hole: var(--surface);
  }
  .top {
    display: grid;
    gap: 14px;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: start;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  @media (max-width: 1000px) {
    .top {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .hero {
    position: relative;
    overflow: hidden;
    text-align: center;
    padding: 20px 18px 18px;
    border-radius: 22px;
    border: 1px solid color-mix(in srgb, var(--death) 30%, var(--line));
    background:
      radial-gradient(120% 70% at 50% 0%, color-mix(in srgb, var(--death) 16%, transparent), transparent 70%),
      var(--surface);
    box-shadow: var(--shadow-md);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .hero.mood-safe {
    --death-tone: #4ee38b;
  }
  .hero.mood-done {
    border-color: var(--line);
    background: var(--surface);
  }
  .eyebrow {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    font-weight: 700;
    color: var(--death);
    letter-spacing: 0.3px;
    margin-bottom: 4px;
  }
  .hero-title {
    font-size: calc(19px * var(--font-scale));
    font-weight: 800;
    margin-top: 6px;
    overflow-wrap: anywhere;
  }
  .hero-path {
    font-size: 12.5px;
    color: var(--muted);
    max-width: 420px;
    line-height: 1.8;
  }
  .cd {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    width: 100%;
    max-width: 380px;
    margin-top: 10px;
    direction: rtl;
  }
  .cd div {
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 8px 0 6px;
    display: flex;
    flex-direction: column;
  }
  .cd b {
    font-size: 24px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    color: var(--text);
    line-height: 1.3;
  }
  .mood-today .cd b,
  .mood-dead .cd b {
    color: var(--death);
  }
  .cd span {
    font-size: 11px;
    color: var(--muted);
  }
  .cd-caption {
    font-size: 12px;
    color: var(--text-dim);
  }
  .life {
    width: 100%;
    max-width: 380px;
    margin-top: 6px;
  }
  .life-track {
    height: 7px;
    border-radius: 9px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .life-fill {
    height: 100%;
    border-radius: 9px;
    background: linear-gradient(90deg, var(--death), #ffb02e, #4ee38b);
    transition: width 0.6s;
    margin-inline-start: auto;
  }
  .life-label {
    display: flex;
    justify-content: space-between;
    font-size: 11.5px;
    color: var(--muted);
    margin-top: 4px;
  }
  .hero-date {
    font-size: 12px;
    color: var(--text-dim);
    margin: 2px 0 8px;
  }
  .death :global(.death-btn) {
    background: linear-gradient(135deg, #ff2e4d, #b3122c);
    box-shadow: 0 10px 24px -12px #ff2e4d;
    display: inline-flex;
    gap: 7px;
    align-items: center;
    justify-content: center;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
  }
  .stat {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 10px 6px;
    text-align: center;
    display: flex;
    flex-direction: column;
  }
  .stat b {
    font-size: 20px;
    font-weight: 900;
  }
  .stat span {
    font-size: 11.5px;
    color: var(--muted);
  }
  .box {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 20px;
    padding: 14px;
  }
  .box h3 {
    font-size: 14.5px;
    font-weight: 800;
    margin-bottom: 10px;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .box h3 :global(svg) {
    color: var(--death);
  }

  .sec {
    margin-top: 20px;
  }
  .sec-h {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 4px 10px;
  }
  .sec-h h3 {
    font-size: 15px;
    font-weight: 800;
  }
  .sec-ic {
    color: var(--death);
    display: inline-flex;
  }
  .sec-ic.dim {
    color: var(--muted);
  }
  .count {
    font-size: 11.5px;
    font-weight: 700;
    padding: 1px 9px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--death) 16%, transparent);
    color: var(--death);
  }
  .count.dim {
    background: var(--surface-2);
    color: var(--muted);
  }
  .sub {
    font-size: 11.5px;
    color: var(--muted);
    margin-inline-start: auto;
  }
  .gh {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 0;
  }
  .caret {
    display: inline-flex;
    color: var(--muted);
    transform: rotate(-90deg);
    transition: transform 0.2s;
  }
  .caret.open {
    transform: rotate(90deg);
  }

  .qlist {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .qrow {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px 10px;
    border-radius: 16px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-inline-start: 3px solid var(--tone, var(--line));
  }
  .qrow.mood-safe {
    --tone: #4ee38b;
  }
  .qrow.mood-soon {
    --tone: #ffb02e;
  }
  .qrow.mood-today {
    --tone: #ff6b4a;
  }
  .qrow.mood-dead {
    --tone: #ff2e4d;
    background: color-mix(in srgb, #ff2e4d 7%, var(--surface));
  }
  .qrow.grave {
    opacity: 0.75;
  }
  .qsk {
    display: inline-flex;
    flex: none;
  }
  .qbody {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: start;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 2px 0;
  }
  .qtitle {
    font-size: 13.5px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .grave .qtitle {
    text-decoration: line-through;
    color: var(--muted);
  }
  .qpath,
  .qdate {
    font-size: 11.5px;
    color: var(--muted);
  }
  .death :global(.badge) {
    flex: none;
    font-size: 11px;
    font-weight: 700;
    padding: 2px 9px;
    border-radius: 99px;
    white-space: nowrap;
  }
  .death :global(.b-safe) {
    color: #2fbf6e;
    background: rgba(78, 227, 139, 0.13);
  }
  .death :global(.b-soon) {
    color: #e39a1b;
    background: rgba(255, 176, 46, 0.14);
  }
  .death :global(.b-today) {
    color: #ff6b4a;
    background: rgba(255, 107, 74, 0.15);
  }
  .death :global(.b-dead) {
    color: #ff2e4d;
    background: rgba(255, 46, 77, 0.15);
  }
  .death :global(.b-done) {
    color: var(--muted);
    background: var(--surface-2);
  }
  .dbtn,
  .bury {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-dim);
    cursor: pointer;
  }
  .dbtn:hover {
    color: var(--text);
  }
  .dbtn.danger {
    color: var(--red);
  }
  .bury:hover {
    border-color: #4ee38b;
    color: #4ee38b;
  }
  .bury.on {
    background: #2fbf6e;
    border-color: #2fbf6e;
    color: #fff;
  }

  .overlay {
    position: fixed;
    inset: 0;
    z-index: 400;
    background: var(--overlay);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .sheet {
    width: min(460px, 100%);
    max-height: calc(100dvh - 32px);
    overflow-y: auto;
    background: var(--modal);
    border: 1px solid var(--line-2);
    border-radius: 22px;
    padding: 16px;
    box-shadow: var(--shadow-lg);
  }
  .sh-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }
  .sh-head h3 {
    flex: 1;
    font-size: 15.5px;
    font-weight: 800;
  }
  @media (max-width: 860px) {
    .overlay {
      place-items: end center;
      padding: 0;
    }
    .sheet {
      width: 100%;
      border-radius: 22px 22px 0 0;
      padding-bottom: calc(16px + var(--safe-bottom));
      max-height: 92dvh;
    }
    .qrow {
      gap: 7px;
      padding: 7px 8px;
    }
    .qsk {
      display: none;
    }
  }
</style>
