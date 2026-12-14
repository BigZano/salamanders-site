// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

let auth
vi.mock('../stores/auth', () => ({ useAuth: () => auth }))
vi.mock('./rosterApi', async () => (await import('../test-utils/rosterKit')).rosterApiModule)
import { api, legion, minutesPass, PUBLIC, ROSTER, signedOut } from '../test-utils/rosterKit'
import { useRoster } from '../stores/roster'
import { useRosterPublic } from '../stores/rosterPublic'
import { useCompanyRoster } from './useCompanyRoster'

const UNAVAILABLE = 'The live roster is unavailable. Showing the public view.'
// the requests, as the fake API records them
const member = { what: 'roster', token: 'tok' }
const pub = { what: 'public', token: null }
const sick = { what: 'infirmary', token: 'tok' }

const hosts = []
function host({ infirmaryOpen = ref(false) } = {}) {
  let roster
  const w = mount({ setup() { roster = useCompanyRoster({ infirmaryOpen }); return () => null } })
  hosts.push(w)
  return { w, roster, infirmaryOpen }
}

beforeEach(() => {
  setActivePinia(createPinia())
  api.reset()
  auth = legion()
})
afterEach(() => {
  hosts.splice(0).forEach((w) => w.unmount())
  vi.useRealTimers()
})

describe('useCompanyRoster: who sees what', () => {
  it('a signed-out visitor gets the public view, and the member roster is never requested', async () => {
    auth = signedOut()
    const { roster } = host()
    expect(roster.mode.value).toBe('none')
    expect(roster.loading.value).toBe(true) // nothing decided before start
    roster.start()
    await flushPromises()
    expect(roster.mode.value).toBe('public')
    expect(roster.loading.value).toBe(false)
    expect(api.requests).toEqual([pub])
    expect(roster.view.value.branches[0].shape[0]).toMatchObject({ label: 'Sergeant', count: 4 })
    expect(roster.updated.value).toBe('')
    expect(roster.stale.value).toBe(false)
  })

  it('a Legion member gets the full roster and never asks for the public one', async () => {
    const { roster } = host()
    roster.start()
    await flushPromises()
    expect(roster.mode.value).toBe('full')
    expect(roster.loading.value).toBe(false)
    expect(roster.view.value.summary.total).toBe(1)
    expect(roster.view.value.branches[0].ladder).toBeDefined()
    expect(api.requests).toEqual([member])
    // the reader's own locale and clock: hours and minutes, no seconds (":" or "." between them, by locale)
    const fetched = new Date(ROSTER.fetchedAt)
    expect(roster.updated.value).toBe(fetched.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
    expect(roster.updated.value).not.toBe(fetched.toLocaleTimeString())
    expect(roster.updated.value).toMatch(/\d/)
    expect(roster.note.value).toBe('')
  })

  it('reports the snapshot as out of date', async () => {
    api.on('roster').answer({ ...ROSTER, stale: true })
    const { roster } = host()
    roster.start()
    await flushPromises()
    expect(roster.stale.value).toBe(true)
  })

  it('a signed-in account without the Legion role (403) gets the public view and is not asked again', async () => {
    vi.useFakeTimers()
    api.on('roster').refuse(403, 'The roster is open to the XVIIIth Legion.')
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('public')
    expect(roster.note.value).toBe('')
    await minutesPass(3)
    expect(api.requests).toEqual([member, pub])
  })

  it('when the server is down on the first load, shows the public view with a note, and keeps trying', async () => {
    vi.useFakeTimers()
    api.next('roster').fail()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('public')
    expect(roster.note.value).toBe(UNAVAILABLE)
    await minutesPass(1) // the next poll succeeds
    expect(roster.mode.value).toBe('full')
    expect(roster.note.value).toBe('')
    expect(api.requests).toEqual([member, pub, member]) // the public roster fetched once, not per poll
  })

  it('keeps the note up while it retries, so the page does not shift by a line every minute', async () => {
    vi.useFakeTimers()
    api.next('roster').fail()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.note.value).toBe(UNAVAILABLE)
    let answer = api.next('roster').hold()
    await minutesPass(1) // the retry is out, and has not come back
    expect(api.requests).toEqual([member, pub, member])
    expect(roster.note.value).toBe(UNAVAILABLE)
    answer.fail('still down')
    await minutesPass(0)
    expect(roster.note.value).toBe(UNAVAILABLE)
    answer = api.next('roster').hold()
    await minutesPass(1)
    expect(roster.note.value).toBe(UNAVAILABLE)
    answer.release(ROSTER) // back: the full view, and the note goes with the answer
    await minutesPass(0)
    expect(roster.mode.value).toBe('full')
    expect(roster.note.value).toBe('')
  })

  it('on a return visit, with the public roster still in hand, shows no note before it has asked anything', async () => {
    auth = signedOut()
    await useRosterPublic().load() // the store outlives the page: this is the first visit's copy
    const { roster } = host()
    expect(roster.mode.value).toBe('public')
    expect(roster.loading.value).toBe(false) // nothing decided yet, but something to show
    expect(roster.note.value).toBe('')
    roster.start()
    await flushPromises()
    expect(roster.note.value).toBe('')
  })

  it('says nothing about a public view it does not have, when the public roster fails too', async () => {
    vi.useFakeTimers()
    api.on('roster').fail()
    api.on('public').fail()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('none')
    expect(roster.note.value).toBe('')
  })

  it('once the full view is back, a failed refresh keeps it with no note, though the public copy is still held', async () => {
    vi.useFakeTimers()
    api.next('roster').fail()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.note.value).not.toBe('') // down: the public view, with the note
    await minutesPass(1)
    expect(roster.mode.value).toBe('full')
    api.next('roster').fail('down again')
    await minutesPass(1)
    expect(roster.mode.value).toBe('full')
    expect(roster.note.value).toBe('')
  })

  it('drops the note when a retry is refused: there is nothing unavailable about a refusal', async () => {
    vi.useFakeTimers()
    api.next('roster').fail()
    api.next('roster').refuse(403, 'not Legion')
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.note.value).toBe(UNAVAILABLE)
    await minutesPass(1)
    expect(roster.mode.value).toBe('public')
    expect(roster.note.value).toBe('')
    await minutesPass(2)
    expect(api.requests).toEqual([member, pub, member]) // the public copy in hand is kept, not fetched again
  })

  it('keeps the full view, with no note, when a refresh fails and a roster is in hand, and takes the next snapshot when the server is back', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    api.on('roster').fail()
    await minutesPass(1)
    expect(roster.mode.value).toBe('full')
    expect(roster.note.value).toBe('')
    expect(roster.stale.value).toBe(false)
    api.on('roster').answer({ ...ROSTER, fetchedAt: '2026-01-01T12:05:00.000Z', stale: true })
    await minutesPass(1)
    expect(api.requests).toEqual([member, member, member]) // a failure does not stop the polling
    expect(roster.stale.value).toBe(true) // the new snapshot is on screen
  })
})

