import { describe, it, expect } from 'vitest'
import { findMeTarget, hashTarget, openableKeysOf } from './rosterActions'

const ME = '200000000000000001'
const NOT_ON_ROLL = 'You are not on the roll. Check your Legion and rank roles in Discord.'
const viewWith = (entries) => ({ index: new Map(entries) })

describe('openableKeysOf', () => {
  it('gives the keys the view can open', () => {
    expect(openableKeysOf({ openableKeys: ['company-3', 'forge'] })).toEqual(['company-3', 'forge'])
  })

  it('gives none before a view has arrived, or for a view that lists none', () => {
    expect(openableKeysOf(null)).toEqual([])
    expect(openableKeysOf(undefined)).toEqual([])
    expect(openableKeysOf({})).toEqual([])
  })
})

describe('findMeTarget', () => {
  it('sends a member of a company to their bar', () => {
    expect(findMeTarget(viewWith([[ME, 'company-3']]), ME)).toEqual({ key: 'company-3', bar: true })
  })

  it('sends a member of High Command to High Command, which has no bar to open', () => {
    expect(findMeTarget(viewWith([[ME, 'high-command']]), ME)).toEqual({ key: 'high-command', bar: false })
  })

  it('says the viewer is not on the roll when the view does not list them', () => {
    expect(findMeTarget(viewWith([['200000000000000002', 'company-3']]), ME)).toEqual({ message: NOT_ON_ROLL })
  })

  it('says the same with no view, a view with no index (the public view), or no viewer', () => {
    expect(findMeTarget(null, ME)).toEqual({ message: NOT_ON_ROLL })
    expect(findMeTarget({ branches: [] }, ME)).toEqual({ message: NOT_ON_ROLL })
    expect(findMeTarget(viewWith([[ME, 'company-3']]), null)).toEqual({ message: NOT_ON_ROLL })
  })

  it('does not look up a viewer with an empty id, even in an index that has one', () => {
    expect(findMeTarget(viewWith([['', 'company-3']]), '')).toEqual({ message: NOT_ON_ROLL })
  })
})

describe('hashTarget', () => {
  it('lands an article id on the article and its branch', () => {
    expect(hashTarget('#third')).toEqual({ id: 'third', key: 'company-3' })
    expect(hashTarget('#armoury')).toEqual({ id: 'armoury', key: 'forge' })
    expect(hashTarget('#high-command')).toEqual({ id: 'high-command', key: 'high-command' })
    expect(hashTarget('#muster')).toEqual({ id: 'muster', key: 'unassigned' })
  })

  it.each([[''], ['#'], [null], [undefined], ['#access_token=abc'], ['#company-3'], ['#nowhere'], ['#constructor'], ['#%E0%A4%A']])('lands nowhere for %j', (hash) => {
    expect(hashTarget(hash)).toBeNull()
  })
})
