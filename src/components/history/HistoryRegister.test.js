// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { pairStrikes } from '../../lib/history/ledger'
import HistoryRegister from './HistoryRegister.vue'

// Local-time fixtures, so no test depends on the machine's time zone. Events as server/src/historyStore.js hands them
// out, with invented names only.
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString()
const ev = (id, over = {}) => ({
  id,
  subject: 'perk_correction',
  subjectId: String(id),
  action: 'created',
  actor: { id: '9', username: 'forgewright_oss' },
  note: null,
  createdAt: at(2026, 12, 16),
  snapshot: { op: 'edit', perkName: 'Divine Might', target: 'Heavy Bolt Rifle', quality: 'Relic', description: 'new', before: { description: 'old' } },
  ...over,
})
const build = (id, over = {}) => ev(id, { subject: 'build', action: 'deleted', snapshot: { title: 'Walking Arsenal', author: { username: 'tam_hesiod' } }, ...over })
const privilege = (id, over = {}) =>
  ev(id, { subject: 'privilege', action: 'revoked', snapshot: { id: 5, username: 'quill_and_cog', reason: 'Three corrections against the patch notes.' }, ...over })

const NONE = { strikes: new Map(), struckBy: new Map() }
const register = (events, props = {}, options = {}) =>
  mount(HistoryRegister, { props: { events, pairs: NONE, q: '', openId: null, phone: false, skeleton: false, flashId: null, ...props }, ...options })
const row = (w, id) => w.get(`li#entry-${id}`)
const link = (w, text) => w.findAll('a').find((a) => a.text().startsWith(text))

afterEach(() => {
  vi.useRealTimers()
})

