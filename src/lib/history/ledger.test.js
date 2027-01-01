import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  FILTERS,
  KIND,
  entryParts,
  entryChange,
  pairStrikes,
  revocationEntryId,
  dayKey,
  clock,
  dayLong,
  dayShort,
  weekday,
  near,
  groupByDay,
  runLine,
  markParts,
} from './ledger'

// Local-time fixtures, so no test depends on the machine's time zone.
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
const perk = (id, snapshot, over = {}) => ev(id, { snapshot, ...over })
const build = (id, snapshot, over = {}) => ev(id, { subject: 'build', action: 'deleted', snapshot, ...over })
const privilege = (id, action, snapshot, over = {}) => ev(id, { subject: 'privilege', action, snapshot, ...over })

describe('FILTERS and KIND', () => {
  it('lists the filters in the order the page shows them', () => {
    expect(FILTERS).toEqual([
      { key: null, label: 'All' },
      { key: 'perk_correction', label: 'Perks' },
      { key: 'build', label: 'Builds' },
      { key: 'privilege', label: 'Privileges' },
    ])
  })

  it('names each subject for its tab', () => {
    expect(KIND).toEqual({ perk_correction: 'Perk', build: 'Build', privilege: 'Privilege' })
  })
})

describe('entryParts', () => {
  it('splits a perk edit into the perk, what was done and where', () => {
    expect(entryParts(ev(1))).toEqual({ what: 'Divine Might', did: 'amended', rest: 'Heavy Bolt Rifle, Relic' })
  })

  it('names the op: added, removed, and changed for one it does not know', () => {
    expect(entryParts(perk(1, { op: 'add', perkName: 'P', target: 'T' })).did).toBe('added')
    expect(entryParts(perk(1, { op: 'remove', perkName: 'P', target: 'T' })).did).toBe('removed')
    expect(entryParts(perk(1, { op: 'sideways', perkName: 'P', target: 'T' })).did).toBe('changed')
    expect(entryParts(perk(1, { perkName: 'P', target: 'T' })).did).toBe('changed')
  })

  it('leaves the quality out when there is none', () => {
    expect(entryParts(perk(1, { op: 'edit', perkName: 'Divine Might', target: 'Heavy Bolt Rifle' })).rest).toBe('Heavy Bolt Rifle')
  })

  it('reads a reverted perk as a struck correction, with the same perk and place', () => {
    expect(entryParts(ev(2, { action: 'reverted' }))).toEqual({ what: 'Divine Might', did: 'correction struck', rest: 'Heavy Bolt Rifle, Relic' })
  })

  it("calls a build deleted by its own author 'their own build'", () => {
    const e = build(3, { title: 'Walking Arsenal', author: { username: 'tam_hesiod' } }, { actor: { id: '4', username: 'tam_hesiod' } })
    expect(entryParts(e)).toEqual({ what: 'Walking Arsenal', did: 'deleted', rest: 'their own build' })
  })

  it('goes by who the author is, not by what they are called, when the record holds both ids', () => {
    // the author has changed their name since the build was posted: it is still their own
    const renamed = build(3, { title: 'Walking Arsenal', author: { id: '4', username: 'tam_hesiod' } }, { actor: { id: '4', username: 'tam_of_the_anvil' } })
    expect(entryParts(renamed).rest).toBe('their own build')
    // two people who are called the same are not the same person
    const namesake = build(3, { title: 'Walking Arsenal', author: { id: '4', username: 'tam_hesiod' } }, { actor: { id: '5', username: 'tam_hesiod' } })
    expect(entryParts(namesake).rest).toBe('build by tam_hesiod')
  })

  it('names the author of a build deleted by someone else, or nothing when there is no author', () => {
    expect(entryParts(build(3, { title: 'Walking Arsenal', author: { username: 'tam_hesiod' } })).rest).toBe('build by tam_hesiod')
    expect(entryParts(build(3, { title: 'Walking Arsenal' })).rest).toBe('')
    expect(entryParts(build(3, { title: 'Walking Arsenal', author: {} })).rest).toBe('')
  })

  it('gives a revoked privilege the person and the reason', () => {
    const e = privilege(4, 'revoked', { username: 'quill_and_cog', reason: 'Three corrections that went against the patch notes.' })
    expect(entryParts(e)).toEqual({
      what: 'quill_and_cog',
      did: 'lost forge privileges',
      rest: 'Three corrections that went against the patch notes.',
    })
  })

  it('gives a reinstated privilege the person and no reason', () => {
    expect(entryParts(privilege(5, 'reinstated', { username: 'quill_and_cog', reason: 'old reason' }))).toEqual({
      what: 'quill_and_cog',
      did: 'given back forge privileges',
      rest: '',
    })
  })

  it('falls back to the entry number and its action when there is no snapshot, for any subject', () => {
    for (const over of [{}, { subject: 'build', action: 'deleted' }, { subject: 'privilege', action: 'revoked' }]) {
      expect(entryParts(ev(7, { snapshot: null, ...over }))).toEqual({ what: 'Entry 7', did: over.action || 'created', rest: '' })
    }
  })

  it('still reads an entry whose snapshot is missing parts', () => {
    expect(entryParts(perk(7, {}))).toEqual({ what: 'Entry 7', did: 'changed', rest: '' })
    expect(entryParts(build(7, {}))).toEqual({ what: 'Entry 7', did: 'deleted', rest: '' })
    expect(entryParts(privilege(7, 'revoked', {}))).toEqual({ what: 'Entry 7', did: 'lost forge privileges', rest: '' })
    expect(entryParts(privilege(7, 'reinstated', {}))).toEqual({ what: 'Entry 7', did: 'given back forge privileges', rest: '' })
  })

  it('falls back to the entry number and its action for a subject or privilege action it does not know', () => {
    expect(entryParts(ev(8, { subject: 'gallery', action: 'created' }))).toEqual({ what: 'Entry 8', did: 'created', rest: '' })
    expect(entryParts(privilege(8, 'paused', { username: 'quill_and_cog' }))).toEqual({ what: 'Entry 8', did: 'paused', rest: '' })
  })
})

