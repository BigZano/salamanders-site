import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

// The API's image is built on the machine that runs it (server/README.md), from server/Dockerfile. Without a lockfile each
// build asked the registry for the newest `pg` that its range allows, and for the newest of everything `pg` needs: two builds
// of one commit could hold different code, and a build on a new host would hold code that no one had run. These tests pin
// that the lockfile is there, is the one package.json asks for, and is what the image is built from, to the letter.
const read = (path) => {
  const url = new URL(`../server/${path}`, import.meta.url)
  return existsSync(url) ? readFileSync(url, 'utf8') : ''
}
const dockerfile = read('Dockerfile')
const manifest = JSON.parse(read('package.json'))
// bun.lock is JSON with a comma after the last entry of a list.
const lockText = read('bun.lock')
const lock = lockText === '' ? null : JSON.parse(lockText.replace(/,(\s*[}\]])/g, '$1'))
const steps = dockerfile.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))

describe('the API image is built from a lockfile', () => {
  it('has a lockfile for the dependencies package.json names, at the ranges it names', () => {
    expect(lock).not.toBeNull()
    expect(lock.workspaces[''].dependencies).toEqual(manifest.dependencies)
  })

  it('locks every package to one version with a checksum', () => {
    const packages = Object.entries(lock?.packages ?? {})
    expect(packages.length).toBeGreaterThan(0)
    expect(Object.keys(lock.packages)).toEqual(expect.arrayContaining(Object.keys(manifest.dependencies)))
    for (const [name, entry] of packages) {
      expect(entry[0], name).toMatch(/^(@[^@/]+\/)?[^@/]+@\d+\.\d+\.\d+/)
      expect(entry.at(-1), name).toMatch(/^sha512-[A-Za-z0-9+/]+=*$/)
    }
  })

  // `COPY package.json bun.lock* ./` copies nothing for a lockfile that is not there, and says nothing.
  it('copies the lockfile by its name, so a build without one stops', () => {
    expect(steps).toContain('COPY package.json bun.lock ./')
    expect(dockerfile).not.toMatch(/bun\.lock[*?]/)
  })

  it('installs what the lockfile says and nothing else, and no development dependencies', () => {
    const installs = steps.filter((l) => /\bbun (install|add|i)\b/.test(l))
    expect(installs).toEqual(['RUN bun install --production --frozen-lockfile'])
  })

  it('copies the lockfile before it installs, and the source after', () => {
    const at = (text) => steps.findIndex((l) => l.includes(text))
    expect(at('COPY package.json bun.lock ./')).toBeGreaterThan(-1)
    expect(at('COPY package.json bun.lock ./')).toBeLessThan(at('bun install'))
    expect(at('bun install')).toBeLessThan(at('COPY src ./src'))
  })

  it('is built on the Bun the lockfile was written with', () => {
    expect(steps[0]).toBe('FROM oven/bun:1.4.4-alpine')
  })
})
