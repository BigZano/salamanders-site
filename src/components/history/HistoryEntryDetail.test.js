// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import HistoryEntryDetail from './HistoryEntryDetail.vue'
import HistoryMark from './HistoryMark.vue'

// Events as server/src/historyStore.js hands them out, with invented names only.
const ev = (id, over = {}) => ({
  id,
  subject: 'perk_correction',
  subjectId: String(id),
  action: 'created',
  actor: { id: '9', username: 'forgewright_oss' },
  note: null,
  createdAt: '2026-12-16T12:00:00.000Z',
  snapshot: { op: 'edit', perkName: 'Divine Might', target: 'Heavy Bolt Rifle', quality: 'Relic', description: 'new', before: { description: 'old' } },
  ...over,
})
const edit = (before, after, over = {}) =>
  ev(1, { snapshot: { op: 'edit', perkName: 'Divine Might', target: 'Heavy Bolt Rifle', description: after, before: { description: before } }, ...over })
const privilege = (id, action, snapshot, over = {}) => ev(id, { subject: 'privilege', action, snapshot, ...over })

const detail = (e, props = {}) => mount(HistoryEntryDetail, { props: { e, ...props } })
const dts = (w) => w.findAll('dt').map((d) => d.text())
// The dd that answers a dt, by the dt's label.
const answer = (w, label) => w.findAll('dt').find((d) => d.text() === label)?.element.nextElementSibling ?? null
const texts = (w, selector) => w.findAll(selector).map((n) => n.text())
const button = (w, name) => w.findAll('button').find((b) => b.text() === name)

