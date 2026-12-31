<script setup>
import '@fontsource/zilla-slab/latin-400.css'
import '@fontsource/zilla-slab/latin-400-italic.css'
import '@fontsource/zilla-slab/latin-600.css'
import '../components/ledger/ledger.css'
import { ref, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useAuth } from '../stores/auth'
import { usePerkCorrections } from '../stores/perkCorrections'
import * as api from '../lib/perksApi'
import { useMediaQuery } from '../lib/useMediaQuery'
import { FILTERS, KIND, clock, dayKey, dayLong, dayShort, entryParts, pairStrikes } from '../lib/history/ledger'
import StatePanel from '../components/StatePanel.vue'
import ForgeSheet from '../components/ForgeSheet.vue'
import HistoryRegister from '../components/history/HistoryRegister.vue'
import HistoryEntryDetail from '../components/history/HistoryEntryDetail.vue'
import HistoryStanding from '../components/history/HistoryStanding.vue'

// Version History: every perk correction, soft-deleted build and privilege change, newest first, as a ledger. The server decides
// who sees it, filters, searches and pages; this page only hides what the caller can't use, and holds what is open and what
// a link just found. The register, an open entry and the revoked list are components of their own (components/history); the
// look they share is components/ledger/ledger.css.
const auth = useAuth()
const corrections = usePerkCorrections()
const subject = ref(null)
const q = ref('')
// The query of the last answer that was applied: what the register and the open entry mark. It trails `q`, the box.
const markQ = ref('')
const events = ref([])
const next = ref(null)
const revocations = ref([])
const error = ref('')
const failed = ref(false) // the last load was refused or failed
const loading = ref(false)
const settled = ref(false) // a first load has come back, whatever it said
const lastWritten = ref(null)
const openId = ref(null)
const busy = ref(false)
const actionError = ref(null) // { where: 'entry' | 'standing', id, text }: a refused Revert, Revoke or Reinstate
const flashId = ref(null)

let seq = 0
let debounce
let flashTimer
let gone = false

// What the list on screen was asked with (the filter and the search of the last answer that was applied): "Older entries"
// continues that list, whatever tab has been pressed or letters typed since.
let applied = { subject: null, q: '' }

// A load that failed with nothing to show: the error stands in for the ledger.
const blank = computed(() => failed.value && !events.value.length)
// The placeholder shows until the first load has settled, and again while a blank page tries again; otherwise a load keeps
// what is on screen.
const skeleton = computed(() => !settled.value || (blank.value && loading.value))

async function load(more = false) {
  error.value = ''
  if (!auth.token) {
    settled.value = true
    return
  }
  const mine = ++seq
  loading.value = true
  // What this request asked for, so what it answers is read against that and not against what has been typed since.
  const asked = more ? { ...applied, before: next.value } : { subject: subject.value, q: q.value.trim(), before: null }
  try {
    const answer = await api.getHistory(asked, auth.token)
    if (mine !== seq) return
    events.value = more ? [...events.value, ...answer.events] : answer.events
    next.value = answer.next
    revocations.value = answer.revocations
    markQ.value = asked.q
    applied = { subject: asked.subject, q: asked.q }
    failed.value = false
    // The newest entry of the ledger, said once: from the first load that was not narrowed and found one.
    if (!more && !lastWritten.value && !asked.subject && !asked.q && answer.events.length) lastWritten.value = answer.events[0].createdAt
    // An entry the new list no longer holds cannot stay open (a sheet would be left showing it).
    if (openId.value !== null && !events.value.some((e) => e.id === openId.value)) openId.value = null
  } catch (err) {
    if (mine !== seq) return
    failed.value = true
    error.value = err.status === 403 ? 'Version History is restricted to the forge and Legion leadership.' : err.message
  } finally {
    if (mine === seq) {
      loading.value = false
      settled.value = true
    }
  }
}
onMounted(() => load())
onBeforeUnmount(() => {
  gone = true
  clearTimeout(debounce)
  clearTimeout(flashTimer)
})
watch(subject, () => load())
watch(q, () => {
  clearTimeout(debounce)
  debounce = setTimeout(() => load(), 300)
})
watch(
  () => auth.member?.id,
  () => load(),
)

const pairs = computed(() => pairStrikes(events.value))
const byId = computed(() => new Map(events.value.map((e) => [e.id, e])))
const written = computed(() => (lastWritten.value ? `${dayLong(dayKey(lastWritten.value))}, ${clock(lastWritten.value)}` : ''))
// A failed load with nothing to show is not an empty ledger: the error says so, and "No entries" would be a second, wrong, answer.
const showRegister = computed(() => !blank.value || loading.value)
const filtered = computed(() => subject.value !== null || markQ.value !== '')

