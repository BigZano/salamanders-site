// What the Version History ledger says about its entries: the wording, which entries strike which, the days, and the search marks.
// Pure functions over the events server/src/historyStore.js hands out (toEvent, toRevocation); nothing here touches the page.

export const FILTERS = [
  { key: null, label: 'All' },
  { key: 'perk_correction', label: 'Perks' },
  { key: 'build', label: 'Builds' },
  { key: 'privilege', label: 'Privileges' },
]

export const KIND = { perk_correction: 'Perk', build: 'Build', privilege: 'Privilege' }

// ---- Wording ----

const PERK_DID = new Map([
  ['add', 'added'],
  ['remove', 'removed'],
  ['edit', 'amended'],
])

// Old or seeded rows can have no snapshot, or one with parts missing: say which entry it is rather than print nothing.
const entryName = (e, name) => name || `Entry ${e.id}`
const plainParts = (e) => ({ what: entryName(e), did: e.action, rest: '' })

function perkParts(e, s) {
  return {
    what: entryName(e, s.perkName),
    did: e.action === 'reverted' ? 'correction struck' : (PERK_DID.get(s.op) ?? 'changed'),
    rest: [s.target, s.quality].filter(Boolean).join(', '),
  }
}

function buildParts(e, s) {
  const author = s.author?.username
  // Who someone is, is their id: a name can change, and two people can share one. Old records without ids go by the name.
  const ids = s.author?.id != null && e.actor.id != null
  const own = ids ? String(s.author.id) === String(e.actor.id) : author === e.actor.username
  const rest = !author ? '' : own ? 'their own build' : `build by ${author}`
  return { what: entryName(e, s.title), did: 'deleted', rest }
}

/** An entry in three pieces: the thing it is about, what was done to it, and where or why. */
export function entryParts(e) {
  const s = e.snapshot
  if (!s) return plainParts(e)
  if (e.subject === 'perk_correction') return perkParts(e, s)
  if (e.subject === 'build') return buildParts(e, s)
  if (e.subject === 'privilege' && e.action === 'revoked') {
    return { what: entryName(e, s.username), did: 'lost forge privileges', rest: s.reason || '' }
  }
  if (e.subject === 'privilege' && e.action === 'reinstated') {
    return { what: entryName(e, s.username), did: 'given back forge privileges', rest: '' }
  }
  return plainParts(e)
}

const noChange = () => ({ was: null, now: null, gone: false })

/**
 * The wording a perk entry changed, for the open entry. A strike takes its own wording as the one that was and the wording before the
 * correction it struck (the partner, if the page has it) as the one that is now. Anything but a perk correction has none.
 */
export function entryChange(e, partner = null) {
  const s = e.snapshot
  if (e.subject !== 'perk_correction' || !s) return noChange()
  if (e.action === 'reverted') {
    return { was: s.description ?? null, now: partner?.snapshot?.before?.description ?? null, gone: false }
  }
  return { was: s.before?.description ?? null, now: s.description ?? null, gone: s.op === 'remove' }
}

// ---- Strikes ----

/** Which reverted entries struck which created ones: strikes maps the revert's id to the created id, struckBy the other way. */
export function pairStrikes(events) {
  const perks = events.filter((e) => e.subject === 'perk_correction')
  const created = new Map(perks.filter((e) => e.action === 'created').map((e) => [e.subjectId, e.id]))
  const strikes = new Map()
  const struckBy = new Map()
  for (const e of perks) {
    const partner = e.action === 'reverted' ? created.get(e.subjectId) : undefined
    if (partner === undefined) continue
    strikes.set(e.id, partner)
    struckBy.set(partner, e.id)
  }
  return { strikes, struckBy }
}

/** The id of the entry that recorded this revocation being made, or null if the list does not have it. */
export function revocationEntryId(revocation, events) {
  const entry = events.find((e) => e.subject === 'privilege' && e.action === 'revoked' && e.snapshot?.id === revocation.id)
  return entry ? entry.id : null
}

// ---- Days ----

const two = (n) => String(n).padStart(2, '0')

/** The viewer's local day, as YYYY-MM-DD. */
export function dayKey(iso) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** The viewer's local time of day, 24 hour. */
export function clock(iso) {
  const d = new Date(iso)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}

const onDay = (day, options) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', options)

export const dayLong = (day) => onDay(day, { day: 'numeric', month: 'long', year: 'numeric' })
export const dayShort = (day) => onDay(day, { day: 'numeric', month: 'short', year: 'numeric' })
export const weekday = (day) => onDay(day, { weekday: 'long' })

/** 'today' or 'yesterday' for those two days, else ''. */
export function near(day, now = new Date()) {
  const before = new Date(now)
  before.setDate(before.getDate() - 1)
  if (day === dayKey(now)) return 'today'
  return day === dayKey(before) ? 'yesterday' : ''
}

/** Runs of neighbouring entries on the same local day, in the order given. */
export function groupByDay(events) {
  const groups = []
  for (const e of events) {
    const day = dayKey(e.createdAt)
    if (groups.at(-1)?.day !== day) groups.push({ day, events: [] })
    groups.at(-1).events.push(e)
  }
  return groups
}

/** Which entries a run covers, from the first one listed to the last. */
export function runLine(events) {
  if (!events.length) return 'No entries'
  if (events.length === 1) return `Entry ${events[0].id}`
  return `Entries ${events[0].id} to ${events.at(-1).id}`
}

// ---- Search marks ----

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The text cut into pieces, the ones matching the query (a plain match, any case) flagged as hits. */
export function markParts(text, q) {
  const s = String(text ?? '')
  const needle = String(q ?? '').trim()
  // Splitting on a capturing group puts the matches at the odd places.
  const pieces = needle ? s.split(new RegExp(`(${escapeRegExp(needle)})`, 'i')) : [s]
  return pieces.map((t, i) => ({ t, hit: i % 2 === 1 })).filter((p) => p.t)
}
