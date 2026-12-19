<script setup>
import { computed, useId } from 'vue'
import { dayKey, dayLong, revocationEntryId } from '../../lib/history/ledger'

// Who stands revoked now: a short register of its own under the main one, each name tied to the entry that revoked it and
// with the one action that lifts it. The page decides who may see it (only a moderator) and does the lifting; this only asks.
// The look's variables (--ledger-*) come from the page's .ledger-book.
const props = defineProps({
  revocations: { type: Array, default: () => [] },
  // The entries the page has, to find the one that recorded each revocation.
  events: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
  // A refusal from the server, shown in the row of the revocation it was about.
  error: { type: Object, default: null },
})
const emit = defineEmits(['jump', 'reinstate'])

const headingId = useId()
// Each revocation's entry, by the revocation's id: null where the page's list does not reach it.
const entryIds = computed(() => new Map(props.revocations.map((r) => [r.id, revocationEntryId(r, props.events)])))
</script>

<template>
  <section v-if="revocations.length" class="ledger-pane hist-revoked" :aria-labelledby="headingId">
    <h2 :id="headingId" class="hist-stand-h">
      <span>Revoked privileges</span>
      <span class="hist-stand-n">{{ revocations.length }} standing</span>
    </h2>
    <ul class="hist-stand-rows">
      <li v-for="r in revocations" :key="r.id" class="hist-stand-row">
        <p class="hist-stand-who">
          <b>{{ r.username }}</b>
          <span>since {{ dayLong(dayKey(r.createdAt)) }}, by {{ r.revokedBy.username }}</span>
        </p>
        <p v-if="r.reason" class="hist-stand-why">{{ r.reason }}</p>
        <div class="hist-stand-act">
          <a v-if="entryIds.get(r.id) !== null" class="hist-ref" :href="`#entry-${entryIds.get(r.id)}`" @click.prevent="emit('jump', entryIds.get(r.id))">
            entry {{ entryIds.get(r.id) }} <span aria-hidden="true">↑</span>
          </a>
          <button type="button" class="btn-ghost btn-sm" :disabled="busy" @click="emit('reinstate', r)">Reinstate</button>
        </div>
        <p v-if="error && error.id === r.id" class="hist-action-error" role="alert">{{ error.text }}</p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* The standing list: it has no margin rule and no numbers, because it is a state, not a run of entries. */
.hist-revoked {
  margin-top: 1.4rem;
  border-top: 1px solid var(--ledger-gold-line);
}
.hist-stand-h {
  display: flex;
  align-items: baseline;
  gap: 0.7rem;
  margin: 0;
  padding: 0.85rem 0.9rem 0.6rem var(--ledger-edge);
  background: color-mix(in srgb, var(--color-basalt) 50%, transparent);
  border-bottom: 3px double var(--color-ash-2);
}
.hist-stand-h > :first-child {
  font-family: var(--font-display);
  text-transform: uppercase;
  font-weight: 700;
  font-size: var(--text-base);
  letter-spacing: 0.1em;
  color: var(--color-bone);
}
.hist-stand-n {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  color: var(--color-smoke);
}

.hist-stand-rows {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hist-stand-row + .hist-stand-row {
  border-top: 1px solid color-mix(in srgb, var(--color-ash) 70%, transparent);
}
.hist-stand-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.15rem 1.2rem;
  align-items: center;
  padding: 0.7rem 0.9rem 0.7rem var(--ledger-edge);
}
.hist-stand-who,
.hist-stand-why {
  margin: 0;
  grid-column: 1;
  font-family: var(--ledger-slab);
  overflow-wrap: anywhere;
}
.hist-stand-who {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.6rem;
  color: var(--color-smoke);
}
.hist-stand-who b {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--color-bone);
}
.hist-stand-why {
  font-style: italic;
  color: var(--color-pewter);
}
.hist-stand-act {
  grid-column: 2;
  grid-row: 1 / span 2;
  display: flex;
  align-items: center;
  gap: 0.9rem;
}
.hist-action-error {
  grid-column: 1 / -1;
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.4;
  color: var(--color-vacant);
  overflow-wrap: anywhere;
}

/* The link to the entry that did it. */
.hist-ref {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: var(--tap);
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  color: var(--color-smoke);
  text-decoration: underline;
  text-decoration-color: var(--ledger-gold-line);
  text-underline-offset: 3px;
  transition: color var(--dur-state) var(--ease-forge);
}
@media (hover: hover) and (pointer: fine) {
  .hist-ref:hover {
    color: var(--color-gold);
  }
}

/* A phone: the action goes under the reason, the link left and the button right. */
@media (max-width: 600px) {
  .hist-stand-h {
    flex-wrap: wrap;
    row-gap: 0;
    padding-right: 0.7rem;
  }
  .hist-stand-row {
    grid-template-columns: minmax(0, 1fr);
    padding-right: 0.7rem;
  }
  .hist-stand-act {
    grid-column: 1;
    grid-row: auto;
    justify-content: space-between;
  }
}
</style>
