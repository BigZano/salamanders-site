<script setup>
import { computed, ref, useId, watch } from 'vue'
import { wordDiff } from '../../lib/history/wordDiff'
import { entryChange, markParts } from '../../lib/history/ledger'
import HistoryMark from './HistoryMark.vue'

// What an open entry shows, the same inside the register's row (a wide screen) and inside the bottom sheet (a phone): the old
// wording and the new with only the words that changed marked, the note, the cross-references between a correction and the
// strike that undid it, the raw record behind a toggle, and the actions the page allows. The page decides who may do what
// (canRevert, canRevoke, canReinstate) and does it; this only asks.
const props = defineProps({
  e: { type: Object, required: true },
  // The correction a revert undid, if the page has it: the wording the revert restored.
  partner: { type: Object, default: null },
  strikesId: { type: Number, default: null },
  struckById: { type: Number, default: null },
  q: { type: String, default: '' },
  canRevert: { type: Boolean, default: false },
  canRevoke: { type: Boolean, default: false },
  canReinstate: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  stacked: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['jump', 'revert', 'revoke', 'reinstate'])

// A row with nothing written in it is no row.
const written = (text) => (typeof text === 'string' && text.trim() ? text : null)

const change = computed(() => entryChange(props.e, props.partner))
const was = computed(() => written(change.value.was))
const now = computed(() => written(change.value.now))
const gone = computed(() => change.value.gone)
// Both wordings: strike only the words that went, mark only the words that came. A removal is struck whole.
const diff = computed(() => (was.value !== null && now.value !== null && !gone.value ? wordDiff(was.value, now.value) : null))

// The pieces of a marked text that fall inside [from, to), each cut to the part inside.
function cut(pieces, from, to) {
  const out = []
  let at = 0
  for (const p of pieces) {
    const lo = Math.max(at, from)
    const hi = Math.min(at + p.t.length, to)
    if (lo < hi) out.push({ t: p.t.slice(lo - at, hi - at), hit: p.hit })
    at += p.t.length
  }
  return out
}

/**
 * One side of a word diff as runs: neighbouring words that changed are one run, so the strike or the underline is unbroken across
 * the spaces between them, and so are neighbouring words that stayed. A run's text is its words joined by single spaces, as they
 * are shown. The spaces between runs are outside both.
 * With a search, a run that has a hit also carries its pieces (`parts`), cut from marking the whole wording once: a search of
 * several words is then marked wherever its words fall, across a run's edge too (the space between two runs stays unmarked).
 * Without one, a run is bare text, so a long wording mounts no component at all.
 */
function runsOf(words, q) {
  const runs = []
  let at = 0
  for (const w of words) {
    const last = runs.at(-1)
    if (last && last.changed === !w.same) last.text += ` ${w.t}`
    else runs.push({ changed: !w.same, text: w.t, start: at })
    at += w.t.length + 1
  }
  if (!q.trim()) return runs
  const pieces = markParts(words.map((w) => w.t).join(' '), q)
  if (!pieces.some((p) => p.hit)) return runs
  return runs.map((r) => ({ ...r, parts: cut(pieces, r.start, r.start + r.text.length) }))
}
const wasRuns = computed(() => (diff.value ? runsOf(diff.value.was, props.q) : []))
const nowRuns = computed(() => (diff.value ? runsOf(diff.value.now, props.q) : []))

const note = computed(() => written(props.e.note))
const cause = computed(() => (props.e.subject === 'privilege' && props.e.action === 'revoked' ? written(props.e.snapshot?.reason) : null))
// A revert whose partner is not on the page still says it struck something.
const strikesUnknown = computed(() => props.e.action === 'reverted' && props.strikesId === null)
const sees = computed(() => props.strikesId !== null || props.struckById !== null || strikesUnknown.value)
const hasRows = computed(() => was.value !== null || now.value !== null || gone.value || !!note.value || !!cause.value || sees.value)

const record = computed(() => JSON.stringify(props.e.snapshot, null, 2))
const reinstateLabel = computed(() => (props.e.snapshot?.username ? `Reinstate ${props.e.snapshot.username}` : 'Reinstate'))
const hasActions = computed(() => props.canRevert || props.canRevoke || props.canReinstate || !!props.error)

// Revoking asks for a reason first. The form closes when the revoke it sent has landed, and stays up, reason and all, if the server
// refused it (the page sets `error` and drops `busy` together), so the reason can be sent again.
const revoking = ref(false)
const reason = ref('')
const reasonId = useId()
const reasonGiven = computed(() => reason.value.trim() !== '')
let sent = false
function closeRevoke() {
  revoking.value = false
  reason.value = ''
  sent = false
}
function sendRevoke() {
  if (props.busy || !reasonGiven.value) return
  sent = true
  emit('revoke', reason.value.trim())
}
watch(
  () => props.busy,
  (busy) => {
    if (busy || !sent) return
    sent = false
    if (!props.error) closeRevoke()
  },
)
// Another entry is another person to revoke, and a page that no longer allows it takes the form away: nothing half-written stays.
watch(() => props.e.id, closeRevoke)
watch(
  () => props.canRevoke,
  (can) => {
    if (!can) closeRevoke()
  },
)
</script>

<template>
  <div class="hist-detail" :class="{ stacked }">
    <dl v-if="hasRows" class="hist-change">
      <template v-if="was !== null">
        <dt>Was</dt>
        <dd v-if="diff" class="hist-was">
          <template v-for="(r, i) in wasRuns" :key="i"
            ><template v-if="i">{{ ' ' }}</template
            ><del v-if="r.changed"
              ><HistoryMark v-if="r.parts" :parts="r.parts" /><template v-else>{{ r.text }}</template></del
            ><HistoryMark v-else-if="r.parts" :parts="r.parts" /><template v-else>{{ r.text }}</template></template
          >
        </dd>
        <dd v-else class="hist-was hist-gone"><HistoryMark :text="was" :q="q" /></dd>
      </template>
      <template v-if="now !== null || gone">
        <dt>Now</dt>
        <dd v-if="diff">
          <template v-for="(r, i) in nowRuns" :key="i"
            ><template v-if="i">{{ ' ' }}</template
            ><ins v-if="r.changed"
              ><HistoryMark v-if="r.parts" :parts="r.parts" /><template v-else>{{ r.text }}</template></ins
            ><HistoryMark v-else-if="r.parts" :parts="r.parts" /><template v-else>{{ r.text }}</template></template
          >
        </dd>
        <dd v-else-if="gone" class="hist-nothing">removed</dd>
        <dd v-else><HistoryMark :text="now" :q="q" /></dd>
      </template>
      <template v-if="cause">
        <dt>Cause</dt>
        <dd><HistoryMark :text="cause" :q="q" /></dd>
      </template>
      <template v-if="note">
        <dt>Note</dt>
        <dd class="hist-note"><HistoryMark :text="note" :q="q" /></dd>
      </template>
      <template v-if="sees">
        <dt>See</dt>
        <dd class="hist-see">
          <a v-if="strikesId !== null" :href="`#entry-${strikesId}`" @click.prevent="emit('jump', strikesId)">Entry {{ strikesId }}, which this one strikes</a>
          <a v-if="struckById !== null" :href="`#entry-${struckById}`" @click.prevent="emit('jump', struckById)"
            >Entry {{ struckById }}, which strikes this one</a
          >
          <span v-if="strikesUnknown">Strikes an earlier entry</span>
        </dd>
      </template>
    </dl>

    <details class="hist-full">
      <summary>Full record</summary>
      <pre class="hist-snap">{{ record }}</pre>
    </details>

    <div v-if="hasActions" class="hist-actions">
      <button v-if="canRevert" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="emit('revert')">Revert</button>
      <button v-if="canRevoke" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="revoking = true">Revoke {{ e.actor.username }}</button>
      <button v-if="canReinstate" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="emit('reinstate')">{{ reinstateLabel }}</button>
      <p v-if="error" class="hist-action-error" role="alert">{{ error }}</p>
    </div>

    <form v-if="revoking && canRevoke" class="hist-revoke" @submit.prevent="sendRevoke">
      <label :for="reasonId">Reason (required)</label>
      <input :id="reasonId" v-model="reason" class="field-forge" maxlength="200" required />
      <button type="submit" class="btn-ghost btn-sm" :disabled="busy || !reasonGiven">Confirm revoke</button>
      <button type="button" class="btn-ghost btn-sm" @click="closeRevoke">Cancel</button>
    </form>
  </div>
</template>

<style scoped>
/* The wording: a grid of small labels and the text they name. The variables (--ledger-*) come from the page's .ledger-book. */
.hist-change {
  display: grid;
  grid-template-columns: 3.4rem minmax(0, 1fr);
  column-gap: 1rem;
  row-gap: 0.4rem;
  margin: 0;
  max-width: 44rem;
}
.hist-change dt {
  padding-top: 0.22rem;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ledger-quiet);
}
.hist-change dd {
  margin: 0;
  font-family: var(--ledger-slab);
  font-size: var(--text-base);
  line-height: 1.5;
  color: var(--color-bone);
  overflow-wrap: anywhere;
}
/* The old wording stays readable; only the words that went are struck, in the margin rule's red. */
.hist-change dd.hist-was {
  color: var(--color-smoke);
}
.hist-was del,
.hist-was.hist-gone {
  text-decoration: line-through;
  text-decoration-color: var(--ledger-strike);
  text-decoration-thickness: 1px;
}
.hist-was del {
  color: var(--color-faint);
}
/* The words that came in: underlined in gold, the colour of record. */
.hist-change ins {
  text-decoration: underline;
  text-decoration-color: var(--color-gold);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
}
.hist-change dd.hist-nothing {
  font-style: italic;
  color: var(--color-smoke);
}
.hist-change dd.hist-note {
  font-style: italic;
  color: var(--color-pewter);
}
.hist-see {
  display: grid;
  gap: 0.2rem;
}
.hist-see a {
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  color: var(--color-bone);
  text-decoration: underline;
  text-decoration-color: var(--ledger-gold-line);
  text-underline-offset: 3px;
  transition: color var(--dur-state) var(--ease-forge);
}
.hist-see span {
  color: var(--color-smoke);
}
@media (hover: hover) and (pointer: fine) {
  .hist-see a:hover {
    color: var(--color-gold);
  }
}

