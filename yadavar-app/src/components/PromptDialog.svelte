<script lang="ts">
  /** Asks for a name (or any short text): «تأیید» with an empty box shakes instead of closing. */
  import { untrack } from 'svelte'
  import { onBack } from '../lib/back'
  type Props = { title: string; sub?: string; value?: string; placeholder?: string; ok?: string; onok: (v: string) => void; oncancel: () => void }
  let { title, sub, value = '', placeholder = '', ok = 'تأیید', onok, oncancel }: Props = $props()
  let text = $state(untrack(() => value))
  let missing = $state(false)
  let input = $state<HTMLInputElement>()
  $effect(() => onBack(() => (oncancel(), true)))
  $effect(() => {
    setTimeout(() => {
      input?.focus()
      input?.select()
    }, 60)
  })
  function send() {
    const v = text.trim()
    if (!v) {
      missing = true
      input?.focus()
      return
    }
    onok(v)
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
<div class="overlay" role="presentation" onclick={(e) => e.target === e.currentTarget && oncancel()}>
  <div class="box" role="dialog" aria-modal="true" aria-label={title}>
    <h3>{title}</h3>
    {#if sub}<p>{sub}</p>{/if}
    <input
      bind:this={input}
      bind:value={text}
      class:missing
      maxlength="120"
      {placeholder}
      autocomplete="off"
      enterkeyhint="done"
      oninput={() => (missing = false)}
      onkeydown={(e) => {
        if (e.key === 'Enter') (e.preventDefault(), send())
        else if (e.key === 'Escape') oncancel()
      }}
    />
    {#if missing}<div class="err">لطفاً یک نام بنویس</div>{/if}
    <div class="row">
      <button class="btn btn-soft" onclick={oncancel}>انصراف</button>
      <button class="btn btn-primary" onclick={send}>{ok}</button>
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 450;
    background: var(--overlay);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .box {
    width: min(400px, 100%);
    background: var(--modal);
    border: 1px solid var(--line-2);
    border-radius: 22px;
    padding: 18px;
    box-shadow: var(--shadow-lg);
  }
  h3 {
    font-size: 16px;
    font-weight: 800;
  }
  p {
    font-size: 12.5px;
    color: var(--muted);
    margin-top: 4px;
  }
  input {
    width: 100%;
    margin-top: 12px;
    font: inherit;
    font-size: 14px;
    color: var(--text);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 11px 13px;
    outline: none;
  }
  input:focus {
    border-color: var(--primary);
  }
  input.missing {
    border-color: var(--red);
    animation: shake 0.35s;
  }
  .err {
    font-size: 12px;
    color: var(--red);
    margin-top: 5px;
  }
  .row {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 14px;
  }
  @keyframes shake {
    25%,
    75% {
      transform: translateX(-5px);
    }
    50% {
      transform: translateX(5px);
    }
  }
</style>
