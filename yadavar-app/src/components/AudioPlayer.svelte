<script lang="ts" module>
  /** only one sound plays at a time: starting one pauses the one before */
  let playing: HTMLAudioElement | null = null
</script>

<script lang="ts">
  import { fa } from '../lib/format'
  import { app } from '../lib/store.svelte'
  import Icon from './Icon.svelte'

  /**
   * The app's own sound player (instead of the browser's): a play button, a bar with a handle that is always visible,
   * however narrow the player is, and the time when there is room for it. Drag or tap the bar to jump.
   */
  type Props = {
    url: string
    /** in review: a button that sets how fast sounds play (one speed for all sounds, remembered) */
    speed?: boolean
  }
  let { url, speed = false }: Props = $props()

  const RATES = [1, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]
  const rate = $derived(speed ? (app.settings.audioRate ?? 1) : 1)
  $effect(() => {
    void src // a newly loaded sound starts at its default speed
    if (audio) audio.defaultPlaybackRate = audio.playbackRate = rate
  })

  let audio = $state<HTMLAudioElement>()
  let track = $state<HTMLElement>()
  let paused = $state(true)
  let time = $state(0)
  let duration = $state(0)
  let seeking = $state(false)
  /** recordings from the phone's recorder do not say how long they are: the end is looked up once */
  let probing = false

  const part = $derived(duration > 0 ? Math.min(1, time / duration) : 0)

  /**
   * The sound is read into memory first and played from there: jumping to any point then always works (a file served
   * without byte ranges cannot be jumped in). Recordings are small; if reading fails the file is played directly.
   */
  let src = $state('')
  $effect(() => {
    const from = url
    let made = ''
    let gone = false
    fetch(from)
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        if (gone) return
        made = URL.createObjectURL(b)
        src = made
      })
      .catch(() => {
        if (!gone) src = from
      })
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  })

  function clock(s: number) {
    if (!Number.isFinite(s) || s < 0) s = 0
    const m = Math.floor(s / 60)
    const r = Math.floor(s % 60)
    return `${fa(m)}:${r < 10 ? '۰' : ''}${fa(r)}`
  }

  function onMeta() {
    const a = audio
    if (!a) return
    if (Number.isFinite(a.duration) && a.duration > 0) {
      duration = a.duration
      return
    }
    // a length the file does not carry: jump far past the end, the browser then knows it
    probing = true
    a.currentTime = 1e7
  }
  function onTime() {
    const a = audio
    if (!a) return
    if (probing) {
      if (Number.isFinite(a.duration) && a.duration > 0) {
        probing = false
        duration = a.duration
        a.currentTime = 0
      }
      return
    }
    if (!seeking) time = a.currentTime
    if (Number.isFinite(a.duration) && a.duration > 0) duration = a.duration
  }

  async function toggle(e: Event) {
    e.stopPropagation()
    const a = audio
    if (!a) return
    if (a.paused) {
      if (playing && playing !== a) playing.pause()
      playing = a
      if (duration && a.currentTime >= duration - 0.05) a.currentTime = 0
      try {
        await a.play()
      } catch {
        /* not ready yet */
      }
    } else a.pause()
  }

  function at(e: PointerEvent) {
    const r = track!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)))
  }
  function down(e: PointerEvent) {
    e.stopPropagation() // the card must not move or turn over
    if (e.button !== 0 || !duration) return
    seeking = true
    try {
      track!.setPointerCapture(e.pointerId) // the drag keeps going outside the bar
    } catch {
      /* not a real pointer */
    }
    time = at(e) * duration
  }
  function move(e: PointerEvent) {
    if (!seeking) return
    e.stopPropagation()
    time = at(e) * duration
  }
  function up(e: PointerEvent) {
    if (!seeking) return
    e.stopPropagation()
    seeking = false
    time = at(e) * duration
    if (audio) audio.currentTime = time
  }
  function key(e: KeyboardEvent) {
    if (!audio || !duration) return
    const step = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    audio.currentTime = time = Math.min(duration, Math.max(0, audio.currentTime + step))
  }

  $effect(() => () => {
    if (playing === audio) playing = null
  })
