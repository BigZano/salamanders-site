// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mount } from '@vue/test-utils'
import HistoryStanding from './HistoryStanding.vue'

// Local-time fixtures, so no test depends on the machine's time zone. Shapes as server/src/historyStore.js hands them
// out (toRevocation, toEvent), with invented names only.
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString()
const revocation = (id, over = {}) => ({
  id,
  discordId: String(900 + id),
  username: 'quill_and_cog',
  revokedBy: { id: '9', username: 'brother_kael' },
  reason: 'Three corrections against the patch notes.',
  createdAt: at(2026, 12, 10),
  liftedBy: null,
  liftedAt: null,
  ...over,
})
// The entry that recorded a revocation being made: its snapshot is the revocation.
const entryFor = (id, entryId, over = {}) => ({
  id: entryId,
  subject: 'privilege',
  subjectId: String(900 + id),
  action: 'revoked',
  actor: { id: '9', username: 'brother_kael' },
  note: null,
  createdAt: at(2026, 12, 10),
  snapshot: revocation(id),
  ...over,
})

const standing = (revocations, props = {}) => mount(HistoryStanding, { props: { revocations, events: [], busy: false, error: null, ...props } })
const rows = (w) => w.findAll('li')

describe('HistoryStanding', () => {
  it('renders nothing when no one stands revoked', () => {
    const w = standing([])
    expect(w.find('.hist-revoked').exists()).toBe(false)
    expect(w.find('h2').exists()).toBe(false)
    expect(w.html()).not.toMatch(/<section/)
  })

  it('is headed by what it lists and how many stand', () => {
    const w = standing([revocation(5)])
    expect(w.element.tagName).toBe('SECTION')
    expect(w.classes()).toEqual(expect.arrayContaining(['ledger-pane', 'hist-revoked']))
    const spans = w.get('h2').findAll('span').map((s) => s.text())
    expect(spans).toEqual(['Revoked privileges', '1 standing'])
    // the section is named by its heading
    expect(w.attributes('aria-labelledby')).toBe(w.get('h2').attributes('id'))
    expect(standing([revocation(5), revocation(6, { username: 'vexen07' })]).get('h2').text()).toContain('2 standing')
  })

  it('shows who, since when and by whom, and the reason', () => {
    const w = standing([revocation(5)])
    const r = rows(w)[0]
    expect(r.get('b').text()).toBe('quill_and_cog')
    expect(r.get('.hist-stand-who').text()).toContain('since 10 December 2026, by brother_kael')
    expect(r.get('.hist-stand-why').text()).toBe('Three corrections against the patch notes.')
  })

  it('links to the entry that made the revocation when the list has it, and not when it does not', async () => {
    const events = [entryFor(5, 405), entryFor(6, 399, { snapshot: revocation(6) })]
    const w = standing([revocation(5), revocation(6, { username: 'vexen07' }), revocation(7, { username: 'ashen_wake' })], { events })
    const [first, second, third] = rows(w)
    const a = first.get('a')
    expect(a.text()).toContain('entry 405')
    expect(a.attributes('href')).toBe('#entry-405')
    await a.trigger('click')
    await second.get('a').trigger('click')
    expect(w.emitted('jump')).toEqual([[405], [399]])
    // an entry of someone else's revocation, or no entry at all, is no link
    expect(third.find('a').exists()).toBe(false)
    expect(standing([revocation(5)], { events: [entryFor(8, 410)] }).find('a').exists()).toBe(false)
  })

  it('hands the revocation back to the page to lift, and cannot be pressed while the page is busy', async () => {
    const r = revocation(5)
    const w = standing([r])
    const button = w.findAll('button').find((b) => b.text() === 'Reinstate')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    expect(w.emitted('reinstate')).toEqual([[r]])

    const busy = standing([r], { busy: true })
    expect(busy.findAll('button').find((b) => b.text() === 'Reinstate').attributes('disabled')).toBeDefined()
  })

  it('says what went wrong in the row it went wrong in', () => {
    const w = standing([revocation(5), revocation(6, { username: 'vexen07' })], { error: { id: 5, text: 'Already reinstated.' } })
    const [first, second] = rows(w)
    const alert = first.get('p.hist-action-error')
    expect(alert.attributes('role')).toBe('alert')
    expect(alert.text()).toBe('Already reinstated.')
    expect(second.find('.hist-action-error').exists()).toBe(false)
    expect(standing([revocation(5)]).find('.hist-action-error').exists()).toBe(false)
  })
})

// The page-layer rules, read off the source: tokens for colour, size and radius, and no side border.
describe('HistoryStanding styles', () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'HistoryStanding.vue'), 'utf8')
  const style = source.slice(source.indexOf('<style'))

  it('has no side border, raw colour, literal radius or literal font size', () => {
    expect(style).not.toMatch(/border-left/)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).not.toMatch(/rgba?\(/)
    expect(style).not.toMatch(/border-radius:\s*\d+px/)
    expect(style).not.toMatch(/font-size:\s*[\d.]+rem/)
    expect(source).not.toMatch(/v-html/)
  })
})