describe('entryChange', () => {
  it('gives the old and new wording of an edit', () => {
    expect(entryChange(ev(1))).toEqual({ was: 'old', now: 'new', gone: false })
  })

  it('marks a removal as gone, with the old wording and no new', () => {
    const e = perk(1, { op: 'remove', perkName: 'P', target: 'T', description: null, before: { description: 'old' } })
    expect(entryChange(e)).toEqual({ was: 'old', now: null, gone: true })
  })

  it('gives an added perk no old wording', () => {
    const e = perk(1, { op: 'add', perkName: 'P', target: 'T', description: 'new', before: null })
    expect(entryChange(e)).toEqual({ was: null, now: 'new', gone: false })
  })

  it("reads a strike from the struck correction's own wording back to the wording before it", () => {
    const struck = ev(2, { action: 'reverted', snapshot: { op: 'edit', description: 'new' } })
    expect(entryChange(struck, ev(1))).toEqual({ was: 'new', now: 'old', gone: false })
  })

  it('gives a strike with no partner on the page no wording to go back to', () => {
    const struck = ev(2, { action: 'reverted', snapshot: { op: 'edit', description: 'new' } })
    expect(entryChange(struck)).toEqual({ was: 'new', now: null, gone: false })
    expect(entryChange(struck, ev(1, { snapshot: null }))).toEqual({ was: 'new', now: null, gone: false })
  })

  it('gives a struck removal no wording of its own', () => {
    const struck = ev(2, { action: 'reverted', snapshot: { op: 'remove', description: null } })
    expect(entryChange(struck, ev(1))).toEqual({ was: null, now: 'old', gone: false })
  })

  it('has no change to show for a build, a privilege, or an entry with no snapshot', () => {
    const none = { was: null, now: null, gone: false }
    expect(entryChange(build(1, { title: 'Walking Arsenal' }))).toEqual(none)
    expect(entryChange(privilege(1, 'revoked', { username: 'quill_and_cog' }))).toEqual(none)
    expect(entryChange(ev(1, { snapshot: null }))).toEqual(none)
    expect(entryChange(ev(1, { action: 'reverted', snapshot: null }), ev(2))).toEqual(none)
  })

  it('has no change to show for a perk whose snapshot is missing parts', () => {
    expect(entryChange(perk(1, {}))).toEqual({ was: null, now: null, gone: false })
  })
})

