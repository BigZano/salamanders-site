import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// The maintainer's merge gate. Its order matters: the build, and the check of the policy in it, are quick and run first, so a
// bad policy is found before the slower suite and coverage runs; and the one dist they make is what the archive scan reads.
// Mutation testing is not part of it: it runs once, when a piece of work is finished, on the lines that work changed
// (scripts/mutation-changed.mjs).
const hook = readFileSync(new URL('../.husky/pre-push', import.meta.url), 'utf8')
const lines = hook.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
const at = (text) => lines.findIndex((line) => line.includes(text))

describe('pre-push hook', () => {
  it('builds and checks the Content-Security-Policy before it runs the tests and the coverage', () => {
    const check = at('node scripts/check-csp.mjs dist')
    expect(check).toBeGreaterThan(-1)
    expect(lines[check]).toMatch(/bun run build.*&&.*node scripts\/check-csp\.mjs dist.*\|\|\s*exit 1/)
    for (const slow of ['bun run test', 'bun run test:coverage']) {
      expect(at(slow)).toBeGreaterThan(-1)
      expect(check).toBeLessThan(at(slow))
    }
  })

  // Bun is not a dependency of this repository: `bun install` puts none in node_modules, so a path into it is one a fresh
  // clone and a CI runner do not have. The hook's PATH line still lets a Bun that someone did put there win.
  it('runs the smoke check on the Bun the PATH has, first, and names no Bun inside node_modules', () => {
    expect(lines[at('librariusRegexSmoke.js')]).toBe('bun server/src/librariusRegexSmoke.js || exit 1')
    expect(at('librariusRegexSmoke.js')).toBeLessThan(at('bun run build'))
    expect(at('export PATH="$PWD/node_modules/.bin:$PATH"')).toBeLessThan(at('librariusRegexSmoke.js'))
    expect(lines.filter((line) => /node_modules\/\.bin\/bun/.test(line))).toEqual([])
  })

  it('says so and stops when no Bun is on the PATH, before it runs anything', () => {
    const guard = at('command -v bun')
    expect(guard).toBeGreaterThan(at('export PATH="$PWD/node_modules/.bin:$PATH"'))
    expect(guard).toBeLessThan(at('librariusRegexSmoke.js'))
    expect(hook).toMatch(/if ! command -v bun >\/dev\/null 2>&1; then\n(?: {2}echo "[^"\n]+" >&2\n)+ {2}exit 1\nfi\n/)
  })

  // The linter takes seconds and reads the source, not the build: it runs before the build, so a mistake it can see is not
  // found only after the minutes the suite and the coverage take.
  it('lints after the smoke check and before the build, the suite and the coverage', () => {
    const lint = at('bun run lint')
    expect(lines[lint]).toBe('bun run lint || exit 1')
    expect(lint).toBeGreaterThan(at('librariusRegexSmoke.js'))
    expect(lint).toBeLessThan(at('bun run build'))
    expect(hook.match(/bun run lint/g)).toHaveLength(1)
  })

  it('checks the formatting right after the lint, and before the build', () => {
    const format = at('bun run format:check')
    expect(lines[format]).toBe('bun run format:check || exit 1')
    expect(format).toBe(at('bun run lint') + 1)
    expect(format).toBeLessThan(at('bun run build'))
    // It checks; it does not write: a push must not change the files it is pushing.
    expect(lines.filter((line) => /bun run format(?!:check)|prettier.*--write/.test(line))).toEqual([])
  })

  it('runs no mutation testing', () => {
    expect(lines.filter((line) => /mutation|stryker/i.test(line))).toEqual([])
  })

  it('builds once: the archive scan reads the dist the policy check read', () => {
    expect(hook.match(/bun run build/g)).toHaveLength(1)
    const scan = lines.find((line) => line.includes('scan-dist.mjs'))
    expect(scan).toBeDefined()
    expect(scan).toContain('--sentinels-from archive-export')
    expect(scan).toMatch(/\|\| exit 1/)
    expect(at('scan-dist.mjs')).toBeGreaterThan(at('node scripts/check-csp.mjs dist'))
  })

  it('still scans only where the plaintext export is', () => {
    expect(hook).toMatch(/if \[ -d archive-export \]; then[\s\S]*scan-dist\.mjs[\s\S]*fi/)
  })

  it('stops at the first failure', () => {
    for (const run of lines.filter((line) => /^(bun run|node scripts)/.test(line.trim()))) expect(run).toMatch(/\|\| exit 1$/)
  })
})