describe('useCompanyRoster: polling', () => {
  it('refreshes the member roster every minute', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(api.requests).toEqual([member])
    await minutesPass(2)
    expect(api.requests).toEqual([member, member, member])
  })

  it('drops to the public view and stops when the token goes bad on a poll', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('full')
    api.on('roster').refuse(401, 'Sign in with Discord.')
    await minutesPass(1)
    expect(roster.mode.value).toBe('public')
    expect(roster.updated.value).toBe('') // the member roster is gone, not just hidden
    expect(roster.view.value.branches[0].shape[0]).toMatchObject({ label: 'Sergeant', count: 4 })
    await minutesPass(3)
    expect(api.requests).toEqual([member, member, pub])
  })

  it('holds the places, not a blank page, while the public view loads after the token goes bad on a poll', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('full')
    const publicAnswer = api.on('public').hold()
    api.on('roster').refuse(401, 'Sign in with Discord.')
    await minutesPass(1)
    expect(roster.mode.value).toBe('none')
    expect(roster.loading.value).toBe(true)
    publicAnswer.release(PUBLIC)
    await minutesPass(0)
    expect(roster.mode.value).toBe('public')
    expect(roster.loading.value).toBe(false)
  })

  it('stops holding the places when the public view fails too, as for a visitor whose first load failed', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    api.on('public').fail()
    api.on('roster').refuse(403, 'The roster is open to the XVIIIth Legion.')
    await minutesPass(1)
    expect(roster.mode.value).toBe('none')
    expect(roster.loading.value).toBe(false)
  })

  it('fetches the Infirmary too while it is open', async () => {
    const infirmaryOpen = ref(true)
    const { roster } = host({ infirmaryOpen })
    roster.start()
    await flushPromises()
    expect(api.requests).toEqual([member, sick])
    const seen = api.requests.length
    infirmaryOpen.value = false
    await roster.loadMember()
    expect(api.requests.slice(seen)).toEqual([member])
  })

  it('stop() ends the polling; so does the host unmounting', async () => {
    vi.useFakeTimers()
    const a = host()
    a.roster.start()
    await minutesPass(0)
    a.roster.stop()
    await minutesPass(3)
    expect(api.requests).toEqual([member])

    const b = host()
    b.roster.start()
    await minutesPass(0)
    expect(api.requests).toEqual([member, member])
    b.w.unmount()
    hosts.splice(hosts.indexOf(b.w), 1) // already gone; afterEach must not unmount it twice
    await minutesPass(3)
    expect(api.requests).toEqual([member, member])
  })
})

