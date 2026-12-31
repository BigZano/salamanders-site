<script setup>
import { computed } from 'vue'
import { KIND, clock, dayLong, entryParts, groupByDay, near, runLine, weekday } from '../../lib/history/ledger'
import HistoryMark from './HistoryMark.vue'

// The register: the ruled list of entries under day headings, with its placeholder while the ledger opens. It shows the
// entries it is given, whole and in order (the server filters, searches and pages); the page decides which entry is open,
// which one a link just found, and what opening one shows (the detail slot, on a wide screen). It only reports presses.
// The look's variables (--ledger-*) come from the page's .ledger-book.
const props = defineProps({
  events: { type: Array, default: () => [] },
  // Which reverts struck which entries (pairStrikes): strikes is revert -> struck entry, struckBy the other way.
  pairs: { type: Object, default: () => ({ strikes: new Map(), struckBy: new Map() }) },
  q: { type: String, default: '' },
  openId: { type: Number, default: null },
  phone: { type: Boolean, default: false },
  skeleton: { type: Boolean, default: false },
  flashId: { type: Number, default: null },
})
const emit = defineEmits(['toggle', 'jump', 'flashed'])

const days = computed(() => groupByDay(props.events))
const parts = computed(() => new Map(props.events.map((e) => [e.id, entryParts(e)])))
const run = computed(() => (props.skeleton ? 'Opening the ledger' : runLine(props.events)))

// How far each placeholder row's wording runs, so the rows do not look stamped.
const WORDING_WIDTHS = [62, 48, 71, 40, 66, 54, 45]
</script>

<template>
  <div class="ledger-pane hist-reg">
    <p class="hist-run">{{ run }}</p>
    <div class="hist-cols" aria-hidden="true">
      <span class="hist-no">No.</span>
      <span>Time</span>
      <span>Entry</span>
      <span>Hand</span>
      <span class="hist-kind">Kind</span>
    </div>

    <div v-if="skeleton" class="hist-sk" role="status" aria-busy="true" aria-label="Loading the ledger">
      <div v-for="(width, n) in WORDING_WIDTHS" :key="n" class="hist-sk-row">
        <span class="hist-sk-bar" />
        <span class="hist-sk-bar" />
        <span class="hist-sk-bar" :style="{ width: `${width}%` }" />
        <span class="hist-sk-bar" />
        <span class="hist-sk-bar" />
      </div>
    </div>

    <template v-else>
      <section v-for="d in days" :key="d.events.at(-1).id" class="hist-day">
        <h2 class="hist-day-h">
          <span class="hist-day-date">{{ dayLong(d.day) }}</span>
          <span class="hist-day-wd"
            >{{ weekday(d.day) }}<template v-if="near(d.day)">, {{ near(d.day) }}</template></span
          >
          <span class="hist-day-n">{{ d.events.length }} {{ d.events.length === 1 ? 'entry' : 'entries' }}</span>
        </h2>
        <ol class="hist-rows">
          <li
            v-for="e in d.events"
            :id="`entry-${e.id}`"
            :key="e.id"
            class="hist-item"
            :class="{ struck: pairs.struckBy.has(e.id), open: !phone && openId === e.id, flash: flashId === e.id }"
            :data-subject="e.subject"
            @animationend.self="emit('flashed')"
          >
            <button
              type="button"
              class="hist-line"
              :aria-expanded="phone ? undefined : openId === e.id"
              :aria-haspopup="phone ? 'dialog' : undefined"
              @click="emit('toggle', e.id)"
            >
              <span class="hist-no" :aria-label="`Entry ${e.id}`">{{ e.id }}</span>
              <span class="hist-time">{{ clock(e.createdAt) }}</span>
              <span class="hist-entry">
                <b><HistoryMark :text="parts.get(e.id).what" :q="q" /></b> {{ parts.get(e.id).did
                }}<span v-if="parts.get(e.id).rest" class="hist-rest"><HistoryMark :text="parts.get(e.id).rest" :q="q" /></span>
              </span>
              <span class="hist-hand"><HistoryMark :text="e.actor.username" :q="q" /></span>
              <span class="hist-kind" :data-subject="e.subject">{{ KIND[e.subject] }}</span>
            </button>

            <a
              v-if="pairs.strikes.has(e.id)"
              class="hist-ref"
              :href="`#entry-${pairs.strikes.get(e.id)}`"
              @click.prevent="emit('jump', pairs.strikes.get(e.id))"
            >
              strikes entry {{ pairs.strikes.get(e.id) }} <span aria-hidden="true">↓</span>
            </a>
            <span v-else-if="e.action === 'reverted'" class="hist-ref">strikes an earlier entry</span>
            <a
              v-if="pairs.struckBy.has(e.id)"
              class="hist-ref"
              :href="`#entry-${pairs.struckBy.get(e.id)}`"
              @click.prevent="emit('jump', pairs.struckBy.get(e.id))"
            >
              struck by entry {{ pairs.struckBy.get(e.id) }} <span aria-hidden="true">↑</span>
            </a>

            <div v-if="!phone && openId === e.id" class="hist-open">
              <slot name="detail" :e="e" />
            </div>
          </li>
        </ol>
      </section>
    </template>
  </div>