// ---- Who may do what (the server's word is final; this only hides what the caller cannot use) ----
const revoker = computed(() => !!corrections.privileges?.revoker)
// The server's idea of who the caller is wins; the stored member is a fallback.
const me = computed(() => corrections.privileges?.id ?? auth.member?.id)
const canRevert = (e) => e.subject === 'perk_correction' && e.action === 'created' && !pairs.value.struckBy.has(e.id)
const canRevoke = (e) => revoker.value && e.actor.id !== me.value && e.actor.id !== '0'
const canReinstate = (e) => revoker.value && e.subject === 'privilege' && e.action === 'revoked' && revocations.value.some((r) => r.id === e.snapshot?.id)

// ---- Actions ----
// An action closes the entry it was asked from and reloads when the server takes it. When it refuses, the message goes to the
// entry or the standing row it was asked from, which stays as it is. The message is set before `busy` falls, in the same step,
// so an open entry that closes its revoke form when `busy` falls sees the refusal with it.
async function run(where, id, fn) {
  if (busy.value) return
  busy.value = true
  actionError.value = null
  try {
    await fn()
    // Only the entry that was acted on: the reader may have opened another while the server thought.
    if (where === 'entry' && openId.value === id) {
      openId.value = null
      await keepFocus(id)
    }
    await load()
  } catch (err) {
    const text = err.message || 'That did not go through.'
    // An entry that has been closed since cannot say it: the page does, so a refusal is never lost.
    if (where === 'entry' && openId.value !== id) error.value = text
    else actionError.value = { where, id, text }
  } finally {
    busy.value = false
  }
}
// The buttons of an entry go with it when it closes, and the keyboard with them: it is handed to the entry's row. Not when the
// reader has put it somewhere else since, nor on a phone, where the sheet is still sliding away and hands it back itself.
async function keepFocus(id) {
  await nextTick()
  if (gone || (document.activeElement && document.activeElement !== document.body)) return
  document.querySelector(`#entry-${id} .hist-line`)?.focus({ preventScroll: true })
}
const revert = (e) => run('entry', e.id, () => corrections.revert(Number(e.subjectId), null, auth.token))
const revoke = (e, reason) => run('entry', e.id, () => api.revokePrivileges(e.actor.id, { reason, username: e.actor.username }, auth.token))
const lift = (where, id, revocation) => run(where, id, () => api.reinstatePrivileges(revocation.discordId, null, auth.token))
const reinstateEntry = (e) => {
  const revocation = revocations.value.find((r) => r.id === e.snapshot?.id)
  if (revocation) return lift('entry', e.id, revocation)
}
const standingError = computed(() => (actionError.value?.where === 'standing' ? actionError.value : null))

function toggle(id) {
  actionError.value = null
  openId.value = openId.value === id ? null : id
}

// ---- A phone's open entry is a sheet ----
const phone = useMediaQuery('(max-width: 600px)')
const sheetOpen = computed({
  get: () => phone.value && openId.value !== null,
  set: (open) => {
    if (!open) openId.value = null
  },
})
const openEntry = computed(() => (openId.value === null ? null : (byId.value.get(openId.value) ?? null)))
// The sheet keeps its own copy of the entry it showed, so it does not empty while it slides out (openId is null by then).
const sheetEntry = ref(null)
watch(
  [openEntry, phone],
  ([entry, onPhone]) => {
    if (entry && onPhone) sheetEntry.value = entry
  },
  { immediate: true },
)
const sheetParts = computed(() => (sheetEntry.value ? entryParts(sheetEntry.value) : null))

// What the open entry is given, in the register's row (a wide screen) and in the sheet (a phone) alike.
function detailProps(e) {
  const strikesId = pairs.value.strikes.get(e.id) ?? null
  const failure = actionError.value
  return {
    e,
    partner: strikesId === null ? null : (byId.value.get(strikesId) ?? null),
    strikesId,
    struckById: pairs.value.struckBy.get(e.id) ?? null,
    q: markQ.value,
    canRevert: canRevert(e),
    canRevoke: canRevoke(e),
    canReinstate: canReinstate(e),
    busy: busy.value,
    error: failure?.where === 'entry' && failure.id === e.id ? failure.text : '',
  }
}

