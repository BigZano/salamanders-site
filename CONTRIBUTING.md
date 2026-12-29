# Contributing to the Salamanders site

This page is for the invited group of contributors. The repo is public so the work is visible, but only invited people
send pull requests. For anything big, reach out by email to a maintainer or the owner first (use the address you were
invited from), so nobody builds the same thing twice. Below, "the maintainers" means the owner together with any other
maintainers. This page assumes you are new to GitHub.

## The one rule

> **Real-world values are checked on a clock, Owner-held, and a live feed to the guild.**

So your pull request never adds them: no real names, handles, Discord user ids, role ids, passwords, tokens or
anything from the sealed Legion Archive, whether in code, tests, fixtures, screenshots or docs. Show things with
invented values, and make invented ids obviously fake, like `111111111111111111`. Links to the guild's Discord server
and Discord channel ids are fine; user ids and role ids are not.

If you find a real value somewhere else in the repo, email a maintainer or the owner directly, as above. Do not open a
public issue or pull request about it, because that would publish it again.

## One-time setup

1. Install [Git](https://git-scm.com/), [Bun](https://bun.sh/) and [Node.js](https://nodejs.org/) 24 (the version CI
   uses; the commit hook needs Node). On Node 25 or newer, set `NODE_OPTIONS=--no-experimental-webstorage` in your
   terminal before you run the tests or `git commit`: `export NODE_OPTIONS=--no-experimental-webstorage` in bash or
   zsh, `$env:NODE_OPTIONS='--no-experimental-webstorage'` in PowerShell.
2. **Fork** the repo: on `github.com/BigZano/salamanders-site` press **Fork** (top right) and create the fork under
   your own account. You work in your fork and never push to the original. A fork is a full copy, so you can run the
   site on your own machine (`bun run dev`) and see your changes before anyone else does.
3. Clone your fork and add the original as `upstream`:

   ```
   git clone https://github.com/<your-username>/salamanders-site.git
   cd salamanders-site
   git remote add upstream https://github.com/BigZano/salamanders-site.git
   git fetch upstream
   bun install
   ```

### Windows

Git for Windows turns line endings into CRLF when it checks files out by default, and a few tests then fail on a
stray `\r`. Before you clone, run `git config --global core.autocrlf false`. If you already cloned, run it inside the
project folder, then `git rm -rq --cached .` and `git reset --hard` to check the files out again (this throws away
changes you have not committed).

### Windows on ARM

ARM laptops (Snapdragon and the like) are not officially supported, but the site runs on them. Bun installs the ARM
build of its native tools, yet it cannot start the tools in `node_modules/.bin` there: `bun install` stops at the
`husky` step and `bun run dev` stops at `vite`, both with `bun: unknown error`. Node from nodejs.org's x64 installer
runs them, as long as the native packages match it, so install with Bun but run the tools with Node:

```
bun install --ignore-scripts --cpu=x64 --os=win32
node node_modules\husky\bin.js
```

The first line installs the x64 native packages and skips the `prepare` step; the second sets up the Git hooks that
step would have. Then run each `bun run` command from Running and checking it through Node instead:

```
node node_modules\vite\bin\vite.js                         # bun run dev
node node_modules\vitest\vitest.mjs run                    # bun run test
node node_modules\eslint\bin\eslint.js . --max-warnings 0  # bun run lint
node node_modules\prettier\bin\prettier.cjs --check .      # bun run format:check
node node_modules\vite\bin\vite.js build                   # bun run build
```

The commit hook calls `bun run test` whenever `bun` is on your PATH, so it fails there with the same error (the
push hook runs `bun` too). Run its two steps yourself, then commit with `git commit --no-verify` and say so in the pull
request:

```
node scripts/archive-leak-guard.mjs --staged
node node_modules\vitest\vitest.mjs run
```

x64 Node runs under emulation on ARM, so it is slower, and a few tests with tight time limits can time out. Which
ones changes from run to run; a test that fails the same way every time is a real failure.

## Starting a piece of work

