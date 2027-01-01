<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'

const props = defineProps({
  target: { type: [String, Object], default: 'company-index' },
})
defineEmits(['index'])

const away = ref(false)
let io = null

// Show only once the reader has scrolled past the row. A row still below the fold
// (a phone on first load) is also "not intersecting", so check it sits above the screen.
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') return
  const el = typeof props.target === 'string' ? document.getElementById(props.target) : props.target
  if (!el) return
  io = new IntersectionObserver((entries) => {
    const e = entries[entries.length - 1]
    away.value = !e.isIntersecting && e.boundingClientRect.bottom <= 0
  })
  io.observe(el)
})

onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <button v-if="away" type="button" class="index-return" aria-label="Back to the company index" @click="$emit('index')">↑ Index</button>
</template>

<style scoped>
/* Phones only: on wide screens the row is never far away and the button would only cover the page. */
.index-return {
  display: none;
}
@media (max-width: 760px) {
  .index-return {
    display: block;
    position: fixed;
    right: calc(0.75rem + env(safe-area-inset-right));
    bottom: calc(0.75rem + env(safe-area-inset-bottom));
    z-index: 30; /* over the page, under the site header (50) */
    min-width: 44px;
    min-height: 44px;
    padding: 0.5rem 0.9rem;
    border: 1px solid var(--color-ash);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--color-obsidian) 88%, transparent);
    cursor: pointer;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--color-bone);
    /* No transition: nothing animates, so reduced motion needs no special case. */
  }
  .index-return:focus-visible {
    outline: 2px solid var(--color-drake);
    outline-offset: 2px;
  }
}
</style>