</template>

<style scoped>
/* The register: the ruled part of the book. Its fill, grain and blur are .ledger-pane's. The margin rule is its own: two
   one-pixel red lines laid in its background, just after the column of numbers, so they run the whole height. */
.hist-reg {
  background:
    linear-gradient(var(--ledger-strike), var(--ledger-strike)) var(--ledger-no) 0 / 1px 100% no-repeat,
    linear-gradient(var(--ledger-strike), var(--ledger-strike)) calc(var(--ledger-no) + 4px) 0 / 1px 100% no-repeat,
    var(--ledger-grain),
    var(--ledger-fill);
}
.hist-run {
  margin: 0;
  padding: 0.6rem 0.9rem 0.5rem var(--ledger-edge);
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-smoke);
}

/* The column heads, a row of the placeholder and a row of an entry stand on the same five columns. */
.hist-cols,
.hist-line,
.hist-sk-row {
  display: grid;
  grid-template-columns: var(--ledger-no) 3.4rem minmax(0, 1fr) fit-content(12rem) var(--ledger-kind);
  column-gap: 1rem;
  align-items: baseline;
}
.hist-cols {
  padding: 0.35rem 0.9rem 0.4rem 0;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ledger-quiet);
  border-top: 1px solid var(--color-ash);
  border-bottom: 1px solid var(--color-ash-2);
}

/* A day's heading stays under the site's bar while its entries pass beneath it, so it is dense enough to hide them whatever
   the pane's own density. Only a wider screen blurs what is behind it. */
.hist-day-h {
  position: sticky;
  top: 4.6rem;
  z-index: 1;
  display: flex;
  align-items: baseline;
  gap: 0.7rem;
  margin: 0;
  padding: 0.85rem 0.9rem 0.6rem var(--ledger-edge);
  background: color-mix(in srgb, var(--color-pitch) 93%, transparent);
  border-bottom: 3px double var(--color-ash-2);
}
.hist-day-date {
  font-family: var(--font-display);
  text-transform: uppercase;
  font-weight: 700;
  font-size: var(--text-base);
  letter-spacing: 0.1em;
  color: var(--color-bone);
}
.hist-day-wd {
  font-family: var(--ledger-slab);
  font-style: italic;
  font-size: var(--text-md);
  color: var(--color-smoke);
}
.hist-day-n {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  color: var(--color-smoke);
}