describe('HistoryEntryDetail', () => {
  it('shows an edit as Was and Now, striking only the words that went and marking only the words that came', () => {
    const w = detail(edit('rises by 10% for 5 seconds', 'rises by 15% for 8 seconds'))
    expect(w.classes()).toContain('hist-detail')
    expect(dts(w).slice(0, 2)).toEqual(['Was', 'Now'])
    expect(w.find('dl').classes()).toContain('hist-change')
    expect(texts(w, 'del')).toEqual(['10%', '5'])
    expect(texts(w, 'ins')).toEqual(['15%', '8'])
    expect(answer(w, 'Was').textContent.trim()).toBe('rises by 10% for 5 seconds')
    expect(answer(w, 'Now').textContent.trim()).toBe('rises by 15% for 8 seconds')
    expect(answer(w, 'Was').querySelector('ins')).toBeNull()
    expect(answer(w, 'Now').querySelector('del')).toBeNull()
  })

  it('shows wording as plain text', () => {
    const w = detail(edit('old text', 'new <b>text</b>'))
    expect(answer(w, 'Now').textContent.trim()).toBe('new <b>text</b>')
    expect(w.find('b').exists()).toBe(false)
  })

  it('shows a remove as the old wording wholly struck, and Now as removed', () => {
    const w = detail(ev(1, { snapshot: { op: 'remove', perkName: 'Divine Might', target: 'Heavy Bolt Rifle', description: null, before: { description: 'rises by 10%' } } }))
    expect(dts(w).slice(0, 2)).toEqual(['Was', 'Now'])
    const was = answer(w, 'Was')
    expect(was.textContent.trim()).toBe('rises by 10%')
    expect(was.classList.contains('hist-gone')).toBe(true)
    expect(answer(w, 'Now').textContent.trim()).toBe('removed')
    expect(w.find('ins').exists()).toBe(false)
  })

  it('shows an add as Now only, and a build or a privilege entry with no Was or Now', () => {
    const added = detail(ev(1, { snapshot: { op: 'add', perkName: 'Divine Might', target: 'Heavy Bolt Rifle', description: 'rises by 10%', before: null } }))
    expect(dts(added)).toEqual(['Now'])
    expect(answer(added, 'Now').textContent.trim()).toBe('rises by 10%')
    expect(added.find('ins').exists()).toBe(false)

    const build = detail(ev(2, { subject: 'build', action: 'deleted', snapshot: { title: 'Walking Arsenal', author: { username: 'tam_hesiod' } } }))
    expect(dts(build)).not.toContain('Was')
    expect(dts(build)).not.toContain('Now')
    const revoked = detail(privilege(3, 'revoked', { id: 5, username: 'quill_and_cog', reason: 'Three corrections against the patch notes.' }))
    expect(dts(revoked)).not.toContain('Was')
    expect(dts(revoked)).not.toContain('Now')
  })

  it('shows a revert as the struck correction and the wording it restored, or the struck correction alone without its partner', () => {
    const struck = ev(2, { action: 'reverted', snapshot: { op: 'edit', perkName: 'Divine Might', description: 'rises by 15%' } })
    const partner = ev(1, { snapshot: { op: 'edit', perkName: 'Divine Might', description: 'rises by 15%', before: { description: 'rises by 10%' } } })

    const withPartner = detail(struck, { partner })
    expect(dts(withPartner).slice(0, 2)).toEqual(['Was', 'Now'])
    expect(answer(withPartner, 'Was').textContent.trim()).toBe('rises by 15%')
    expect(answer(withPartner, 'Now').textContent.trim()).toBe('rises by 10%')
    expect(texts(withPartner, 'del')).toEqual(['15%'])
    expect(texts(withPartner, 'ins')).toEqual(['10%'])

    // Alone, the struck wording is all there is to show of the wording; the partner it would be read against is not on the page.
    const alone = detail(struck)
    expect(dts(alone)).not.toContain('Now')
    expect(dts(alone)[0]).toBe('Was')
    expect(answer(alone, 'Was').textContent.trim()).toBe('rises by 15%')
    expect(alone.find('ins').exists()).toBe(false)
  })

  it('shows the note under Note, and the cause of a revocation under Cause', () => {
    const noted = detail(edit('old', 'new', { note: 'Matches the patch 15.0 notes.' }))
    expect(answer(noted, 'Note').textContent.trim()).toBe('Matches the patch 15.0 notes.')
    expect(dts(noted)).not.toContain('Cause')

    const revoked = detail(privilege(3, 'revoked', { id: 5, username: 'quill_and_cog', reason: 'Three corrections against the patch notes.' }))
    expect(answer(revoked, 'Cause').textContent.trim()).toBe('Three corrections against the patch notes.')
    expect(dts(revoked)).not.toContain('Note')

    const reinstated = detail(privilege(4, 'reinstated', { username: 'quill_and_cog', reason: 'an old reason' }))
    expect(dts(reinstated)).not.toContain('Cause')
  })

  it('links an entry to the one it strikes and the one that struck it, and says so in plain text when the partner is not on the page', async () => {
    const strikes = detail(ev(409, { action: 'reverted' }), { strikesId: 398 })
    const link = strikes.find('dd a')
    expect(dts(strikes)).toContain('See')
    expect(link.text()).toBe('Entry 398, which this one strikes')
    expect(link.attributes('href')).toBe('#entry-398')
    await link.trigger('click')
    expect(strikes.emitted('jump')).toEqual([[398]])

    const struck = detail(ev(398), { struckById: 409 })
    const back = struck.find('dd a')
    expect(back.text()).toBe('Entry 409, which strikes this one')
    expect(back.attributes('href')).toBe('#entry-409')
    await back.trigger('click')
    expect(struck.emitted('jump')).toEqual([[409]])

    const unpaired = detail(ev(409, { action: 'reverted' }), { strikesId: null })
    expect(unpaired.find('dd a').exists()).toBe(false)
    expect(answer(unpaired, 'See').textContent.trim()).toBe('Strikes an earlier entry')

    const plain = detail(ev(5))
    expect(dts(plain)).not.toContain('See')
  })

  it('marks the searched words inside Now and Note', () => {
    const w = detail(edit('old', 'Heavy Bolt rifle fires bolt rounds', { note: 'Checked the bolt table.' }), { q: 'bolt' })
    expect(texts(w, 'mark.hist-mark')).toEqual(['Bolt', 'bolt', 'bolt'])
    expect(answer(w, 'Now').querySelectorAll('mark.hist-mark')).toHaveLength(2)
    expect(answer(w, 'Note').querySelectorAll('mark.hist-mark')).toHaveLength(1)
    expect(answer(w, 'Now').textContent.trim()).toBe('Heavy Bolt rifle fires bolt rounds')
    expect(detail(edit('old', 'Heavy Bolt rifle')).find('mark').exists()).toBe(false)
  })

  it('keeps the raw record behind a closed Full record toggle', () => {
    const e = ev(1)
    const w = detail(e)
    const full = w.find('details.hist-full')
    expect(full.exists()).toBe(true)
    expect(full.attributes('open')).toBeUndefined()
    expect(full.find('summary').text()).toBe('Full record')
    expect(full.find('pre.hist-snap').text()).toBe(JSON.stringify(e.snapshot, null, 2))
  })

  it('offers Revert, Revoke and Reinstate only where it may, each disabled while busy', async () => {
    const e = ev(1)
    const bare = detail(e)
    expect(bare.findAll('button')).toHaveLength(0)

    const reinstateEntry = privilege(3, 'revoked', { id: 5, username: 'quill_and_cog', reason: 'r' })
    const all = detail(e, { canRevert: true, canRevoke: true })
    expect(all.findAll('button').map((b) => b.text())).toEqual(['Revert', 'Revoke forgewright_oss'])
    expect(all.findAll('button').every((b) => b.attributes('disabled') === undefined)).toBe(true)

    const reinstate = detail(reinstateEntry, { canReinstate: true })
    expect(reinstate.findAll('button').map((b) => b.text())).toEqual(['Reinstate quill_and_cog'])

    const onlyRevert = detail(e, { canRevert: true })
    expect(onlyRevert.findAll('button').map((b) => b.text())).toEqual(['Revert'])
    const onlyRevoke = detail(e, { canRevoke: true })
    expect(onlyRevoke.findAll('button').map((b) => b.text())).toEqual(['Revoke forgewright_oss'])

    await all.setProps({ busy: true })
    expect(all.findAll('button').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    await reinstate.setProps({ busy: true })
    expect(button(reinstate, 'Reinstate quill_and_cog').attributes('disabled')).toBeDefined()
  })

  it('emits revert and reinstate from their buttons', async () => {
    const w = detail(ev(1), { canRevert: true })
    await button(w, 'Revert').trigger('click')
    expect(w.emitted('revert')).toHaveLength(1)

    const r = detail(privilege(3, 'revoked', { id: 5, username: 'quill_and_cog', reason: 'r' }), { canReinstate: true })
    await button(r, 'Reinstate quill_and_cog').trigger('click')
    expect(r.emitted('reinstate')).toHaveLength(1)
  })

  it('asks for a reason before Revoke, and sends the trimmed reason', async () => {
    const w = detail(ev(1), { canRevoke: true })
    expect(w.find('form').exists()).toBe(false)
    await button(w, 'Revoke forgewright_oss').trigger('click')

    const label = w.find('form label')
    const input = w.find('form input')
    expect(label.text()).toBe('Reason (required)')
    expect(label.attributes('for')).toBeTruthy()
    expect(label.attributes('for')).toBe(input.attributes('id'))
    expect(input.attributes('maxlength')).toBe('200')
    expect(input.attributes('required')).toBeDefined()
    expect(input.classes()).toContain('field-forge')

    const confirm = button(w, 'Confirm revoke')
    expect(confirm.attributes('disabled')).toBeDefined()
    await input.setValue('   ')
    expect(confirm.attributes('disabled')).toBeDefined()
    await input.setValue('  against the patch notes  ')
    expect(confirm.attributes('disabled')).toBeUndefined()

    await w.find('form').trigger('submit')
    expect(w.emitted('revoke')).toEqual([['against the patch notes']])

    await button(w, 'Cancel').trigger('click')
    expect(w.find('form').exists()).toBe(false)
    await button(w, 'Revoke forgewright_oss').trigger('click')
    expect(w.find('form input').element.value).toBe('')
  })

  it('does not carry a half-written revocation over to another entry', async () => {
    const w = detail(ev(1), { canRevoke: true })
    await button(w, 'Revoke forgewright_oss').trigger('click')
    await w.find('form input').setValue('a reason for the first one')
    await w.setProps({ e: ev(2, { actor: { id: '4', username: 'brother_kael' } }) })
    expect(w.find('form').exists()).toBe(false)
    await button(w, 'Revoke brother_kael').trigger('click')
    expect(w.find('form input').element.value).toBe('')
  })

  it('refuses a blank reason and a submit while busy, and disables Confirm revoke while busy', async () => {
    const w = detail(ev(1), { canRevoke: true })
    await button(w, 'Revoke forgewright_oss').trigger('click')
    await w.find('form').trigger('submit')
    expect(w.emitted('revoke')).toBeUndefined()
    await w.find('form input').setValue('   ')
    await w.find('form').trigger('submit')
    expect(w.emitted('revoke')).toBeUndefined()

    await w.find('form input').setValue('against the patch notes')
    await w.setProps({ busy: true })
    expect(button(w, 'Confirm revoke').attributes('disabled')).toBeDefined()
    await w.find('form').trigger('submit')
    expect(w.emitted('revoke')).toBeUndefined()

    await w.setProps({ busy: false })
    expect(button(w, 'Confirm revoke').attributes('disabled')).toBeUndefined()
    await w.find('form').trigger('submit')
    expect(w.emitted('revoke')).toEqual([['against the patch notes']])
  })

  it('takes the revoke form away when the page withdraws the right to revoke', async () => {
    const w = detail(ev(1), { canRevoke: true })
    await button(w, 'Revoke forgewright_oss').trigger('click')
    await w.find('form input').setValue('a reason')
    await w.setProps({ canRevoke: false })
    expect(w.find('form').exists()).toBe(false)
    expect(button(w, 'Confirm revoke')).toBeUndefined()
    // and it does not come back with the right
    await w.setProps({ canRevoke: true })
    expect(w.find('form').exists()).toBe(false)
  })

  it('closes the revoke form, reason cleared, once the revoke it sent has landed', async () => {
    const w = detail(ev(1), { canRevoke: true })
    await button(w, 'Revoke forgewright_oss').trigger('click')
    await w.find('form input').setValue('against the patch notes')
    await w.find('form').trigger('submit')
    await w.setProps({ busy: true })
    expect(w.find('form').exists()).toBe(true)
    await w.setProps({ busy: false })
    expect(w.find('form').exists()).toBe(false)
    await button(w, 'Revoke forgewright_oss').trigger('click')
    expect(w.find('form input').element.value).toBe('')
  })

  it('keeps the revoke form and its reason when the revoke was refused, with the refusal beside the buttons', async () => {
    const w = detail(ev(1), { canRevoke: true })
    await button(w, 'Revoke forgewright_oss').trigger('click')
    await w.find('form input').setValue('against the patch notes')
    await w.find('form').trigger('submit')
    await w.setProps({ busy: true })
    await w.setProps({ busy: false, error: 'already revoked' })
    expect(w.find('form').exists()).toBe(true)
    expect(w.find('form input').element.value).toBe('against the patch notes')
    expect(w.find('p.hist-action-error').text()).toBe('already revoked')

    // and it can be sent again
    await w.setProps({ error: '' })
    await w.find('form').trigger('submit')
    expect(w.emitted('revoke')).toEqual([['against the patch notes'], ['against the patch notes']])
  })

  it('leaves a half-written revoke form alone when some other action starts and finishes', async () => {
    const w = detail(ev(1), { canRevert: true, canRevoke: true })
    await button(w, 'Revoke forgewright_oss').trigger('click')
    await w.find('form input').setValue('a reason')
    await w.setProps({ busy: true })
    await w.setProps({ busy: false })
    expect(w.find('form').exists()).toBe(true)
    expect(w.find('form input').element.value).toBe('a reason')
  })

  it('shows a failed action in an alert beside the buttons', () => {
    const w = detail(ev(1), { canRevert: true, error: 'already reverted' })
    const alert = w.find('p.hist-action-error')
    expect(alert.text()).toBe('already reverted')
    expect(alert.attributes('role')).toBe('alert')
    expect(alert.element.parentElement).toBe(w.find('button').element.parentElement)
    expect(detail(ev(1), { canRevert: true }).find('p.hist-action-error').exists()).toBe(false)
  })

  it('lays out stacked for the phone sheet', () => {
    expect(detail(ev(1)).classes()).not.toContain('stacked')
    expect(detail(ev(1), { stacked: true }).classes()).toEqual(expect.arrayContaining(['hist-detail', 'stacked']))
  })

  it('opens an entry with no snapshot, or one with parts missing, without throwing', () => {
    for (const e of [
      ev(1, { snapshot: null }),
      ev(2, { snapshot: {} }),
      ev(3, { action: 'reverted', snapshot: null }),
      ev(4, { subject: 'build', action: 'deleted', snapshot: null }),
      privilege(5, 'revoked', null),
      privilege(6, 'revoked', {}),
    ]) {
      const w = detail(e, { partner: ev(7), canRevert: true, canRevoke: true, canReinstate: true })
      expect(w.find('details.hist-full pre.hist-snap').exists()).toBe(true)
      expect(w.text()).not.toContain('undefined')
    }
    expect(detail(ev(1, { snapshot: null })).find('pre.hist-snap').text()).toBe('null')
    expect(button(detail(privilege(6, 'revoked', {}), { canReinstate: true }), 'Reinstate')).toBeDefined()
  })

  it('strikes neighbouring changed words as one unbroken run, and keeps single spaces in the whole', () => {
    const w = detail(edit('a quick old fix for the rifle', 'a slow new fix for the rifle'))
    expect(texts(w, 'del')).toEqual(['quick old'])
    expect(texts(w, 'ins')).toEqual(['slow new'])
    expect(answer(w, 'Was').textContent).toBe('a quick old fix for the rifle')
    expect(answer(w, 'Now').textContent).toBe('a slow new fix for the rifle')
    // the spaces between a changed run and the words that stayed are outside it
    expect(w.find('del').element.textContent).toBe('quick old')
  })

  it('leaves a blank search as bare text: no mark, and no wrapper but the del and ins', () => {
    for (const q of ['', '   ']) {
      const w = detail(edit('rises by 10% for 5 seconds', 'rises by 15% for 8 seconds'), { q })
      expect(w.find('mark').exists()).toBe(false)
      expect(w.findAllComponents(HistoryMark)).toHaveLength(0)
      expect(Array.from(answer(w, 'Was').children).map((c) => c.tagName)).toEqual(['DEL', 'DEL'])
      expect(Array.from(answer(w, 'Now').children).map((c) => c.tagName)).toEqual(['INS', 'INS'])
    }
  })

  it('marks a search of several words inside the wording, wherever its words fall', () => {
    // across words that stayed
    const stayed = detail(edit('Heavy Bolt Rifle fires slow', 'Heavy Bolt Rifle fires fast'), { q: 'bolt rifle' })
    expect(texts(stayed, 'mark.hist-mark')).toEqual(['Bolt Rifle', 'Bolt Rifle'])
    expect(answer(stayed, 'Now').querySelector('ins mark')).toBeNull()
    expect(answer(stayed, 'Now').textContent.trim()).toBe('Heavy Bolt Rifle fires fast')

    // across words that came in: inside the one ins
    const came = detail(edit('old stuff', 'Heavy Bolt Rifle fires'), { q: 'bolt rifle' })
    expect(texts(came, 'ins mark.hist-mark')).toEqual(['Bolt Rifle'])
    expect(texts(came, 'del mark')).toEqual([])
    expect(answer(came, 'Now').textContent.trim()).toBe('Heavy Bolt Rifle fires')

    // a wording shown whole (an add), and one struck whole (a remove)
    const added = detail(ev(1, { snapshot: { op: 'add', perkName: 'Divine Might', description: 'Heavy Bolt Rifle', before: null } }), { q: 'bolt rifle' })
    expect(texts(added, 'mark.hist-mark')).toEqual(['Bolt Rifle'])
    const removed = detail(ev(1, { snapshot: { op: 'remove', perkName: 'Divine Might', description: null, before: { description: 'Heavy Bolt Rifle' } } }), { q: 'bolt rifle' })
    expect(texts(removed, 'mark.hist-mark')).toEqual(['Bolt Rifle'])
  })

  it('marks a search across a changed word and one that stayed, leaving the space between them unmarked', () => {
    const w = detail(edit('rises by 10% for 5 seconds', 'rises by 15% for 8 seconds'), { q: 'by 10' })
    const was = answer(w, 'Was')
    expect(Array.from(was.children).map((c) => c.tagName)).toEqual(['MARK', 'DEL', 'DEL'])
    expect(was.children[0].textContent).toBe('by')
    expect(was.children[1].textContent).toBe('10%')
    expect(Array.from(was.children[1].querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['10'])
    expect(texts(w, 'del')).toEqual(['10%', '5'])
    expect(was.textContent.trim()).toBe('rises by 10% for 5 seconds')
    expect(w.find('ins mark').exists()).toBe(false)
  })

  it('shows a searched entry plainly when the search is not in its wording', () => {
    const w = detail(edit('rises by 10% for 5 seconds', 'rises by 15% for 8 seconds'), { q: 'zzz' })
    expect(w.find('mark').exists()).toBe(false)
    expect(texts(w, 'del')).toEqual(['10%', '5'])
    expect(answer(w, 'Now').textContent.trim()).toBe('rises by 15% for 8 seconds')
  })

  it('renders a very long description, past the diff cap, and an unbroken string at once', () => {
    // 5,000 words against 5,001 is far past wordDiff's cap, so every word is marked as changed rather than compared. They are one run:
    // one del and one ins, and no component per word.
    const long = Array.from({ length: 5000 }, (_, i) => `word${i % 7}`).join(' ')
    const w = detail(edit(long, `${long} more`))
    expect(w.findAll('del')).toHaveLength(1)
    expect(w.findAll('ins')).toHaveLength(1)
    expect(answer(w, 'Was').textContent.trim()).toBe(long)
    expect(answer(w, 'Now').textContent.trim()).toBe(`${long} more`)
    expect(w.findAllComponents(HistoryMark)).toHaveLength(0)

    const unbroken = 'x'.repeat(400)
    const u = detail(edit('short', unbroken))
    expect(answer(u, 'Now').textContent.trim()).toBe(unbroken)
    expect(texts(u, 'ins')).toEqual([unbroken])
  })
})

describe('HistoryMark', () => {
  // Inside a paragraph, so the text read back is the text as the page would show it.
  const marked = (props) => mount({ render: () => h('p', [h(HistoryMark, props)]) })

  it('marks each hit in any case, keeping the text as written', () => {
    const w = marked({ text: 'Heavy Bolt Rifle and a bolt pistol', q: 'bolt' })
    expect(w.findAll('mark.hist-mark').map((m) => m.text())).toEqual(['Bolt', 'bolt'])
    expect(w.element.textContent).toBe('Heavy Bolt Rifle and a bolt pistol')
  })

  it('shows pieces it is given as they are, without marking anything itself', () => {
    const w = marked({ text: 'ignored', q: 'ignored', parts: [{ t: 'rises ', hit: false }, { t: 'by', hit: true }, { t: ' 10%', hit: false }] })
    expect(w.findAll('mark.hist-mark').map((m) => m.text())).toEqual(['by'])
    expect(w.element.textContent).toBe('rises by 10%')
  })

  it('treats the query as plain text, and shows the text bare without one', () => {
    const w = marked({ text: 'rises by (10%) [now]', q: '(' })
    expect(w.findAll('mark').map((m) => m.text())).toEqual(['('])
    expect(w.element.textContent).toBe('rises by (10%) [now]')
    expect(marked({ text: 'rises by 10%' }).find('mark').exists()).toBe(false)
    expect(marked({ text: 'rises by 10%', q: '   ' }).find('mark').exists()).toBe(false)
  })
})

// The page-layer rules, read off the source: tokens for colour, size and radius, and no side border.
describe.each(['HistoryEntryDetail.vue', 'HistoryMark.vue'])('%s styles', (file) => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), file), 'utf8')
  const style = source.slice(source.indexOf('<style'))

  it('has no side border, raw colour, literal radius or literal font size', () => {
    expect(style).not.toMatch(/border-left/)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).not.toMatch(/rgba?\(/)
    expect(style).not.toMatch(/border-radius:\s*\d+px/)
    expect(style).not.toMatch(/font-size:\s*[\d.]+rem/)
  })

  it('uses no v-html', () => {
    expect(source).not.toMatch(/v-html/)
  })
})

describe('HistoryEntryDetail wrapping', () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'HistoryEntryDetail.vue'), 'utf8')
  const style = source.slice(source.indexOf('<style'))
  const rule = (selector) => style.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

  it('lets the wording and the raw record break anywhere, and scrolls the raw record inside its own box', () => {
    expect(rule('.hist-change dd')).toMatch(/overflow-wrap:\s*anywhere/)
    expect(rule('.hist-snap')).toMatch(/overflow-wrap:\s*anywhere/)
    expect(rule('.hist-snap')).toMatch(/max-height:\s*20rem/)
    expect(rule('.hist-snap')).toMatch(/overflow:\s*auto/)
  })
})
