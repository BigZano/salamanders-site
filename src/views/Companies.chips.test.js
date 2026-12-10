// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import companies from '../data/companies.json'
import fixture from '../data/roster.fixture.json'
import { publicRoster } from '../../server/src/rosterPublic.js'
import { buildRosterView } from '../lib/rosterView'
import { buildPublicView } from '../lib/rosterPublicView'

let auth
vi.mock('../stores/auth', () => ({ useAuth: () => auth }))
vi.mock('../lib/rosterApi', () => ({ getRoster: vi.fn(), getInfirmary: vi.fn(), getPublicRoster: vi.fn() }))
import * as api from '../lib/rosterApi'
import Companies from './Companies.vue'

const PUBLIC = { fetchedAt: fixture.roster.fetchedAt, stale: false, ...publicRoster(fixture.roster) }
const fullBranches = buildRosterView(fixture.roster).branches
const publicBranches = buildPublicView(PUBLIC).branches
const signedOut = () => ({ token: null, member: null, signedIn: false, signIn: vi.fn() })
const legion = (id = '200000000000000001') => ({ token: 'tok', member: { id, isMember: true }, signedIn: true, signIn: vi.fn() })

const company3 = fixture.roster.branches.find((b) => b.key === 'company-3')
const brother = company3.rows.find((r) => r.rank.key === 'battle-brother').members[0].id
const inBranches = new Set(fixture.roster.branches.flatMap((b) => [...b.head.members, ...b.aside, ...b.rows.flatMap((r) => r.members)].map((m) => m.id)))
const bannerOnly = fixture.roster.highCommand.flatMap((r) => r.members).find((m) => !inBranches.has(m.id)).id

const mounted = []
const settle = async (w) => {
  await vi.waitFor(() => expect(w.find('.rs-ranks-loading').exists()).toBe(false), { timeout: 5000 })
  await flushPromises()
  await flushPromises()
}
const render = async () => {
  const w = mount(Companies)
  mounted.push(w)
  await settle(w)
  return w
}
const chip = (w, id) => w.findAll('.c-chip').find((c) => c.element.closest('nav') && c.text().includes(titleOf(id)))
const titleOf = (id) => companies.find((c) => c.id === id).title.replace(/ — .*/, '')
// what a screen reader reads: the button's text without the aria-hidden parts
const nameOf = (btn) => {
  const clone = btn.element.cloneNode(true)
  clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
  return clone.textContent.replace(/\s+/g, ' ').trim()
}
const shown = (btn) => btn.find('.c-chip-meta').text()
const byKey = (branches, key) => branches.find((b) => b.key === key)

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  auth = signedOut()
  api.getRoster.mockResolvedValue(fixture.roster)
  api.getInfirmary.mockResolvedValue(fixture.infirmary)
  api.getPublicRoster.mockResolvedValue(PUBLIC)
})
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

describe.each([
  ['public', () => { auth = signedOut() }, publicBranches],
  ['member', () => { auth = legion() }, fullBranches],
])('Company chips, %s mode', (_name, as, branches) => {
  beforeEach(as)

  it('shows each company\'s headcount, as the roster counts it', async () => {
    const w = await render()
    for (const c of companies) {
      expect(shown(chip(w, c.id)), c.id).toMatch(new RegExp(`^· ${byKey(branches, c.branch).count}\\b`))
    }
  })

  it('marks a vacant head post and not an acting head', async () => {
    const w = await render()
    expect(byKey(branches, 'company-6').head.vacant).toBe(true)
    expect(byKey(branches, 'company-2').head.vacant).toBe(false)
    expect(shown(chip(w, 'sixth'))).toContain('vacant')
    expect(shown(chip(w, 'second'))).not.toContain('vacant')
    expect(nameOf(chip(w, 'sixth'))).toMatch(/, head post vacant$/)
    expect(nameOf(chip(w, 'second'))).not.toContain('vacant')
  })

  it('reads as name, members, and vacancy to a screen reader, without repeating the figures', async () => {
    const w = await render()
    const six = byKey(branches, 'company-6').count
    expect(nameOf(chip(w, 'sixth'))).toContain(`${titleOf('sixth')}, ${six} ${six === 1 ? 'member' : 'members'}, head post vacant`)
    expect(chip(w, 'sixth').attributes('aria-label')).toBeUndefined()
  })

  it('gives High Command and the Muster no count', async () => {
    const w = await render()
    for (const c of w.findAll('.c-chip').filter((b) => /High Command|Muster/.test(b.text()))) {
      expect(c.find('.c-chip-meta').exists()).toBe(false)
    }
  })

  it('marks nobody as mine', async () => {
    const w = await render()
    expect(w.findAll('.c-chip-mine')).toHaveLength(0)
  })
})

