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

  // The formatter's check is a step of the same job: one check, by the one name, says no to a lint error and to unformatted
  // source alike.
  it('checks the formatting in the same job, after installing, and never lets a failure pass', () => {
    const format = stepOf('bun run format:check')
    expect(format).toBeGreaterThan(stepOf('bun install --frozen-lockfile'))
    expect(workflow.match(/bun run format:check/g)).toHaveLength(1)
    expect(workflow).not.toMatch(/bun run format:check.*\|\|/)
    // The check, never the write: a workflow that formatted the code would pass whatever it was given.
    const runs = workflow.split('\n').filter((l) => /^\s*(?:- )?run:/.test(l))
    expect(runs.filter((l) => /bun run format(?!:check)|prettier.*--write/.test(l))).toEqual([])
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

  it('checks the formatting once, beside the lint, before it fetches the archive or builds', () => {
    const format = deployStepOf('bun run format:check')
    expect(deploy.match(/bun run format:check/g)).toHaveLength(1)
    expect(format).toBeGreaterThan(deployStepOf('bun install --frozen-lockfile'))
    expect(format).toBeLessThan(deployStepOf('seal-archive.mjs fetch'))
    expect(format).toBeLessThan(deployStepOf('bun run build'))
    expect(deploy).not.toMatch(/bun run format:check.*\|\|/)
    const runs = deployLines.filter((l) => /^\s*(?:- )?run:/.test(l))
    expect(runs.filter((l) => /bun run format(?!:check)|prettier.*--write/.test(l))).toEqual([])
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
    expect(build).toContain('bun run format:check')
    expect(deployJob).toMatch(/^ {4}needs: build$/m)
  })
})

describe('the lint script', () => {
  it('lints the whole tree and lets no warning through', () => {
    expect(scripts.lint).toBe('eslint . --max-warnings 0')
  })
})

// What is formatted, and what is left as it was written, is .prettierignore's to say, so that an editor that formats on save
// and these two scripts agree. The tests are left alone there: a table of cases reads best as rows.
describe('the format scripts', () => {
  const ignore = readFileSync(new URL('../.prettierignore', import.meta.url), 'utf8').split('\n').map((l) => l.trim())

  it('check the whole tree, or write it', () => {
    expect(scripts['format:check']).toBe('prettier --check .')
    expect(scripts.format).toBe('prettier --write .')
  })

  it('leave the tests, the data and the documents as they were written', () => {
    for (const left of ['**/*.test.js', '**/*.test.mjs', 'e2e/', 'src/test-utils/', 'src/data/', 'public/', '*.md', '*.json']) expect(ignore).toContain(left)
  })

  it('leave out no part of what ships: the site, the API and the scripts are all formatted', () => {
    for (const line of ignore) expect(line).not.toMatch(/^(src|server|scripts)\/?(\*\*)?\/?$/)
    expect(ignore.filter((l) => /^(src|server|scripts)\//.test(l)).sort()).toEqual(['src/components/archive/drakeSkull.js', 'src/components/archive/wrought.js', 'src/data/', 'src/test-utils/'])
  })

  it('pin the formatter to one version, so that an upgrade is a change someone made', () => {
    const { devDependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(devDependencies.prettier).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
