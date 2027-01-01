import { describe, it, expect } from 'vitest'
import { wordDiff } from './wordDiff'

const flags = (list) => list.map((w) => w.same)

describe('wordDiff', () => {
  it('marks only the words that changed', () => {
    const d = wordDiff('rises by 10% for 5 seconds', 'rises by 15% for 8 seconds')
    expect(d.was.map((w) => w.t)).toEqual(['rises', 'by', '10%', 'for', '5', 'seconds'])
    expect(flags(d.was)).toEqual([true, true, false, true, false, true])
    expect(d.now.map((w) => w.t)).toEqual(['rises', 'by', '15%', 'for', '8', 'seconds'])
    expect(flags(d.now)).toEqual([true, true, false, true, false, true])
  })

  it('treats nothing as no words', () => {
    expect(wordDiff(null, undefined)).toEqual({ was: [], now: [] })
    expect(wordDiff('a b', '')).toEqual({ was: [{ t: 'a', same: false }, { t: 'b', same: false }], now: [] })
  })

  it('collapses runs of whitespace and newlines', () => {
    expect(wordDiff('a\n\n b', 'a b').was.every((w) => w.same)).toBe(true)
  })

  it('keeps words that were only added or only taken out on their own side', () => {
    const d = wordDiff('a c', 'a b c')
    expect(d.was).toEqual([{ t: 'a', same: true }, { t: 'c', same: true }])
    expect(d.now).toEqual([{ t: 'a', same: true }, { t: 'b', same: false }, { t: 'c', same: true }])
    const e = wordDiff('a b c', 'a c')
    expect(e.was).toEqual([{ t: 'a', same: true }, { t: 'b', same: false }, { t: 'c', same: true }])
    expect(e.now).toEqual([{ t: 'a', same: true }, { t: 'c', same: true }])
  })

  it('gives up comparing past 250,000 word pairs and marks everything changed', () => {
    const long = Array.from({ length: 600 }, (_, i) => `w${i}`).join(' ')
    const d = wordDiff(long, long) // 600 x 600 = 360,000 pairs
    expect(d.was).toHaveLength(600)
    expect(d.was.every((w) => !w.same)).toBe(true)
    expect(d.now.every((w) => !w.same)).toBe(true)
  })

  it('still compares at exactly 250,000 word pairs', () => {
    const long = Array.from({ length: 500 }, (_, i) => `w${i}`).join(' ')
    const d = wordDiff(long, long) // 500 x 500 = 250,000 pairs
    expect(d.was.every((w) => w.same)).toBe(true)
  })

  it('copes with one unbroken 400-character string', () => {
    const d = wordDiff('x'.repeat(400), 'y'.repeat(400))
    expect(d.was).toEqual([{ t: 'x'.repeat(400), same: false }])
    expect(d.now).toEqual([{ t: 'y'.repeat(400), same: false }])
  })
})
