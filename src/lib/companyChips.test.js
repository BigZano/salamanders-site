import { describe, it, expect } from 'vitest'
import { chipInfo, myCompanyBranch } from './companyChips'

const branch = (count, vacant = false) => ({ count, head: { vacant } })

describe('chipInfo', () => {
  it('says nothing without a branch', () => {
    expect(chipInfo(null)).toEqual({ count: null, vacant: false, mine: false, hidden: '' })
  })
  it('counts many members', () => {
    expect(chipInfo(branch(28))).toEqual({ count: 28, vacant: false, mine: false, hidden: ', 28 members' })
  })
  it('says "1 member" for one', () => {
    expect(chipInfo(branch(1)).hidden).toBe(', 1 member')
  })
  it('keeps a count of 0', () => {
    expect(chipInfo(branch(0))).toMatchObject({ count: 0, hidden: ', 0 members' })
  })
  it('marks a vacant head post', () => {
    expect(chipInfo(branch(28, true))).toMatchObject({ vacant: true, hidden: ', 28 members, head post vacant' })
  })
  it('marks the viewer\'s own company last', () => {
    expect(chipInfo(branch(5, true), true)).toMatchObject({ mine: true, hidden: ', 5 members, head post vacant, your company' })
    expect(chipInfo(branch(5), true).hidden).toBe(', 5 members, your company')
  })
  it('takes a branch with no head as not vacant', () => {
    expect(chipInfo({ count: 2 })).toEqual({ count: 2, vacant: false, mine: false, hidden: ', 2 members' })
  })
  it('can mark mine without a branch', () => {
    expect(chipInfo(null, true).hidden).toBe(', your company')
  })
})

describe('myCompanyBranch', () => {
  const index = new Map([['200000000000000001', 'company-3'], ['200000000000000002', 'high-command']])
  it('finds the viewer\'s branch in full mode', () => {
    expect(myCompanyBranch('full', index, '200000000000000001')).toBe('company-3')
  })
  it('is null in public or none mode', () => {
    expect(myCompanyBranch('public', index, '200000000000000001')).toBeNull()
    expect(myCompanyBranch('none', index, '200000000000000001')).toBeNull()
  })
  it('is null for a viewer not on the roll, a missing id or index, or High Command only', () => {
    expect(myCompanyBranch('full', index, '200000000000000009')).toBeNull()
    expect(myCompanyBranch('full', index, null)).toBeNull()
    expect(myCompanyBranch('full', undefined, '200000000000000001')).toBeNull()
    expect(myCompanyBranch('full', index, '200000000000000002')).toBeNull()
  })
})