// ---- A link to another entry ----
// The sheet (the page's own, ForgeSheet) is gone from the screen a little after it is told to close: its slide-out, and the
// timer it keeps in case the slide never ends (ForgeSheet's SLIDE_MS + SAFETY_MS), are both over by then.
const SHEET_GONE_MS = 340
const FLASH_MS = 1400
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Closes what is open, brings the row a link pointed at to the middle of the screen, focuses it and rings it. A row that is no longer
// on the page (the list was reloaded between the render and the press) is not looked for anywhere else: nothing happens.
async function jump(id) {
  if (!document.getElementById(`entry-${id}`)) return
  const fromSheet = sheetOpen.value
  openId.value = null
  if (fromSheet) await pause(SHEET_GONE_MS)
  await nextTick()
  const row = document.getElementById(`entry-${id}`)
  if (!row || gone) return
  const reduced = reducedMotion()
  row.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  row.querySelector('.hist-line')?.focus({ preventScroll: true })
  // Off for a tick, so a row that is rung again starts its ring over.
  clearTimeout(flashTimer)
  flashId.value = null
  await nextTick()
  if (gone) return
  flashId.value = id
  // The ring ends the register's own way (its animation); under reduced motion it has none, so the page ends it.
  if (reduced) flashTimer = setTimeout(() => (flashId.value = null), FLASH_MS)
}
function endFlash() {
  clearTimeout(flashTimer)
  flashId.value = null
}
</script>

<template>
  <section class="hist ledger-scope">
    <div class="ledger-book">
      <header class="ledger-mast hist-mast">
        <p class="eyebrow">The Forge</p>
        <h1 class="hist-title">Version History</h1>
        <p class="page-lede">Every perk correction, deleted build and privilege change. Nothing here is ever removed.</p>
        <p v-if="written" class="hist-colophon">Last written {{ written }}</p>
      </header>

      <StatePanel v-if="!auth.signedIn" kind="gate" class="hist-empty" body="Sign in with Discord to view the history.">
        <button type="button" class="btn-ember btn-md" @click="auth.signIn()">Sign in with Discord</button>
      </StatePanel>
      <template v-else>
        <div class="ledger-band hist-tools">
          <div class="ledger-tabs">
            <button
              v-for="f in FILTERS"
              :key="f.label"
              type="button"
              class="hist-filter ledger-tab"
              :class="{ on: subject === f.key }"
              :aria-pressed="subject === f.key"
              @click="subject = f.key"
            >
              {{ f.label }}
            </button>
          </div>
          <input
            v-model="q"
            type="search"
            class="hist-search field-forge"
            maxlength="80"
            placeholder="Weapon, class, perk or build…"
            aria-label="Search history"
          />
        </div>

        <StatePanel v-if="error" kind="error" class="hist-error" :body="error" />

        <HistoryRegister
          v-if="showRegister"
          :events="events"
          :pairs="pairs"
          :q="markQ"
          :open-id="openId"
          :phone="phone"
          :skeleton="skeleton"
          :flash-id="flashId"
          @toggle="toggle"
          @jump="jump"
          @flashed="endFlash"
        >
          <template #detail="{ e }">
            <HistoryEntryDetail
              :key="e.id"
              v-bind="detailProps(e)"
              @jump="jump"
              @revert="revert(e)"
              @revoke="(reason) => revoke(e, reason)"
              @reinstate="reinstateEntry(e)"
            />
          </template>
        </HistoryRegister>

        <StatePanel
          v-if="!skeleton && !events.length && !error && !loading"
          kind="empty"
          class="hist-empty"
          :body="filtered ? 'No entry matches. Clear the search or the filter to see the whole ledger.' : 'Nothing yet.'"
        />

        <p v-if="next" class="ledger-pane hist-turn">
          <span>Entries before {{ next }} are on the next page.</span>
          <button type="button" class="hist-more btn-ghost btn-sm" :disabled="loading" @click="load(true)">Older entries</button>
        </p>

        <HistoryStanding
          v-if="revoker && revocations.length"
          :revocations="revocations"
          :events="events"
          :busy="busy"
          :error="standingError"
          @jump="jump"
          @reinstate="(r) => lift('standing', r.id, r)"
        />
      </template>
    </div>

    <ForgeSheet v-model="sheetOpen" :label="sheetEntry ? `Entry ${sheetEntry.id}` : 'Entry'">
      <article v-if="phone && sheetEntry" class="hist-sheetcard">
        <p class="hist-sheet-meta">
          <span>Entry {{ sheetEntry.id }}</span>
          <span>{{ dayShort(dayKey(sheetEntry.createdAt)) }}, {{ clock(sheetEntry.createdAt) }}</span>
          <span class="hist-sheet-kind" :data-subject="sheetEntry.subject">{{ KIND[sheetEntry.subject] }}</span>
        </p>
        <h2 class="hist-sheet-title">
          <b>{{ sheetParts.what }}</b> {{ sheetParts.did }}
        </h2>
        <p class="hist-sheet-sub">
          <span v-if="sheetParts.rest">{{ sheetParts.rest }}</span>
          <span class="hist-sheet-hand">by {{ sheetEntry.actor.username }}</span>
        </p>
        <HistoryEntryDetail
          :key="sheetEntry.id"
          v-bind="detailProps(sheetEntry)"
          stacked
          @jump="jump"
          @revert="revert(sheetEntry)"
          @revoke="(reason) => revoke(sheetEntry, reason)"
          @reinstate="reinstateEntry(sheetEntry)"
        />
        <button type="button" class="btn-ghost btn-sm hist-sheet-close" @click="sheetOpen = false">Close</button>
      </article>
    </ForgeSheet>
  </section>
