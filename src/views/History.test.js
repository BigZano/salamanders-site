// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { nextTick, reactive, watch } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import History from './History.vue'
import { getHistory, revokePrivileges, reinstatePrivileges } from '../lib/perksApi'
import { useAuth } from '../stores/auth'
import { usePerkCorrections } from '../stores/perkCorrections'

vi.mock('../lib/perksApi', () => ({
  getHistory: vi.fn(),
  revokePrivileges: vi.fn(),
  reinstatePrivileges: vi.fn(),
}))

vi.mock('../stores/auth', () => ({
  useAuth: vi.fn(() => ({
    token: 'tok',
    signedIn: true,
    member: { id: '1', username: 'test' },
  })),
}))

vi.mock('../stores/perkCorrections', () => ({
  usePerkCorrections: vi.fn(() => ({
    privileges: { revoker: true },
    revert: vi.fn(),
  })),
}))

// Events and revocations as server/src/historyStore.js hands them out (toEvent, toRevocation), in local time so no test
// depends on the machine's time zone, with invented names only.
const at = (day, h = 19, min = 42) => new Date(2026, 11, day, h, min).toISOString()
const correction = (id, snapshot, over = {}) => ({
  id,
  subject: 'perk_correction',
  subjectId: String(id),
  action: 'created',
  actor: { id: '9', username: 'tam_hesiod' },
  createdAt: at(16),
  snapshot,
  note: null,
  ...over,
})
const edit = (id, over = {}) =>
  correction(
    id,
    { op: 'edit', perkName: 'Divine Might', target: 'Heavy Bolt Rifle', quality: 'Relic', description: 'the new wording', before: { name: 'Divine Might', description: 'the old wording' } },
    over,
  )
// A revert of correction `of`: it shares that correction's subjectId, and is newer than it.
const strike = (id, of, over = {}) => edit(id, { action: 'reverted', subjectId: String(of), ...over })
const revoked = (id, revocationId, over = {}) =>
  correction(id, { id: revocationId, username: 'quill_and_cog', reason: 'Three corrections against the patch notes.' }, { subject: 'privilege', action: 'revoked', actor: { id: '1', username: 'forgewright_oss' }, ...over })
const revocation = (id, over = {}) => ({
  id,
  discordId: '77',
  username: 'quill_and_cog',
  revokedBy: { id: '1', username: 'forgewright_oss' },
  reason: 'Three corrections against the patch notes.',
  createdAt: at(16),
  liftedBy: null,
  liftedAt: null,
  ...over,
})
const page = (events, over = {}) => ({ events, revocations: [], next: null, ...over })
const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// jsdom has no media queries, no modal <dialog> and no scrollIntoView: the pieces of the browser the page leans on are stood in
// for here, and each test says what it needs.
const wrappers = []
let phone
let reduced
let listeners
let scrollIntoView
let warn
let error

beforeEach(() => {
  setActivePinia(createPinia())
  phone = false
  reduced = false
  listeners = new Set()
  warn = vi.spyOn(console, 'warn')
  error = vi.spyOn(console, 'error')
  window.matchMedia = vi.fn((query) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : query.includes('max-width') && phone,
    addEventListener: (type, fn) => listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
  }))
  HTMLDialogElement.prototype.showModal = vi.fn(function () {
    this.setAttribute('open', '')
  })
  HTMLDialogElement.prototype.close = vi.fn(function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  })
  scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  getHistory.mockReset()
  revokePrivileges.mockReset()
  reinstatePrivileges.mockReset()
})