/* The raw record, for whoever needs the whole of it. */
.hist-full {
  margin-top: 0.7rem;
  max-width: 44rem;
}
.hist-full summary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: fit-content;
  min-height: var(--tap);
  list-style: none;
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ledger-quiet);
  transition: color var(--dur-state) var(--ease-forge);
}
.hist-full summary::-webkit-details-marker {
  display: none;
}
.hist-full summary::before {
  content: '';
  width: 0.4rem;
  height: 0.4rem;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
}
.hist-full[open] summary::before {
  transform: rotate(45deg);
}
@media (hover: hover) and (pointer: fine) {
  .hist-full summary:hover {
    color: var(--color-bone);
  }
}
.hist-snap {
  margin: 0;
  padding: 0.6rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  line-height: 1.5;
  color: var(--color-pewter);
  background: color-mix(in srgb, var(--color-obsidian) 60%, transparent);
  border-radius: var(--radius-md);
  max-height: 20rem;
  overflow: auto;
}

.hist-actions,
.hist-revoke {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.hist-actions {
  margin-top: 0.9rem;
}
.hist-action-error {
  flex: 1 1 12rem;
  min-width: 0;
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.4;
  color: var(--color-vacant);
  overflow-wrap: anywhere;
}
.hist-revoke {
  max-width: 44rem;
  margin-top: 0.7rem;
}
.hist-revoke label {
  font-size: var(--text-sm);
  color: var(--color-pewter);
}
.hist-revoke input {
  flex: 1;
  min-width: 12rem;
}

/* In the sheet: the label sits over its text, and the actions fill the width, at the thumb. */
.hist-detail.stacked .hist-change {
  grid-template-columns: minmax(0, 1fr);
  row-gap: 0.1rem;
}
.hist-detail.stacked .hist-change dt {
  padding-top: 0.7rem;
}
.hist-detail.stacked .hist-actions,
.hist-detail.stacked .hist-revoke {
  display: grid;
}
.hist-detail.stacked .hist-actions {
  margin-top: 1.2rem;
}
.hist-detail.stacked .hist-actions > button,
.hist-detail.stacked .hist-revoke > button {
  justify-content: center;
}
</style>
