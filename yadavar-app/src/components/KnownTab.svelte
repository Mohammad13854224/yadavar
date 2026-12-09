<script lang="ts">
  /**
   * «بلدم» (from the user's own sample page «دفتر پیشرفت من»): subjects → chapters → lessons.
   * A lesson is checked only after every criterion of «بلد بودن» (written by the user on its own page) is ticked;
   * a chapter is done when all its lessons are, a subject when all its chapters are.
   * Hold a row and drag it to change the order. Stored with the app's settings in the Anki collection.
   */
  import { onBack } from '../lib/back'
  import { uid } from '../lib/format'
  import { app } from '../lib/store.svelte'
  import type { KnownChapter, KnownData, KnownSubject } from '../lib/types'
  import ConfirmDialog from './ConfirmDialog.svelte'
  import Icon from './Icon.svelte'
  import PromptDialog from './PromptDialog.svelte'

  const faN = new Intl.NumberFormat('fa-IR')
  const fa = (n: number) => faN.format(n)

  function data(): KnownData {
    if (!app.settings.known) app.settings.known = { subjects: [], criteria: [] }
    return app.settings.known
  }
  const subjects = $derived(app.settings.known?.subjects ?? [])
  const criteria = $derived(app.settings.known?.criteria ?? [])
  const save = () => app.saveSettings()

  const chapterDone = (c: KnownChapter) => c.lessons.length > 0 && c.lessons.every((l) => l.done)
  const subjectDone = (s: KnownSubject) => s.chapters.length > 0 && s.chapters.every(chapterDone)
  const lessons = $derived(subjects.flatMap((s) => s.chapters.flatMap((c) => c.lessons)))
  const doneCount = $derived(lessons.filter((l) => l.done).length)
  const percent = $derived(lessons.length ? Math.round((doneCount / lessons.length) * 100) : 0)

  /** «معیار بلد بودن»: its own page */
  let criteriaPage = $state(false)
  let prompt = $state<{ title: string; sub?: string; value?: string; placeholder?: string; ok?: string; run: (v: string) => void } | null>(null)
  let asking = $state<{ message: string; run: () => void } | null>(null)
  /** the lesson being checked: every criterion must be ticked first */
  let mastery = $state<{ s: KnownSubject; c: KnownChapter; id: string; ticks: boolean[] } | null>(null)

  $effect(() => {
    if (!criteriaPage) return
    return onBack(() => ((criteriaPage = false), true))
  })
  $effect(() => {
    if (!mastery) return
    return onBack(() => ((mastery = null), true))
  })

  // ---------- subjects, chapters, lessons
  function addSubject() {
    prompt = {
      title: 'درس اصلی تازه',
      sub: 'یک نام برای این درس انتخاب کن',
      placeholder: 'مثلاً: ریاضی',
      ok: 'افزودن',
      run: (name) => {
        data().subjects.push({ id: uid(), name, open: true, chapters: [] })
        save()
        app.toast('درس اضافه شد')
      },
    }
  }
  function addChapter(s: KnownSubject) {
    prompt = {
      title: 'فصل تازه',
      sub: `داخل «${s.name}»`,
      placeholder: 'مثلاً: فصل اول',
      ok: 'افزودن',
      run: (name) => {
        s.chapters.push({ id: uid(), name, open: true, lessons: [] })
        s.open = true
        save()
        app.toast('فصل اضافه شد')
      },
    }
  }
  function addLesson(s: KnownSubject, c: KnownChapter) {
    prompt = {
      title: 'درس تازه',
      sub: `داخل «${c.name}»`,
      placeholder: 'مثلاً: معادله‌ی درجه دو',
      ok: 'افزودن',
      run: (name) => {
        c.lessons.push({ id: uid(), name, done: false })
        s.open = true
        c.open = true
        save()
        app.toast('درس اضافه شد')
      },
    }
  }
  function rename(o: { name: string }, title: string) {
    prompt = {
      title,
      sub: `نام فعلی: ${o.name}`,
      value: o.name,
      ok: 'ذخیره',
      run: (name) => {
        if (name === o.name) return
        o.name = name
        save()
        app.toast('نام عوض شد')
      },
    }
  }
  function remove<T extends { id: string }>(list: T[], id: string, what: string) {
    asking = {
      message: `${what} پاک شود؟ این کار برگشت ندارد.`,
      run: () => {
        const i = list.findIndex((x) => x.id === id)
        if (i >= 0) list.splice(i, 1)
        save()
        app.toast('پاک شد')
      },
    }
  }
  function toggleOpen(o: { open: boolean }) {
    o.open = !o.open
    save()
  }

  function checkLesson(s: KnownSubject, c: KnownChapter, id: string) {
    const l = c.lessons.find((x) => x.id === id)
    if (!l) return
    if (l.done) {
      l.done = false
      save()
      app.toast('تیک درس برداشته شد')
      return
    }
    if (!criteria.length) {
      app.toast('اول «معیار بلد بودن» را بنویس')
      criteriaPage = true
      return
    }
    mastery = { s, c, id, ticks: criteria.map(() => false) }
  }
  function confirmMastery() {
    if (!mastery) return
    const l = mastery.c.lessons.find((x) => x.id === mastery!.id)
    if (l) l.done = true
    mastery = null
    save()
    app.toast('آفرین! این درس را بلدی')
  }

  // ---------- criteria
  function addCriterion() {
    prompt = {
      title: 'معیار تازه',
      sub: 'یک معیار برای «بلد بودن» بنویس',
      placeholder: 'مثلاً: تمرین‌ها را بدون کمک حل می‌کنم',
      ok: 'افزودن',
      run: (text) => {
        data().criteria.push({ id: uid(), text })
        save()
        app.toast('معیار اضافه شد')
      },
    }
  }
  function editCriterion(cr: { text: string }) {
    prompt = {
      title: 'ویرایش معیار',
      value: cr.text,
      ok: 'ذخیره',
      run: (text) => {
        cr.text = text
        save()
      },
    }
  }

  // ---------- hold and drag to reorder (among the rows of the same level)
  let press: { x: number; y: number; pid: number; timer: ReturnType<typeof setTimeout> } | null = null
  let drag = $state<{ list: { id: string }[]; id: string; el: HTMLElement; pid: number } | null>(null)
  const blockScroll = (e: TouchEvent) => drag && e.preventDefault()

  function down(e: PointerEvent, list: { id: string }[], id: string) {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return
    if ((e.target as Element).closest('button, input, label')) return
    const el = (e.currentTarget as HTMLElement).parentElement!
    const p = { x: e.clientX, y: e.clientY, pid: e.pointerId, timer: 0 as unknown as ReturnType<typeof setTimeout> }
    p.timer = setTimeout(() => {
      if (press !== p) return
      press = null
      drag = { list, id, el, pid: p.pid }
      document.addEventListener('touchmove', blockScroll, { passive: false })
      navigator.vibrate?.(12)
    }, 330)
    press = p
  }
  function scroller(el: HTMLElement): HTMLElement | null {
    for (let n = el.parentElement; n; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY
      if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n
    }
    return null
  }
  function move(e: PointerEvent) {
    if (press && e.pointerId === press.pid) {
      if ((e.clientX - press.x) ** 2 + (e.clientY - press.y) ** 2 > 64) {
        clearTimeout(press.timer)
        press = null
      }
      return
    }
    if (!drag || e.pointerId !== drag.pid) return
    const el = drag.el
    const kind = el.dataset.kind
    const sibs = [...(el.parentElement?.children ?? [])].filter((n) => (n as HTMLElement).dataset.kind === kind && n !== el) as HTMLElement[]
    let at = sibs.length
    for (let i = 0; i < sibs.length; i++) {
      const r = sibs[i].getBoundingClientRect()
      if (e.clientY < r.top + r.height / 2) {
        at = i
        break
      }
    }
    const from = drag.list.findIndex((x) => x.id === drag!.id)
    if (from >= 0 && from !== at) {
      const [item] = drag.list.splice(from, 1)
      drag.list.splice(at, 0, item)
    }
    const sc = scroller(el)
    if (sc) {
      const r = sc.getBoundingClientRect()
      if (e.clientY < r.top + 90) sc.scrollBy(0, -12)
      else if (e.clientY > r.bottom - 90) sc.scrollBy(0, 12)
    }
  }
  function up() {
    if (press) {
      clearTimeout(press.timer)
      press = null
    }
    if (!drag) return
    drag = null
    document.removeEventListener('touchmove', blockScroll)
    save()
    app.toast('ترتیب ذخیره شد')
  }