describe('Company chips: the headcount wording', () => {
  it('says "1 member" for a company of one', async () => {
    const lone = structuredClone(fixture.roster)
    const b = lone.branches.find((x) => x.key === 'company-3')
    b.aside = []
    b.rows = b.rows.map((r) => ({ ...r, members: [], count: 0 }))
    b.head = { ...b.head, vacant: false, members: b.head.members.slice(0, 1) }
    api.getRoster.mockResolvedValue(lone)
    auth = legion()
    const w = await render()
    expect(shown(chip(w, 'third'))).toBe('· 1')
    expect(nameOf(chip(w, 'third'))).toMatch(/, 1 member$/)
  })
})

describe('Company chips: roster unavailable or on its way', () => {
  it('shows no count and no hidden words when the public roster is unavailable', async () => {
    api.getPublicRoster.mockRejectedValue(Object.assign(new Error('nope'), { status: 503 }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = await render()
    for (const c of companies) {
      const btn = chip(w, c.id)
      expect(btn.find('.c-chip-meta').exists(), c.id).toBe(false)
      expect(btn.find('.c-sr-only').exists(), c.id).toBe(false)
      expect(nameOf(btn)).toBe(`${c.sigil}${titleOf(c.id)}`)
    }
  })

  it('holds the count\'s place, hidden from sight and from screen readers, while loading', async () => {
    api.getPublicRoster.mockReturnValue(new Promise(() => {}))
    const w = mount(Companies)
    mounted.push(w)
    await flushPromises()
    const btn = chip(w, 'sixth')
    const hold = btn.find('.c-chip-meta-wait')
    expect(hold.exists()).toBe(true)
    expect(hold.attributes('aria-hidden')).toBe('true')
    expect(nameOf(btn)).toBe(`${companies.find((c) => c.id === 'sixth').sigil}${titleOf('sixth')}`)
  })

  it('drops the placeholder when loading ends with no branch', async () => {
    api.getPublicRoster.mockRejectedValue(Object.assign(new Error('nope'), { status: 503 }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = await render()
    expect(w.find('.c-chip-meta-wait').exists()).toBe(false)
  })
})

describe('Company chips: the viewer\'s own company', () => {
  it('rings that chip and ends its name with ", your company"', async () => {
    auth = legion(brother)
    const w = await render()
    const mine = w.findAll('.c-chip-mine')
    expect(mine).toHaveLength(1)
    expect(mine[0].text()).toContain(titleOf('third'))
    expect(nameOf(mine[0])).toMatch(/, your company$/)
    expect(nameOf(chip(w, 'fourth'))).not.toContain('your company')
  })

  it('marks nothing for a signed-in account that is not on the roll', async () => {
    auth = legion('200000000000000099')
    const w = await render()
    expect(w.findAll('.c-chip-mine')).toHaveLength(0)
    expect(w.text()).not.toContain('your company')
  })

  it('marks nothing for a member who is only in High Command', async () => {
    auth = legion(bannerOnly)
    const w = await render()
    expect(w.findAll('.c-chip-mine')).toHaveLength(0)
  })

  it('marks nothing in public mode', async () => {
    auth = signedOut()
    const w = await render()
    expect(w.findAll('.c-chip-mine')).toHaveLength(0)
  })
})