afterEach(() => {
  for (const w of wrappers.splice(0)) w.unmount()
  vi.useRealTimers()
  // Pristine output: Vue's warnings go to console.warn, a handler that threw to console.error.
  expect(warn).not.toHaveBeenCalled()
  expect(error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  delete window.matchMedia
  delete Element.prototype.scrollIntoView
})

// The viewport crosses the phone breakpoint while the page is open.
const resize = (toPhone) => {
  phone = toPhone
  for (const fn of listeners) fn({ matches: toPhone })
}

// Mounts the page in the document (the page looks rows up by id) and lets the first load settle.
async function open(events, { revocations = [], next = null, privileges = { revoker: true }, revert = vi.fn() } = {}) {
  getHistory.mockResolvedValue(page(events, { revocations, next }))
  usePerkCorrections.mockReturnValueOnce({ privileges, revert })
  const w = mount(History, { attachTo: document.body })
  wrappers.push(w)
  await flushPromises()
  return w
}
const lineOf = (w, id) => w.get(`#entry-${id} .hist-line`)
const buttonNamed = (root, name) => root.findAll('button').find((b) => b.text() === name)

describe('History.vue: the page', () => {
  it('drops stale responses: second load wins over first', async () => {
    const first = deferred()
    const second = deferred()
    getHistory.mockImplementationOnce(() => first.promise)
    getHistory.mockImplementationOnce(() => second.promise)
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await nextTick()
    w.vm.subject = 'perk_correction'

    // The second (newer) response lands first, then the first (older) one
    second.resolve(page([edit(2)]))
    await flushPromises()
    first.resolve(page([edit(1)]))
    await flushPromises()

    expect(w.vm.events).toHaveLength(1)
    expect(w.vm.events[0].id).toBe(2)
    expect(w.findAll('.hist-item').map((i) => i.attributes('id'))).toEqual(['entry-2'])
  })

  it('disables Older entries while the next page loads, and puts it after the entries it has', async () => {
    const w = await open([edit(5)], { next: 5 })
    const more = w.get('.hist-turn button.hist-more')
    expect(more.text()).toBe('Older entries')
    expect(more.classes()).toEqual(expect.arrayContaining(['btn-ghost', 'btn-sm']))
    expect(more.attributes('disabled')).toBeUndefined()

    const older = deferred()
    getHistory.mockReturnValueOnce(older.promise)
    await more.trigger('click')
    expect(getHistory).toHaveBeenLastCalledWith({ subject: null, q: '', before: 5 }, 'tok')
    expect(w.vm.loading).toBe(true)
    expect(w.get('button.hist-more').attributes('disabled')).toBeDefined()

    older.resolve(page([edit(4)]))
    await flushPromises()
    expect(w.vm.loading).toBe(false)
    expect(w.findAll('.hist-item').map((i) => i.attributes('id'))).toEqual(['entry-5', 'entry-4'])
    // no more pages, no more button
    expect(w.find('.hist-turn').exists()).toBe(false)
  })

  it('searches after a pause of 300ms, once, for what was typed last', async () => {
    const w = await open([edit(5)])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    getHistory.mockClear()
    const input = w.get('input.hist-search')
    await input.setValue('bo')
    await input.setValue('  bolt  ')
    await vi.advanceTimersByTimeAsync(299)
    expect(getHistory).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(getHistory).toHaveBeenCalledOnce()
    expect(getHistory).toHaveBeenCalledWith({ subject: null, q: 'bolt', before: null }, 'tok')
  })

  it('loads again when the signed-in member changes', async () => {
    const auth = reactive({ token: 'tok', signedIn: true, member: { id: '1', username: 'test' } })
    useAuth.mockReturnValueOnce(auth)
    await open([edit(5)])
    expect(getHistory).toHaveBeenCalledTimes(1)
    auth.member = { id: '2', username: 'other' }
    await flushPromises()
    expect(getHistory).toHaveBeenCalledTimes(2)
  })

  it('does not even ask for the history before there is a token', async () => {
    useAuth.mockReturnValueOnce({ token: null, signedIn: true, member: { id: '1', username: 'test' } })
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await flushPromises()
    expect(getHistory).not.toHaveBeenCalled()
    // there is nothing to wait for: the placeholder does not stay up
    expect(w.vm.skeleton).toBe(false)
  })
})

describe('History.vue: the masthead and the tabs', () => {
  it('opens on a title page inside the book, not the shared page header', async () => {
    const w = await open([])
    const head = w.get('header.hist-mast')
    expect(head.classes()).toContain('ledger-mast')
    expect(head.get('.eyebrow').text()).toBe('The Forge')
    expect(head.get('h1').text()).toBe('Version History')
    expect(head.get('.page-lede').text()).toBe('Every perk correction, deleted build and privilege change. Nothing here is ever removed.')
    expect(w.find('header.page-head').exists()).toBe(false)
    expect(w.element.tagName).toBe('SECTION')
    expect(w.classes()).toEqual(expect.arrayContaining(['hist', 'ledger-scope']))
    expect(w.get('.ledger-book').element.firstElementChild).toBe(head.element)
  })

  it('keeps the phone sheet beside the book, not in it, where the frame would cut it', async () => {
    const w = await open([edit(5)])
    const sheet = w.get('dialog.forge-sheet')
    expect(sheet.element.parentElement).toBe(w.element)
    expect(w.get('.ledger-book').element.contains(sheet.element)).toBe(false)
    expect(w.element.lastElementChild).toBe(sheet.element)
  })

  it('sets the four filters as index tabs and moves the lit one with a click, loading what it names', async () => {
    const w = await open([])
    const tabs = () => w.findAll('.hist-filter')
    expect(tabs().map((t) => t.text())).toEqual(['All', 'Perks', 'Builds', 'Privileges'])
    for (const t of tabs()) expect(t.classes()).toContain('ledger-tab')
    expect(w.get('.ledger-band .ledger-tabs').findAll('.hist-filter')).toHaveLength(4)
    expect(tabs().map((t) => t.attributes('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
    expect(tabs()[0].classes()).toContain('on')

    await tabs()[2].trigger('click')
    expect(tabs().map((t) => t.attributes('aria-pressed'))).toEqual(['false', 'false', 'true', 'false'])
    expect(tabs()[2].classes()).toContain('on')
    expect(tabs()[0].classes()).not.toContain('on')
    expect(getHistory).toHaveBeenLastCalledWith({ subject: 'build', q: '', before: null }, 'tok')
    // a tab carries no count: the server does not send one
    expect(tabs()[2].text()).toBe('Builds')
  })

  it('sets the search box as the shared field, named for a screen reader', async () => {
    const w = await open([])
    const input = w.get('input.hist-search')
    expect(input.classes()).toContain('field-forge')
    expect(input.attributes()).toMatchObject({ type: 'search', maxlength: '80', 'aria-label': 'Search history', placeholder: 'Weapon, class, perk or build…' })
    expect(w.get('.hist-tools').classes()).toContain('ledger-band')
  })

  it('says when the ledger was last written, from the first load, and keeps saying so after a filtered one', async () => {
    const first = deferred()
    getHistory.mockReturnValueOnce(first.promise)
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await nextTick()
    expect(w.find('.hist-colophon').exists()).toBe(false)

    first.resolve(page([edit(7, { createdAt: at(16, 19, 42) }), edit(6, { createdAt: at(12, 8, 5) })]))
    await flushPromises()
    expect(w.get('.hist-colophon').text()).toBe('Last written 16 December 2026, 19:42')

    // a filtered load whose newest entry is older, a search, and a reload: none of them changes it
    getHistory.mockResolvedValueOnce(page([edit(6, { createdAt: at(12, 8, 5) })]))
    await w.findAll('.hist-filter')[1].trigger('click')
    await flushPromises()
    expect(w.findAll('.hist-item')).toHaveLength(1)
    expect(w.get('.hist-colophon').text()).toBe('Last written 16 December 2026, 19:42')
    getHistory.mockResolvedValueOnce(page([edit(9, { createdAt: at(17, 7, 7) })]))
    await w.findAll('.hist-filter')[0].trigger('click')
    await flushPromises()
    expect(w.get('.hist-colophon').text()).toBe('Last written 16 December 2026, 19:42')
  })

  it('leaves the line out when the first load found no entry, or was refused', async () => {
    expect((await open([])).find('.hist-colophon').exists()).toBe(false)
    getHistory.mockReset()
    getHistory.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }))
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await flushPromises()
    expect(w.find('.hist-colophon').exists()).toBe(false)
  })
})

describe('History.vue: the states', () => {
  it('shows the placeholder during the first load only; a second load keeps the entries on screen', async () => {
    const first = deferred()
    getHistory.mockReturnValueOnce(first.promise)
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await nextTick()
    expect(w.vm.skeleton).toBe(true)
    expect(w.get('.hist-sk').attributes('aria-busy')).toBe('true')
    expect(w.find('.hist-item').exists()).toBe(false)

    first.resolve(page([edit(5), edit(4)]))
    await flushPromises()
    expect(w.find('.hist-sk').exists()).toBe(false)
    expect(w.findAll('.hist-item')).toHaveLength(2)

    const second = deferred()
    getHistory.mockReturnValueOnce(second.promise)
    await w.findAll('.hist-filter')[1].trigger('click')
    expect(w.vm.loading).toBe(true)
    expect(w.find('.hist-sk').exists()).toBe(false)
    expect(w.findAll('.hist-item')).toHaveLength(2)
    second.resolve(page([edit(4)]))
    await flushPromises()
    expect(w.findAll('.hist-item')).toHaveLength(1)
  })

  it('says so in a state panel when there is nothing yet', async () => {
    const w = await open([])
    const panel = w.get('.state-panel.is-empty.hist-empty')
    expect(panel.text()).toContain('Nothing yet.')
    expect(panel.text()).not.toContain('No entry matches')
  })

  it('does not say "Nothing yet." while the first load is still in flight', async () => {
    const first = deferred()
    getHistory.mockReturnValueOnce(first.promise)
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    // not even on the first paint, before the load has been asked for
    expect(w.find('.hist-empty').exists()).toBe(false)
    await nextTick()
    expect(w.vm.loading).toBe(true)
    expect(w.find('.hist-empty').exists()).toBe(false)
    expect(w.text()).not.toContain('Nothing yet.')

    first.resolve(page([]))
    await flushPromises()
    expect(w.get('.state-panel.is-empty.hist-empty').text()).toContain('Nothing yet.')
  })

  it('says no entry matches when a filter or a search leaves nothing, and what to do about it', async () => {
    const w = await open([edit(5)])
    const none = 'No entry matches. Clear the search or the filter to see the whole ledger.'
    getHistory.mockResolvedValueOnce(page([]))
    await w.findAll('.hist-filter')[2].trigger('click')
    await flushPromises()
    expect(w.get('.state-panel.is-empty.hist-empty').text()).toContain(none)
    expect(w.text()).not.toContain('Nothing yet.')

    getHistory.mockResolvedValueOnce(page([]))
    await w.findAll('.hist-filter')[0].trigger('click')
    await flushPromises()
    expect(w.get('.hist-empty').text()).toContain('Nothing yet.')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    getHistory.mockResolvedValueOnce(page([]))
    await w.get('input.hist-search').setValue('zzz')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    expect(w.get('.hist-empty').text()).toContain(none)
    // clearing the box does not take the words back before the answer to the clearing is in
    await w.get('input.hist-search').setValue('')
    expect(w.get('.hist-empty').text()).toContain(none)
  })

  it('shows a refusal in an alert state panel, with no ledger under it', async () => {
    getHistory.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }))
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await flushPromises()
    const panel = w.get('.state-panel.is-error.hist-error')
    expect(panel.attributes('role')).toBe('alert')
    expect(panel.text()).toContain('Version History is restricted to the forge and Legion leadership.')
    expect(w.find('.hist-empty').exists()).toBe(false)
    expect(w.find('.hist-reg').exists()).toBe(false)
    expect(w.find('.hist-sk').exists()).toBe(false)
  })

  it('shows any other failure in its own words, and keeps the entries it had', async () => {
    const w = await open([edit(5)])
    getHistory.mockRejectedValueOnce(new Error('The server is away.'))
    await w.findAll('.hist-filter')[1].trigger('click')
    await flushPromises()
    expect(w.get('.hist-error').text()).toContain('The server is away.')
    expect(w.findAll('.hist-item')).toHaveLength(1)
    expect(w.find('.hist-empty').exists()).toBe(false)
  })

  it('offers a Sign in button, not just the instruction, and nothing below it', async () => {
    const signIn = vi.fn()
    useAuth.mockReturnValueOnce({ token: null, signedIn: false, member: null, signIn })
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    expect(w.get('.hist-empty').text()).toContain('Sign in with Discord to view the history.')
    await w.get('.hist-empty button').trigger('click')
    expect(signIn).toHaveBeenCalledOnce()
    expect(w.find('.hist-tools').exists()).toBe(false)
    expect(w.find('.hist-reg').exists()).toBe(false)
    // the title page stays; the history is not asked for
    expect(w.get('h1').text()).toBe('Version History')
    expect(getHistory).not.toHaveBeenCalled()
  })

  it('sets the sign-in prompt as a gate state panel', () => {
    useAuth.mockReturnValueOnce({ token: null, signedIn: false, member: null, signIn: vi.fn() })
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    const panel = w.get('.state-panel.is-gate.hist-empty')
    expect(panel.get('button').classes()).toEqual(expect.arrayContaining(['btn-ember', 'btn-md']))
  })
})

