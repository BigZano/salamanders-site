import { HIGH_COMMAND_ID, branchKeyOfArticle, fragmentId } from './companyKeys'

/**
 * The decisions behind the Companies page's roster actions (useRosterActions.js), with no DOM, no
 * timers and no waiting: what a view lets the page open, where Find me goes, and where a URL fragment
 * lands. Pure. useRosterActions does the opening, scrolling and waiting.
 */

// Functions, not arrow constants, and the message inside its function: the Companies page first loads this module inside a
// test (router.test.js imports the page lazily), so Stryker would run only that test for a mutant made at load time.

/** The keys of the bars the current view can open; none before a view has arrived. */
export function openableKeysOf(view) {
  return view?.openableKeys ?? []
}

/**
 * Where Find me goes for this viewer: `{ key, bar }` (bar: whether the key is a bar to open and find a
 * chip in, false for High Command, which is only scrolled to), or `{ message }` when the viewer is on no
 * roll the view knows (signed out, the public view, or not listed).
 */
export function findMeTarget(view, viewerId) {
  const key = viewerId ? view?.index?.get(viewerId) : undefined
  if (!key) return { message: 'You are not on the roll. Check your Legion and rank roles in Discord.' }
  return { key, bar: key !== HIGH_COMMAND_ID }
}

/** What a URL fragment lands on: `{ id, key }` (the article id and its roster branch key), or null when it names nothing of ours. */
export function hashTarget(hash) {
  const id = fragmentId(hash)
  const key = branchKeyOfArticle(id) // null for a null id: no article is called that
  return key ? { id, key } : null
}