describe('HistoryRegister', () => {
  it('reads the run of entries it shows, under column heads a screen reader skips', () => {
    const w = register([ev(412), ev(411), ev(410)])
    expect(w.classes()).toEqual(expect.arrayContaining(['ledger-pane', 'hist-reg']))
    expect(w.get('.hist-run').text()).toBe('Entries 412 to 410')
    const heads = w.get('.hist-cols')
    expect(heads.attributes('aria-hidden')).toBe('true')
    expect(heads.findAll('span').map((s) => s.text())).toEqual(['No.', 'Time', 'Entry', 'Hand', 'Kind'])
    expect(register([ev(7)]).get('.hist-run').text()).toBe('Entry 7')
    expect(register([]).get('.hist-run').text()).toBe('No entries')
  })

  it('groups the entries under a heading per day: the date, the weekday and how many', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 18, 0))
    const w = register([ev(412), ev(411), ev(410, { createdAt: at(2026, 12, 15) }), ev(409, { createdAt: at(2026, 12, 14) })])
    const days = w.findAll('h2').map((d) => d.findAll('span').map((s) => s.text()))
    expect(days).toEqual([
      ['16 December 2026', 'Wednesday, today', '2 entries'],
      ['15 December 2026', 'Tuesday, yesterday', '1 entry'],
      ['14 December 2026', 'Monday', '1 entry'],
    ])
    // each heading sits over its own rows
    expect(w.findAll('section.hist-day').map((s) => s.findAll('li.hist-item').length)).toEqual([2, 1, 1])
  })

  it("keeps a day's rows where they are when a newer entry is written at the head of that day", async () => {
    // an action writes a new entry at the top of today: the rows already there are the same elements, so one that held
    // the keyboard still does
    const w = register([ev(411), ev(410)])
    const before = row(w, 411).element
    const line = row(w, 411).get('.hist-line').element
    await w.setProps({ events: [ev(412), ev(411), ev(410)] })
    expect(w.findAll('li.hist-item').map((i) => i.attributes('id'))).toEqual(['entry-412', 'entry-411', 'entry-410'])
    expect(row(w, 411).element).toBe(before)
    expect(row(w, 411).get('.hist-line').element).toBe(line)
  })

  it('shows a row as its number, time, wording, hand and kind, and nothing of the live page\'s stud', () => {
    const w = register([ev(412, { createdAt: at(2026, 12, 16, 21, 58) }), build(411), privilege(410)])
    const r = row(w, 412)
    expect(r.attributes('data-subject')).toBe('perk_correction')
    const no = r.get('.hist-no')
    expect(no.text()).toBe('412')
    expect(no.attributes('aria-label')).toBe('Entry 412')
    expect(r.get('.hist-time').text()).toBe('21:58')
    expect(r.get('.hist-entry b').text()).toBe('Divine Might')
    expect(r.get('.hist-entry').text()).toContain('amended')
    expect(r.get('.hist-rest').text()).toContain('Heavy Bolt Rifle, Relic')
    expect(r.get('.hist-hand').text()).toBe('forgewright_oss')
    const kind = r.get('.hist-kind')
    expect(kind.text()).toBe('Perk')
    expect(kind.attributes('data-subject')).toBe('perk_correction')
    expect(row(w, 411).get('.hist-kind').text()).toBe('Build')
    expect(row(w, 411).get('.hist-entry b').text()).toBe('Walking Arsenal')
    expect(row(w, 410).get('.hist-kind').text()).toBe('Privilege')
    expect(row(w, 410).get('.hist-kind').attributes('data-subject')).toBe('privilege')
    expect(w.find('.stud').exists()).toBe(false)
  })

  it('opens a row in place on a wide screen, and offers a dialog on a phone', () => {
    const detail = ({ e }) => h('p', { class: 'probe' }, `detail of ${e.id}`)
    const wide = register([ev(412), ev(411)], { openId: 411 }, { slots: { detail } })
    expect(row(wide, 412).get('.hist-line').attributes('aria-expanded')).toBe('false')
    expect(row(wide, 411).get('.hist-line').attributes('aria-expanded')).toBe('true')
    expect(row(wide, 411).find('.hist-line').attributes('aria-haspopup')).toBeUndefined()
    expect(wide.findAll('.probe').map((p) => p.text())).toEqual(['detail of 411'])
    expect(row(wide, 411).find('.probe').exists()).toBe(true)
    expect(row(wide, 411).classes()).toContain('open')

    const phone = register([ev(412), ev(411)], { openId: 411, phone: true }, { slots: { detail } })
    for (const id of [412, 411]) {
      expect(row(phone, id).get('.hist-line').attributes('aria-expanded')).toBeUndefined()
      expect(row(phone, id).get('.hist-line').attributes('aria-haspopup')).toBe('dialog')
    }
    expect(phone.find('.probe').exists()).toBe(false)
    expect(row(phone, 411).classes()).not.toContain('open')
  })

  it('asks the page to open or close an entry when its row is pressed', async () => {
    const w = register([ev(412), ev(411)])
    await row(w, 411).get('.hist-line').trigger('click')
    await row(w, 412).get('.hist-line').trigger('click')
    expect(w.emitted('toggle')).toEqual([[411], [412]])
  })

  it('strikes an entry a revert undid, and links each end to the other', async () => {
    const events = [ev(420, { action: 'reverted', subjectId: 'lone' }), ev(409, { action: 'reverted', subjectId: 'p1' }), ev(398, { subjectId: 'p1' })]
    const w = register(events, { pairs: pairStrikes(events) })
    expect(row(w, 398).classes()).toContain('struck')
    expect(row(w, 409).classes()).not.toContain('struck')

    const struckBy = link(row(w, 398), 'struck by entry 409')
    expect(struckBy.attributes('href')).toBe('#entry-409')
    await struckBy.trigger('click')
    const strikes = link(row(w, 409), 'strikes entry 398')
    expect(strikes.attributes('href')).toBe('#entry-398')
    await strikes.trigger('click')
    expect(w.emitted('jump')).toEqual([[409], [398]])
    // following a cross-reference is not pressing the row
    expect(w.emitted('toggle')).toBeUndefined()

    // a revert whose partner is not in the list still says what it did, and has nothing to link to
    const lone = row(w, 420)
    expect(lone.text()).toContain('strikes an earlier entry')
    expect(lone.find('a').exists()).toBe(false)
    expect(lone.classes()).not.toContain('struck')
  })

  it('marks what the search found in the thing, the place and the hand', () => {
    const events = [ev(412, { snapshot: { op: 'edit', perkName: 'Bolt Discipline', target: 'Heavy Bolt Rifle', quality: 'Relic' } })]
    const marks = (q, selector) => register(events, { q }).findAll(`${selector} mark.hist-mark`).map((m) => m.text())
    expect(marks('bolt', '.hist-entry b')).toEqual(['Bolt'])
    expect(marks('bolt', '.hist-rest')).toEqual(['Bolt'])
    expect(marks('forge', '.hist-hand')).toEqual(['forge'])
    expect(register(events, { q: '' }).find('mark').exists()).toBe(false)
  })

  it('holds the ring that finds an entry on that row alone, and says when it has played out', async () => {
    const w = register([ev(412), ev(411)], { flashId: 411 })
    expect(row(w, 411).classes()).toContain('flash')
    expect(row(w, 412).classes()).not.toContain('flash')
    // an animation on something inside the row is not the ring's
    await row(w, 411).get('.hist-line').trigger('animationend')
    expect(w.emitted('flashed')).toBeUndefined()
    await row(w, 411).trigger('animationend')
    expect(w.emitted('flashed')).toHaveLength(1)
  })

  it('shows seven placeholder rows and no entries while it is opening', () => {
    const w = register([ev(412)], { skeleton: true })
    const busy = w.get('[aria-busy="true"]')
    expect(busy.findAll('.hist-sk-row')).toHaveLength(7)
    expect(w.findAll('.hist-sk-row')).toHaveLength(7)
    expect(w.findAll('li.hist-item')).toHaveLength(0)
    expect(w.findAll('h2')).toHaveLength(0)
    expect(w.get('.hist-run').text()).toBe('Opening the ledger')
    expect(register([ev(412)]).find('[aria-busy]').exists()).toBe(false)
  })
})