describe('pairStrikes', () => {
  it('pairs a revert with the correction it struck, both ways round', () => {
    const { strikes, struckBy } = pairStrikes([ev(409, { action: 'reverted', subjectId: '77' }), ev(398, { subjectId: '77' }), ev(390, { subjectId: '80' })])
    expect(strikes.get(409)).toBe(398)
    expect(struckBy.get(398)).toBe(409)
    expect(struckBy.has(390)).toBe(false)
    expect(strikes.size).toBe(1)
  })

  it('pairs nothing when the created partner is not in the list', () => {
    const { strikes, struckBy } = pairStrikes([ev(409, { action: 'reverted', subjectId: '77' }), ev(390, { subjectId: '80' })])
    expect(strikes.size).toBe(0)
    expect(struckBy.size).toBe(0)
  })

  it('never pairs a build, whichever side it is on', () => {
    const revertedBuild = pairStrikes([ev(409, { subject: 'build', action: 'reverted', subjectId: '77' }), ev(398, { subjectId: '77' })])
    expect(revertedBuild.strikes.size).toBe(0)
    const createdBuild = pairStrikes([ev(409, { action: 'reverted', subjectId: '77' }), ev(398, { subject: 'build', subjectId: '77' })])
    expect(createdBuild.strikes.size).toBe(0)
  })

  it('pairs nothing in an empty list', () => {
    expect(pairStrikes([])).toEqual({ strikes: new Map(), struckBy: new Map() })
  })
})

describe('revocationEntryId', () => {
  it('finds the entry that recorded a revocation', () => {
    expect(revocationEntryId({ id: 5 }, [ev(405, { subject: 'privilege', action: 'revoked', snapshot: { id: 5 } })])).toBe(405)
  })

  it('finds nothing when no revoked entry carries that revocation', () => {
    const events = [
      ev(405, { subject: 'privilege', action: 'revoked', snapshot: { id: 6 } }),
      ev(406, { subject: 'privilege', action: 'revoked', snapshot: null }),
      ev(407, { subject: 'build', action: 'revoked', snapshot: { id: 5 } }),
    ]
    expect(revocationEntryId({ id: 5 }, events)).toBeNull()
    expect(revocationEntryId({ id: 5 }, [])).toBeNull()
  })

  it('does not take a reinstated entry for the revocation', () => {
    expect(revocationEntryId({ id: 5 }, [ev(405, { subject: 'privilege', action: 'reinstated', snapshot: { id: 5 } })])).toBeNull()
  })
})

describe('days and times', () => {
  it("reads the viewer's own day and clock", () => {
    expect(dayKey(at(2026, 12, 16, 23, 59))).toBe('2026-12-16')
    expect(dayKey(at(2026, 1, 5, 0, 1))).toBe('2026-01-05')
    expect(clock(at(2026, 12, 16, 9, 5))).toBe('09:05')
    expect(clock(at(2026, 12, 16, 23, 59))).toBe('23:59')
  })

  it('writes a day out in British English', () => {
    expect(dayLong('2026-12-16')).toBe('16 December 2026')
    expect(dayShort('2026-12-16')).toBe('16 Dec 2026')
    expect(weekday('2026-12-16')).toBe('Wednesday')
  })

  describe('near', () => {
    const now = new Date(2026, 11, 16, 9)

    it('calls the day of now today and the day before it yesterday', () => {
      expect(near('2026-12-16', now)).toBe('today')
      expect(near('2026-12-15', now)).toBe('yesterday')
    })

    it('calls any other day, including tomorrow, nothing', () => {
      expect(near('2026-12-14', now)).toBe('')
      expect(near('2026-12-17', now)).toBe('')
    })

    it('counts yesterday across a month and a year', () => {
      expect(near('2026-11-30', new Date(2026, 11, 1, 9))).toBe('yesterday')
      expect(near('2025-12-31', new Date(2026, 0, 1, 0, 30))).toBe('yesterday')
    })

    describe('with the real clock', () => {
      afterEach(() => vi.useRealTimers())

      it('takes now from the clock when none is given', () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2026, 11, 16, 9))
        expect(near('2026-12-16')).toBe('today')
        expect(near('2026-12-15')).toBe('yesterday')
        expect(near('2026-12-14')).toBe('')
      })
    })
  })
})

