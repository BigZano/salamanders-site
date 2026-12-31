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

  // Every block that is the book itself, alone or listed with .ledger-scope (not `.ledger-book > :first-child`, which is a pane).
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const bookBlocks = () =>
    [...bare.matchAll(/((?:\.ledger-scope,\s*)?\.ledger-book)\s*\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].replace(/\s+/g, ' '), body: m[2] }))

  it('never clips the book itself, which would hide the mountain from its panes', () => {
    const books = bookBlocks()
    // the variables (with .ledger-scope), the frame, and the phone block that sets the narrower variables
    expect(books).toHaveLength(3)
    for (const b of books) expect(b.body, b.selector).not.toMatch(/clip-path/)
  })

  it('gives its variables to .ledger-scope too, and keeps the frame on the book alone', () => {
    const books = bookBlocks()
    const scoped = books.filter((b) => b.selector === '.ledger-scope, .ledger-book')
    // the base values and the phone's narrower ones are declared on both selectors
    expect(scoped).toHaveLength(2)
    for (const b of scoped) {
      expect(b.body).toMatch(/--ledger-no:/)
      expect(b.body).toMatch(/--ledger-edge:/)
      expect(b.body).not.toMatch(/border-image|padding:|position:/)
    }
    expect(scoped[0].body).toMatch(/--ledger-fill:/)
    const frame = books.find((b) => b.selector === '.ledger-book')
    expect(frame.body).toMatch(/border-image/)
    expect(frame.body).not.toMatch(/--ledger-[a-z-]+\s*:/)
  })
})