describe('History.vue: an open entry', () => {
  it('shows what an edit changed, only the words that changed marked, as plain text', async () => {
    const w = await open([edit(5, { snapshot: { op: 'edit', perkName: 'PV', description: 'a <b>bold</b> claim', before: { name: 'PV', description: 'a plain claim' } } })])
    await lineOf(w, 5).trigger('click')
    const change = w.get('.hist-change')
    expect(change.findAll('dt').map((d) => d.text())).toEqual(['Was', 'Now'])
    expect(change.get('.hist-was del').text()).toBe('plain')
    expect(change.get('ins').text()).toBe('<b>bold</b>')
    expect(change.find('b').exists()).toBe(false)
    // the same words are not marked
    expect(change.get('.hist-was').text()).toBe('a plain claim')
  })

  it('reads "removed" for a removal, with the old wording struck', async () => {
    const w = await open([edit(6, { snapshot: { op: 'remove', perkName: 'PV', description: null, before: { name: 'PV', description: 'old text' } } })])
    await lineOf(w, 6).trigger('click')
    expect(w.get('.hist-was').text()).toBe('old text')
    expect(w.get('.hist-nothing').text()).toBe('removed')
  })

  it('opens an entry with no snapshot at all without throwing, naming it by its number', async () => {
    const w = await open([correction(8, null)])
    expect(w.get('#entry-8 .hist-entry').text()).toContain('Entry 8')
    await lineOf(w, 8).trigger('click')
    expect(w.get('#entry-8 .hist-detail').exists()).toBe(true)
    expect(w.get('.hist-snap').text()).toBe('null')
  })

  it('opens one entry at a time, in its own row, and closes it again with the same press', async () => {
    const w = await open([edit(5), edit(4)])
    expect(w.find('.hist-detail').exists()).toBe(false)
    await lineOf(w, 5).trigger('click')
    expect(w.findAll('.hist-detail')).toHaveLength(1)
    expect(w.get('#entry-5').classes()).toContain('open')
    expect(w.get('#entry-5 .hist-open .hist-detail').exists()).toBe(true)
    await lineOf(w, 4).trigger('click')
    expect(w.vm.openId).toBe(4)
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(false)
    expect(w.find('#entry-4 .hist-detail').exists()).toBe(true)
    await lineOf(w, 4).trigger('click')
    expect(w.vm.openId).toBeNull()
    expect(w.find('.hist-detail').exists()).toBe(false)
  })

  it("hides Revoke on the caller's own entries, using the id from /privileges/me, and on the system's", async () => {
    const w = await open(
      [
        edit(8),
        edit(9, { actor: { id: '42', username: 'vexen07' } }),
        edit(10, { actor: { id: '0', username: 'seeded' } }),
      ],
      { privileges: { revoker: 'forge', id: '9' } },
    )
    await lineOf(w, 8).trigger('click')
    expect(w.text()).not.toContain('Revoke tam_hesiod')
    await lineOf(w, 10).trigger('click')
    expect(w.text()).not.toContain('Revoke seeded')
    await lineOf(w, 9).trigger('click')
    expect(buttonNamed(w.get('#entry-9'), 'Revoke vexen07')).toBeDefined()
  })

  it('offers no Revoke, and no revoked list, to someone who cannot revoke', async () => {
    const w = await open([edit(5)], { privileges: { revoker: false }, revocations: [revocation(3)] })
    await lineOf(w, 5).trigger('click')
    expect(w.text()).not.toContain('Revoke tam_hesiod')
    expect(w.find('.hist-revoked').exists()).toBe(false)
  })

  it('offers Revert on a correction that has not been undone, and not on a build or a revert', async () => {
    const w = await open([
      strike(7, 5),
      edit(5),
      correction(4, { title: 'Walking Arsenal', author: { username: 'tam_hesiod' } }, { subject: 'build', action: 'deleted' }),
    ])
    await lineOf(w, 4).trigger('click')
    expect(buttonNamed(w, 'Revert')).toBeUndefined()
    await lineOf(w, 7).trigger('click')
    expect(buttonNamed(w, 'Revert')).toBeUndefined()
    // entry 5 was undone by entry 7: it stays on the page, struck, and cannot be reverted again
    await lineOf(w, 5).trigger('click')
    expect(w.get('#entry-5').classes()).toContain('struck')
    expect(buttonNamed(w, 'Revert')).toBeUndefined()
  })

  it('offers Revert on a lone correction, and the page asks the store to undo it, then reloads and closes it', async () => {
    const revert = vi.fn().mockResolvedValue()
    const w = await open([edit(5)], { revert })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w, 'Revert').trigger('click')
    await flushPromises()
    expect(revert).toHaveBeenCalledWith(5, null, 'tok')
    expect(getHistory).toHaveBeenCalledTimes(2)
    expect(getHistory).toHaveBeenLastCalledWith({ subject: null, q: '', before: null }, 'tok')
    expect(w.vm.openId).toBeNull()
    expect(w.find('.hist-detail').exists()).toBe(false)
    expect(w.find('.hist-action-error').exists()).toBe(false)
  })

  it('shows a refused action in the open entry, in the server\'s words, and leaves the entry open', async () => {
    const revert = vi.fn().mockRejectedValue(new Error('already reverted'))
    const w = await open([edit(5), edit(4)], { revert })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w, 'Revert').trigger('click')
    await flushPromises()
    expect(w.get('#entry-5 .hist-action-error').text()).toBe('already reverted')
    expect(w.vm.openId).toBe(5)
    expect(w.find('.hist-error').exists()).toBe(false)
    expect(getHistory).toHaveBeenCalledTimes(1)
    // a failure with no message still says something, and the error is that entry's alone
    revert.mockRejectedValue(new Error(''))
    await buttonNamed(w, 'Revert').trigger('click')
    await flushPromises()
    expect(w.get('.hist-action-error').text()).toBe('That did not go through.')
    await lineOf(w, 4).trigger('click')
    expect(w.find('.hist-action-error').exists()).toBe(false)
    await lineOf(w, 5).trigger('click')
    expect(w.find('.hist-action-error').exists()).toBe(false)
  })

  it('revokes with a required reason, then reloads and closes the entry', async () => {
    revokePrivileges.mockResolvedValue({})
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w, 'Revoke tam_hesiod').trigger('click')
    const form = w.get('form.hist-revoke')
    expect(form.get('label').text()).toBe('Reason (required)')
    expect(buttonNamed(form, 'Confirm revoke').attributes('disabled')).toBeDefined()
    await form.get('input').setValue('  wrong text  ')
    expect(buttonNamed(form, 'Confirm revoke').attributes('disabled')).toBeUndefined()
    await form.trigger('submit')
    await flushPromises()
    expect(revokePrivileges).toHaveBeenCalledWith('9', { reason: 'wrong text', username: 'tam_hesiod' }, 'tok')
    expect(getHistory).toHaveBeenCalledTimes(2)
    expect(w.vm.openId).toBeNull()
    expect(w.find('form.hist-revoke').exists()).toBe(false)
  })

  it('keeps the revoke form, and what was typed in it, when the server refuses the revoke', async () => {
    revokePrivileges.mockRejectedValueOnce(new Error('already revoked'))
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w, 'Revoke tam_hesiod').trigger('click')
    await w.get('form.hist-revoke input').setValue('wrong text')
    await w.get('form.hist-revoke').trigger('submit')
    await flushPromises()
    expect(w.get('.hist-action-error').text()).toBe('already revoked')
    expect(w.get('form.hist-revoke input').element.value).toBe('wrong text')
    expect(w.vm.openId).toBe(5)
    // and a second try, which lands, clears the message and the form
    revokePrivileges.mockResolvedValueOnce({})
    await w.get('form.hist-revoke').trigger('submit')
    await flushPromises()
    expect(revokePrivileges).toHaveBeenCalledTimes(2)
    expect(w.vm.openId).toBeNull()
  })

  it('links a correction to the revert that undid it, and the revert back to it, and a link finds the row', async () => {
    const w = await open([strike(7, 5), edit(5)])
    const struckBy = w.get('#entry-5 a.hist-ref')
    const strikes = w.get('#entry-7 a.hist-ref')
    expect(struckBy.text()).toContain('struck by entry 7')
    expect(strikes.text()).toContain('strikes entry 5')
    expect(struckBy.attributes('href')).toBe('#entry-7')

    await strikes.trigger('click')
    await flushPromises()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(document.activeElement).toBe(lineOf(w, 5).element)
    expect(w.vm.flashId).toBe(5)
    expect(w.get('#entry-5').classes()).toContain('flash')
    // the register's ring ends: the page lets it go
    w.get('#entry-5').element.dispatchEvent(new Event('animationend'))
    await nextTick()
    expect(w.vm.flashId).toBeNull()

    await struckBy.trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(lineOf(w, 7).element)
    expect(w.vm.flashId).toBe(7)
  })

  it('links, inside an open entry, to the entry it strikes and to the one that struck it', async () => {
    const w = await open([strike(7, 5), edit(5)])
    await lineOf(w, 7).trigger('click')
    const see = w.get('#entry-7 .hist-see')
    expect(see.text()).toBe('Entry 5, which this one strikes')
    // the revert shows the wording it took out, and the wording the correction had before
    expect(w.get('#entry-7 .hist-was').text()).toBe('the new wording')
    await see.get('a').trigger('click')
    await flushPromises()
    // the entry that was open closes, and the row it pointed at is found
    expect(w.vm.openId).toBeNull()
    expect(w.vm.flashId).toBe(5)
    expect(document.activeElement).toBe(lineOf(w, 5).element)
    await lineOf(w, 5).trigger('click')
    expect(w.get('#entry-5 .hist-see').text()).toBe('Entry 7, which strikes this one')
  })

  it('does not throw, scroll or close anything when a jump points at an entry that is not on the page', async () => {
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    await expect(w.vm.jump(999)).resolves.toBeUndefined()
    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(w.vm.flashId).toBeNull()
    expect(w.vm.openId).toBe(5)
  })

  it('finds a row a link pointed at: closes the open entry, scrolls it to the middle, focuses its button, rings it', async () => {
    const w = await open([edit(6), edit(5)])
    await lineOf(w, 6).trigger('click')
    await w.vm.jump(5)
    await flushPromises()
    expect(w.vm.openId).toBeNull()
    expect(scrollIntoView).toHaveBeenCalledOnce()
    expect(scrollIntoView.mock.contexts[0]).toBe(w.get('#entry-5').element)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(document.activeElement).toBe(lineOf(w, 5).element)
    expect(w.vm.flashId).toBe(5)
    expect(w.get('#entry-5').classes()).toContain('flash')
  })

  it('under reduced motion scrolls without animating, and clears the ring itself after 1400ms, since it never animates', async () => {
    reduced = true
    const w = await open([edit(5)])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await w.vm.jump(5)
    await flushPromises()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' })
    expect(w.vm.flashId).toBe(5)
    await vi.advanceTimersByTimeAsync(1399)
    expect(w.vm.flashId).toBe(5)
    await vi.advanceTimersByTimeAsync(1)
    expect(w.vm.flashId).toBeNull()
  })

  it('lets go of the ring\'s timer when the page goes, and starts none after it', async () => {
    reduced = true
    const w = await open([edit(5)])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await w.vm.jump(5)
    await flushPromises()
    // (jsdom's own focus keeps a zero-length timer; let it run, and the ring's is the one left)
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(1)
    w.unmount()
    wrappers.splice(wrappers.indexOf(w), 1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does nothing, and starts no timer, when the page goes while a jump is waiting for the sheet', async () => {
    phone = true
    reduced = true
    const w = await open([strike(7, 5), edit(5)])
    await lineOf(w, 7).trigger('click')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await w.get('.forge-sheet .hist-see a').trigger('click')
    w.unmount()
    wrappers.splice(wrappers.indexOf(w), 1)
    await vi.advanceTimersByTimeAsync(400)
    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rings the same entry again when it is found twice', async () => {
    const w = await open([edit(5)])
    await w.vm.jump(5)
    await flushPromises()
    expect(w.vm.flashId).toBe(5)
    // the ring has not ended yet and the link is pressed again: the ring starts over, so the row's class has to go and come back
    const seen = []
    const stop = watch(() => w.vm.flashId, (v) => seen.push(v), { flush: 'sync' })
    await w.vm.jump(5)
    await flushPromises()
    stop()
    expect(seen).toEqual([null, 5])
  })
})

