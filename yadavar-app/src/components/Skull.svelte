<script lang="ts" module>
  /** the skull of «روز مرگ» (from the user's mockup); its eyes glow in the colour of how near the deadline is */
  export const moodColor: Record<string, string> = {
    safe: '#4ee38b',
    soon: '#ffb02e',
    today: '#ff6b4a',
    dead: '#ff2e4d',
    done: '#8d8272',
    none: '#7fc7ff',
  }
</script>

<script lang="ts">
  type Props = { mood?: string; size?: number; mini?: boolean }
  let { mood = 'safe', size = 24, mini = false }: Props = $props()

  const cranium =
    'M60 8 C33 8 16 27 16 50 c0 13 6 23 15 30 v9 c0 5 4 9 9 9 h3 v10 c0 6 4 10 10 10 h14 c6 0 10-4 10-10 v-10 h3 c5 0 9-4 9-9 v-9 c9-7 15-17 15-30 C104 27 87 8 60 8 Z'
  const nose = 'M60 68 c-4 6-8 10-8 15 c0 5 3.5 8 8 8 s8-3 8-8 c0-5-4-9-8-15 Z'
  const teeth = [50.6, 58.6, 66.6]
  const uidStr = Math.random().toString(36).slice(2, 8)
  const eye = $derived(moodColor[mood] ?? moodColor.safe)
</script>

{#if mini}
  <svg class="mini" width={size} height={Math.round((size * 130) / 120)} viewBox="0 0 120 130" aria-hidden="true">
    <path d={cranium} fill="currentColor" />
    <g fill="var(--skull-hole, var(--bg))">
      <ellipse cx="42" cy="55" rx="11" ry="12" transform="rotate(-8 42 55)" />
      <ellipse cx="78" cy="55" rx="11" ry="12" transform="rotate(8 78 55)" />
      <path d={nose} />
      {#each teeth as x}<rect {x} y="100" width="2.8" height="15" rx="1.4" />{/each}
    </g>
  </svg>
{:else}
  <span class="skull mood-{mood}" style="--eye:{eye};width:{size}px">
    <svg viewBox="0 0 120 130" aria-hidden="true">
      <defs>
        <linearGradient id="bone-{uidStr}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f4ecdc" />
          <stop offset="1" stop-color="#b9ab92" />
        </linearGradient>
        <filter id="soft-{uidStr}"><feGaussianBlur stdDeviation="4" /></filter>
      </defs>
      <path d={cranium} fill="url(#bone-{uidStr})" />
      <g class="glow" fill="var(--eye)" filter="url(#soft-{uidStr})"><circle cx="42" cy="55" r="13" /><circle cx="78" cy="55" r="13" /></g>
      <g fill="#0d0509">
        <ellipse cx="42" cy="55" rx="11" ry="12" transform="rotate(-8 42 55)" />
        <ellipse cx="78" cy="55" rx="11" ry="12" transform="rotate(8 78 55)" />
        <path d={nose} />
        {#each teeth as x}<rect {x} y="100" width="2.8" height="15" rx="1.4" />{/each}
        <rect x="45" y="98" width="30" height="2" rx="1" opacity=".55" />
      </g>
      <g class="pupils" fill="var(--eye)"><circle cx="42" cy="55" r="4.5" /><circle cx="78" cy="55" r="4.5" /></g>
      <path d="M52 10 l7 11 -6 8 8 10 -5 7" fill="none" stroke="#0d0509" stroke-width="2.5" stroke-linejoin="round" />
    </svg>
  </span>
{/if}

<style>
  .mini {
    display: block;
    flex: none;
  }
  .skull {
    display: inline-block;
    filter: drop-shadow(0 8px 22px color-mix(in srgb, var(--eye) 35%, transparent));
    animation: float 5s ease-in-out infinite;
  }
  .skull svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .glow {
    opacity: 0.55;
    animation: glow 2.4s ease-in-out infinite;
  }
  .mood-today .glow,
  .mood-dead .glow {
    animation-duration: 0.9s;
  }
  .pupils {
    animation: blink 6s infinite;
    transform-origin: 60px 55px;
  }
  @keyframes float {
    50% {
      transform: translateY(-5px);
    }
  }
  @keyframes glow {
    50% {
      opacity: 0.95;
    }
  }
  @keyframes blink {
    0%,
    96%,
    100% {
      transform: scaleY(1);
    }
    98% {
      transform: scaleY(0.1);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .skull,
    .glow,
    .pupils {
      animation: none;
    }
  }
</style>
