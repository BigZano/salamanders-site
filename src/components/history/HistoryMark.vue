<script setup>
import { computed } from 'vue'
import { markParts } from '../../lib/history/ledger'

// A piece of text with the words the search found marked, so a search shows why an entry matched. The text is
// written out as text, never as markup, and the query is matched as plain characters (markParts).
const props = defineProps({
  text: { type: String, default: '' },
  q: { type: String, default: '' },
})
const parts = computed(() => markParts(props.text, props.q))
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><mark v-if="p.hit" class="hist-mark">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template>
</template>

<style scoped>
/* A word the search found: ink on the colour of record. */
.hist-mark {
  padding: 0 0.1em;
  color: var(--color-obsidian);
  background: var(--color-gold);
  border-radius: var(--radius-sm);
  text-decoration: none;
}
</style>