describe('groupByDay', () => {
  it('groups neighbouring entries that share a day, keeping the list order', () => {
    const groups = groupByDay([
      ev(3, { createdAt: at(2026, 12, 16, 15) }),
      ev(2, { createdAt: at(2026, 12, 16, 9) }),
      ev(1, { createdAt: at(2026, 12, 15, 20) }),
    ])
    expect(groups.map((g) => g.day)).toEqual(['2026-12-16', '2026-12-15'])
    expect(groups.map((g) => g.events.length)).toEqual([2, 1])
    expect(groups[0].events.map((e) => e.id)).toEqual([3, 2])
  })

  it('gives no groups for no entries', () => {
    expect(groupByDay([])).toEqual([])
  })
})

describe('runLine', () => {
  it('says how many entries a run covers', () => {
    expect(runLine([])).toBe('No entries')
    expect(runLine([ev(412)])).toBe('Entry 412')
    expect(runLine([ev(412), ev(400), ev(363)])).toBe('Entries 412 to 363')
  })
})

describe('markParts', () => {
  it('marks the matching part in the text own case, whatever case was typed', () => {
    expect(markParts('Heavy Bolt Rifle', 'bolt')).toEqual([
      { t: 'Heavy ', hit: false },
      { t: 'Bolt', hit: true },
      { t: ' Rifle', hit: false },
    ])
  })

  it('marks every match', () => {
    expect(markParts('aXbxc', 'x')).toEqual([
      { t: 'a', hit: false },
      { t: 'X', hit: true },
      { t: 'b', hit: false },
      { t: 'x', hit: true },
      { t: 'c', hit: false },
    ])
  })

  it('has no empty pieces when the match is at either end or the whole text', () => {
    expect(markParts('bolt rifle', 'bolt')).toEqual([{ t: 'bolt', hit: true }, { t: ' rifle', hit: false }])
    expect(markParts('rifle bolt', 'bolt')).toEqual([{ t: 'rifle ', hit: false }, { t: 'bolt', hit: true }])
    expect(markParts('bolt', 'bolt')).toEqual([{ t: 'bolt', hit: true }])
  })

  it('takes regex characters literally', () => {
    expect(markParts('a (b) c', '(b)')).toEqual([
      { t: 'a ', hit: false },
      { t: '(b)', hit: true },
      { t: ' c', hit: false },
    ])
    expect(markParts('a.c abc', 'a.c')).toEqual([
      { t: 'a.c', hit: true },
      { t: ' abc', hit: false },
    ])
    expect(markParts('x \\ y', '\\')).toEqual([
      { t: 'x ', hit: false },
      { t: '\\', hit: true },
      { t: ' y', hit: false },
    ])
  })

  it('marks nothing for a blank or missing query', () => {
    expect(markParts('abc', '  ')).toEqual([{ t: 'abc', hit: false }])
    expect(markParts('abc', '')).toEqual([{ t: 'abc', hit: false }])
    expect(markParts('abc', null)).toEqual([{ t: 'abc', hit: false }])
    expect(markParts('abc')).toEqual([{ t: 'abc', hit: false }])
  })

  it('ignores spaces around the query, as the server does', () => {
    expect(markParts('Heavy Bolt Rifle', ' bolt ')).toEqual([
      { t: 'Heavy ', hit: false },
      { t: 'Bolt', hit: true },
      { t: ' Rifle', hit: false },
    ])
  })

  it('gives no parts for no text', () => {
    expect(markParts(null, 'x')).toEqual([])
    expect(markParts(undefined, 'x')).toEqual([])
    expect(markParts('', 'x')).toEqual([])
    expect(markParts('', '')).toEqual([])
  })

  it('reads a number as its digits', () => {
    expect(markParts(412, '1')).toEqual([
      { t: '4', hit: false },
      { t: '1', hit: true },
      { t: '2', hit: false },
    ])
  })
})