describe('History.vue: the revoked list and Reinstate', () => {
  it('lists who stands revoked at the foot of the book, to someone who can revoke', async () => {
    const w = await open([edit(5)], { revocations: [revocation(3), revocation(4, { discordId: '78', username: 'vexen07' })] })
    const standing = w.get('section.hist-revoked')
    expect(standing.text()).toContain('quill_and_cog')
    expect(standing.text()).toContain('vexen07')
    expect(standing.text()).toContain('2 standing')
    expect(w.get('.ledger-book').element.lastElementChild).toBe(standing.element)
  })

  it('shows no revoked list when no one stands revoked', async () => {
    const w = await open([edit(5)])
    expect(w.find('.hist-revoked').exists()).toBe(false)
  })

  it('links a standing revocation to the entry that made it, and finds the row from there', async () => {
    const w = await open([revoked(5, 3), edit(4)], { revocations: [revocation(3)] })
    const link = w.get('.hist-revoked a.hist-ref')
    expect(link.text()).toContain('entry 5')
    await link.trigger('click')
    await flushPromises()
    expect(w.vm.flashId).toBe(5)
    expect(document.activeElement).toBe(lineOf(w, 5).element)
    // one the page has not got is plain text
    const bare = await open([edit(4)], { revocations: [revocation(3)] })
    expect(bare.find('.hist-revoked a.hist-ref').exists()).toBe(false)
  })

  it('reinstates from the revoked list, then reloads', async () => {
    reinstatePrivileges.mockResolvedValue({})
    const w = await open([edit(5)], { revocations: [revocation(3)] })
    await buttonNamed(w.get('.hist-revoked'), 'Reinstate').trigger('click')
    await flushPromises()
    expect(reinstatePrivileges).toHaveBeenCalledWith('77', null, 'tok')
    expect(getHistory).toHaveBeenCalledTimes(2)
  })

  it('reinstates from the entry that made the revocation, then reloads and closes it', async () => {
    reinstatePrivileges.mockResolvedValue({})
    const w = await open([revoked(5, 3), edit(4)], { revocations: [revocation(3)] })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w.get('#entry-5'), 'Reinstate quill_and_cog').trigger('click')
    await flushPromises()
    expect(reinstatePrivileges).toHaveBeenCalledWith('77', null, 'tok')
    expect(getHistory).toHaveBeenCalledTimes(2)
    expect(w.vm.openId).toBeNull()
  })

  it('offers no Reinstate on a revocation that has been lifted, or to someone who cannot revoke', async () => {
    const lifted = await open([revoked(5, 3)], { revocations: [] })
    await lineOf(lifted, 5).trigger('click')
    expect(buttonNamed(lifted.get('#entry-5'), 'Reinstate quill_and_cog')).toBeUndefined()
    const guest = await open([revoked(6, 3)], { revocations: [revocation(3)], privileges: { revoker: false } })
    await lineOf(guest, 6).trigger('click')
    expect(buttonNamed(guest.get('#entry-6'), 'Reinstate quill_and_cog')).toBeUndefined()
  })

  it('shows a refused Reinstate in its own row of the list, not in the page\'s error panel', async () => {
    reinstatePrivileges.mockRejectedValue(new Error('already reinstated'))
    const w = await open([edit(5)], { revocations: [revocation(3), revocation(4, { discordId: '78', username: 'vexen07' })] })
    const rows = w.findAll('.hist-revoked li')
    await buttonNamed(rows[1], 'Reinstate').trigger('click')
    await flushPromises()
    expect(w.findAll('.hist-revoked li')[1].get('.hist-action-error').text()).toBe('already reinstated')
    expect(w.findAll('.hist-revoked li')[0].find('.hist-action-error').exists()).toBe(false)
    expect(w.find('.hist-error').exists()).toBe(false)
    expect(getHistory).toHaveBeenCalledTimes(1)
  })
})