// The page-layer rules, read off the source: tokens for colour, size and radius, no side border, no press squeeze on a row.
describe('HistoryRegister styles', () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'HistoryRegister.vue'), 'utf8')
  const style = source.slice(source.indexOf('<style'))

  it('caps the hand column, so a long name is cut short and does not squeeze the entry beside it', () => {
    const grid = style.match(/\.hist-line,[^{]*\{[^}]*grid-template-columns:([^;]+);/)?.[1] ?? style.match(/grid-template-columns:([^;]+);/)[1]
    expect(grid).toMatch(/fit-content\(12rem\)/)
    expect(grid).not.toMatch(/minmax\(0,\s*auto\)/)
    const hand = style.match(/\.hist-hand\s*\{([^}]*)\}/)[1]
    expect(hand).toMatch(/text-overflow:\s*ellipsis/)
    expect(hand).toMatch(/overflow:\s*hidden/)
  })

  it('has no side border, raw colour, literal radius or literal font size, and no press squeeze on the row', () => {
    expect(style).not.toMatch(/border-left/)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).not.toMatch(/rgba?\(/)
    expect(style).not.toMatch(/border-radius:\s*\d+px/)
    expect(style).not.toMatch(/font-size:\s*[\d.]+rem/)
    expect(style).not.toMatch(/\.hist-line[^{]*:active/)
    expect(source).not.toMatch(/v-html/)
  })

  it('blurs the day heading only on a screen wider than a phone', () => {
    const outside = style.replace(/@media \(min-width: 601px\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, '')
    expect(style).toMatch(/backdrop-filter/)
    expect(outside).not.toMatch(/backdrop-filter/)
    expect(style).toMatch(/color-mix\(in srgb, var\(--color-pitch\) 93%, transparent\)/)
  })

  it('finds an entry with an inset gold line, not a glow, and holds it still under reduced motion', () => {
    expect(style).toMatch(/animation:\s*hist-flash 1\.4s var\(--ease-forge\)/)
    const keyframes = style.match(/@keyframes hist-flash\s*\{(?:[^{}]|\{[^{}]*\})*\}/)?.[0] ?? ''
    expect(keyframes).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--color-gold\)/)
    // every shadow in it is a one-pixel line: no blur radius, no spread
    const shadows = [...keyframes.matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1])
    expect(shadows.length).toBeGreaterThan(0)
    for (const shadow of shadows) expect(shadow).toMatch(/^inset 0 0 0 1px /)
    expect(keyframes).not.toMatch(/filter/)
    const reduced = style.match(/@media \(prefers-reduced-motion: reduce\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/)?.[0] ?? ''
    expect(reduced).toMatch(/\.hist-item\.flash\s*\{[^}]*animation:\s*none[^}]*box-shadow:\s*inset 0 0 0 1px var\(--color-gold\)/)
    expect(reduced).toMatch(/\.hist-sk-bar\s*\{[^}]*animation:\s*none/)
  })

  it('pulses the placeholder three times and then rests', () => {
    expect(style).toMatch(/animation:\s*hist-pulse 1\.8s ease-in-out 3\b/)
    expect(style).not.toMatch(/infinite/)
  })
})
