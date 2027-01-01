import { describe, it, expect, vi } from 'vitest'
import fixture from '../data/roster.fixture.json'
import { publicRoster } from '../../server/src/rosterPublic.js'
import { buildRosterView, heatAt } from './rosterView'
import { buildPublicView } from './rosterPublicView'

const snapOf = (roster = fixture.roster) => ({ fetchedAt: roster.fetchedAt, stale: roster.stale, ...publicRoster(roster) })
const rank = (key, tier = 1, extra = {}) => ({ key, label: key.toUpperCase(), tier, ...extra })
const branch = (key, over = {}) => ({
  key,
  kind: 'company',
  label: key,
  number: 3,
  head: { rank: rank('captain'), vacant: false, members: [{ name: 'Cap A' }] },
  aside: 0,
  rows: [],
  ...over,
})
const hand = (branches, highCommand = []) => ({ fetchedAt: 'f', stale: false, highCommand, branches })

describe('buildPublicView: against the full synthetic fixture', () => {
  const pub = buildPublicView(snapOf())
  const mem = buildRosterView(fixture.roster)

  it('has the same branches in the same order, with the same sigils', () => {
    expect(pub.branches.map((b) => b.key)).toEqual(mem.branches.map((b) => b.key))
    expect(pub.branches.map((b) => b.sigil)).toEqual(mem.branches.map((b) => b.sigil))
  })

  it('agrees with the member view on count, openable, head and vacancy for every branch', () => {
    pub.branches.forEach((b, i) => {
      const m = mem.branches[i]
      expect(b.count, b.key).toBe(m.count)
      expect(b.openable, b.key).toBe(m.openable)
      expect(b.head.vacant, b.key).toBe(m.head.vacant)
      expect(b.head.more, b.key).toBe(m.head.more)
      expect(b.head.rank, b.key).toEqual(m.head.rank)
      expect(b.head.shown.map((x) => x.name), b.key).toEqual(m.head.shown.map((x) => x.name))
    })
    expect(pub.openableKeys).toEqual(mem.openableKeys.filter((k) => k !== 'unassigned'))
  })

  it('agrees with the member view on the High Command banner', () => {
    expect(pub.banner.hero.rank).toEqual(mem.banner.hero.rank)
    expect(pub.banner.hero.member.name).toBe(mem.banner.hero.member.name)
    expect(pub.banner.court.map((r) => [r.rank.key, r.members.map((m) => m.name)])).toEqual(
      mem.banner.court.map((r) => [r.rank.key, r.members.map((m) => m.name)]),
    )
  })

  it('gives every named person a local key that is not a Discord id, unique across the page', () => {
    const people = [
      pub.banner.hero.member,
      ...pub.banner.court.flatMap((r) => r.members),
      ...pub.branches.flatMap((b) => [...b.head.members, ...(b.extraHeads?.members ?? [])]),
    ]
    const ids = people.map((p) => p.id)
    expect(ids.every((id) => id.startsWith('pub-') && !/\d{17,20}/.test(id))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('passes fetchedAt and stale through', () => {
    expect(pub.fetchedAt).toBe(fixture.roster.fetchedAt)
    expect(pub.stale).toBe(false)
    expect(buildPublicView({ ...snapOf(), stale: true }).stale).toBe(true)
  })
})

describe('buildPublicView: the cases the fixture does not pin', () => {
  it('names every head holder; the bar shows two and the rest are the extra heads', () => {
    const view = buildPublicView(hand([
      branch('venerable-dreadnoughts', { kind: 'dreadnoughts', number: undefined, head: { rank: rank('venerable-dreadnought'), vacant: false, members: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] } }),
    ]))
    const b = view.branches[0]
    expect(b.head.shown.map((m) => m.name)).toEqual(['A', 'B'])
    expect(b.head.more).toBe(2)
    expect(b.extraHeads.rank.key).toBe('venerable-dreadnought')
    expect(b.extraHeads.members.map((m) => m.name)).toEqual(['C', 'D'])
    expect(b.openable).toBe(true) // nothing else to show, but the extra heads are reachable
    expect(b.shape).toEqual([])
    expect(b.count).toBe(4)
  })

  it('has no extra heads for two or fewer, and an unopenable branch with nothing below the head', () => {
    const b = buildPublicView(hand([branch('company-1', { head: { rank: rank('captain'), vacant: false, members: [{ name: 'A' }, { name: 'B' }] } })])).branches[0]
    expect(b.extraHeads).toBeNull()
    expect(b.openable).toBe(false)
    expect(b.head.more).toBe(0)
  })

  it('keeps a vacant head and an acting head distinct, and counts a vacant branch as nobody', () => {
    const view = buildPublicView(hand([
      branch('company-6', { head: { rank: rank('captain'), vacant: true, members: [] } }),
      branch('company-2', { head: { rank: rank('captain'), vacant: false, members: [{ name: 'Acting One', acting: true }] } }),
    ]))
    const [vacant, acting] = view.branches
    expect(vacant.head.vacant).toBe(true)
    expect(vacant.count).toBe(0)
    expect(acting.head.vacant).toBe(false)
    expect(acting.head.members[0]).toMatchObject({ name: 'Acting One', acting: true })
  })

  it('turns rows and aside into counted shape rows, in ladder order, with heat and no names', () => {
    const b = buildPublicView(hand([
      branch('company-3', { aside: 2, rows: [{ rank: rank('sergeant', 3), count: 6 }, { rank: rank('terminator', 4, { lateral: true }), count: 1 }, { rank: rank('scout', 7), count: 12 }] }),
    ])).branches[0]
    expect(b.shape.map((s) => [s.label, s.count])).toEqual([['Honoured Dreadnoughts', 2], ['SERGEANT', 6], ['TERMINATOR', 1], ['SCOUT', 12]])
    expect(b.shape[0].aside).toBe(true)
    expect(b.shape[2].lateral).toBe(true)
    expect(b.shape.map((s) => s.s)).toEqual([0, 1, 2, 3])
    for (const s of b.shape) expect('members' in s).toBe(false)
    // Two steps (Sergeant, Scout) share the ramp at 1/2 and 2/2; the aside sits half a step above the first,
    // the lateral Terminator half a step below the Sergeant. hp and hn are the spine to the row and on from it.
    const at = (h, hp, hn) => ({ h: heatAt(h), hp: heatAt(hp), hn: heatAt(hn) })
    expect(b.shape.map((s) => s.heat)).toEqual([at(0.25, 0, 0.5), at(0.5, 0, 1), at(0.75, 0.5, 1), at(1, 0.5, 1)])
    expect(b.count).toBe(1 + 2 + 6 + 1 + 12)
    expect(b.openable).toBe(true)
  })

  it('grades a lone step, and a ladder of three, along the same ramp', () => {
    const at = (h, hp, hn) => ({ h: heatAt(h), hp: heatAt(hp), hn: heatAt(hn) })
    const heats = (rows, aside = 0) => buildPublicView(hand([branch('company-3', { aside, rows })])).branches[0].shape.map((s) => s.heat)
    expect(heats([{ rank: rank('scout', 7), count: 3 }])).toEqual([at(1, 0, 1)])
    expect(heats([], 2)).toEqual([at(0.5, 0, 1)]) // nothing but the aside: half of a single step
    expect(heats([3, 5, 7].map((t) => ({ rank: rank(`r${t}`, t), count: 1 })))).toEqual([at(1 / 3, 0, 2 / 3), at(2 / 3, 1 / 3, 1), at(1, 2 / 3, 1)])
  })

  it('passes a head or High Command rank on by its known fields only, so nothing a later server adds rides along', () => {
    const extra = { key: 'captain', label: 'Captain', tier: 1, roleId: '900000000000000099', note: 'internal' }
    const view = buildPublicView(hand(
      [branch('venerable-dreadnoughts', { head: { rank: extra, vacant: false, members: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] } })],
      [{ rank: extra, members: [{ name: 'M1' }, { name: 'M2' }] }, { rank: { ...extra, key: 'pyre-guard' }, members: [{ name: 'P1' }] }],
    ))
    const known = { key: 'captain', label: 'Captain', tier: 1 }
    const b = view.branches[0]
    expect(b.head.rank).toStrictEqual(known)
    expect(b.extraHeads.rank).toStrictEqual(known)
    expect(view.banner.hero.rank).toStrictEqual(known)
    expect(view.banner.court.map((r) => r.rank)).toStrictEqual([known, { ...known, key: 'pyre-guard' }])
  })

  it('keeps a company number and gives other branches null', () => {
    const view = buildPublicView(hand([branch('company-3'), branch('forge', { kind: 'specialty', number: undefined })]))
    expect(view.branches[0].number).toBe(3)
    expect(view.branches[1].number).toBeNull()
    expect(view.branches[1].sigil).toBe('M')
    expect(buildPublicView(hand([branch('mystery')])).branches[0].sigil).toBe('')
  })

  it('builds the banner from the first held High Command rank, and an empty one from nothing', () => {
    const view = buildPublicView(hand([], [
      { rank: rank('chapter-master', 1), members: [{ name: 'M1' }, { name: 'M2' }] },
      { rank: rank('empty-rank', 2), members: [] },
      { rank: rank('pyre-guard', 3), members: [{ name: 'P1' }] },
    ]))
    expect(view.banner.hero.member.name).toBe('M1')
    expect(view.banner.court.map((r) => [r.rank.key, r.members.map((m) => m.name)])).toEqual([['chapter-master', ['M2']], ['pyre-guard', ['P1']]])
    expect(buildPublicView(hand([])).banner).toEqual({ hero: null, court: [] })
    expect(buildPublicView(hand([], [{ rank: rank('chapter-master'), members: [{ name: 'Only' }] }])).banner.court).toEqual([])
  })

  it('keeps a name as text and does not touch its input', () => {
    const input = hand([branch('company-3', { head: { rank: rank('captain'), vacant: false, members: [{ name: '<b>x</b>' }] } })])
    const before = structuredClone(input)
    expect(buildPublicView(input).branches[0].head.members[0].name).toBe('<b>x</b>')
    expect(input).toEqual(before)
  })
})

describe('buildPublicView: the whole shape, keys present and absent', () => {
  const at = (h, hp, hn) => ({ h: heatAt(h), hp: heatAt(hp), hn: heatAt(hn) })

  const cap = { key: 'captain', label: 'CAPTAIN', tier: 1 }
  const people = [{ id: 'pub-company-3-captain-0', name: 'Cap A' }]
  const input = () => hand([branch('company-3', { aside: 1, rows: [{ rank: rank('sergeant', 3), count: 2 }, { rank: rank('terminator', 4, { lateral: true }), count: 1 }] })])
  const whole = () => ({
    fetchedAt: 'f',
    stale: false,
    banner: { hero: null, court: [] },
    openableKeys: ['company-3'],
    branches: [
      {
        key: 'company-3',
        kind: 'company',
        label: 'company-3',
        number: 3,
        sigil: 'III',
        count: 5,
        openable: true,
        head: { rank: cap, vacant: false, members: people, shown: people, more: 0 },
        ladder: [],
        shape: [
          { key: 'aside', label: 'Honoured Dreadnoughts', count: 1, aside: true, s: 0, heat: at(0.5, 0, 1) },
          { key: 'sergeant', label: 'SERGEANT', count: 2, tier: 3, s: 1, heat: at(1, 0, 2) },
          { key: 'terminator', label: 'TERMINATOR', count: 1, tier: 4, lateral: true, s: 2, heat: at(1.5, 1, 2) },
        ],
        extraHeads: null,
      },
    ],
  })

  it('gives a branch exactly these fields, with no ladder and no optional keys it was not sent', () => {
    expect(buildPublicView(input())).toStrictEqual(whole())
  })

  // The Companies page imports this module lazily, so some test files first load it inside a test. Load it afresh here too,
  // so what the module sets up as it loads (the Honoured Dreadnoughts label, the rank and people helpers) is pinned by a test of its own.
  it('builds the same from a fresh load of the module', async () => {
    vi.resetModules()
    const fresh = await import('./rosterPublicView')
    expect(fresh.buildPublicView(input())).toStrictEqual(whole())
    const banner = fresh.buildPublicView(hand([], [{ rank: rank('chapter-master'), members: [{ name: 'M1', acting: true }] }])).banner
    expect(banner).toStrictEqual({ hero: { rank: { key: 'chapter-master', label: 'CHAPTER-MASTER', tier: 1 }, member: { id: 'pub-high-command-chapter-master-0', name: 'M1', acting: true } }, court: [] })
  })

  it('pins the heat of a ladder of two with a lateral between and after, step by step', () => {
    const b = buildPublicView(hand([branch('company-3', { rows: [
      { rank: rank('a', 2), count: 1 },
      { rank: rank('lat', 3, { lateral: true }), count: 1 },
      { rank: rank('b', 4), count: 1 },
      { rank: rank('lat2', 5, { lateral: true }), count: 1 },
    ] })])).branches[0]
    expect(b.shape.map((s) => s.heat)).toEqual([at(0.5, 0, 1), at(0.75, 0.5, 1), at(1, 0.5, 1.5), at(1.25, 1, 1.5)])
  })

  it('grades only laterals as half steps on a ramp of one', () => {
    const b = buildPublicView(hand([branch('company-3', { rows: [{ rank: rank('lat', 3, { lateral: true }), count: 2 }] })])).branches[0]
    expect(b.shape).toStrictEqual([{ key: 'lat', label: 'LAT', count: 2, tier: 3, lateral: true, s: 0, heat: at(0.5, 0, 1) }])
  })

  it('marks no one acting who was not sent as acting', () => {
    const view = buildPublicView(hand([branch('company-3', { head: { rank: rank('captain'), vacant: false, members: [{ name: 'A', acting: false }, { name: 'B', acting: true }] } })]))
    expect(view.branches[0].head.members).toStrictEqual([{ id: 'pub-company-3-captain-0', name: 'A' }, { id: 'pub-company-3-captain-1', name: 'B', acting: true }])
  })

  it('names the High Command banner with local keys by rank', () => {
    const banner = buildPublicView(hand([], [{ rank: rank('chapter-master'), members: [{ name: 'M1' }, { name: 'M2', acting: true }] }, { rank: rank('pyre-guard', 2), members: [{ name: 'P1' }] }])).banner
    expect(banner).toStrictEqual({
      hero: { rank: { key: 'chapter-master', label: 'CHAPTER-MASTER', tier: 1 }, member: { id: 'pub-high-command-chapter-master-0', name: 'M1' } },
      court: [
        { rank: { key: 'chapter-master', label: 'CHAPTER-MASTER', tier: 1 }, members: [{ id: 'pub-high-command-chapter-master-1', name: 'M2', acting: true }] },
        { rank: { key: 'pyre-guard', label: 'PYRE-GUARD', tier: 2 }, members: [{ id: 'pub-high-command-pyre-guard-0', name: 'P1' }] },
      ],
    })
  })
})

describe('buildPublicView: hostile snapshots, as the code takes them today', () => {
  it('takes an empty snapshot as nothing to show', () => {
    expect(buildPublicView(hand([], []))).toStrictEqual({ fetchedAt: 'f', stale: false, banner: { hero: null, court: [] }, branches: [], openableKeys: [] })
  })

  it('keeps a rank counted as 0 as a row, on the ramp like any other', () => {
    const b = buildPublicView(hand([branch('company-3', { rows: [{ rank: rank('sergeant', 3), count: 0 }] })])).branches[0]
    expect(b.shape.map((s) => [s.key, s.count, s.heat])).toEqual([['sergeant', 0, { h: heatAt(1), hp: heatAt(0), hn: heatAt(2) }]])
    expect(b.count).toBe(1)
    expect(b.openable).toBe(true)
  })

  it('shows no Honoured Dreadnoughts row for an aside of 0', () => {
    const view = buildPublicView(hand([branch('company-3', { aside: 0 }), branch('company-4', { aside: 1 })]))
    const b = view.branches[0]
    expect(view.openableKeys).toEqual(['company-4']) // only the branch with something to open
    expect(b.shape).toEqual([])
    expect(b.openable).toBe(false)
    expect(b.count).toBe(1)
  })

  it('keeps branches that share a key, in the order sent', () => {
    const view = buildPublicView(hand([
      branch('company-3', { label: 'first', rows: [{ rank: rank('sergeant', 3), count: 1 }] }),
      branch('company-3', { label: 'second', rows: [{ rank: rank('sergeant', 3), count: 2 }] }),
    ]))
    expect(view.branches.map((b) => [b.key, b.label, b.count])).toEqual([['company-3', 'first', 2], ['company-3', 'second', 3]])
    expect(view.openableKeys).toEqual(['company-3', 'company-3'])
  })

  it('names three or more holders of a vacant head on the bar, but counts none and keeps no extra heads', () => {
    const b = buildPublicView(hand([branch('company-6', { head: { rank: rank('captain'), vacant: true, members: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] } })])).branches[0]
    expect(b.head.vacant).toBe(true)
    expect(b.head.shown.map((m) => m.name)).toEqual(['A', 'B'])
    expect(b.head.more).toBe(1)
    expect(b.extraHeads).toBeNull()
    expect(b.count).toBe(0)
    expect(b.openable).toBe(false)
  })

  it('gives a head of three exactly one extra, keyed past the two shown', () => {
    const b = buildPublicView(hand([branch('company-1', { head: { rank: rank('captain'), vacant: false, members: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] } })])).branches[0]
    expect(b.extraHeads).toStrictEqual({ rank: { key: 'captain', label: 'CAPTAIN', tier: 1 }, members: [{ id: 'pub-company-1-captain-2', name: 'C' }] })
    expect(b.head.more).toBe(1)
    expect(b.openable).toBe(true)
  })
})