describe('History.vue: an action, a load, and what is on screen meanwhile', () => {
  const ids = (w) => w.findAll('.hist-item').map((i) => i.attributes('id'))

  it('asks for older entries of the list that is on screen, not of a filter whose load failed', async () => {
    const w = await open([edit(5)], { next: 5 })
    getHistory.mockRejectedValueOnce(new Error('The server is away.'))
    await w.findAll('.hist-filter')[2].trigger('click')
    await flushPromises()
    // the Builds tab is lit, but its load failed: the list on screen is still the whole ledger's
    expect(ids(w)).toEqual(['entry-5'])
    getHistory.mockResolvedValueOnce(page([edit(4)]))
    await w.get('button.hist-more').trigger('click')
    await flushPromises()
    expect(getHistory).toHaveBeenLastCalledWith({ subject: null, q: '', before: 5 }, 'tok')
    expect(ids(w)).toEqual(['entry-5', 'entry-4'])
  })

  it('asks for older entries of the list that is on screen while a search is still waiting to be sent', async () => {
    const w = await open([edit(5)], { next: 5 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await w.get('input.hist-search').setValue('bolt')
    getHistory.mockResolvedValueOnce(page([edit(4)]))
    await w.get('button.hist-more').trigger('click')
    expect(getHistory).toHaveBeenLastCalledWith({ subject: null, q: '', before: 5 }, 'tok')
  })

  it('says a refusal in the page when the entry it was asked from has been closed meanwhile', async () => {
    const answer = deferred()
    const revert = vi.fn(() => answer.promise)
    const w = await open([edit(5), edit(4)], { revert })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w, 'Revert').trigger('click')
    // the reader moves on before the server answers
    await lineOf(w, 4).trigger('click')
    answer.reject(new Error('already reverted'))
    await flushPromises()
    expect(w.get('.hist-error').text()).toContain('already reverted')
    expect(w.find('.hist-action-error').exists()).toBe(false)
    expect(w.vm.openId).toBe(4)
    expect(getHistory).toHaveBeenCalledTimes(1)
  })

  it('closes the entry an action was asked from when it lands, and leaves one that was opened meanwhile', async () => {
    const answer = deferred()
    const revert = vi.fn(() => answer.promise)
    const w = await open([edit(5), edit(4)], { revert })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w, 'Revert').trigger('click')
    await lineOf(w, 4).trigger('click')
    answer.resolve()
    await flushPromises()
    expect(getHistory).toHaveBeenCalledTimes(2)
    expect(w.vm.openId).toBe(4)
    expect(w.find('#entry-4 .hist-detail').exists()).toBe(true)
  })

  it('leaves an open entry open when someone is reinstated from the revoked list', async () => {
    reinstatePrivileges.mockResolvedValue({})
    const w = await open([edit(5)], { revocations: [revocation(3)] })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(w.get('.hist-revoked'), 'Reinstate').trigger('click')
    await flushPromises()
    expect(reinstatePrivileges).toHaveBeenCalledOnce()
    expect(getHistory).toHaveBeenCalledTimes(2)
    expect(w.vm.openId).toBe(5)
  })

  it('puts the keyboard back on the row when an action lands and its buttons go, the new entry above it or not', async () => {
    const revert = vi.fn().mockResolvedValue()
    const w = await open([edit(5)], { revert })
    await lineOf(w, 5).trigger('click')
    const button = buttonNamed(w, 'Revert')
    button.element.focus()
    expect(document.activeElement).toBe(button.element)
    // the reload brings the revert that was just written, at the head of the same day
    getHistory.mockResolvedValueOnce(page([strike(7, 5), edit(5)]))
    await button.trigger('click')
    await flushPromises()
    expect(ids(w)).toEqual(['entry-7', 'entry-5'])
    expect(document.activeElement).toBe(lineOf(w, 5).element)
  })

  it('does not take the keyboard from where the reader has put it since', async () => {
    const answer = deferred()
    const revert = vi.fn(() => answer.promise)
    const w = await open([edit(5)], { revert })
    await lineOf(w, 5).trigger('click')
    const button = buttonNamed(w, 'Revert')
    button.element.focus()
    await button.trigger('click')
    const search = w.get('input.hist-search').element
    search.focus()
    answer.resolve()
    await flushPromises()
    expect(w.vm.openId).toBeNull()
    expect(document.activeElement).toBe(search)
  })

  it('shows the placeholder again while it tries again after a load that failed with nothing to show', async () => {
    getHistory.mockRejectedValueOnce(Object.assign(new Error('The server is away.'), { status: 503 }))
    const w = mount(History, { attachTo: document.body })
    wrappers.push(w)
    await flushPromises()
    expect(w.get('.hist-error').text()).toContain('The server is away.')
    expect(w.find('.hist-sk').exists()).toBe(false)
    const again = deferred()
    getHistory.mockReturnValueOnce(again.promise)
    await w.findAll('.hist-filter')[1].trigger('click')
    // asked again, not answered: neither the old refusal nor a bare page
    expect(w.find('.hist-error').exists()).toBe(false)
    expect(w.find('.hist-empty').exists()).toBe(false)
    expect(w.find('.hist-sk').exists()).toBe(true)
    again.resolve(page([edit(5)]))
    await flushPromises()
    expect(w.find('.hist-sk').exists()).toBe(false)
    expect(ids(w)).toEqual(['entry-5'])
  })
})