</script>

<!-- taps inside never reach the card (the card view checks for .player / .w.audio) -->
<div class="player" dir="ltr" role="group" aria-label="پخش صدا">
  <audio
    bind:this={audio}
    src={src || undefined}
    preload="metadata"
    onloadedmetadata={onMeta}
    ondurationchange={onTime}
    ontimeupdate={onTime}
    onplay={() => (paused = false)}
    onpause={() => (paused = true)}
    onended={() => {
      paused = true
      time = duration
    }}
  ></audio>
  <button class="pp" onclick={toggle} onpointerdown={(e) => e.stopPropagation()} aria-label={paused ? 'پخش' : 'توقف'}>
    <Icon name={paused ? 'play' : 'pause'} size={14} />
  </button>
  <div
    class="track"
    bind:this={track}
    role="slider"
    tabindex="0"
    aria-label="جای پخش"
    aria-valuemin="0"
    aria-valuemax={Math.round(duration)}
    aria-valuenow={Math.round(time)}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onkeydown={key}
  >
    <div class="rail"><span class="fill" style:width="{part * 100}%"></span></div>
    <span class="knob" class:on={seeking} style:left="{part * 100}%"></span>
  </div>
  <span class="time">{clock(time)}<i>/</i>{clock(duration)}</span>
  {#if speed}
    <select
      class="rate"
      class:on={rate !== 1}
      aria-label="سرعت پخش"
      value={rate}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      onchange={(e) => {
        app.settings.audioRate = +e.currentTarget.value
        app.saveSettings()
        e.currentTarget.blur() // the review's keys work again
      }}
    >
      {#each RATES as r (r)}<option value={r}>{fa(r)}×</option>{/each}
    </select>
  {/if}
</div>

<style>
  .player {
    container-type: inline-size;
    width: 100%;
    height: 100%;
    min-height: 34px;
    max-height: 48px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px 0 5px;
    border-radius: 999px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    color: var(--text);
    box-sizing: border-box;
    touch-action: none;
  }
  audio {
    display: none;
  }
  .pp {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 0;
    padding: 0;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, var(--primary), var(--primary-2));
    color: #fff;
    cursor: pointer;
  }
  .track {
    flex: 1;
    min-width: 24px;
    height: 28px;
    position: relative;
    cursor: pointer;
    outline: none;
  }
  .rail {
    position: absolute;
    inset-inline: 0;
    top: 50%;
    height: 4px;
    margin-top: -2px;
    border-radius: 4px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--primary);
  }
  .knob {
    position: absolute;
    top: 50%;
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border-radius: 50%;
    background: #fff;
    border: 2px solid var(--primary);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    transition: transform 0.15s;
    pointer-events: none;
  }
  .knob.on,
  .track:focus-visible .knob {
    transform: scale(1.3);
  }
  .time {
    flex: none;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .time i {
    font-style: normal;
    opacity: 0.55;
    margin: 0 2px;
  }
  /* looks like a button; the list itself is the phone's own */
  .rate {
    flex: none;
    appearance: none;
    -webkit-appearance: none;
    height: 26px;
    min-width: 38px;
    padding: 0 6px;
    border-radius: 99px;
    border: 1px solid var(--line-2);
    background: var(--surface-3);
    color: var(--text);
    font: inherit;
    font-size: 11px;
    font-weight: 800;
    text-align: center;
    text-align-last: center;
    cursor: pointer;
  }
  .rate.on {
    border-color: var(--primary);
    color: var(--primary-text);
  }
  .rate option {
    background: var(--surface);
    color: var(--text);
  }
  /* narrow: the bar and its handle keep the room, the time goes */
  @container (max-width: 190px) {
    .time {
      display: none;
    }
  }
</style>
