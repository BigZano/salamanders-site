/**
 * Fire-and-forget Discord webhook. Mentions are always disabled: perk names,
 * notes and usernames are user-typed and must never ping @everyone or a role.
 * Discord markdown in that same user-influenced content is escaped so it
 * can't render as a link, heading, emphasis, quote, spoiler, etc. — the fixed
 * suffix (a site link we control) is appended after escaping and is never
 * escaped itself. The 2000-character budget is enforced on the escaped
 * length, since escaping can only grow the content; if the cut point lands
 * inside an escape pair (an odd number of trailing backslashes), one more
 * character is dropped so the ellipsis never follows a dangling backslash.
 *
 * A webhook's URL is its password, and what a failed fetch throws can carry it:
 * Bun, which the API runs on, puts the whole address in the error's `path`. So
 * a failed post is never logged as it is (see postWebhook).
 */
const MAX = 2000
const MARKDOWN = /[\\*_~`|>#[\]()]/g
// All a log may quote of what a fetch threw: a code such as ECONNREFUSED.
const CODE = /^[A-Z][A-Z0-9_]{0,39}$/

/** The code of a failure when it is a plain one and no part of the address, else nothing. */
function codeOf(failure, url) {
  let code
  try {
    code = failure.code
  } catch {
    // Nothing was thrown, or reading its code threw: there is no code.
  }
  // A string and nothing that only prints as one: an object may print differently the next time it is asked.
  return typeof code === 'string' && CODE.test(code) && !String(url).includes(code) ? code : ''
}

/**
 * POST `content` to a webhook with every mention off. Fire-and-forget: it never throws and never rejects. A post that
 * fails logs one fixed line, `what` (which webhook) and at most the failure's code or the status of the answer: never
 * the error, its message, its `path`, its cause or the URL, and nothing of the answer's body.
 */
export async function postWebhook({ url, content, what, fetchImpl, log }) {
  let line
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    })
    if (res.ok) return
    line = Number.isInteger(res.status) ? `${what}: the webhook answered ${res.status}` : `${what}: the webhook did not take the post`
  } catch (failure) {
    const code = codeOf(failure, url)
    line = code ? `${what}: the webhook post failed (${code})` : `${what}: the webhook post failed`
  }
  try {
    log(line)
  } catch {
    // The log is gone (a closed stderr, say): there is nowhere left to say it, and the caller is not to hear of it.
  }
}

export function createNotifier({ url, suffix = '', what = 'Webhook', fetchImpl = fetch, log = console.error }) {
  return function notify(content) {
    if (!url) return
    const escaped = content.replace(MARKDOWN, '\\$&')
    const room = MAX - suffix.length
    let text = escaped
    if (escaped.length > room) {
      let cut = escaped.slice(0, room - 1)
      const trailingBackslashes = cut.match(/\\+$/)
      if (trailingBackslashes && trailingBackslashes[0].length % 2 === 1) cut = cut.slice(0, -1)
      text = cut + '…'
    }
    postWebhook({ url, content: text + suffix, what, fetchImpl, log })
  }
}