describe('History.vue: searching', () => {
  it('marks the query the server last answered, not the letters still being typed or waited on', async () => {
    const w = await open([edit(5)])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const answer = deferred()
    getHistory.mockReturnValueOnce(answer.promise)
    await w.get('input.hist-search').setValue('bolt')
    // not yet asked: the box shows what is typed, the page marks nothing
    expect(w.find('mark').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(300)
    expect(getHistory).toHaveBeenLastCalledWith({ subject: null, q: 'bolt', before: null }, 'tok')
    // asked, not answered
    expect(w.find('mark').exists()).toBe(false)

    answer.resolve(page([edit(5)]))
    await flushPromises()
    expect(w.findAll('mark').map((m) => m.text())).toEqual(['Bolt'])
    expect(w.get('mark').element.closest('.hist-entry')).not.toBeNull()
    // typing on does not unmark what the answer marked
    await w.get('input.hist-search').setValue('bolt rifle')
    expect(w.findAll('mark').map((m) => m.text())).toEqual(['Bolt'])
  })

  it('marks the same words in an open entry, in Was and Now', async () => {
    const w = await open([edit(5, { snapshot: { op: 'edit', perkName: 'PV', description: 'the new wording', before: { name: 'PV', description: 'the old wording' } } })])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    getHistory.mockResolvedValueOnce(page([edit(5, { snapshot: { op: 'edit', perkName: 'PV', description: 'the new wording', before: { name: 'PV', description: 'the old wording' } } })]))
    await w.get('input.hist-search').setValue('wording')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    await lineOf(w, 5).trigger('click')
    expect(w.findAll('#entry-5 .hist-change mark').map((m) => m.text())).toEqual(['wording', 'wording'])
  })

  it('treats a regex character as the character it is: it loads, renders and throws nothing', async () => {
    const w = await open([edit(5)])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    getHistory.mockResolvedValueOnce(page([edit(5, { snapshot: { op: 'edit', perkName: 'Divine (Might', description: 'x', before: { description: 'y' } } })]))
    await w.get('input.hist-search').setValue('(')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    expect(getHistory).toHaveBeenLastCalledWith({ subject: null, q: '(', before: null }, 'tok')
    expect(w.findAll('mark').map((m) => m.text())).toEqual(['('])
    expect(w.findAll('.hist-item')).toHaveLength(1)
  })

  it('closes an open entry that the answer to a search left out, so no sheet is left holding it', async () => {
    const w = await open([edit(6), edit(5)])
    await lineOf(w, 5).trigger('click')
    getHistory.mockResolvedValueOnce(page([edit(6)]))
    await w.findAll('.hist-filter')[1].trigger('click')
    await flushPromises()
    expect(w.vm.openId).toBeNull()
    // one that is still there stays open
    await lineOf(w, 6).trigger('click')
    getHistory.mockResolvedValueOnce(page([edit(6)]))
    await w.findAll('.hist-filter')[0].trigger('click')
    await flushPromises()
    expect(w.vm.openId).toBe(6)
  })
})

describe('History.vue: on a phone', () => {
  // The phone's open entry is the sheet: a dialog beside the book, holding the entry's title and its detail.
  const sheetOf = (w) => w.get('dialog.forge-sheet')

  it('opens an entry in the sheet, with its meta line, its title, who wrote it, its detail and a Close button', async () => {
    phone = true
    const w = await open([edit(5)])
    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled()
    const line = lineOf(w, 5)
    expect(line.attributes('aria-haspopup')).toBe('dialog')
    expect(line.attributes('aria-expanded')).toBeUndefined()
    await line.trigger('click')
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    const sheet = sheetOf(w)
    expect(sheet.attributes('aria-label')).toBe('Entry 5')
    expect(sheet.get('.hist-sheet-meta').findAll('span').map((x) => x.text())).toEqual(['Entry 5', '16 Dec 2026, 19:42', 'Perk'])
    expect(sheet.get('.hist-sheet-kind').attributes('data-subject')).toBe('perk_correction')
    expect(sheet.get('h2').text()).toBe('Divine Might amended')
    expect(sheet.get('h2 b').text()).toBe('Divine Might')
    expect(sheet.get('.hist-sheet-sub').findAll('span').map((x) => x.text())).toEqual(['Heavy Bolt Rifle, Relic', 'by tam_hesiod'])
    expect(sheet.get('.hist-detail').classes()).toContain('stacked')
    expect(sheet.get('.hist-change').text()).toContain('wording')
    // the row itself holds no detail on a phone
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(false)
    expect(w.get('#entry-5').classes()).not.toContain('open')

    await buttonNamed(sheet, 'Close').trigger('click')
    expect(w.vm.openId).toBeNull()
  })

  it('shows a refused action inside the sheet, and the entry stays open', async () => {
    phone = true
    const revert = vi.fn().mockRejectedValue(new Error('already reverted'))
    const w = await open([edit(5)], { revert })
    await lineOf(w, 5).trigger('click')
    await buttonNamed(sheetOf(w), 'Revert').trigger('click')
    await flushPromises()
    expect(w.get('.forge-sheet .hist-action-error').text()).toBe('already reverted')
    expect(w.vm.openId).toBe(5)
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
    expect(w.find('.hist-error').exists()).toBe(false)
  })

  it('keeps the sheet\'s revoke form up after a refusal and takes it away after a revoke that lands', async () => {
    phone = true
    revokePrivileges.mockRejectedValueOnce(new Error('already revoked'))
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    await buttonNamed(sheetOf(w), 'Revoke tam_hesiod').trigger('click')
    await sheetOf(w).get('form.hist-revoke input').setValue('wrong text')
    await sheetOf(w).get('form').trigger('submit')
    await flushPromises()
    expect(sheetOf(w).get('.hist-action-error').text()).toBe('already revoked')
    expect(sheetOf(w).find('form.hist-revoke').exists()).toBe(true)

    revokePrivileges.mockResolvedValueOnce({})
    await sheetOf(w).get('form').trigger('submit')
    await flushPromises()
    expect(w.vm.openId).toBeNull()
    expect(sheetOf(w).find('form.hist-revoke').exists()).toBe(false)
    expect(sheetOf(w).find('.hist-action-error').exists()).toBe(false)
  })

  it('keeps what the sheet showed while it slides away, rather than emptying it', async () => {
    phone = true
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    await buttonNamed(sheetOf(w), 'Close').trigger('click')
    expect(w.vm.openId).toBeNull()
    expect(sheetOf(w).get('h2').text()).toBe('Divine Might amended')
    expect(sheetOf(w).find('.hist-detail').exists()).toBe(true)
  })

  it('gives each entry a detail of its own, so a record opened for one is not left open for the next', async () => {
    phone = true
    const w = await open([edit(6), edit(5)])
    await lineOf(w, 5).trigger('click')
    sheetOf(w).get('details.hist-full').element.open = true
    await buttonNamed(sheetOf(w), 'Close').trigger('click')
    await lineOf(w, 6).trigger('click')
    expect(sheetOf(w).get('h2').text()).toBe('Divine Might amended')
    expect(sheetOf(w).get('details.hist-full').element.open).toBe(false)
  })

  it('has the sheet\'s own links close it, wait for it to slide away, then find the row', async () => {
    phone = true
    const w = await open([strike(7, 5), edit(5)])
    await lineOf(w, 7).trigger('click')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await sheetOf(w).get('.hist-see a').trigger('click')
    expect(w.vm.openId).toBeNull()
    await vi.advanceTimersByTimeAsync(339)
    expect(scrollIntoView).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    expect(scrollIntoView).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(lineOf(w, 5).element)
    expect(w.vm.flashId).toBe(5)
  })

  it('keeps the entry open, in the other form, when the width crosses the breakpoint', async () => {
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(true)
    expect(w.find('.forge-sheet .hist-detail').exists()).toBe(false)

    resize(true)
    await flushPromises()
    expect(w.vm.openId).toBe(5)
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    expect(w.find('.forge-sheet .hist-detail').exists()).toBe(true)
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(false)
    expect(w.get('#entry-5').classes()).not.toContain('open')

    resize(false)
    await flushPromises()
    expect(w.vm.openId).toBe(5)
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(true)
    expect(w.find('.forge-sheet .hist-detail').exists()).toBe(false)
    expect(w.get('#entry-5').classes()).toContain('open')
  })

  it('keeps the entry open when the sheet is open on a phone and the width grows past it', async () => {
    phone = true
    const w = await open([edit(5)])
    await lineOf(w, 5).trigger('click')
    resize(false)
    await flushPromises()
    expect(w.vm.openId).toBe(5)
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(true)
    // the sheet, now out of use, finishes sliding away and closes: that is not the reader closing the entry
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    resize(true)
    await nextTick()
    resize(false)
    await vi.advanceTimersByTimeAsync(400)
    await nextTick()
    expect(w.vm.openId).toBe(5)
    expect(w.find('#entry-5 .hist-detail').exists()).toBe(true)
    expect(w.get('#entry-5 .hist-line').attributes('aria-expanded')).toBe('true')
  })
})

// The page-layer rules, read off the source: tokens for colour, size and radius, no side border, the category colour as a word
// in the register (never a stud or a stripe), and no press squeeze on the list row.
describe('History.vue styles', () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'History.vue'), 'utf8')
  const style = source.slice(source.indexOf('<style'))

  it('has no side border, raw colour, literal radius or literal font size', () => {
    expect(style).not.toMatch(/border-left/)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).not.toMatch(/rgba?\(/)
    expect(style).not.toMatch(/border-radius:\s*\d+px/)
    expect(style).not.toMatch(/font-size:\s*[\d.]+rem/)
  })

  it('leaves the shared tab and buttons to ledger.css and style.css', () => {
    expect(style).not.toMatch(/\.hist-filter/)
    expect(style).not.toMatch(/\.hist button/)
  })

  it('gives the list row no press squeeze', () => {
    expect(style).not.toMatch(/\.hist-line[^{]*:active/)
  })

  it('writes no glow: no shadow of any kind of its own', () => {
    expect(style).not.toMatch(/text-shadow|drop-shadow|box-shadow/)
  })

  it('brings in the ledger look and the three Zilla Slab files, and nothing from a third party', () => {
    expect(source).toMatch(/import '\.\.\/components\/ledger\/ledger\.css'/)
    for (const f of ['latin-400.css', 'latin-400-italic.css', 'latin-600.css']) expect(source).toContain(`@fontsource/zilla-slab/${f}`)
    expect(source).not.toMatch(/https?:\/\//)
    expect(source).not.toMatch(/v-html/)
  })
})
