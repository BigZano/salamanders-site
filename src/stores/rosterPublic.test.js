// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('../lib/rosterApi', async () => (await import('../test-utils/rosterKit')).rosterApiModule)
vi.mock('../lib/rosterFixture', () => ({ loadFixture: vi.fn() }))
import { api } from '../test-utils/rosterKit'
import { loadFixture } from '../lib/rosterFixture'
import { useRosterPublic } from './rosterPublic'
import { devtoolsPinia } from '../test-utils/devtoolsPinia'

const SNAP = {
  fetchedAt: 'x',
  stale: false,
  highCommand: [],
  branches: [
    { key: 'company-3', kind: 'company', label: '3rd', number: 3, head: { rank: { key: 'captain', label: 'Captain', tier: 1 }, vacant: false, members: [{ name: 'Cap A' }] }, aside: 0, rows: [] },
  ],
}
beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  api.reset()
  loadFixture.mockResolvedValue(null)
})

describe('rosterPublic store', () => {
  it('starts idle with nothing', () => {
    const s = useRosterPublic()
    expect(s).toMatchObject({ status: 'idle', snapshot: null, view: null })
  })

  // The Companies page imports this store lazily, so some test files first load it inside a test. Load it afresh here
  // too, so what the module sets up as it loads (the store's id, state and actions) is pinned by a test of its own.
  it('works the same from a fresh load of the module', async () => {
    vi.resetModules()
    const fresh = await import('./rosterPublic')
    api.on('public').answer(SNAP)
    const s = fresh.useRosterPublic()
    expect(s.$id).toBe('rosterPublic')
    expect(s).toMatchObject({ status: 'idle', snapshot: null, view: null })
    await s.load()
    expect(s.status).toBe('ready')
    expect(s.view.branches[0].head.members[0].name).toBe('Cap A')
  })

  it.each([
    ['an empty object', {}],
    ['null', null],
    ['a string', 'oops'],
    ['branches missing', { fetchedAt: 'x', stale: false, highCommand: [] }],
    ['highCommand missing', { fetchedAt: 'x', stale: false, branches: [] }],
    ['branches null', { fetchedAt: 'x', stale: false, highCommand: [], branches: null }],
    ['a branch without a head', { fetchedAt: 'x', stale: false, highCommand: [], branches: [{ key: 'company-3', kind: 'company', label: '3rd', aside: 0, rows: [] }] }],
  ])('a 200 the page cannot read (%s) is an error, never a snapshot', async (_, payload) => {
    api.on('public').answer(payload)
    const s = useRosterPublic()
    await s.load()
    expect(s).toMatchObject({ status: 'error', snapshot: null, view: null })
  })

  it('goes loading, then ready with the snapshot and its view', async () => {
    const held = api.on('public').hold()
    const s = useRosterPublic()
    const run = s.load()
    await flushPromises()
    expect(s.status).toBe('loading')
    held.release(SNAP)
    await run
    expect(s.status).toBe('ready')
    expect(s.snapshot).toEqual(SNAP)
    expect(s.view.branches[0].head.members[0].name).toBe('Cap A')
    expect(api.requests).toEqual([{ what: 'public', token: null }])
  })

  it('ends in error with nothing kept when the request fails', async () => {
    api.on('public').fail()
    const s = useRosterPublic()
    await s.load()
    expect(s).toMatchObject({ status: 'error', snapshot: null, view: null })
  })

  it('goes loading again on a later load, and drops the snapshot and view it had when that load fails', async () => {
    api.on('public').answer(SNAP)
    const s = useRosterPublic()
    await s.load()
    expect(s.status).toBe('ready')
    const held = api.on('public').hold()
    const run = s.load()
    await flushPromises()
    expect(s.status).toBe('loading')
    expect(s.snapshot).toEqual(SNAP) // kept on screen while it asks
    held.fail()
    await run
    expect(s).toMatchObject({ status: 'error', snapshot: null, view: null })
  })

  it('makes one request for concurrent loads, and a new one for the next load', async () => {
    const held = api.on('public').hold()
    const s = useRosterPublic()
    const a = s.load()
    const b = s.load()
    held.release(SNAP)
    await Promise.all([a, b])
    expect(api.asked('public')).toHaveLength(1)
    api.on('public').answer({ ...SNAP, fetchedAt: 'y' })
    await s.load()
    expect(api.asked('public')).toHaveLength(2)
    expect(s.snapshot.fetchedAt).toBe('y')
  })

  it('makes one request for concurrent loads in a dev build too, where each call of an action gets a new proxy of the store', async () => {
    devtoolsPinia()
    const held = api.on('public').hold()
    const s = useRosterPublic()
    const a = s.load()
    const b = s.load()
    held.release(SNAP)
    await Promise.all([a, b])
    expect(api.asked('public')).toHaveLength(1)
    expect(s.status).toBe('ready')
    api.on('public').answer({ ...SNAP, fetchedAt: 'y' })
    await s.load()
    expect(api.asked('public')).toHaveLength(2)
    expect(s.snapshot.fetchedAt).toBe('y')
  })

  it('does not share loads between two stores', async () => {
    api.on('public').answer(SNAP)
    await useRosterPublic().load()
    setActivePinia(createPinia())
    await useRosterPublic().load()
    expect(api.asked('public')).toHaveLength(2)
  })

  describe('with the dev fixture', () => {
    it('uses the fixture snapshot and never calls the API', async () => {
      loadFixture.mockResolvedValue({ _fixture: true, scene: 'full', public: SNAP })
      const s = useRosterPublic()
      await s.load()
      expect(s.status).toBe('ready')
      expect(s.snapshot).toEqual(SNAP)
      expect(api.requests).toEqual([])
    })

    it('treats a null public snapshot (the error scene) as a failure', async () => {
      loadFixture.mockResolvedValue({ _fixture: true, scene: 'error', public: null })
      const s = useRosterPublic()
      await s.load()
      expect(s.status).toBe('error')
    })

    it('never answers for the loading scene', async () => {
      loadFixture.mockResolvedValue({ _fixture: true, scene: 'loading', public: undefined })
      const s = useRosterPublic()
      s.load()
      await flushPromises()
      expect(s.status).toBe('loading')
      expect(s.snapshot).toBeNull()
    })
  })
})
