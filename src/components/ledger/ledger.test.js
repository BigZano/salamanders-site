import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// The ledger look is one stylesheet, so these tests read it (and the token sheet) as text, as History.test.js
// reads its component's source.
const css = readFileSync(new URL('./ledger.css', import.meta.url), 'utf8')
const style = readFileSync(new URL('../../style.css', import.meta.url), 'utf8')

describe('ledger.css', () => {
  it('writes no colour of its own outside the two pictures', () => {
    const bare = css.replace(/url\("data:image\/svg\+xml,[^"]*"\)/g, '')
    expect(bare).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(bare).not.toMatch(/rgba?\(/)
    expect(bare).not.toMatch(/border-left/)
  })

  it('holds every colour inside a picture equal to a token', () => {
    const tokens = new Set(
      [...style.matchAll(/--color-[a-z0-9-]+:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1].toLowerCase()),
    )
    const used = [...css.matchAll(/%23([0-9a-fA-F]{6})/g)].map((m) => `#${m[1].toLowerCase()}`)
    expect(used.length).toBeGreaterThan(0)
    for (const c of used) expect(tokens.has(c), c).toBe(true)
  })

  it('takes its density from the one token', () => {
    expect(css).toMatch(/var\(--pane-dense\)/)
    expect(style).toMatch(/--pane-dense:\s*0\.85/)
    expect(style).toMatch(/@media \(max-width: 600px\)[^}]*\{[^}]*--pane-dense:\s*0\.9/s)
  })

  it('blurs only on screens wider than a phone', () => {
    const outside = css.replace(/@media \(min-width: 601px\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, '')
    expect(css).toMatch(/backdrop-filter/)
    expect(outside).not.toMatch(/backdrop-filter/)
  })

  it('never clips the book itself, which would hide the mountain from its panes', () => {
    const book = css.match(/\.ledger-book\s*\{[^}]*\}/)?.[0] ?? ''
    expect(book).not.toBe('')
    expect(book).not.toMatch(/clip-path/)
  })
})