Branch from `main`, unless your work belongs to an area branch (see below). Give your branch a prefix from this table,
unless the area branch names its own:

```
git fetch upstream
git switch -c fix/nav-overflow upstream/main
```

| Prefix | For |
|---|---|
| `feat/` | a new feature |
| `fix/` | a bug fix |
| `chore/` | upkeep: dependencies, tooling, clean-up |
| `docs/` | documentation |
| `data/` | game data or content |
| `design/` | visual design work |

### Area branches

Big pieces of work get their own long-lived branch, named `feat/<area>`. Only the branches listed here are area
branches: never open a pull request into any other `feat/` branch. If your work belongs to an area, branch from its
branch and open your pull request into it instead of `main`. The maintainers bring an area branch into `main` at
milestones.

- **`feat/deathwatch`**: the Deathwatch pages (`/deathwatch`). Name your branches `dw/<topic>` instead of using the
  table above:

  ```
  git switch -c dw/standings upstream/feat/deathwatch
  ```

  Look at what the area already has first, keep to its existing file layout, and if a change does not fit it, ask
  before inventing a new one. No `v-html` anywhere in the Deathwatch code: text from the database is shown by normal
  Vue interpolation.

  The **Download backup** button on the Manage pages saves a file full of real names. Keep it out of your repository
  folder. The commit hook and the PR check refuse backup and data files, `config.php`, `.7z` archives, and any file
  whose contents look like a tracker dump, so if one of them stops you, delete the file; do not rename it.

## Running and checking it

```
bun run dev        # the site, at http://localhost:5173
bun run test       # the whole test suite
bun run lint       # ESLint: mistakes, not formatting
bun run format     # Prettier: writes the source the way the check wants it
bun run build      # a production build
bun run dev:lan    # the site on your network, to open on your phone
```

- Most of the community is on phones, so look at your change on one before you open a pull request.
- To work on the Deathwatch pages without the real server or a sign-in, create a file named `.env.local` in the
  project folder containing `VITE_DEATHWATCH_FIXTURE=1` (Git ignores it), then run `bun run dev`. The site then
  pretends the sign-in check answered. Add `?scene=` to the page address, followed by `allowed`, `commander`,
  `command` (the Deathwatch Command role, not the Watch Commander), `denied`, `signin`, `checking` or `unavailable`,
  to pick which state you see. `empty` (no Kill Teams yet, as on the first day) and `active-event` (a running event and
  one archived tour) pick the data instead; they are seen as the Watch Commander, so Manage is open too.

## Code style

Two tools check it, and the **Lint** check runs both on every pull request:

- `bun run lint` runs ESLint. It looks for mistakes (a name that is never used, a key given twice, an error in a
  template), not for formatting; the rules, and why some are off, are in `eslint.config.js`.
- `bun run format` runs Prettier and writes the files; `bun run format:check` only says which files it would change.
  It formats the source that ships: the site (`src/`), the API (`server/src/`), the scripts and the config files, as
  JavaScript, Vue and CSS. It leaves the tests alone, so lay a table of cases out as rows if that reads best, and it
  leaves the data and the documents alone too; the list is `.prettierignore`. Where a statement must keep its shape,
  put `// prettier-ignore` on the line above it and say why.

One commit reformatted the whole tree. `git blame` skips it on GitHub; for your own machine, run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once.

For the rest follow what the code already does, and a reviewer will point it out:

- Vue components use `<script setup>`.
- Plain JavaScript, no TypeScript, and single quotes.
- Tests sit beside the code as `*.test.js`.
- Visual work follows [DESIGN.md](DESIGN.md).

## Commits and pull request titles

Write commit messages and pull request titles as `type(scope): subject`, using the page or area as the scope, for
example `fix(roster): keep the filter on reload` or `feat(deathwatch): standings table`. The types in use are `feat`,
`fix`, `docs`, `test`, `data`, `chore`, `refactor`, `ci`, `perf` and `build`, plus `archive` for Legion Archive work.
A branch prefix and a commit type do not have to match. The pull request title becomes the commit subject when a pull
request is squashed (see Review and merge), so get it right. Small branches are easier to review.