.hist-rows {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hist-item + .hist-item {
  border-top: 1px solid color-mix(in srgb, var(--color-ash) 70%, transparent);
}
/* A row has no press squeeze: it is a line of a record, not a button that gives. */
.hist-line {
  width: 100%;
  min-height: var(--tap);
  padding: 0.62rem 0.9rem 0.62rem 0;
  text-align: left;
  color: var(--color-pewter);
  background: transparent;
  border: 0;
  cursor: pointer;
  font: inherit;
  transition: background-color var(--dur-state) var(--ease-forge);
}
/* The ring is drawn inside the row: the first and last panes are cut to the frame's corners, and a cut hides what is outside. */
.hist-line:focus-visible {
  outline: 2px solid var(--color-drake);
  outline-offset: -2px;
}
@media (hover: hover) and (pointer: fine) {
  .hist-line:hover {
    background: color-mix(in srgb, var(--color-basalt-2) 55%, transparent);
  }
}
.hist-item.open > .hist-line {
  background: color-mix(in srgb, var(--color-basalt-2) 55%, transparent);
}
.hist-time,
.hist-kind,
.hist-ref {
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  font-variant-numeric: tabular-nums;
}
.hist-no {
  text-align: right;
  padding-right: 0.75rem;
}
.hist-line .hist-no {
  font-family: var(--font-display);
  font-weight: 600;
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.03em;
  color: var(--color-smoke);
}
.hist-time {
  color: var(--color-smoke);
}
.hist-entry {
  font-family: var(--ledger-slab);
  font-size: var(--text-base);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.hist-entry b {
  font-weight: 600;
  color: var(--color-bone);
}
.hist-rest {
  color: var(--color-smoke);
}
.hist-rest::before {
  content: ' · ';
  color: var(--color-ash-2);
}
.hist-hand {
  font-family: var(--ledger-slab);
  font-style: italic;
  font-size: var(--text-md);
  color: var(--color-smoke);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* The kind, written out. Its colour is the only colour in a row. */
.hist-kind {
  letter-spacing: 0.1em;
  text-align: right;
  text-transform: uppercase;
}
.hist-kind[data-subject='perk_correction'] {
  color: var(--color-gold);
}
.hist-kind[data-subject='build'] {
  color: var(--color-drake);
}
.hist-kind[data-subject='privilege'] {
  color: var(--color-ember);
}

/* A cross-reference, on its own line under the entry, in the column the wording stands in. */
.hist-ref {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: var(--tap);
  margin: -0.35rem 0 0.5rem calc(var(--ledger-no) + 3.4rem + 2rem);
  letter-spacing: 0.04em;
  color: var(--color-smoke);
}
a.hist-ref {
  text-decoration: underline;
  text-decoration-color: var(--ledger-gold-line);
  text-underline-offset: 3px;
  transition: color var(--dur-state) var(--ease-forge);
}
@media (hover: hover) and (pointer: fine) {
  a.hist-ref:hover {
    color: var(--color-gold);
  }
}

/* An entry a revert undid: its wording is struck through in the margin rule's red. */
.hist-item.struck .hist-entry,
.hist-item.struck .hist-entry b {
  color: var(--color-faint);
  text-decoration: line-through;
  text-decoration-color: var(--ledger-strike);
  text-decoration-thickness: 1px;
}

/* The ring that finds an entry a link pointed at: a gold line drawn inside the row, fading out. No blur. */
.hist-item.flash {
  animation: hist-flash 1.4s var(--ease-forge);
}
@keyframes hist-flash {
  from {
    box-shadow: inset 0 0 0 1px var(--color-gold);
  }
  to {
    box-shadow: inset 0 0 0 1px transparent;
  }
}

.hist-open {
  padding: 0.2rem 0.9rem 0.9rem var(--ledger-edge);
  background: color-mix(in srgb, var(--color-basalt-2) 55%, transparent);
}

/* The placeholder: it pulses three times, then rests. */
.hist-sk-row {
  align-items: center;
  min-height: 2.9rem;
  padding-right: 0.9rem;
}
.hist-sk-row + .hist-sk-row {
  border-top: 1px solid color-mix(in srgb, var(--color-ash) 70%, transparent);
}
.hist-sk-bar {
  display: block;
  height: 0.7rem;
  border-radius: var(--radius-sm);
  background: var(--color-ash-2);
  opacity: 0.35;
  animation: hist-pulse 1.8s ease-in-out 3;
}
.hist-sk-bar:nth-child(1) {
  width: 1.6rem;
  justify-self: end;
  margin-right: 0.75rem;
}
.hist-sk-bar:nth-child(2) {
  width: 2.4rem;
}
.hist-sk-bar:nth-child(4) {
  width: 5.5rem;
}
.hist-sk-bar:nth-child(5) {
  width: 3rem;
  justify-self: end;
}
@keyframes hist-pulse {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 0.75;
  }
}

@media (min-width: 601px) {
  .hist-day-h {
    backdrop-filter: blur(8px);
  }
}

/* Reduced motion: the placeholder keeps still, and the ring does not fade; the row holds it while it is set. */
@media (prefers-reduced-motion: reduce) {
  .hist-sk-bar {
    animation: none;
  }
  .hist-item.flash {
    animation: none;
    box-shadow: inset 0 0 0 1px var(--color-gold);
  }
}

/* A phone: the column heads go, and a row stacks its number to the left of the time and kind over the wording and the hand. */
@media (max-width: 600px) {
  .hist-cols {
    display: none;
  }
  .hist-run {
    padding-right: 0.7rem;
    border-bottom: 1px solid var(--color-ash);
  }
  .hist-day-h {
    flex-wrap: wrap;
    row-gap: 0;
    padding-right: 0.7rem;
  }
  .hist-line {
    grid-template-columns: var(--ledger-no) minmax(0, 1fr) auto;
    column-gap: 0.75rem;
    row-gap: 0.1rem;
    padding-right: 0.7rem;
  }
  .hist-line .hist-no {
    grid-row: 1 / span 3;
    padding-right: 0.45rem;
  }
  .hist-time {
    grid-column: 2;
  }
  .hist-line .hist-kind {
    grid-column: 3;
    grid-row: 1;
  }
  .hist-entry,
  .hist-line .hist-hand {
    grid-column: 2 / -1;
  }
  .hist-item > .hist-ref {
    margin: -0.5rem 0 0.2rem var(--ledger-edge);
  }
  .hist-sk-row {
    grid-template-columns: var(--ledger-no) minmax(0, 1fr) auto;
    column-gap: 0.75rem;
  }
  .hist-sk-row > :nth-child(2),
  .hist-sk-row > :nth-child(4) {
    display: none;
  }
}
</style>