</script>

<svelte:window onpointermove={move} onpointerup={up} onpointercancel={up} onblur={up} />

<section class="panel known" class:dragging={!!drag}>
  <header class="page-head">
    <div>
      <h2>بلدم</h2>
      <p>یادگیری‌هایت را ثبت کن و مسیر پیشرفتت را ببین.</p>
    </div>
  </header>

  <div class="scroll">
    <div class="wrap">
      {#if !criteriaPage}
        <header class="hero">
          <div class="eyebrow">قدم‌به‌قدم تا تسلط</div>
          <h3>دفتر پیشرفت من</h3>
          <p>هر درس را وقتی تیک بزن که همه‌ی معیارهای «بلد بودن» را داشته باشی.</p>
          <div class="progress-row">
            <div class="progress-track"><div class="progress-fill" style="width:{percent}%"></div></div>
            <b class="percent">{fa(percent)}٪</b>
          </div>
          <button class="hero-link" onclick={() => (criteriaPage = true)}><Icon name="target" size={15} /> معیار بلد بودن</button>
        </header>

        <div class="stats">
          <div class="stat"><strong>{fa(doneCount)}</strong><span>درس تکمیل‌شده</span></div>
          <div class="stat"><strong>{fa(lessons.length)}</strong><span>مجموع درس‌ها</span></div>
          <div class="stat"><strong>{fa(subjects.length)}</strong><span>عنوان اصلی</span></div>
        </div>

        <div class="section-head">
          <h3>برنامه‌ی یادگیری</h3>
          <button class="add-btn" onclick={addSubject}><Icon name="plus" size={15} /> درس اصلی</button>
        </div>

        {#if !subjects.length}
          <div class="empty-box">
            <b>هنوز درسی اضافه نکردی</b>
            با «درس اصلی» شروع کن؛ بعد داخلش فصل‌ها و داخل هر فصل درس‌ها را بساز.
          </div>
        {/if}

        <div class="tree">
          {#each subjects as s (s.id)}
            {@const sd = subjectDone(s)}
            <article class="subject" data-kind="subject" class:lifted={drag?.id === s.id}>
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="item-head" onpointerdown={(e) => down(e, data().subjects, s.id)}>
                <button class="twisty" class:closed={!s.open} aria-label="باز و بسته کردن" onclick={() => toggleOpen(s)}><Icon name="chevron" size={15} /></button>
                <div class="item-title" class:done={sd}>{s.name}</div>
                <span class="small-count">{fa(s.chapters.filter(chapterDone).length)}/{fa(s.chapters.length)}</span>
                <span class="check auto" class:on={sd} aria-hidden="true"><Icon name="check" size={13} /></span>
                <div class="row-acts">
                  <button class="icon-btn add" title="فصل تازه" aria-label="فصل تازه" onclick={() => addChapter(s)}><Icon name="plus" size={15} /></button>
                  <button class="icon-btn" title="تغییر نام" aria-label="تغییر نام" onclick={() => rename(s, 'تغییر نام درس اصلی')}><Icon name="edit" size={14} /></button>
                  <button class="icon-btn del" title="پاک کردن" aria-label="پاک کردن" onclick={() => remove(data().subjects, s.id, 'این درس و همه‌ی فصل‌ها و درس‌هایش')}
                    ><Icon name="trash" size={14} /></button
                  >
                </div>
              </div>
              {#if s.open}
                <div class="children">
                  {#each s.chapters as c (c.id)}
                    {@const cd = chapterDone(c)}
                    <div class="chapter" data-kind="chapter" class:lifted={drag?.id === c.id}>
                      <!-- svelte-ignore a11y_no_static_element_interactions -->
                      <div class="item-head" onpointerdown={(e) => down(e, s.chapters, c.id)}>
                        <button class="twisty" class:closed={!c.open} aria-label="باز و بسته کردن" onclick={() => toggleOpen(c)}><Icon name="chevron" size={14} /></button>
                        <div class="item-title" class:done={cd}>{c.name}</div>
                        <span class="small-count">{fa(c.lessons.filter((l) => l.done).length)}/{fa(c.lessons.length)}</span>
                        <span class="check auto" class:on={cd} aria-hidden="true"><Icon name="check" size={12} /></span>
                        <div class="row-acts">
                          <button class="icon-btn add" title="درس تازه" aria-label="درس تازه" onclick={() => addLesson(s, c)}><Icon name="plus" size={15} /></button>
                          <button class="icon-btn" title="تغییر نام" aria-label="تغییر نام" onclick={() => rename(c, 'تغییر نام فصل')}><Icon name="edit" size={14} /></button>
                          <button class="icon-btn del" title="پاک کردن" aria-label="پاک کردن" onclick={() => remove(s.chapters, c.id, 'این فصل و همه‌ی درس‌هایش')}
                            ><Icon name="trash" size={14} /></button
                          >
                        </div>
                      </div>
                      {#if c.open}
                        <div class="children">
                          {#each c.lessons as l (l.id)}
                            <div class="leaf" data-kind="lesson" class:lifted={drag?.id === l.id}>
                              <!-- svelte-ignore a11y_no_static_element_interactions -->
                              <div class="item-head" onpointerdown={(e) => down(e, c.lessons, l.id)}>
                                <div class="item-title" class:done={l.done}>{l.name}</div>
                                <button
                                  class="check"
                                  class:on={l.done}
                                  role="checkbox"
                                  aria-checked={l.done}
                                  aria-label="بلدم: {l.name}"
                                  onclick={() => checkLesson(s, c, l.id)}><Icon name="check" size={12} /></button
                                >
                                <div class="row-acts">
                                  <button class="icon-btn" title="تغییر نام" aria-label="تغییر نام" onclick={() => rename(l, 'تغییر نام درس')}><Icon name="edit" size={14} /></button>
                                  <button class="icon-btn del" title="پاک کردن" aria-label="پاک کردن" onclick={() => remove(c.lessons, l.id, 'این درس')}
                                    ><Icon name="trash" size={14} /></button
                                  >
                                </div>
                              </div>
                            </div>
                          {:else}
                            <div class="hint">هنوز درسی در این فصل نیست؛ با + اضافه کن.</div>
                          {/each}
                        </div>
                      {/if}
                    </div>
                  {:else}
                    <div class="hint">هنوز فصلی اضافه نشده؛ با + یک فصل بساز.</div>
                  {/each}
                </div>
              {/if}
            </article>
          {/each}
        </div>
        {#if subjects.length}<p class="foot">برای جابه‌جایی، انگشتت را روی یک سطر نگه دار و بکش.</p>{/if}
      {:else}
        <header class="hero">
          <button class="back-link" onclick={() => (criteriaPage = false)}><Icon name="chevron" size={14} /> بازگشت به برنامه</button>
          <div class="eyebrow">تعریف تسلط</div>
          <h3>معیار بلد بودن</h3>
          <p>بنویس «بلد بودن یک درس» برای تو یعنی چه. هر بار که درسی را تیک بزنی، همین معیارها از تو پرسیده می‌شوند.</p>
        </header>
        <div class="section-head">
          <h3>معیارهای من</h3>
          <button class="add-btn" onclick={addCriterion}><Icon name="plus" size={15} /> معیار تازه</button>
        </div>
        {#if !criteria.length}
          <div class="empty-box"><b>هنوز معیاری ننوشتی</b>با «معیار تازه» شروع کن.</div>
        {/if}
        {#each criteria as cr, i (cr.id)}
          <div class="criterion">
            <span class="num">{fa(i + 1)}</span>
            <div class="ctext">{cr.text}</div>
            <button class="icon-btn" title="ویرایش" aria-label="ویرایش معیار" onclick={() => editCriterion(cr)}><Icon name="edit" size={14} /></button>
            <button class="icon-btn del" title="پاک کردن" aria-label="پاک کردن معیار" onclick={() => remove(data().criteria, cr.id, `«${cr.text}»`)}
              ><Icon name="trash" size={14} /></button
            >
          </div>
        {/each}
        <p class="foot">این معیارها برای همه‌ی درس‌ها به کار می‌روند.</p>
      {/if}
    </div>
  </div>

  {#if mastery}
    {@const lesson = mastery.c.lessons.find((x) => x.id === mastery?.id)}
    {@const ticked = mastery.ticks.filter(Boolean).length}
    <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
    <div class="overlay" role="presentation" onclick={(e) => e.target === e.currentTarget && (mastery = null)}>
      <div class="modal" role="dialog" aria-modal="true" aria-label="این درس را بلدی؟">
        <h3>این درس را بلدی؟</h3>
        <p class="path">{mastery.s.name} ← {mastery.c.name} ← {lesson?.name}</p>
        <div class="mlist">
          {#each criteria as cr, i (cr.id)}
            <label class="mitem">
              <input type="checkbox" bind:checked={mastery.ticks[i]} />
              <span>{cr.text}</span>
            </label>
          {/each}
        </div>
        <div class="mhint">
          {ticked === criteria.length ? 'عالی! همه‌ی معیارها را تأیید کردی.' : `${fa(ticked)} از ${fa(criteria.length)} معیار تیک خورده است.`}
        </div>
        <div class="row">
          <button class="btn btn-soft" onclick={() => (mastery = null)}>انصراف</button>
          <button class="btn btn-primary" disabled={ticked < criteria.length} onclick={confirmMastery}>بلدم</button>
        </div>
      </div>
    </div>
  {/if}

  {#if prompt}
    <PromptDialog
      title={prompt.title}
      sub={prompt.sub}
      value={prompt.value}
      placeholder={prompt.placeholder}
      ok={prompt.ok}
      oncancel={() => (prompt = null)}
      onok={(v) => {
        const run = prompt?.run
        prompt = null
        run?.(v)
      }}
    />
  {/if}
  {#if asking}
    <ConfirmDialog
      message={asking.message}
      onno={() => (asking = null)}
      onyes={() => {
        asking?.run()
        asking = null
      }}
    />
  {/if}
</section>

<style>
  .known {
    --ok: #21a67a;
  }
  .wrap {
    max-width: 760px;
    margin: 0 auto;
  }
  .hero {
    position: relative;
    overflow: hidden;
    isolation: isolate;
    color: #fff;
    border-radius: 24px;
    padding: 22px 20px 20px;
    background: linear-gradient(135deg, #6654df, #9587ff);
    box-shadow: 0 16px 35px -12px rgba(102, 84, 223, 0.55);
  }
  .hero::after {
    content: '';
    position: absolute;
    width: 190px;
    height: 190px;
    border: 1px solid #ffffff26;
    border-radius: 50%;
    left: -55px;
    top: -85px;
    box-shadow:
      0 0 0 24px #ffffff0d,
      0 0 0 48px #ffffff0a;
    z-index: -1;
  }
  .eyebrow {
    font-size: 12px;
    opacity: 0.82;
    margin-bottom: 6px;
  }
  .hero h3 {
    font-size: calc(22px * var(--font-scale));
    font-weight: 800;
    margin-bottom: 6px;
  }
  .hero p {
    font-size: 13px;
    opacity: 0.88;
    margin-bottom: 16px;
    line-height: 1.8;
  }
  .progress-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .progress-track {
    flex: 1;
    height: 9px;
    border-radius: 20px;
    background: #ffffff45;
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: #fff;
    border-radius: 20px;
    transition: width 0.25s;
  }
  .percent {
    font-size: 13px;
    min-width: 40px;
  }
  .hero-link,
  .back-link {
    margin-top: 14px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    border: 1px solid #ffffff40;
    background: #ffffff1f;
    color: #fff;
    border-radius: 13px;
    padding: 8px 13px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .back-link {
    margin: 0 0 14px;
  }
  .back-link :global(svg) {
    transform: rotate(180deg);
  }
  .stats {
    display: flex;
    gap: 9px;
    margin: 14px 0 20px;
  }
  .stat {
    flex: 1;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 10px 12px;
  }
  .stat strong {
    display: block;
    font-size: 19px;
    color: var(--primary-text);
  }
  .stat span {
    font-size: 11.5px;
    color: var(--muted);
  }
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 18px 3px 12px;
    gap: 10px;
  }
  .section-head h3 {
    font-size: 16px;
    font-weight: 800;
  }
  .add-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 0;
    border-radius: 12px;
    padding: 8px 12px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    background: var(--primary-soft);
    color: var(--primary-text);
    cursor: pointer;
  }
  .empty-box {
    border: 1px dashed var(--line-2);
    border-radius: 20px;
    text-align: center;
    padding: 30px 20px;
    color: var(--muted);
    font-size: 13px;
    line-height: 2;
    display: flex;
    flex-direction: column;
  }
  .empty-box b {
    color: var(--text);
  }

  .subject {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 19px;
    margin: 10px 0;
    overflow: hidden;
  }
  .item-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 11px;
    min-height: 58px;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    cursor: grab;
  }
  .lifted {
    box-shadow: 0 14px 30px -10px rgba(0, 0, 0, 0.5);
    outline: 2px solid var(--primary);
    position: relative;
    z-index: 2;
  }
  .dragging {
    cursor: grabbing;
  }
  .twisty {
    flex: none;
    width: 29px;
    height: 29px;
    border-radius: 10px;
    border: 0;
    background: var(--primary-soft);
    color: var(--primary-text);
    display: grid;
    place-items: center;
    cursor: pointer;
    transform: rotate(-90deg);
    transition: transform 0.2s;
  }
  .twisty.closed {
    transform: none;
  }
  .item-title {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .item-title.done {
    color: var(--muted);
    text-decoration: line-through;
  }
  .small-count {
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }
  .check {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 8px;
    border: 2px solid var(--line-2);
    background: var(--surface);
    color: transparent;
    display: grid;
    place-items: center;
    cursor: pointer;
    padding: 0;
  }
  .check.auto {
    cursor: default;
  }
  .check.on {
    background: var(--ok);
    border-color: var(--ok);
    color: #fff;
  }
  .row-acts {
    display: flex;
    gap: 4px;
  }
  .icon-btn {
    flex: none;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--text-dim);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .icon-btn.add {
    background: var(--primary-soft);
    color: var(--primary-text);
  }
  .icon-btn.del {
    color: var(--red);
  }
  .children {
    padding: 0 12px 10px 10px;
  }
  .chapter {
    border-inline-start: 2px solid color-mix(in srgb, var(--primary) 35%, transparent);
    margin: 0 8px 8px 0;
    background: var(--surface-2);
    border-radius: 0 13px 13px 0;
  }
  .chapter > .item-head {
    padding: 9px 10px;
    min-height: 50px;
  }
  .chapter .twisty {
    width: 25px;
    height: 25px;
  }
  .leaf {
    margin: 0 14px 6px 0;
    border-inline-start: 2px solid color-mix(in srgb, var(--ok) 45%, transparent);
    background: color-mix(in srgb, var(--ok) 5%, var(--surface));
    border-radius: 0 11px 11px 0;
  }
  .leaf .item-head {
    padding: 8px 10px;
    min-height: 44px;
  }
  .leaf .item-title {
    font-size: 13px;
    font-weight: 500;
  }
  .hint {
    font-size: 11.5px;
    color: var(--muted);
    padding: 4px 12px 10px;
  }
  .foot {
    text-align: center;
    color: var(--muted);
    font-size: 11px;
    margin-top: 18px;
  }
  .criterion {
    display: flex;
    align-items: center;
    gap: 9px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 10px 12px;
    margin-bottom: 8px;
  }
  .num {
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    font-size: 12px;
    font-weight: 800;
    background: var(--primary-soft);
    color: var(--primary-text);
  }
  .ctext {
    flex: 1;
    min-width: 0;
    font-size: 13.5px;
    overflow-wrap: anywhere;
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
  .modal {
    width: min(440px, 100%);
    max-height: calc(100dvh - 32px);
    overflow-y: auto;
    background: var(--modal);
    border: 1px solid var(--line-2);
    border-radius: 22px;
    padding: 18px;
    box-shadow: var(--shadow-lg);
  }
  .modal h3 {
    font-size: 16px;
    font-weight: 800;
  }
  .path {
    font-size: 12px;
    color: var(--muted);
    margin-top: 4px;
  }
  .mlist {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin-top: 14px;
  }
  .mitem {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 13px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    font-size: 13.5px;
    cursor: pointer;
  }
  .mitem input {
    width: 20px;
    height: 20px;
    accent-color: var(--ok);
    flex: none;
  }
  .mhint {
    font-size: 12px;
    color: var(--muted);
    margin-top: 10px;
  }
  .row {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 14px;
  }
  @media (max-width: 860px) {
    .item-head {
      gap: 6px;
      padding: 10px 8px;
    }
    .icon-btn {
      width: 28px;
      height: 28px;
    }
    .children {
      padding: 0 6px 8px 6px;
    }
    .chapter {
      margin-left: 2px;
    }
    .leaf {
      margin-left: 2px;
      margin-right: 8px;
    }
  }
</style>
