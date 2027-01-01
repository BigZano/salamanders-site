// Shared pieces for the roster tests (the useCompanyRoster composable, the roster stores, the Companies page).
// Tests assert what the page or composable shows and which requests went out, never mock call counts.
// Every name and id here is invented.
import { vi } from 'vitest'
import { reactive } from 'vue'

/** The minute the page polls on; with fake timers, `await minutesPass(n)` moves the clock on. */
export const MINUTE = 60_000

/** Moves the fake clock on by whole minutes and lets every answer due by then land. 0 just settles. */
export const minutesPass = (n = 0) => vi.advanceTimersByTimeAsync(n * MINUTE)

/** An error the way src/lib/buildsApi.js throws one: a message, and the HTTP status. */
export const apiError = (status, message = 'nope') => Object.assign(new Error(message), { status })

/** The auth store for a signed-in Legion member. Reactive, so signing out on the page (member to null) is seen. */
export const legion = (id = '200000000000000001') => reactive({ token: 'tok', member: { id, isMember: true }, signedIn: true, signIn: vi.fn() })

/** The auth store for a visitor who is not signed in. */
export const signedOut = () => reactive({ token: null, member: null, signedIn: false, signIn: vi.fn() })

/** Whether wrapper `a` comes before wrapper `b` in the page. */
export const before = (a, b) => Boolean(a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING)

const rank = { key: 'captain', label: 'Captain', tier: 1 }

/** A small member roster (GET /roster): one company, its captain, nothing else. */
export const ROSTER = {
  fetchedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  viewer: { infirmary: false },
  highCommand: [],
  branches: [
    { key: 'company-3', kind: 'company', label: '3rd Battle Company', number: 3, head: { rank, members: [{ id: '200000000000000002', name: 'Cap', avatar: null, company: 3 }], vacant: false }, aside: [], rows: [] },
  ],
  unassigned: { rows: [] },
  servitors: [],
}

/** The public projection of the same company (GET /roster/public): the captain by name, the ranks as counts. */
export const PUBLIC = {
  fetchedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  highCommand: [],
  branches: [{ key: 'company-3', kind: 'company', label: '3rd Battle Company', number: 3, head: { rank, vacant: false, members: [{ name: 'Cap' }] }, aside: 0, rows: [{ rank: { key: 'sergeant', label: 'Sergeant', tier: 3 }, count: 4 }] }],
}

/** An empty Infirmary list (GET /roster/infirmary). */
export const INFIRMARY = { count: 0, members: [] }

const ok = (data) => () => Promise.resolve(data)
const no = (error) => () => Promise.reject(error)

/**
 * The fake roster API. Every request lands in `api.requests` as `{ what, token }` (what: 'roster' | 'public' |
 * 'infirmary'; the public roster takes no token, so it records null), so a test asserts on the list of requests
 * rather than on mock calls. Answers are scripted per kind of request:
 *   api.on('roster').refuse(403)   every request from now on       api.next('roster').fail()   only the next one
 *   .answer(data)  .refuse(status, message)  .fail(message) (a 503)  .hold() (pending; returns { release, refuse, fail })
 * Wire it in with vi.mock (see the top of src/lib/useCompanyRoster.test.js) and call api.reset() in beforeEach.
 */
export const api = {
  requests: [],
  standing: {},
  queued: {},
  reset() {
    this.requests = []
    this.standing = { roster: ok(ROSTER), public: ok(PUBLIC), infirmary: ok(INFIRMARY) }
    this.queued = { roster: [], public: [], infirmary: [] }
  },
  /** The requests of one kind, in order. */
  asked(what) {
    return this.requests.filter((r) => r.what === what)
  },
  on(what) {
    return script((reply) => (this.standing[what] = reply))
  },
  next(what) {
    return script((reply) => this.queued[what].push(reply))
  },
  call(what, token = null) {
    this.requests.push({ what, token })
    return (this.queued[what].shift() ?? this.standing[what])()
  },
}
api.reset()

function script(set) {
  return {
    answer: (data) => set(ok(data)),
    refuse: (status = 403, message) => set(no(apiError(status, message))),
    fail: (message = 'down') => set(no(apiError(503, message))),
    hold() {
      let settle
      const promise = new Promise((resolve, reject) => (settle = { resolve, reject }))
      set(() => promise)
      return { release: (data) => settle.resolve(data), refuse: (status = 403, message) => settle.reject(apiError(status, message)), fail: (message = 'down') => settle.reject(apiError(503, message)) }
    },
  }
}

/** What vi.mock gets for src/lib/rosterApi.js: the three functions, answered by `api`. */
export const rosterApiModule = {
  getRoster: (token) => api.call('roster', token),
  getInfirmary: (token) => api.call('infirmary', token),
  getPublicRoster: (token) => api.call('public', token), // the real one takes nothing; a token passed by mistake would show in api.requests
}