</template>

<style scoped>
/* The page's own: how wide the book is, the title page's writing, how the search shares the tabs' band, and the sheet's card.
   The frame, the tabs, the panes and their variables are ledger.css's; the register's, the open entry's and the revoked list's
   writing is each component's. */
.hist {
  max-width: 60rem;
  margin: 0 auto;
  padding: 2rem 1rem 4rem;
}
.hist-title {
  margin: 0.4rem 0 0.6rem;
  font-family: var(--font-display);
  text-transform: uppercase;
  font-weight: 700;
  font-size: var(--text-display);
  letter-spacing: 0.02em;
  line-height: 1.05;
  color: var(--color-bone);
}
.hist-colophon {
  margin: 1rem 0 0;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-smoke);
}

/* The search shares the band the tabs stand on: it takes what room they leave, at the right. */
.hist-search {
  flex: 0 1 18rem;
  min-width: 10rem;
  margin: 0 0 0.45rem auto;
}

/* A panel under the title page (a refusal, nothing to show, the sign-in prompt) sits clear of what is above it. */
.hist-error,
.hist-empty {
  margin-top: 0.7rem;
}

/* The foot of the register: what the next page holds and the button for it. */
.hist-turn {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.8rem;
  margin: 0;
  padding: 0.9rem 0.9rem 0.9rem var(--ledger-edge);
  font-family: var(--ledger-slab);
  font-style: italic;
  color: var(--color-smoke);
  border-top: 3px double var(--color-ash-2);
}
.hist-turn .btn-sm {
  font-style: normal;
}

/* The phone's sheet: a card of the entry's own title over its detail. */
.hist-sheet-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.9rem;
  margin: 0;
  font-family: var(--font-mono);
  font-size: max(var(--text-xs), var(--text-floor));
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-smoke);
}
.hist-sheet-kind {
  margin-left: auto;
  letter-spacing: 0.1em;
}
.hist-sheet-kind[data-subject='perk_correction'] {
  color: var(--color-gold);
}
.hist-sheet-kind[data-subject='build'] {
  color: var(--color-drake);
}
.hist-sheet-kind[data-subject='privilege'] {
  color: var(--color-ember);
}
.hist-sheet-title {
  margin: 0.6rem 0 0.15rem;
  font-family: var(--ledger-slab);
  font-size: var(--text-lg);
  font-weight: 400;
  line-height: 1.25;
  color: var(--color-pewter);
  overflow-wrap: anywhere;
}
.hist-sheet-title b {
  font-weight: 600;
  color: var(--color-bone);
}
.hist-sheet-sub {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.8rem;
  margin: 0 0 0.6rem;
  padding-bottom: 0.8rem;
  font-family: var(--ledger-slab);
  color: var(--color-smoke);
  border-bottom: 3px double var(--color-ash-2);
  overflow-wrap: anywhere;
}
.hist-sheet-hand {
  font-style: italic;
}
.hist-sheet-close {
  width: 100%;
  margin-top: 0.5rem;
}

@media (max-width: 600px) {
  .hist {
    padding-inline: 0.6rem;
  }
  /* The search goes above the tabs, at the full width; the tabs keep standing on the rule (ledger.css). */
  .hist-search {
    order: -1;
    flex: 1 0 100%;
    margin: 0 0 0.7rem;
  }
  .hist-turn {
    padding-right: 0.7rem;
  }
}
</style>