describe('useCompanyRoster: signing out, and a public failure', () => {
  it('holds the places on signing out until the public view is in', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.loading.value).toBe(false)
    const publicAnswer = api.on('public').hold()
    auth.token = null
    auth.member = null
    useRoster().reset()
    await minutesPass(0)
    expect(roster.mode.value).toBe('none')
    expect(roster.loading.value).toBe(true)
    publicAnswer.release(PUBLIC)
    await minutesPass(0)
    expect(roster.mode.value).toBe('public')
    expect(roster.loading.value).toBe(false)
  })

  it('holds the places again on a change of member while it decides, even with nothing on screen', async () => {
    vi.useFakeTimers()
    api.on('roster').fail()
    api.on('public').fail()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('none')
    expect(roster.loading.value).toBe(false)
    const answer = api.next('roster').hold()
    auth.member = { id: '200000000000000003', isMember: true }
    await minutesPass(0)
    expect(roster.loading.value).toBe(true)
    answer.fail()
    await minutesPass(0)
    expect(roster.loading.value).toBe(false)
    expect(api.requests).toEqual([member, pub, member, pub])
  })

  it('can be used outside a component without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const roster = useCompanyRoster({ infirmaryOpen: ref(false) })
    expect(roster.mode.value).toBe('none')
    expect(warn.mock.calls).toEqual([])
    warn.mockRestore()
  })

  // The Companies page imports this module lazily, so some test files first load it inside a test. Load it afresh here
  // too, so what the module sets up as it loads (the note's words) is pinned by a test of its own.
  it('says the same from a fresh load of the module', async () => {
    vi.resetModules()
    const fresh = await import('./useCompanyRoster')
    api.next('roster').fail()
    let roster
    hosts.push(mount({ setup() { roster = fresh.useCompanyRoster({ infirmaryOpen: ref(false) }); return () => null } }))
    roster.start()
    await flushPromises()
    expect(roster.mode.value).toBe('public')
    expect(roster.note.value).toBe(UNAVAILABLE)
  })

  it('does nothing on a change of member before start(), and nothing after stop()', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    auth.member = null
    await minutesPass(1)
    expect(api.requests).toEqual([])
    expect(roster.loading.value).toBe(true)
    roster.start()
    await minutesPass(0)
    roster.stop()
    auth.member = { id: '200000000000000003', isMember: true }
    await minutesPass(2)
    expect(api.requests).toEqual([member])
  })

  it('signing out on the page switches to the public view at once and stops asking for the roster', async () => {
    vi.useFakeTimers()
    const { roster } = host()
    roster.start()
    await minutesPass(0)
    expect(roster.mode.value).toBe('full')
    // what auth.signOut() does: drop the token and member, then reset the roster store
    auth.token = null
    auth.member = null
    useRoster().reset()
    await minutesPass(0)
    expect(roster.mode.value).toBe('public')
    expect(api.requests).toEqual([member, pub])
    await minutesPass(3)
    expect(api.requests).toEqual([member, pub])
  })

  it('shows nothing, and does not throw, when the public roster cannot be had', async () => {
    auth = signedOut()
    api.on('public').fail('The roster is not available yet. Try again.')
    const { roster } = host()
    roster.start()
    await flushPromises()
    expect(roster.mode.value).toBe('none')
    expect(roster.loading.value).toBe(false)
    expect(roster.view.value).toBeNull()
    expect(api.requests).toEqual([pub]) // it asked, and the failure ended the wait
  })
})
