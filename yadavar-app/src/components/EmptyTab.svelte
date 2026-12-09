<script lang="ts">
  /** A tab whose page is not built yet: only its title and an empty space. */
  type Props = { title: string }
  let { title }: Props = $props()
</script>

<section class="panel">
  <header class="page-head">
    <div>
      <h2>{title}</h2>
    </div>
  </header>
  <div class="scroll">
    <div class="empty">این بخش هنوز خالی است.</div>
  </div>
</section>
