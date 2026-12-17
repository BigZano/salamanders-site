import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

// The lint workflow runs code from contributors' forks, as the pull-request check does (pr-check-workflow.test.mjs): it must
// never be given a secret or a write token. Its job also keeps one name, so the check can be made a required one later and a
// rename cannot quietly leave that rule waiting on a check that no longer reports.
const path = new URL('../.github/workflows/lint.yml', import.meta.url)
const workflow = existsSync(path) ? readFileSync(path, 'utf8') : ''
const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts

// The number of the step (counting the lines that start one, "- ...") that holds the first line with `text`, or -1.
function stepOf(text) {
  const lines = workflow.split('\n')
  const line = lines.findIndex((l) => l.includes(text))
  if (line === -1) return -1
  return lines.slice(0, line + 1).filter((l) => /^\s+- /.test(l)).length - 1
}

describe('lint workflow', () => {
  it('runs on pull_request, never pull_request_target', () => {
    // pull_request_target runs with the base repo's secrets against a fork's code.
    expect(workflow).not.toBe('')
    expect(workflow).toMatch(/^\s+pull_request:/m)
    expect(workflow).not.toContain('pull_request_target')
  })

  it('references no secrets', () => {
    expect(workflow).not.toBe('')
    expect(workflow).not.toContain('secrets.')
  })

  it('asks for read access only', () => {
    const block = workflow.match(/^permissions:[ \t]*\r?\n((?:[ \t]+\S.*\r?\n?)+)/m)?.[1] ?? ''
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    expect(lines).toEqual(['contents: read'])
  })

  it('has one job, named lint, in a workflow named Lint', () => {
    expect(workflow).toMatch(/^name: Lint$/m)
    const jobs = workflow.match(/^jobs:[ \t]*\r?\n([\s\S]*)$/m)?.[1] ?? ''
    expect(jobs.match(/^ {2}\S.*$/gm)).toEqual(['  lint:'])
    // A `name:` on the job would change what the check is called.
    expect(jobs).not.toMatch(/^ {4}name:/m)
  })

  it('runs the linter, after installing the packages it is one of, with the lockfile', () => {
    const install = stepOf('bun install --frozen-lockfile')
    const lint = stepOf('bun run lint')
    expect(install).toBeGreaterThan(-1)
    expect(lint).toBeGreaterThan(install)
    expect(workflow).not.toMatch(/--production|--omit[= ]dev|--only[= ]prod|NODE_ENV:\s*['"]?production/)
  })

  it('never lets a failed lint pass', () => {
    expect(workflow).toContain('bun run lint')
    expect(workflow).not.toContain('continue-on-error')
    expect(workflow).not.toMatch(/bun run lint.*\|\|/)
  })

  it('does not put the git hooks in the runner’s checkout', () => {
    expect(workflow).toMatch(/HUSKY: '0'/)
  })
})

// A maintainer's own work goes to main without a pull request, so the Lint check above never sees it. The deploy workflow is
// what a push to main starts: it lints too, in the job the deploy waits for, so a lint error ships nothing.
const deploy = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8')
const deployLines = deploy.split('\n')
const deployStepOf = (text) => {
  const line = deployLines.findIndex((l) => l.includes(text))
  if (line === -1) return -1
  return deployLines.slice(0, line + 1).filter((l) => /^\s+- /.test(l)).length - 1
}

describe('deploy workflow', () => {
  it('lints once, after installing the packages and before it builds', () => {
    const lint = deployStepOf('bun run lint')
    expect(deploy.match(/bun run lint/g)).toHaveLength(1)
    expect(lint).toBeGreaterThan(deployStepOf('bun install --frozen-lockfile'))
    expect(lint).toBeLessThan(deployStepOf('bun run build'))
  })

  it('lints before it fetches the sealed archive, so a lint error costs seconds', () => {
    expect(deployStepOf('bun run lint')).toBeGreaterThan(-1)
    expect(deployStepOf('bun run lint')).toBeLessThan(deployStepOf('seal-archive.mjs fetch'))
  })

  it('never lets a failed lint pass', () => {
    expect(deploy).toContain('bun run lint')
    expect(deploy).not.toContain('continue-on-error')
    expect(deploy).not.toMatch(/bun run lint.*\|\|/)
    expect(deploy).not.toMatch(/if:\s*(always|failure|cancelled)\(\)/)
  })

  it('lints in the build job, which the deploy job waits for', () => {
    const jobs = deploy.match(/^jobs:[ \t]*\r?\n([\s\S]*)$/m)?.[1] ?? ''
    const [build, deployJob] = jobs.split(/^ {2}deploy:$/m)
    expect(build).toMatch(/^ {2}build:$/m)
    expect(build).toContain('bun run lint')
    expect(deployJob).toMatch(/^ {4}needs: build$/m)
  })
})

describe('the lint script', () => {
  it('lints the whole tree and lets no warning through', () => {
    expect(scripts.lint).toBe('eslint . --max-warnings 0')
  })
})