## What happens when you commit and push

`bun install` sets up Git hooks on your machine:

- **On `git commit`** the hook checks that no archive files, raw Discord exports, Deathwatch tracker backups or copies
  of the guild's member list are staged, and runs the tests. It is quick. Do not skip it: it is the only local check that stops them being
  committed.
- **On `git push`** the hook also runs a 2-second check of the Librarius on Bun, the linter and the formatter's check, builds the site, checks its
  Content-Security-Policy and runs coverage, which the maintainers call the full gate. It runs the `bun` on your PATH
  (the one you installed in One-time setup) and stops with a message if there is none. That can take several minutes.
  Passing it is **not** required to merge, and CI does not run it. If it is too slow, fails on code you did not touch, or you are pushing work in progress, push with
  `git push --no-verify` and say so in the pull request.
- **Mutation testing** is in neither hook. The maintainers run it once, when a piece of work is finished, on the lines
  that work changed: `bun run test:mutation:changed main` (or the branch the work started from).

## Opening a pull request

```
git push -u origin fix/nav-overflow
```

GitHub then shows a **Compare & pull request** button. Before you create it, check the base:

- base repository: `BigZano/salamanders-site`
- base branch: **`main`**, or the area branch your work started from (for example `feat/deathwatch`)

A short checklist appears in the description. Fill it in: what changed, how to see it, and that you used invented
values.

## What a machine checks, and what it does not

Two checks, **PR check** and **Lint**, run on every pull request into `main` and into the area branches. The first time
you contribute, GitHub holds your first checks until a maintainer lets them run, which is expected.

| Rule | Checked by |
|---|---|
| No archive files, raw Discord exports, Deathwatch tracker backups or copies of the member list committed | The commit hook and **PR check** |
| The tests pass | The commit hook and **PR check** |
| The production build works | **PR check** |
| No lint errors (`bun run lint`), and the source that ships is formatted (`bun run format:check`) | The push hook, the **Lint** check, and the deploy: a push to `main` that fails either is not deployed |
| 100% coverage on the gated units | The push hook on your machine, and nowhere else. Optional: not part of CI, not required to merge, skippable with `--no-verify` |
| Mutation testing on the lines a piece of work changed | The maintainers, once, when the work is finished (`bun run test:mutation:changed`). Not part of CI or of either hook |
| `main` cannot be deleted or force-pushed, except by an admin | A repository rule |
| Only the maintainers merge | You have no write access to the original repo |
| No real names, handles or ids | **Review only**: a maintainer reads the diff |
| Branch prefix, `type(scope): subject` titles, the layout of the tests and the rest of the code style | **Review only** |
| Phone check, `DESIGN.md` rules | **Review only** |

A green check does not mean your pull request is free of real values. Nothing automatic looks for real names, handles
or ids in your code or text, so that part is on you.

## Review and merge

A maintainer or the owner reviews every pull request before it is approved and merged; nothing is merged unreviewed.
That is the maintainers' practice, not a repository rule. A failing check is yours to fix on your own branch, and the
maintainers do not merge a pull request with a red check. Merging into `main` publishes the live site within minutes,
so expect questions and small changes. The default is a squash merge; a branch that carries a stack of commits worth
keeping may be merged as it is.

## Keeping your fork current

```
git fetch upstream
git switch fix/nav-overflow
git merge upstream/main
```

If you branched from an area branch, merge that one instead (for example `upstream/feat/deathwatch`).

## Other rules

- Do not edit `.github/` or `server/` without asking first.
- Do not add development notes (specs, plans, handoffs) to the repo. The ones already in `docs/` are there to read.
- Your fork never holds secrets and you should never add one. Nothing here needs one.
- If you use an AI coding assistant, it follows the same rules. Give it the box at the top of this page, and check the
  base branch of the pull request yourself before you create it.

## Terms

By opening a pull request you agree your contribution can be used on this site.
